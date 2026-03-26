"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createAudioSession, captureFrame, type AudioSession, type AudioFrame } from "@/lib/audio";
import { analyze, type ProsodyScore } from "@/lib/analysis";
import {
  type MasteryGraph,
  type MasteryUpdate,
  createMasteryGraph,
  applyMasteryUpdates,
  loadMastery,
  saveMastery,
} from "@/lib/mastery";
import { getTargetSentence, VISUAL_BLITZ_IMAGES } from "@/lib/tutor";

export type RecorderState =
  | "idle"
  | "requesting"
  | "thinking"             // Visual Blitz: image shown, waiting for voice energy
  | "translation_detected" // Too slow — audio energy didn't arrive in time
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
  targetSentence: string;
  isDiagnosis: boolean;
  lastUpdates: MasteryUpdate[] | null;
  nativeUpgrade: string | null;
  pendingUpgrade: boolean;
  thinkingModeEnabled: boolean;
  thinkingImage: string | null;
  start: () => void;
  stop: () => void;
  reset: () => void;
  toggleThinkingMode: () => void;
}

/** RMS energy threshold to detect intentional speech (not ambient noise) */
const SPEECH_ENERGY_THRESHOLD = 0.05;
/** ms to wait for speech before flagging Translation Detected */
const THINKING_TIMEOUT_MS = 1500;

