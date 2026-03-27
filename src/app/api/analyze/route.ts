import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import {
  getOnboardingInitPrompt,
  getOnboardingContinuePrompt,
  getCoachingSystemPrompt,
} from "@/lib/tutor";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import type { UserProfile } from "@/lib/profile";
import type { MasteryGraph } from "@/lib/mastery";

const execAsync = promisify(exec);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

type Mode = "onboarding_init" | "onboarding" | "coaching";

/** Convert PCM16 audio output from OpenAI → MP3 data URI */
async function pcm16ToMp3DataUri(
  audioPcm16: string,
  requestId: string
): Promise<{ audioUrl: string | null; mimeType: string }> {
  const tempDir = os.tmpdir();
  const tempPcmPath = path.join(tempDir, `ai_input_${requestId}.raw`);
  const tempMp3Path = path.join(tempDir, `ai_output_${requestId}.mp3`);

  try {
    const pcmBuffer = Buffer.from(audioPcm16, "base64");
    await fs.writeFile(tempPcmPath, pcmBuffer);
    await execAsync(
      `ffmpeg -f s16le -ar 24000 -ac 1 -i ${tempPcmPath} -y ${tempMp3Path}`
    );
    const mp3Buffer = await fs.readFile(tempMp3Path);
    const audioUrl = `data:audio/mpeg;base64,${mp3Buffer.toString("base64")}`;
    return { audioUrl, mimeType: "audio/mpeg" };
  } catch (e) {
    console.error("[ai audio conversion error]", e);
    // Fallback: return raw pcm as wav
    return {
      audioUrl: `data:audio/wav;base64,${audioPcm16}`,
      mimeType: "audio/wav",
    };
  } finally {
    await fs.unlink(tempPcmPath).catch(() => {});
    await fs.unlink(tempMp3Path).catch(() => {});
  }
}

/** Call gpt-4o-audio-preview. Returns { textContent, audioPcm16 } */
async function callAudioModel(
  systemPrompt: string,
  userContent: Array<{ type: string; [key: string]: unknown }>
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const response = await (openai.chat.completions.create as any)({
    model: "gpt-4o-audio-preview",
    modalities: ["text", "audio"],
    audio: { voice: "alloy", format: "pcm16" },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userContent },
    ],
  });

  const message = response.choices[0].message as {
    content?: string | null;
    audio?: { transcript?: string; data?: string };
  };

  return {
    textContent: message.content ?? message.audio?.transcript ?? "",
    audioPcm16: message.audio?.data ?? null,
  };
}

