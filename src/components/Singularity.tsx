"use client";

import { useRecorder } from "@/hooks/useRecorder";
import { cn } from "@/lib/utils";
import { SKILL_LABELS, type SkillId } from "@/lib/mastery";

const SKILL_IDS: SkillId[] = ["ipa", "rhythm", "stress", "linking", "lexical"];

const LABEL_COLOR: Record<string, string> = {
  native: "text-white",
  "near-native": "text-zinc-300",
  developing: "text-zinc-400",
  foundational: "text-zinc-500",
};

export default function Singularity() {
  const {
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
    start,
    stop,
    reset,
    toggleThinkingMode,
  } = useRecorder();

  const isRecording = state === "recording";
  const isAnalyzing = state === "analyzing";
  const isSpeaking = state === "speaking";
  const isDone = state === "done";
  const isThinking = state === "thinking";
  const isTranslationDetected = state === "translation_detected";
  const isIdle = state === "idle" || state === "error" || isTranslationDetected;

  const pulseScale = isRecording
    ? 1 + energy * 0.35
    : isAnalyzing || isSpeaking
    ? 1.05
    : isThinking
    ? 1.02
    : 1;

  const handleClick = () => {
    if (isThinking || isRecording) stop();
    else if (isIdle) start();
    else if (isDone) {
      if (pendingUpgrade) start(); // upgrade re-record
      else reset();
    }
    // analyzing / speaking / requesting: no-op
  };

  const focusSkill = mastery.placement_done
    ? (Object.entries(mastery.nodes).sort((a, b) => a[1].score - b[1].score)[0]?.[0] as SkillId)
    : null;

  // Show image in circle when in thinking mode (thinking or recording with image)
  const showCircleImage = (isThinking || isRecording) && !!thinkingImage;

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

      {/* Wordmark */}
      <span className="absolute top-10 left-1/2 -translate-x-1/2 text-[10px] tracking-[0.5em] text-zinc-700 uppercase font-mono">
        nativelab
      </span>

      {/* Mastery Graph — five skill nodes */}
      <div className="absolute top-20 flex gap-5 left-1/2 -translate-x-1/2">
        {SKILL_IDS.map((id) => (
          <MasteryNodePill
            key={id}
            id={id}
            node={mastery.nodes[id]}
            isFocus={focusSkill === id && !isDiagnosis}
            delta={isDone ? (lastUpdates?.find((u) => u.skill_id === id)?.score_delta) : undefined}
          />
        ))}
      </div>

      {/* Target sentence / thinking hint — shown while idle or recording (non-blitz) */}
      {(isIdle || isRecording) && !showCircleImage && (
        <div
          className="absolute flex flex-col items-center gap-2 px-8 pointer-events-none"
          style={{ top: "calc(50% - 148px)" }}
        >
          {isDiagnosis && (
            <span className="text-[9px] tracking-[0.35em] uppercase text-zinc-700 font-mono">
              placement · read aloud
            </span>
          )}
          {!isDiagnosis && focusSkill && (
            <span className="text-[9px] tracking-[0.35em] uppercase text-zinc-700 font-mono">
              focus: {SKILL_LABELS[focusSkill].toLowerCase()}
            </span>
          )}
          {!isTranslationDetected && (
            <p
              className={cn(
                "text-xs text-zinc-600 text-center max-w-sm leading-5 italic transition-opacity duration-300",
                isRecording && "text-zinc-500"
              )}
            >
              &ldquo;{targetSentence}&rdquo;
            </p>
          )}
        </div>
      )}

      {/* Visual Blitz hint — shown above circle during thinking mode */}
      {isThinking && (
        <div
          className="absolute flex flex-col items-center gap-2 px-8 pointer-events-none"
          style={{ top: "calc(50% - 148px)" }}
        >
          <span className="text-[9px] tracking-[0.35em] uppercase text-zinc-600 font-mono animate-pulse">
            describe in english
          </span>
        </div>
      )}

      {/* The Singularity */}
      <button
        onClick={handleClick}
        aria-label={isRecording || isThinking ? "Stop recording" : "Start recording"}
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
        {/* Circle base */}
        <span
          className={cn(
            "relative block w-48 h-48 rounded-full overflow-hidden bg-white transition-all duration-300",
            isAnalyzing && "animate-pulse brightness-90",
            isSpeaking && "brightness-95",
            isThinking && "bg-zinc-900"
          )}
          style={{
            boxShadow: isSpeaking
              ? "0 0 60px 18px rgba(255,255,255,0.09)"
              : isRecording
              ? `0 0 ${40 + energy * 80}px ${8 + energy * 30}px rgba(255,255,255,${0.08 + energy * 0.12})`
              : isAnalyzing
              ? "0 0 50px 10px rgba(255,255,255,0.12)"
              : isThinking
              ? "0 0 40px 8px rgba(255,255,255,0.04)"
              : "0 0 40px 4px rgba(255,255,255,0.06)",
          }}
        >
          {/* Visual Blitz image overlay */}
          {showCircleImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thinkingImage!}
              alt=""
              className="absolute inset-0 w-full h-full object-cover animate-in fade-in duration-500"
            />
          )}
          {/* Thinking state: dim overlay so image has cinematic feel */}
          {isThinking && showCircleImage && (
            <div className="absolute inset-0 bg-black/20 rounded-full" />
          )}
        </span>
      </button>

      {/* Below-circle: status + critique + upgrade */}
      <div
        className="absolute flex flex-col items-center gap-3 pointer-events-none w-full px-8"
        style={{ top: "calc(50% + 112px)" }}
      >
        <p className="text-xs tracking-[0.3em] uppercase text-zinc-600 transition-all duration-500">
          {isIdle && !isDiagnosis && !isTranslationDetected && "tap to speak"}
          {isIdle && isDiagnosis && !isTranslationDetected && (
            <span className="text-zinc-700">tap to begin diagnosis</span>
          )}
          {isTranslationDetected && (
            <span className="text-red-500/60">tap to try again</span>
          )}
          {state === "requesting" && (
            <span className="text-zinc-700">listening&hellip;</span>
          )}
          {isThinking && (
            <span className="text-zinc-600 animate-pulse">respond&hellip;</span>
          )}
          {isRecording && !thinkingImage && "listening"}
          {isRecording && thinkingImage && "describing"}
          {isAnalyzing && "analyzing"}
          {isSpeaking && <span className="text-zinc-500">tutor</span>}
          {isDone && score && !pendingUpgrade && (
            <span className={cn("tracking-widest", LABEL_COLOR[score.label])}>
              {score.label}
            </span>
          )}
          {isDone && pendingUpgrade && (
            <span className="text-yellow-500/70">upgrade ready</span>
          )}
          {isDone && !score && !pendingUpgrade && (
            <span className="text-zinc-700">tap to continue</span>
          )}
        </p>

        {/* Translation Detected message */}
        {isTranslationDetected && (
          <p className="text-[11px] leading-6 text-red-500/50 tracking-wide text-center max-w-xs animate-in fade-in duration-500">
            Too slow — think in English, not your first language
          </p>
        )}

        {error && (
          <p className="text-xs text-red-500/70 tracking-wide text-center">{error}</p>
        )}

        {(isSpeaking || isDone) && critique && (
          <p className="text-[11px] leading-6 text-zinc-500 tracking-wide text-center max-w-xs animate-in fade-in duration-700">
            {critique}
          </p>
        )}

        {/* Native Upgrade — Upgrade Relay */}
        {isDone && nativeUpgrade && (
          <div className="mt-1 px-4 py-3 rounded-xl border border-yellow-500/25 bg-yellow-500/5 max-w-xs text-center animate-in fade-in duration-700 pointer-events-auto">
            <p className="text-[8px] tracking-[0.35em] uppercase text-yellow-600/60 mb-1.5 font-mono">
              native upgrade
            </p>
            <p className="text-[11px] text-yellow-400/85 leading-5">{nativeUpgrade}</p>
            <p className="text-[9px] text-zinc-600 mt-2 tracking-wide">
              tap to re-record &rarr;
            </p>
          </div>
        )}
      </div>

      {/* Score readout */}
      {isDone && score && !pendingUpgrade && (
        <div className="absolute bottom-16 flex gap-8 text-center animate-in fade-in duration-700">
          <ScorePill label="overall" value={score.overall} accent />
          <ScorePill label="pitch" value={score.pitch} />
          <ScorePill label="energy" value={score.energy} />
          <ScorePill label="rhythm" value={score.rhythm} />
        </div>
      )}

      {/* Visual Blitz toggle */}
      <button
        onClick={toggleThinkingMode}
        className={cn(
          "absolute bottom-8 right-8 text-[8px] tracking-[0.3em] uppercase font-mono px-3 py-1.5 rounded-full border transition-all duration-300 pointer-events-auto",
          thinkingModeEnabled
            ? "border-white/20 text-white/40 bg-white/5"
            : "border-zinc-800 text-zinc-700 hover:border-zinc-700 hover:text-zinc-600"
        )}
      >
        visual blitz
      </button>
    </div>
  );
}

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
    <div className="flex flex-col items-center gap-1 w-10">
      <span
        className={cn(
          "text-[8px] tracking-[0.15em] uppercase font-mono transition-colors duration-500",
          isFocus ? "text-zinc-500" : "text-zinc-800"
        )}
      >
        {SKILL_LABELS[id]}
      </span>
      <div className="w-full h-[2px] bg-zinc-900 rounded-full overflow-hidden">
        <div
          className={cn(
            "h-full rounded-full transition-all duration-700",
            isFocus ? "bg-zinc-500" : "bg-zinc-700"
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      {delta !== undefined && Math.abs(delta) > 0.001 ? (
        <span
          className={cn(
            "text-[8px] font-mono transition-opacity duration-300",
            delta > 0 ? "text-emerald-700" : "text-red-900"
          )}
        >
          {delta > 0 ? "+" : ""}
          {(delta * 100).toFixed(0)}
        </span>
      ) : (
        <span className="text-[8px] text-zinc-900 font-mono tabular-nums">
          {pct}
        </span>
      )}
    </div>
  );
}

function ScorePill({ label, value, accent }: { label: string; value: number; accent?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span
        className={cn(
          "text-2xl font-light tabular-nums",
          accent ? "text-white" : "text-zinc-500"
        )}
      >
        {value}
      </span>
      <span className="text-[9px] tracking-[0.25em] uppercase text-zinc-700">{label}</span>
    </div>
  );
}
