"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createAudioSession, captureFrame, type AudioSession, type AudioFrame } from "@/lib/audio";
import { analyze, type ProsodyScore } from "@/lib/analysis";
import {
  type MasteryGraph,
  type MasteryUpdate,
  type SkillId,
  createMasteryGraph,
  applyMasteryUpdates,
  loadMastery,
  saveMastery,
} from "@/lib/mastery";
import {
  type UserProfile,
  createProfile,
  loadProfile,
  saveProfile,
} from "@/lib/profile";
import { getRepairSentence, getTargetSentence, VISUAL_BLITZ_IMAGES } from "@/lib/tutor";

export type RecorderState =
  | "idle"
  | "fetching"             // API call in flight with no user audio (init, etc.)
  | "requesting"
  | "thinking"             // Visual Blitz: image shown, waiting for voice energy
  | "translation_detected"
  | "recording"
  | "analyzing"
  | "speaking"
  | "done"
  | "error";

export interface RecorderResult {
  score: ProsodyScore | null;
  state: RecorderState;
  energy: number;
  error: string | null;
  critique: string | null;
  mastery: MasteryGraph;
  profile: UserProfile;
  targetSentence: string;
  isDiagnosis: boolean;
  isOnboarding: boolean;
  lastUpdates: MasteryUpdate[] | null;
  nativeUpgrade: string | null;
  pendingUpgrade: boolean;
  pendingRepair: boolean;
  repairSkill: SkillId | null;
  isRepairMode: boolean;
  thinkingModeEnabled: boolean;
  thinkingImage: string | null;
  currentQuestion: string | null;
  userAudioUrl: string | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
  toggleThinkingMode: () => void;
  replayAiAudio: () => void;
  replayUserAudio: () => void;
  playComparison: () => void;
}

const SPEECH_ENERGY_THRESHOLD = 0.05;
const THINKING_TIMEOUT_MS = 1500;