/** Convert base64 PCM16 (mono, 24 kHz) → WAV Blob for Web Audio playback. */
function pcm16ToWavBlob(base64: string, sampleRate = 24000): Blob {
  const raw = atob(base64);
  const buffer = new ArrayBuffer(44 + raw.length);
  const v = new DataView(buffer);

  const str = (off: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  const u16 = (off: number, n: number) => v.setUint16(off, n, true);
  const u32 = (off: number, n: number) => v.setUint32(off, n, true);

  str(0, "RIFF"); u32(4, 36 + raw.length); str(8, "WAVE");
  str(12, "fmt "); u32(16, 16); u16(20, 1); u16(22, 1);
  u32(24, sampleRate); u32(28, sampleRate * 2); u16(32, 2); u16(34, 16);
  str(36, "data"); u32(40, raw.length);

  for (let i = 0; i < raw.length; i++) v.setUint8(44 + i, raw.charCodeAt(i));
  return new Blob([buffer], { type: "audio/wav" });
}

export function useRecorder(): RecorderResult {
  const [state, setState] = useState<RecorderState>("idle");
  const [score, setScore] = useState<ProsodyScore | null>(null);
  const [energy, setEnergy] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [critique, setCritique] = useState<string | null>(null);
  const [mastery, setMasteryState] = useState<MasteryGraph>(createMasteryGraph);
  const [lastUpdates, setLastUpdates] = useState<MasteryUpdate[] | null>(null);
  const [nativeUpgrade, setNativeUpgrade] = useState<string | null>(null);
  const [pendingUpgrade, setPendingUpgrade] = useState(false);
  const [thinkingModeEnabled, setThinkingModeEnabled] = useState(false);
  const [thinkingImage, setThinkingImage] = useState<string | null>(null);

  // ref mirrors mastery state so async callbacks always see current value
  const masteryRef = useRef<MasteryGraph>(mastery);
  const setMastery = (m: MasteryGraph) => {
    masteryRef.current = m;
    setMasteryState(m);
  };

  // Refs for state readable inside async/RAF callbacks
  const stateRef = useRef<RecorderState>("idle");
  const setStateAndRef = (s: RecorderState) => {
    stateRef.current = s;
    setState(s);
  };

  // Whether the current recording is an upgrade re-attempt
  const isUpgradeAttemptRef = useRef(false);

  // Load persisted mastery from localStorage after mount
  useEffect(() => {
    const saved = loadMastery();
    setMastery(saved);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const isDiagnosis = !mastery.placement_done;
  const targetSentence = getTargetSentence(mastery);

  const sessionRef = useRef<AudioSession | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const framesRef = useRef<AudioFrame[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const aiAudioRef = useRef<HTMLAudioElement | null>(null);
  const thinkingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Clean up audio session and RAF without sending data anywhere. */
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

      // Visual Blitz path: show image and wait for speech energy
      if (thinkingModeEnabled && !isUpgradeAttemptRef.current) {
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
            // Transition to normal recording — keep RAF going
            setStateAndRef("recording");
          }

          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        // Normal / Upgrade Relay path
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
  }, [thinkingModeEnabled, cancelAudioCapture]);

  const stop = useCallback(() => {
    // If still in thinking phase (user tapped to cancel), just cancel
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
    setScore(analyze({ pitchHz: avgPitch, rms: avgRms, durationMs }));

    const isUpgradeAttempt = isUpgradeAttemptRef.current;

    if (mr && mr.state !== "inactive") {
      mr.onstop = async () => {
        session.stop();
        sessionRef.current = null;
        mediaRecorderRef.current = null;

        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        const currentMastery = masteryRef.current;
        const isPlacement = !currentMastery.placement_done;
        const target = getTargetSentence(currentMastery);

        try {
          const fd = new FormData();
          fd.append("audio", blob, "recording.webm");
          fd.append("target_sentence", target);
          fd.append("is_diagnosis", String(isPlacement));

          const res = await fetch("/api/analyze", { method: "POST", body: fd });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "API error");

          const updates: MasteryUpdate[] = (data.mastery_updates ?? []).filter(
            (u: MasteryUpdate) => typeof u.score_delta === "number"
          );

          let updated = applyMasteryUpdates(currentMastery, updates);
          if (isPlacement) updated = { ...updated, placement_done: true };
          setMastery(updated);
          saveMastery(updated);
          setLastUpdates(updates.length > 0 ? updates : null);

          setCritique(data.critique ?? null);

          // Handle native_upgrade — but not on upgrade re-attempts (avoid loops)
          if (!isUpgradeAttempt && data.native_upgrade) {
            setNativeUpgrade(data.native_upgrade);
            setPendingUpgrade(true);
          } else {
            // Clear upgrade state after successful re-record
            setNativeUpgrade(null);
            setPendingUpgrade(false);
          }
          isUpgradeAttemptRef.current = false;
          setThinkingImage(null);

          if (data.audioPcm16) {
            const wavBlob = pcm16ToWavBlob(data.audioPcm16);
            const url = URL.createObjectURL(wavBlob);
            const audio = new Audio(url);
            aiAudioRef.current = audio;

            setStateAndRef("speaking");
            await audio.play().catch(console.error);

            audio.onended = () => {
              URL.revokeObjectURL(url);
              aiAudioRef.current = null;
              setStateAndRef("done");
            };
          } else {
            setStateAndRef("done");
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
  }, [cancelAudioCapture]);

  const reset = useCallback(() => {
    if (aiAudioRef.current) { aiAudioRef.current.pause(); aiAudioRef.current = null; }
    setStateAndRef("idle");
    setScore(null);
    setCritique(null);
    setLastUpdates(null);
    setError(null);
    setNativeUpgrade(null);
    setPendingUpgrade(false);
    setThinkingImage(null);
    isUpgradeAttemptRef.current = false;
  }, []);

  /** Called when user taps the circle in "done" state with a pending upgrade. */
  const startUpgradeAttempt = useCallback(() => {
    isUpgradeAttemptRef.current = true;
    setScore(null);
    setError(null);
    setCritique(null);
    setLastUpdates(null);
    start();
  }, [start]);

  const toggleThinkingMode = useCallback(() => {
    setThinkingModeEnabled((prev) => !prev);
  }, []);

  // Expose a unified start that handles upgrade relay
  const startOrUpgrade = useCallback(() => {
    if (pendingUpgrade) {
      startUpgradeAttempt();
    } else {
      start();
    }
  }, [pendingUpgrade, startUpgradeAttempt, start]);

  return {
    state,
    score,
    energy,
    error,
    critique,
    mastery,
    targetSentence,
    isDiagnosis,
    lastUpdates,
    nativeUpgrade,
    pendingUpgrade,
    thinkingModeEnabled,
    thinkingImage,
    start: startOrUpgrade,
    stop,
    reset,
    toggleThinkingMode,
  };
}
