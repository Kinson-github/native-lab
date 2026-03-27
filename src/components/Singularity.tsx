"use client";

import { useRecorder } from "@/hooks/useRecorder";
import { cn } from "@/lib/utils";
import { SKILL_LABELS, SKILL_DESCRIPTIONS, type SkillId } from "@/lib/mastery";
import { getRepairSentence } from "@/lib/tutor";
import { Play, Volume2, ArrowRight, Mic } from "lucide-react";

const SKILL_IDS: SkillId[] = ["ipa", "rhythm", "stress", "linking", "lexical"];

// Threshold at which a skill is considered "advanced" and focus shifts
const ADVANCE_THRESHOLD = 0.75;
// Rough gain per solid coaching session (used for "X more sessions" estimate)
const AVG_GAIN_PER_SESSION = 0.07;

export default function Singularity() {
  const {
    state,
    score,
    energy,
    error,
    critique,
    mastery,
    profile,
    targetSentence,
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
    start,
    stop,
    toggleThinkingMode,
    replayAiAudio,
    replayUserAudio,
  } = useRecorder();

  const isRecording = state === "recording";
  const isAnalyzing = state === "analyzing";
  const isFetching = state === "fetching";
  const isSpeaking = state === "speaking";
  const isDone = state === "done";
  const isThinking = state === "thinking";
  const isTranslationDetected = state === "translation_detected";
  const isIdle = state === "idle" || state === "error" || isTranslationDetected;

  const pulseScale = isRecording
    ? 1 + energy * 0.35
    : isAnalyzing || isFetching || isSpeaking
    ? 1.05
    : isThinking
    ? 1.02
    : 1;

  const handleClick = () => {
    if (isFetching || isAnalyzing || isSpeaking || state === "requesting") return;
    if (isThinking || isRecording) stop();
    else if (isIdle) start();
    else if (isDone) start();
  };

  const focusSkill = mastery.placement_done
    ? (Object.entries(mastery.nodes).sort((a, b) => a[1].score - b[1].score)[0]?.[0] as SkillId)
    : null;

  // Estimate sessions remaining until focus skill advances
  const focusScore = focusSkill ? mastery.nodes[focusSkill].score : 0;
  const sessionsLeft =
    focusSkill && focusScore < ADVANCE_THRESHOLD
      ? Math.max(1, Math.ceil((ADVANCE_THRESHOLD - focusScore) / AVG_GAIN_PER_SESSION))
      : null;

  const showCircleImage = (isThinking || isRecording) && !!thinkingImage;
  const showOnboardingPrompt =
    isOnboarding && currentQuestion && (isIdle || isDone || isRecording);
  const showCoachingSentence =
    !isOnboarding && (isIdle || isRecording) && !showCircleImage;
  const showRepairCard = isDone && pendingRepair && !pendingUpgrade && !!repairSkill;

  return (
    <div className="relative flex flex-col items-center justify-center min-h-screen bg-black select-none overflow-hidden">

      {/* Ambient glow */}
      <div
        className={cn(
          "absolute rounded-full bg-white/[0.03] blur-3xl pointer-events-none transition-all duration-700",
          isSpeaking && "animate-pulse",
          isThinking && "bg-white/[0.02]"
        )}
        style={{
          width: `${320 + energy * 120}px`,
          height: `${320 + energy * 120}px`,
        }}
      />

      {/* ── Wordmark + focus status ── */}
      <div className="absolute top-5 sm:top-7 flex flex-col items-center gap-2">
        <span className="text-xs tracking-[0.4em] text-zinc-700 uppercase font-mono">
          nativelab
        </span>

        {mastery.placement_done && focusSkill && !isOnboarding && (
          <div className="flex flex-col items-center gap-1 animate-in fade-in slide-in-from-top-2 duration-1000">
            <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-800 bg-zinc-900/50">
              <span className={cn("w-1.5 h-1.5 rounded-full animate-pulse", isRepairMode ? "bg-sky-500" : "bg-emerald-500")} />
              <span className="text-[11px] text-zinc-400 uppercase tracking-widest font-medium">
                {isRepairMode && repairSkill
                  ? `Repair: ${SKILL_LABELS[repairSkill]} — ${SKILL_DESCRIPTIONS[repairSkill]}`
                  : `Focus: ${SKILL_LABELS[focusSkill]} — ${SKILL_DESCRIPTIONS[focusSkill]}`}
              </span>
            </div>
            {sessionsLeft !== null ? (
              <span className="text-[10px] text-zinc-700 font-mono">
                ~{sessionsLeft} more solid session{sessionsLeft !== 1 ? "s" : ""} to advance
              </span>
            ) : (
              <span className="text-[10px] text-emerald-700 font-mono">
                {SKILL_LABELS[focusSkill]} mastered — moving to next skill
              </span>
            )}
          </div>
        )}

        {isOnboarding && (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full border border-zinc-800/60 bg-zinc-900/30 animate-in fade-in duration-700">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500/60 animate-pulse" />
            <span className="text-[11px] text-zinc-600 uppercase tracking-widest font-medium">
              Getting to know you · {profile.onboarding_turn}/3
            </span>
          </div>
        )}
      </div>

      {/* ── Mastery graph (5 skills) — hidden during onboarding ── */}
      {!isOnboarding && (
        <div
          className="absolute flex gap-2 sm:gap-4 left-1/2 -translate-x-1/2"
          style={{ top: mastery.placement_done ? "92px" : "72px" }}
        >
          {SKILL_IDS.map((id) => (
            <MasteryNodePill
              key={id}
              id={id}
              node={mastery.nodes[id]}
              isFocus={focusSkill === id}
              delta={isDone ? lastUpdates?.find((u) => u.skill_id === id)?.score_delta : undefined}
            />
          ))}
        </div>
      )}

      {/* ── Above-circle: onboarding question ── */}
      {showOnboardingPrompt && (
        <div
          className="absolute flex flex-col items-center gap-2 px-8 pointer-events-none w-full"
          style={{ top: "calc(50% - 168px)" }}
        >
          <span className="text-[11px] tracking-[0.35em] uppercase text-zinc-700 font-mono">
            {isRecording ? "answering" : "your coach asks"}
          </span>
          <p className="text-sm text-zinc-500 text-center max-w-sm leading-6 italic transition-opacity duration-300">
            &ldquo;{currentQuestion}&rdquo;
          </p>
        </div>
      )}

      {/* ── Above-circle: coaching target sentence ── */}
      {showCoachingSentence && (
        <div
          className="absolute flex flex-col items-center gap-2 px-8 pointer-events-none w-full"
          style={{ top: "calc(50% - 168px)" }}
        >
          <span className={cn(
            "text-[11px] tracking-[0.35em] uppercase font-mono",
            isRepairMode ? "text-sky-700" : "text-zinc-700"
          )}>
            {isRepairMode ? (isRecording ? "repairing this weak spot" : "targeted repair drill") : (isRecording ? "reading aloud" : "say this aloud")}
          </span>
          {!isTranslationDetected && (
            <p
              className={cn(
                "text-sm text-zinc-500 text-center max-w-xs sm:max-w-sm leading-6 italic transition-opacity duration-300",
                isRecording && "text-zinc-400",
                isRepairMode && "text-sky-300"
              )}
            >
              &ldquo;{targetSentence}&rdquo;
            </p>
          )}
        </div>
      )}

      {/* ── Above-circle: Visual Blitz hint ── */}
      {isThinking && (
        <div
          className="absolute flex flex-col items-center gap-2 px-8 pointer-events-none"
          style={{ top: "calc(50% - 168px)" }}
        >
          <span className="text-[11px] tracking-[0.35em] uppercase text-zinc-600 font-mono animate-pulse">
            describe in english
          </span>
          <span className="text-xs text-zinc-700 text-center">
            What do you see? Speak naturally — no reading.
          </span>
        </div>
      )}

      {/* ── The Circle ── */}
      <button
        onClick={handleClick}
        aria-label={isRecording || isThinking ? "Stop recording" : "Start"}
        className="relative z-10 rounded-full focus:outline-none group"
        style={{
          transform: `scale(${pulseScale})`,
          transition: isRecording
            ? "transform 80ms ease-out"
            : "transform 600ms cubic-bezier(0.34, 1.56, 0.64, 1)",
        }}
      >
        <span
          className={cn(
            "absolute inset-0 rounded-full border border-white/10 scale-110 opacity-0",
            "group-hover:opacity-100 transition-opacity duration-500"
          )}
        />
        <span
          className={cn(
            "relative block w-40 h-40 sm:w-48 sm:h-48 rounded-full overflow-hidden bg-white transition-all duration-300",
            isSpeaking && "brightness-95",
            isThinking && "bg-zinc-900"
          )}
          style={{
            boxShadow: isSpeaking
              ? "0 0 60px 18px rgba(255,255,255,0.09)"
              : isRecording
              ? `0 0 ${40 + energy * 80}px ${8 + energy * 30}px rgba(255,255,255,${0.08 + energy * 0.12})`
              : isThinking
              ? "0 0 40px 8px rgba(255,255,255,0.04)"
              : "0 0 40px 4px rgba(255,255,255,0.06)",
          }}
        >
          {/* Visual Blitz image */}
          {showCircleImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thinkingImage!}
              alt=""
              className="absolute inset-0 w-full h-full object-cover animate-in fade-in duration-500"
            />
          )}
          {isThinking && showCircleImage && (
            <div className="absolute inset-0 bg-black/20 rounded-full" />
          )}

          {/* Spinner */}
          {(isAnalyzing || isFetching) && (
            <div className="absolute inset-0 flex items-center justify-center bg-white">
              <div className="w-12 h-12 border-[3px] border-zinc-200 border-t-zinc-800 rounded-full animate-spin" />
            </div>
          )}

          {/* Speaking */}
          {isSpeaking && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
              <Volume2 className="w-8 h-8 text-black/40 animate-pulse" />
              <span className="text-[10px] font-bold tracking-widest text-black/30 uppercase">
                {isOnboarding ? "coach" : "tutor"}
              </span>
            </div>
          )}

          {/* Done — next task */}
          {isDone && !pendingUpgrade && !isOnboarding && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/[0.02]">
              <ArrowRight className="w-8 h-8 text-black/60" />
              <span className="text-[10px] font-bold tracking-widest text-black/40 uppercase">next</span>
            </div>
          )}

          {/* Done — onboarding tap */}
          {isDone && isOnboarding && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/[0.02]">
              <Play className="w-7 h-7 text-black/50" />
              <span className="text-[10px] font-bold tracking-widest text-black/30 uppercase">tap</span>
            </div>
          )}
        </span>
      </button>

      {/* ── Below-circle: status + feedback ── */}
      <div
        className="absolute flex flex-col items-center gap-3 pointer-events-none w-full px-6 sm:px-10 overflow-hidden"
        style={{ top: "calc(50% + 104px)", bottom: "88px" }}
      >
        {/* Status label */}
        <p className="text-sm tracking-[0.25em] uppercase text-zinc-600 transition-all duration-500 flex-shrink-0">
          {isIdle && !isTranslationDetected && !isOnboarding && "tap to speak"}
          {isIdle && !isTranslationDetected && isOnboarding && currentQuestion && (
            <span className="text-zinc-700">tap to begin</span>
          )}
          {isIdle && !isTranslationDetected && isOnboarding && !currentQuestion && (
            <span className="text-zinc-700 animate-pulse">connecting&hellip;</span>
          )}
          {isTranslationDetected && (
            <span className="text-red-500/60">tap to try again</span>
          )}
          {state === "requesting" && (
            <span className="text-zinc-700">listening&hellip;</span>
          )}
          {isFetching && <span className="text-zinc-700 animate-pulse">loading&hellip;</span>}
          {isThinking && <span className="text-zinc-600 animate-pulse">respond&hellip;</span>}
          {isRecording && !thinkingImage && (isOnboarding ? "answering" : "listening")}
          {isRecording && thinkingImage && "describing"}
          {isAnalyzing && "analyzing"}
          {isSpeaking && (
            <span className="text-zinc-500">{isOnboarding ? "coach" : "tutor"}</span>
          )}
          {isDone && score && !pendingUpgrade && !pendingRepair && !isOnboarding && (
            <span className="text-zinc-400 tracking-widest">{score.label}</span>
          )}
          {isDone && pendingUpgrade && (
            <span className="text-yellow-500/70">upgrade ready</span>
          )}
          {isDone && pendingRepair && !pendingUpgrade && !isOnboarding && (
            <span className="text-sky-500/70">repair ready</span>
          )}
          {isDone && isOnboarding && (
            <span className="text-zinc-600">tap to answer</span>
          )}
          {isDone && !score && !pendingUpgrade && !isOnboarding && (
            <span className="text-zinc-700">tap to continue</span>
          )}
        </p>

        {isTranslationDetected && (
          <p className="text-xs leading-6 text-red-500/50 tracking-wide text-center max-w-xs animate-in fade-in duration-500 flex-shrink-0">
            Too slow — think in English, not your first language
          </p>
        )}

        {error && (
          <p className="text-xs text-red-500/70 tracking-wide text-center flex-shrink-0">{error}</p>
        )}

        {/* Coaching feedback + Audio comparison */}
        {(isSpeaking || isDone) && critique && !isOnboarding && (
          <div className="flex-1 overflow-y-auto w-full flex flex-col items-center custom-scrollbar min-h-0">
            <p className="text-xs leading-5 text-zinc-500 tracking-wide text-center max-w-xs sm:max-w-sm animate-in fade-in duration-700 pb-3">
              {critique}
            </p>

            {/* Audio buttons */}
            <div className="flex gap-2 pointer-events-auto pb-1">
              {userAudioUrl && (
                <button
                  onClick={(e) => { e.stopPropagation(); replayUserAudio(); }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-zinc-800 bg-zinc-900/40 text-[10px] text-zinc-500 uppercase tracking-widest hover:text-white hover:border-zinc-600 transition-colors"
                >
                  <Mic className="w-3 h-3" />
                  My Attempt
                </button>
              )}
              <button
                onClick={(e) => { e.stopPropagation(); replayAiAudio(); }}
                className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-zinc-800 bg-zinc-900/40 text-[10px] text-zinc-500 uppercase tracking-widest hover:text-white hover:border-zinc-600 transition-colors"
              >
                <Volume2 className="w-3 h-3" />
                Replay Coach
              </button>
            </div>
            <p className="text-[10px] text-zinc-800 mt-1 tracking-wide text-center">
              Coach audio ends with the target sentence read natively
            </p>
          </div>
        )}

        {/* Native Upgrade */}
        {isDone && nativeUpgrade && !isOnboarding && (
          <div className="mt-1 px-4 py-2 rounded-xl border border-yellow-500/25 bg-yellow-500/5 max-w-xs text-center animate-in fade-in duration-700 pointer-events-auto flex-shrink-0">
            <p className="text-[10px] tracking-[0.35em] uppercase text-yellow-600/60 mb-1 font-mono">
              native upgrade
            </p>
            <p className="text-xs text-yellow-400/85 leading-4">{nativeUpgrade}</p>
            <p className="text-[10px] text-zinc-600 mt-1.5 tracking-wide">
              tap to re-record &rarr;
            </p>
          </div>
        )}

        {showRepairCard && (
          <div className="mt-1 px-4 py-3 rounded-xl border border-sky-500/25 bg-sky-500/5 max-w-xs text-center animate-in fade-in duration-700 pointer-events-auto flex-shrink-0">
            <p className="text-[10px] tracking-[0.35em] uppercase text-sky-600/60 mb-1 font-mono">
              repair · {SKILL_LABELS[repairSkill!].toLowerCase()}
            </p>
            <p className="text-xs text-sky-300/90 leading-5 italic">
              &ldquo;{getRepairSentence(repairSkill!)}&rdquo;
            </p>
            <p className="text-[10px] text-zinc-500 mt-2 leading-4">
              before moving on, fix this one weak spot
            </p>
            <p className="text-[10px] text-zinc-600 mt-1.5 tracking-wide">
              tap to drill &rarr;
            </p>
          </div>
        )}
      </div>

      {/* ── Footer: progress + controls ── */}
      <div className="absolute bottom-0 left-0 right-0 px-5 pb-4 sm:pb-5 flex items-end justify-between">

        {/* Left: today's sessions OR onboarding dots */}
        {!isOnboarding ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] text-zinc-700 uppercase tracking-widest font-mono">
              Today · {mastery.session_count}/{mastery.daily_goal}
            </span>
            <div className="flex gap-1">
              {[...Array(mastery.daily_goal)].map((_, i) => (
                <div
                  key={i}
                  className={cn(
                    "w-3 h-1 rounded-full transition-colors duration-500",
                    i < mastery.session_count ? "bg-emerald-500/60" : "bg-zinc-900"
                  )}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="flex gap-2 items-center pb-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={cn(
                  "w-1.5 h-1.5 rounded-full transition-all duration-500",
                  i < profile.onboarding_turn ? "bg-zinc-500" : "bg-zinc-900"
                )}
              />
            ))}
          </div>
        )}

        {/* Right: Visual Blitz toggle — non-follow-along mode */}
        {!isOnboarding && (
          <div className="flex flex-col items-end gap-1">
            <button
              onClick={toggleThinkingMode}
              className={cn(
                "text-[10px] tracking-[0.2em] uppercase font-mono px-3 py-1.5 rounded-full border transition-all duration-300 pointer-events-auto",
                thinkingModeEnabled
                  ? "border-white/20 text-white/50 bg-white/5"
                  : "border-zinc-800 text-zinc-600 hover:border-zinc-700 hover:text-zinc-500"
              )}
            >
              {thinkingModeEnabled ? "Visual Blitz: on" : "Visual Blitz"}
            </button>
            <span className="text-[9px] text-zinc-800 text-right font-mono">
              {thinkingModeEnabled
                ? "describe the image — no sentence to read"
                : "image mode — describe, don't read"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────────────────────

function MasteryNodePill({
  id,
  node,
  isFocus,
  delta,
}: {
  id: SkillId;
  node: { score: number };
  isFocus: boolean;
  delta?: number;
}) {
  const pct = Math.round(node.score * 100);
  return (
    <div className="flex flex-col items-center gap-1 w-11 sm:w-14">
      {/* Skill name */}
      <span
        className={cn(
          "text-[10px] tracking-[0.1em] uppercase font-mono transition-colors duration-500 text-center leading-tight",
          isFocus ? "text-zinc-400" : "text-zinc-700"
        )}
      >
        {SKILL_LABELS[id]}
      </span>

      {/* Progress bar */}
      <div className="w-full h-[2px] bg-zinc-900 rounded-full overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-700",
            isFocus ? "bg-zinc-400" : "bg-zinc-700"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Score or delta */}
      {delta !== undefined && Math.abs(delta) > 0.001 ? (
        <span
          className={cn(
            "text-[9px] font-mono transition-opacity duration-300",
            delta > 0 ? "text-emerald-700" : "text-red-900"
          )}
        >
          {delta > 0 ? "+" : ""}
          {(delta * 100).toFixed(0)}
        </span>
      ) : (
        <span className="text-[9px] text-zinc-800 font-mono tabular-nums">{pct}</span>
      )}

      {/* Human description — visible on sm+ screens, focus skill always visible */}
      <span
        className={cn(
          "text-[8px] text-center leading-tight font-mono",
          isFocus ? "text-zinc-700" : "text-zinc-900",
          !isFocus && "hidden sm:block"
        )}
      >
        {SKILL_DESCRIPTIONS[id]}
      </span>
    </div>
  );
}
