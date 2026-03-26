/**
 * NativeLab Analysis Engine (Placeholder)
 * Simulates prosody scoring against a reference pattern.
 * Will be replaced with IPA-aware model inference.
 */

export interface ProsodyScore {
  overall: number;       // 0–100
  pitch: number;         // 0–100
  energy: number;        // 0–100
  rhythm: number;        // 0–100
  label: ScoreLabel;
}

export type ScoreLabel = "native" | "near-native" | "developing" | "foundational";

export interface AnalysisInput {
  pitchHz: number | null;
  rms: number;
  durationMs: number;
}

// Placeholder reference target (simulates native speaker baseline)
const REFERENCE = {
  pitchMean: 180,   // Hz — mid-range speaking pitch
  pitchSd: 40,
  rmsMean: 0.08,
  rmsSd: 0.03,
  durationMs: 2000,
};

function gaussianScore(value: number, mean: number, sd: number): number {
  const z = Math.abs(value - mean) / sd;
  // Score drops as z-score rises; 0 z-score → 100, 2 z-score → ~0
  return Math.max(0, Math.round(100 * Math.exp(-0.5 * z * z)));
}

export function analyze(input: AnalysisInput): ProsodyScore {
  const pitchScore = input.pitchHz !== null
    ? gaussianScore(input.pitchHz, REFERENCE.pitchMean, REFERENCE.pitchSd)
    : 40; // penalty for no detected pitch (silence / unvoiced)

  const energyScore = gaussianScore(input.rms, REFERENCE.rmsMean, REFERENCE.rmsSd);

  // Rhythm: crude proxy — penalise extremely short or long utterances
  const durationRatio = input.durationMs / REFERENCE.durationMs;
  const rhythmScore = Math.max(0, Math.round(100 - 40 * Math.abs(Math.log(durationRatio))));

  const overall = Math.round(0.4 * pitchScore + 0.35 * energyScore + 0.25 * rhythmScore);

  return {
    overall,
    pitch: pitchScore,
    energy: energyScore,
    rhythm: rhythmScore,
    label: scoreLabel(overall),
  };
}

function scoreLabel(score: number): ScoreLabel {
  if (score >= 85) return "native";
  if (score >= 65) return "near-native";
  if (score >= 40) return "developing";
  return "foundational";
}