export async function POST(req: NextRequest) {
  let tempInputPath = "";
  let tempOutputPath = "";

  try {
    const formData = await req.formData();
    const mode = ((formData.get("mode") as string | null) ?? "coaching") as Mode;
    const audioFile = formData.get("audio") as File | null;

    // Guard: audio required for all modes except onboarding_init
    if (mode !== "onboarding_init" && !audioFile) {
      return NextResponse.json({ error: "No audio provided" }, { status: 400 });
    }

    const requestId = Math.random().toString(36).substring(7);
    let base64Audio = "";

    // Convert uploaded audio to 16kHz WAV if present
    if (audioFile) {
      const arrayBuffer = await audioFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const tempDir = os.tmpdir();
      tempInputPath = path.join(tempDir, `input_${requestId}`);
      tempOutputPath = path.join(tempDir, `output_${requestId}.wav`);

      await fs.writeFile(tempInputPath, buffer);

      try {
        await execAsync(
          `ffmpeg -i ${tempInputPath} -ar 16000 -ac 1 -y ${tempOutputPath}`
        );
      } catch (ffmpegErr) {
        console.error("[ffmpeg error]", ffmpegErr);
        throw new Error("Audio conversion failed. Make sure ffmpeg is installed.");
      }

      const convertedBuffer = await fs.readFile(tempOutputPath);
      base64Audio = convertedBuffer.toString("base64");
    }

    // ── MODE: onboarding_init ──────────────────────────────────────────────
    if (mode === "onboarding_init") {
      const systemPrompt = getOnboardingInitPrompt();
      const { textContent, audioPcm16 } = await callAudioModel(systemPrompt, [
        { type: "text", text: "Begin the onboarding intake." },
      ]);

      let questionText = "What do you do for work?";
      try {
        const jsonMatch = textContent.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          questionText = parsed.question_text ?? questionText;
        }
      } catch { /* use default */ }

      let audioUrl: string | null = null;
      if (audioPcm16) {
        const result = await pcm16ToMp3DataUri(audioPcm16, requestId);
        audioUrl = result.audioUrl;
      }

      return NextResponse.json({ audio_url: audioUrl, question_text: questionText, question_index: 0 });
    }

    // ── MODE: onboarding ──────────────────────────────────────────────────
    if (mode === "onboarding") {
      const turn = parseInt(formData.get("onboarding_turn") as string ?? "1", 10);
      let profile: UserProfile = {
        work: "", goals: "", interests: [], onboarding_done: false,
        onboarding_turn: turn, next_sentence: "",
      };
      try {
        const profileRaw = formData.get("profile") as string | null;
        if (profileRaw) profile = JSON.parse(profileRaw);
      } catch { /* use default */ }

      const systemPrompt = getOnboardingContinuePrompt(turn, profile);
      const { textContent, audioPcm16 } = await callAudioModel(systemPrompt, [
        {
          type: "input_audio",
          input_audio: { data: base64Audio, format: "wav" },
        },
      ]);

      // Parse onboarding response
      let profileUpdate: Partial<UserProfile> = {};
      let questionText = "";
      let onboardingDone = false;
      let nextSentence: string | null = null;
      let onboardingTurn = turn;

      try {
        const jsonMatch = textContent.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          profileUpdate = parsed.profile_update ?? {};
          questionText = parsed.question_text ?? "";
          onboardingDone = parsed.onboarding_done ?? false;
          nextSentence = parsed.next_sentence ?? null;
          onboardingTurn = parsed.onboarding_turn ?? turn;
        }
      } catch {
        questionText = textContent;
      }

      let audioUrl: string | null = null;
      if (audioPcm16) {
        const result = await pcm16ToMp3DataUri(audioPcm16, requestId);
        audioUrl = result.audioUrl;
      }

      return NextResponse.json({
        audio_url: audioUrl,
        profile_update: profileUpdate,
        question_text: questionText,
        onboarding_done: onboardingDone,
        onboarding_turn: onboardingTurn,
        next_sentence: nextSentence,
      });
    }

    // ── MODE: coaching (default) ───────────────────────────────────────────
    const targetSentence = (formData.get("target_sentence") as string | null) ??
      "We are currently facing a significant delay in our production timeline.";

    let profile: UserProfile = {
      work: "", goals: "", interests: [], onboarding_done: true,
      onboarding_turn: 3, next_sentence: "",
    };
    let mastery: MasteryGraph | null = null;
    try {
      const profileRaw = formData.get("profile") as string | null;
      if (profileRaw) profile = JSON.parse(profileRaw);
    } catch { /* use default */ }
    try {
      const masteryRaw = formData.get("mastery") as string | null;
      if (masteryRaw) mastery = JSON.parse(masteryRaw);
    } catch { /* use default */ }

    const systemPrompt = mastery
      ? getCoachingSystemPrompt(profile, mastery, targetSentence)
      : getCoachingSystemPrompt(profile, {
          nodes: {
            ipa: { skill_id: "ipa", score: 0.5, history: [] },
            rhythm: { skill_id: "rhythm", score: 0.5, history: [] },
            stress: { skill_id: "stress", score: 0.5, history: [] },
            linking: { skill_id: "linking", score: 0.5, history: [] },
            lexical: { skill_id: "lexical", score: 0.5, history: [] },
          },
          session_count: 0,
          daily_goal: 10,
          placement_done: true,
        }, targetSentence);

    const { textContent, audioPcm16 } = await callAudioModel(systemPrompt, [
      {
        type: "input_audio",
        input_audio: { data: base64Audio, format: "wav" },
      },
    ]);

    // Parse coaching response
    let feedbackText = "";
    let masteryUpdates: Array<{ skill_id: string; score_delta: number }> = [];
    let nativeUpgrade: string | null = null;
    let nextSentence: string | null = null;

    try {
      const jsonMatch = textContent.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        feedbackText = parsed.feedback_text ?? "";
        nativeUpgrade = parsed.native_upgrade ?? null;
        nextSentence = parsed.next_sentence ?? null;
        masteryUpdates = (parsed.mastery_updates ?? []).filter(
          (u: { skill_id: string; score_delta: number }) =>
            typeof u.score_delta === "number" && Math.abs(u.score_delta) > 0.001
        );
      } else {
        feedbackText = textContent;
      }
    } catch {
      feedbackText = textContent;
    }

    let audioUrl: string | null = null;
    if (audioPcm16) {
      const result = await pcm16ToMp3DataUri(audioPcm16, requestId);
      audioUrl = result.audioUrl;
    }

    return NextResponse.json({
      audio_url: audioUrl,
      feedback_text: feedbackText,
      critique: feedbackText,
      mastery_updates: masteryUpdates,
      native_upgrade: nativeUpgrade,
      next_sentence: nextSentence,
    });
  } catch (err) {
    console.error("[analyze]", err);
    const message = err instanceof Error ? err.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    if (tempInputPath) await fs.unlink(tempInputPath).catch(() => {});
    if (tempOutputPath) await fs.unlink(tempOutputPath).catch(() => {});
  }
}
