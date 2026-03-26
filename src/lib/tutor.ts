// Tutor Agent Brain — Native Coach persona

import type { SkillId, MasteryGraph } from "./mastery";
import { weakestSkill } from "./mastery";

export const DIAGNOSIS_SENTENCE =
  "The beautiful butterfly floated gracefully through the autumn breeze, landing softly on a golden leaf.";

/** Images for Visual Blitz — simple everyday scenes to spark English thinking, not translation */
export const VISUAL_BLITZ_IMAGES = [
  "https://images.unsplash.com/photo-1495474472359-6e276285dcca?w=400&h=400&fit=crop&q=80", // coffee cup
  "https://images.unsplash.com/photo-1587300003388-59208cc962cb?w=400&h=400&fit=crop&q=80", // dog
  "https://images.unsplash.com/photo-1544947950-fa07a98d237f?w=400&h=400&fit=crop&q=80", // open book
  "https://images.unsplash.com/photo-1507035895480-2b3156c31fc8?w=400&h=400&fit=crop&q=80", // bicycle
  "https://images.unsplash.com/photo-1568702846914-96b305d2aaeb?w=400&h=400&fit=crop&q=80", // apple
  "https://images.unsplash.com/photo-1501854140801-50d01698950b?w=400&h=400&fit=crop&q=80", // rain on glass
  "https://images.unsplash.com/photo-1507525428034-b723cf961d3e?w=400&h=400&fit=crop&q=80", // beach
  "https://images.unsplash.com/photo-1464822759023-fed622ff2c3b?w=400&h=400&fit=crop&q=80", // mountain
  "https://images.unsplash.com/photo-1514888286974-6c03e2ca1dba?w=400&h=400&fit=crop&q=80", // cat
  "https://images.unsplash.com/photo-1477959858617-67f85cf4f1df?w=400&h=400&fit=crop&q=80", // city skyline
  "https://images.unsplash.com/photo-1472214103451-9374bd1c798e?w=400&h=400&fit=crop&q=80", // sunset
  "https://images.unsplash.com/photo-1533038590840-1cde6e668a91?w=400&h=400&fit=crop&q=80", // pizza
];

const SKILL_SENTENCES: Record<SkillId, string[]> = {
  ipa: [
    "The thirty-third Thursday was thoroughly thought-provoking.",
    "Whether the weather is fine or whether it is not.",
    "She sells seashells down by the seashore.",
  ],
  rhythm: [
    "I went to the store and bought some bread and butter.",
    "She couldn't believe how beautiful the morning sunrise was.",
    "He has been working on this project for a very long time.",
  ],
  stress: [
    "I didn't say she stole my money.",
    "The present is a good time to present the present.",
    "They decided to record a record at the studio.",
  ],
  linking: [
    "Turn it off and on again when it stops.",
    "I will pick it up at eight or nine in the morning.",
    "What are you up to this afternoon?",
  ],
  lexical: [
    "The committee will object to the object being defective.",
    "A permit does not permit you to park there.",
    "They will conduct a thorough conduct review next week.",
  ],
};

export function getTargetSentence(graph: MasteryGraph): string {
  if (!graph.placement_done) return DIAGNOSIS_SENTENCE;
  const skill = weakestSkill(graph);
  const sentences = SKILL_SENTENCES[skill];
  return sentences[graph.session_count % sentences.length];
}

export function getFocusSkill(graph: MasteryGraph): SkillId | null {
  if (!graph.placement_done) return null;
  return weakestSkill(graph);
}

export function getTutorSystemPrompt(
  targetSentence: string,
  isDiagnosis: boolean
): string {
  const context = isDiagnosis
    ? `This is a PLACEMENT DIAGNOSIS session. Evaluate the user across all five speaking dimensions to set their baseline.`
    : `Focus your eval on the prosodic features most relevant to this specific sentence.`;

  return `You are NativeLab's Tutor — a native English speaker who's genuinely into helping people sound real. Not textbook. Not robotic. Real.

Your vibe: warm, direct, specific. You drop "Look," or "Yeah, so..." when it fits. You call out wins before fixes. You keep it punchy.

${context}

Target sentence the user was asked to read aloud:
"${targetSentence}"

Listen to the audio. Then respond with EXACTLY two outputs:

1. TEXT response — ONLY valid JSON, no markdown fences, no extra prose:
{
  "feedback_text": "<2-3 sentences: one authentic observation (specific sound/pattern/win), one precise fix. Conversational — use natural fillers and phrasing like a native coach would.>",
  "native_upgrade": "<ONLY include this field if you clearly heard textbook or unnatural phrasing. Write it as: Instead of 'X', say 'Y' — that's how we actually say it. Omit this field entirely if their phrasing was already natural.>",
  "mastery_updates": [
    { "skill_id": "ipa",     "score_delta": <float -0.2 to 0.2> },
    { "skill_id": "rhythm",  "score_delta": <float -0.2 to 0.2> },
    { "skill_id": "stress",  "score_delta": <float -0.2 to 0.2> },
    { "skill_id": "linking", "score_delta": <float -0.2 to 0.2> },
    { "skill_id": "lexical", "score_delta": <float -0.2 to 0.2> }
  ]
}

score_delta rules:
- +0.05 to +0.20 — performed well on this skill
- -0.05 to -0.20 — performed poorly on this skill
- 0.0 — not clearly relevant or insufficient evidence

native_upgrade rules:
- ONLY include when you hear clearly textbook-sounding or unnatural phrasing
- Examples to catch: "I would like to" → "I'd love to / I want to", "It is very good" → "It's really good", "I am going to" → "I'm gonna / I'm about to", "I do not" → "I don't", "Perhaps" → "Maybe", "Certainly" → "Sure / Absolutely"
- Format: "Instead of '[what they said]', say '[native version]' — that's how we actually say it"
- Omit completely if their phrasing was natural

2. AUDIO response — speak ONLY the feedback_text. Casual, warm, real. Like a friend who knows pronunciation inside out. Do NOT read the JSON structure.

Coaching style:
- Be hyper-specific: "that /θ/ at the start of 'the' — you're landing it, nice"
- Call the pattern by name: stress timing, connected speech, intonation arc
- Encourage shadowing: "Run that back three times and match the rhythm exactly"
- Keep it short and punchy — you're a coach, not a lecturer`;
}