export function useRecorder(): RecorderResult {
  const [state, setState] = useState<RecorderState>("idle");
  const [score, setScore] = useState<ProsodyScore | null>(null);
  const [energy, setEnergy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [critique, setCritique] = useState<string | null>(null);
  const [mastery, setMasteryState] = useState<MasteryGraph>(createMasteryGraph);
  const [profile, setProfileState] = useState<UserProfile>(createProfile);
  const [lastUpdates, setLastUpdates] = useState<MasteryUpdate[] | null>(null);
  const [nativeUpgrade, setNativeUpgrade] = useState<string | null>(null);
  const [pendingUpgrade, setPendingUpgrade] = useState(false);
  const [pendingRepair, setPendingRepair] = useState(false);
  const [repairSkill, setRepairSkill] = useState<SkillId | null>(null);
  const [isRepairMode, setIsRepairMode] = useState(false);
  const [thinkingModeEnabled, setThinkingModeEnabled] = useState(false);
  const [thinkingImage, setThinkingImage] = useState<string | null>(null);
  const [currentQuestion, setCurrentQuestion] = useState<string | null>(null);
  const [userAudioUrl, setUserAudioUrl] = useState<string | null>(null);

  // Refs for async-safe access
  const masteryRef = useRef<MasteryGraph>(mastery);
  const setMastery = (m: MasteryGraph) => { masteryRef.current = m; setMasteryState(m); };
  const profileRef = useRef<UserProfile>(profile);
  const setProfile = (p: UserProfile) => { profileRef.current = p; setProfileState(p); };
  const stateRef = useRef<RecorderState>("idle");
  const setStateAndRef = (s: RecorderState) => { stateRef.current = s; setState(s); };
  const isUpgradeAttemptRef = useRef(false);
  const isRepairModeRef = useRef(false);
  const repairSkillRef = useRef<SkillId | null>(null);
  // tracks whether the onboarding intro audio has played (browser autoplay can't do it on mount)
  const onboardingAudioReadyRef = useRef(false);

  const sessionRef = useRef<AudioSession | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const framesRef = useRef<AudioFrame[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const aiAudioRef = useRef<HTMLAudioElement | null>(null);
  const thinkingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userAudioUrlRef = useRef<string | null>(null);

  // ── Mount: load saved state ──────────────────────────────────────────────
  useEffect(() => {
    async function initState() {
      // Try ChromaDB first; fall back to localStorage
      let savedMastery = loadMastery();
      let savedProfile = loadProfile();

      try {
        const res = await fetch("/api/memory?userId=default");
        if (res.ok) {
          const data = await res.json() as { session: { profile: typeof savedProfile; mastery: typeof savedMastery } | null };
          if (data.session) {
            savedMastery = data.session.mastery;
            savedProfile = data.session.profile;
          }
        }
      } catch {
        // ChromaDB not running — localStorage values are used
      }

      setMastery(savedMastery);

      // Backwards-compat: if mastery is placed but no profile, skip onboarding
      if (savedMastery.placement_done && !savedProfile.onboarding_done) {
        const migratedProfile = { ...savedProfile, onboarding_done: true, onboarding_turn: 3 };
        setProfile(migratedProfile);
        saveProfile(migratedProfile);
      } else {
        setProfile(savedProfile);
      }

      if (!savedProfile.onboarding_done && !savedMastery.placement_done) {
        fetchOnboardingInit();
      }
    }

    initState().catch(console.error);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Derived state ────────────────────────────────────────────────────────
  const isOnboarding = !profile.onboarding_done;
  const targetSentence = (isRepairMode || pendingRepair) && repairSkill
    ? getRepairSentence(repairSkill)
    : getTargetSentence(mastery, profile);

  // ── Helpers ──────────────────────────────────────────────────────────────
  const cancelAudioCapture = useCallback(() => {
    if (thinkingTimerRef.current) { clearTimeout(thinkingTimerRef.current); thinkingTimerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== "inactive") mr.stop();
    const session = sessionRef.current;
    if (session) { session.stop(); sessionRef.current = null; }
    mediaRecorderRef.current = null;
    chunksRef.current = [];
  }, []);

  /** Play agent audio from a data URI or URL; return the Audio element. */
  const playAiAudio = useCallback((audioUrl: string, onEnded: () => void) => {
    if (aiAudioRef.current) { aiAudioRef.current.pause(); aiAudioRef.current = null; }
    const audio = new Audio(audioUrl);
    audio.load();
    aiAudioRef.current = audio;
    (window as unknown as Record<string, unknown>).aiAudioElement = audio;
    setStateAndRef("speaking");
    audio.play().catch((e) => console.warn("Autoplay blocked:", e));
    audio.onended = () => { aiAudioRef.current = null; onEnded(); };
    audio.onerror = () => { aiAudioRef.current = null; setStateAndRef("done"); };
    return audio;
  }, []);

  const replayAiAudio = useCallback(() => {
    const audio = (window as unknown as Record<string, unknown>).aiAudioElement as HTMLAudioElement | null;
    if (audio) { audio.currentTime = 0; audio.play().catch(() => {}); }
  }, []);

  const replayUserAudio = useCallback(() => {
    const url = userAudioUrlRef.current;
    if (!url) return;
    const audio = new Audio(url);
    audio.play().catch(() => {});
  }, []);

  // ── Onboarding init ──────────────────────────────────────────────────────
  const fetchOnboardingInit = useCallback(async () => {
    setStateAndRef("fetching");
    setError(null);
    try {
      const fd = new FormData();
      fd.append("mode", "onboarding_init");
      const res = await fetch("/api/analyze", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "API error");

      const questionText = data.question_text ?? "What do you do for work?";
      setCurrentQuestion(questionText);

      if (data.audio_url) {
        // Store audio element but don't auto-play (browser policy).
        // State → "done" so user sees "tap to hear question" UI.
        if (aiAudioRef.current) { aiAudioRef.current.pause(); aiAudioRef.current = null; }
        const audio = new Audio(data.audio_url);
        audio.load();
        aiAudioRef.current = audio;
        (window as unknown as Record<string, unknown>).aiAudioElement = audio;
        onboardingAudioReadyRef.current = true;
        setStateAndRef("done");
      } else {
        setStateAndRef("done");
      }
    } catch (err) {
      console.error("[onboarding_init]", err);
      setError("Could not reach coaching AI. Tap to retry.");
      setStateAndRef("error");
    }
  }, []);

  // ── Recording start ──────────────────────────────────────────────────────
  const start = useCallback(async () => {
    setScore(null);
    setError(null);
    setCritique(null);
    setLastUpdates(null);
    setStateAndRef("requesting");

    try {
      const session = await createAudioSession();
      sessionRef.current = session;
      startTimeRef.current = performance.now();
      framesRef.current = [];
      chunksRef.current = [];

      const mr = new MediaRecorder(session.stream);
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      mr.start(100);
      mediaRecorderRef.current = mr;

      // Visual Blitz: only in coaching mode, not upgrade relay
      if (thinkingModeEnabled && !isUpgradeAttemptRef.current && !isOnboarding) {
        const img = VISUAL_BLITZ_IMAGES[Math.floor(Math.random() * VISUAL_BLITZ_IMAGES.length)];
        setThinkingImage(img);
        setStateAndRef("thinking");

        let speechDetected = false;
        thinkingTimerRef.current = setTimeout(() => {
          if (!speechDetected) {
            cancelAudioCapture();
            setThinkingImage(null);
            setEnergy(0);
            setStateAndRef("translation_detected");
          }
        }, THINKING_TIMEOUT_MS);

        const tick = () => {
          if (!sessionRef.current) return;
          const frame = captureFrame(sessionRef.current.analyser);
          framesRef.current.push(frame);
          setEnergy(Math.min(1, frame.rms / 0.15));
          if (!speechDetected && frame.rms > SPEECH_ENERGY_THRESHOLD) {
            speechDetected = true;
            if (thinkingTimerRef.current) { clearTimeout(thinkingTimerRef.current); thinkingTimerRef.current = null; }
            setStateAndRef("recording");
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setStateAndRef("recording");
        const tick = () => {
          if (!sessionRef.current) return;
          const frame = captureFrame(sessionRef.current.analyser);
          framesRef.current.push(frame);
          setEnergy(Math.min(1, frame.rms / 0.15));
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch (e) {
      setStateAndRef("error");
      setError(e instanceof Error ? e.message : "Microphone access denied.");
    }
  }, [thinkingModeEnabled, isOnboarding, cancelAudioCapture]);

  // ── Recording stop ───────────────────────────────────────────────────────
  const stop = useCallback(() => {
    if (stateRef.current === "thinking") {
      cancelAudioCapture();
      setThinkingImage(null);
      setEnergy(0);
      setStateAndRef("idle");
      return;
    }

    if (thinkingTimerRef.current) { clearTimeout(thinkingTimerRef.current); thinkingTimerRef.current = null; }
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }

    const session = sessionRef.current;
    const mr = mediaRecorderRef.current;
    if (!session) return;

    setStateAndRef("analyzing");
    setEnergy(0);

    const durationMs = performance.now() - startTimeRef.current;
    const frames = framesRef.current;
    const pitchSamples = frames.map((f) => f.pitch).filter((p): p is number => p !== null);
    const avgPitch = pitchSamples.length > 0
      ? pitchSamples.reduce((a, b) => a + b, 0) / pitchSamples.length
      : null;
    const avgRms = frames.length > 0
      ? frames.reduce((a, f) => a + f.rms, 0) / frames.length
      : 0;

    // Only set local score in coaching mode (not onboarding)
    if (!profileRef.current || profileRef.current.onboarding_done) {
      setScore(analyze({ pitchHz: avgPitch, rms: avgRms, durationMs }));
    }

    const isUpgradeAttempt = isUpgradeAttemptRef.current;
    const currentProfile = profileRef.current;
    const currentOnboarding = !currentProfile.onboarding_done;

    if (mr && mr.state !== "inactive") {
      mr.onstop = async () => {
        session.stop();
        sessionRef.current = null;
        mediaRecorderRef.current = null;

        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });

        // Store user audio for mirroring
        if (userAudioUrlRef.current) {
          URL.revokeObjectURL(userAudioUrlRef.current);
        }
        const newUserUrl = URL.createObjectURL(blob);
        userAudioUrlRef.current = newUserUrl;
        setUserAudioUrl(newUserUrl);

        const currentMastery = masteryRef.current;
        const target = (isRepairModeRef.current && repairSkillRef.current)
          ? getRepairSentence(repairSkillRef.current)
          : getTargetSentence(currentMastery, profileRef.current);

        try {
          const fd = new FormData();
          fd.append("audio", blob, "recording.webm");
          fd.append("profile", JSON.stringify(profileRef.current));

          if (currentOnboarding) {
            fd.append("mode", "onboarding");
            fd.append("onboarding_turn", String(currentProfile.onboarding_turn + 1));
          } else {
            fd.append("mode", "coaching");
            fd.append("target_sentence", target);
            fd.append("mastery", JSON.stringify(currentMastery));
          }

          const res = await fetch("/api/analyze", { method: "POST", body: fd });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "API error");

          if (currentOnboarding) {
            // ── Handle onboarding response ──
            const update = data.profile_update ?? {};
            const newTurn = data.onboarding_turn ?? (currentProfile.onboarding_turn + 1);
            const isDone = data.onboarding_done ?? false;
            const nextSentenceFromAI = data.next_sentence ?? null;
            const questionText = data.question_text ?? null;

            const updatedProfile: UserProfile = { ...profileRef.current };
            const turn = currentProfile.onboarding_turn + 1;

            if (turn === 1 && update.work) updatedProfile.work = update.work;
            else if (turn === 2 && update.goals) updatedProfile.goals = update.goals;
            else if (turn === 3 && update.interests) {
              updatedProfile.interests = Array.isArray(update.interests)
                ? update.interests
                : String(update.interests).split(",").map((s: string) => s.trim());
            }

            updatedProfile.onboarding_turn = newTurn;

            if (isDone) {
              updatedProfile.onboarding_done = true;
              if (nextSentenceFromAI) updatedProfile.next_sentence = nextSentenceFromAI;
              // Mark mastery as placed
              const updatedMastery = { ...masteryRef.current, placement_done: true };
              setMastery(updatedMastery);
              saveMastery(updatedMastery);
            }

            if (questionText) setCurrentQuestion(questionText);
            setProfile(updatedProfile);
            saveProfile(updatedProfile);

            isUpgradeAttemptRef.current = false;
            setThinkingImage(null);

            if (data.audio_url) {
              playAiAudio(data.audio_url, () => {
                // After onboarding wraps, go to idle for coaching start
                if (isDone) {
                  setStateAndRef("idle");
                } else {
                  setStateAndRef("done"); // show "tap to answer" for next question
                }
              });
            } else {
              setStateAndRef(isDone ? "idle" : "done");
            }
          } else {
            // ── Handle coaching response ──
            const updates: MasteryUpdate[] = (data.mastery_updates ?? []).filter(
              (u: MasteryUpdate) => typeof u.score_delta === "number"
            );

            const finalScore = analyze({ pitchHz: avgPitch, rms: avgRms, durationMs });
            setScore(finalScore);

            const updated = applyMasteryUpdates(currentMastery, updates);
            setMastery(updated);
            saveMastery(updated);
            setLastUpdates(updates.length > 0 ? updates : null);

            // Persist to ChromaDB (fire-and-forget; failure is silent)
            const profileSnapshot = data.next_sentence
              ? { ...profileRef.current, next_sentence: data.next_sentence }
              : profileRef.current;
            fetch("/api/memory", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ userId: "default", profile: profileSnapshot, mastery: updated }),
            }).catch(() => {});

            setCritique(data.critique ?? null);

            // Store next sentence in profile
            if (data.next_sentence) {
              const updatedProfile = { ...profileRef.current, next_sentence: data.next_sentence };
              setProfile(updatedProfile);
              saveProfile(updatedProfile);
            }

            const lowScore = finalScore.overall < 70;
            if (!isUpgradeAttempt && (data.native_upgrade || lowScore)) {
              setNativeUpgrade(data.native_upgrade ?? "Let's try that again. Focus on matching the rhythm and clarity of the target sentence.");
              setPendingUpgrade(true);
            } else {
              setNativeUpgrade(null);
              setPendingUpgrade(false);
            }

            const wasRepair = isRepairModeRef.current;
            isRepairModeRef.current = false;
            setIsRepairMode(false);
            isUpgradeAttemptRef.current = false;
            setThinkingImage(null);

            if (!wasRepair && !isUpgradeAttempt && updates.length > 0) {
              const worstUpdate = updates.reduce<MasteryUpdate | null>((worst, u) => {
                if (u.score_delta < -0.05 && (!worst || u.score_delta < worst.score_delta)) return u;
                return worst;
              }, null);
              if (worstUpdate) {
                const skill = worstUpdate.skill_id as SkillId;
                setRepairSkill(skill);
                repairSkillRef.current = skill;
                setPendingRepair(true);
              } else {
                setRepairSkill(null);
                repairSkillRef.current = null;
                setPendingRepair(false);
              }
            } else {
              setRepairSkill(null);
              repairSkillRef.current = null;
              setPendingRepair(false);
            }

            if (data.audio_url) {
              playAiAudio(data.audio_url, () => setStateAndRef("done"));
            } else {
              setStateAndRef("done");
            }
          }
        } catch (err) {
          console.error("[analyze]", err);
          isUpgradeAttemptRef.current = false;
          setThinkingImage(null);
          setStateAndRef("done");
          setError("AI response unavailable — showing local analysis.");
        }
      };
      mr.stop();
    } else {
      session.stop();
      sessionRef.current = null;
      isUpgradeAttemptRef.current = false;
      setThinkingImage(null);
      setStateAndRef("done");
    }
  }, [cancelAudioCapture, playAiAudio]);

  // ── Reset ────────────────────────────────────────────────────────────────
  const reset = useCallback(() => {
    if (aiAudioRef.current) { aiAudioRef.current.pause(); aiAudioRef.current = null; }
    setStateAndRef("idle");
    setScore(null);
    setCritique(null);
    setLastUpdates(null);
    setError(null);
    setNativeUpgrade(null);
    setPendingUpgrade(false);
    setPendingRepair(false);
    setRepairSkill(null);
    setIsRepairMode(false);
    setThinkingImage(null);
    isUpgradeAttemptRef.current = false;
    isRepairModeRef.current = false;
    repairSkillRef.current = null;
  }, []);

  const startUpgradeAttempt = useCallback(() => {
    isUpgradeAttemptRef.current = true;
    setScore(null);
    setError(null);
    setCritique(null);
    setLastUpdates(null);
    start();
  }, [start]);

  const startRepairAttempt = useCallback(() => {
    if (!repairSkillRef.current && repairSkill) {
      repairSkillRef.current = repairSkill;
    }
    isRepairModeRef.current = true;
    setIsRepairMode(true);
    setPendingRepair(false);
    setScore(null);
    setError(null);
    setCritique(null);
    setLastUpdates(null);
    start();
  }, [start, repairSkill]);

  const toggleThinkingMode = useCallback(() => {
    setThinkingModeEnabled((prev) => !prev);
  }, []);

  /**
   * Unified tap handler:
   * - Onboarding done state: play intro audio (first time) or record answer
   * - Coaching done state: upgrade relay or reset
   * - Error state: retry init if in onboarding, else reset
   */
  const startOrAction = useCallback(() => {
    const currentState = stateRef.current;
    const onboarding = !profileRef.current.onboarding_done;

    if (currentState === "done" && onboarding) {
      // Either play the stored intro audio (first tap) or record the answer
      if (onboardingAudioReadyRef.current && aiAudioRef.current) {
        // First tap: play the intro question audio
        const audio = aiAudioRef.current;
        onboardingAudioReadyRef.current = false;
        setStateAndRef("speaking");
        audio.play().catch(() => {});
        audio.onended = () => { aiAudioRef.current = null; setStateAndRef("done"); };
        audio.onerror = () => { aiAudioRef.current = null; setStateAndRef("done"); };
      } else {
        // Subsequent taps: record the user's answer
        start();
      }
    } else if (currentState === "error" && onboarding) {
      fetchOnboardingInit();
    } else if (pendingUpgrade) {
      startUpgradeAttempt();
    } else if (pendingRepair) {
      startRepairAttempt();
    } else {
      start();
    }
  }, [start, startUpgradeAttempt, startRepairAttempt, pendingUpgrade, pendingRepair, fetchOnboardingInit]);

  const startForDone = useCallback(() => {
    reset();
  }, [reset]);

  // The circle tap handler returned to the UI
  const handleStart = useCallback(() => {
    const s = stateRef.current;
    const onboarding = !profileRef.current.onboarding_done;

    if (s === "done") {
      if (onboarding) {
        startOrAction();
      } else if (pendingUpgrade) {
        startUpgradeAttempt();
      } else if (pendingRepair) {
        startRepairAttempt();
      } else {
        startForDone();
      }
    } else if (s === "idle" || s === "error" || s === "translation_detected") {
      if (s === "error" && onboarding) {
        fetchOnboardingInit();
      } else {
        start();
      }
    }
  }, [start, startOrAction, startUpgradeAttempt, startRepairAttempt, startForDone, pendingUpgrade, pendingRepair, fetchOnboardingInit]);

  return {
    state,
    score,
    energy,
    error,
    critique,
    mastery,
    profile,
    targetSentence,
    isDiagnosis: false, // replaced by dynamic coaching
    isOnboarding,
    lastUpdates,
    nativeUpgrade,
    pendingUpgrade,
    pendingRepair,
    repairSkill,
    isRepairMode,
    thinkingModeEnabled,
    thinkingImage,
    currentQuestion,
    userAudioUrl,
    start: handleStart,
    stop,
    reset,
    toggleThinkingMode,
    replayAiAudio,
    replayUserAudio,
    playComparison: () => {},
  };
}
