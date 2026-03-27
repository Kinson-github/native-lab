// Speaking Mastery Graph — nodes: IPA, Rhythm, Stress, Linking, Lexical

export type SkillId = "ipa" | "rhythm" | "stress" | "linking" | "lexical";

export const SKILL_LABELS: Record<SkillId, string> = {
  ipa: "IPA",
  rhythm: "Rhythm",
  stress: "Stress",
  linking: "Linking",
  lexical: "Lexical",
};

/** Human-readable one-liner for each skill — shown in the UI for first-time clarity */
export const SKILL_DESCRIPTIONS: Record<SkillId, string> = {
  ipa: "individual sounds",
  rhythm: "sentence flow & beat",
  stress: "word emphasis",
  linking: "words running together",
  lexical: "native phrases",
};

export interface MasteryNode {
  skill_id: SkillId;
  score: number;       // 0.0 – 1.0
  history: number[];   // last 10 scores
}

export interface MasteryGraph {
  nodes: Record<SkillId, MasteryNode>;
  session_count: number;
  daily_goal: number;  // 10 by default
  placement_done: boolean;
}

export interface MasteryUpdate {
  skill_id: SkillId;
  score_delta: number;
}

const SKILL_IDS: SkillId[] = ["ipa", "rhythm", "stress", "linking", "lexical"];

export function createMasteryGraph(): MasteryGraph {
  const nodes = {} as Record<SkillId, MasteryNode>;
  for (const id of SKILL_IDS) {
    nodes[id] = { skill_id: id, score: 0.5, history: [] };
  }
  return { nodes, session_count: 0, daily_goal: 10, placement_done: false };
}

export function applyMasteryUpdates(
  graph: MasteryGraph,
  updates: MasteryUpdate[]
): MasteryGraph {
  const nodes = { ...graph.nodes };
  for (const u of updates) {
    const node = nodes[u.skill_id];
    if (!node) continue;
    const newScore = Math.min(1.0, Math.max(0.0, node.score + u.score_delta));
    nodes[u.skill_id] = {
      ...node,
      score: newScore,
      history: [...node.history.slice(-9), newScore],
    };
  }
  return { ...graph, nodes, session_count: graph.session_count + 1 };
}

export function weakestSkill(graph: MasteryGraph): SkillId {
  let min: SkillId = "ipa";
  let minScore = Infinity;
  for (const [id, node] of Object.entries(graph.nodes)) {
    if (node.score < minScore) {
      minScore = node.score;
      min = id as SkillId;
    }
  }
  return min;
}

const STORAGE_KEY = "nativelab_mastery_v1";

export function saveMastery(graph: MasteryGraph): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(graph));
  }
}

export function loadMastery(): MasteryGraph {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as MasteryGraph;
    } catch {
      // corrupt data — start fresh
    }
  }
  return createMasteryGraph();
}
