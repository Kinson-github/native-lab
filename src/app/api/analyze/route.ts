import { NextRequest, NextResponse } from "next/server";
import OpenAI from "openai";
import { getTutorSystemPrompt, DIAGNOSIS_SENTENCE } from "@/lib/tutor";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";

const execAsync = promisify(exec);
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

export async function POST(req: NextRequest) {
  let tempInputPath = "";
  let tempOutputPath = "";

  try {
    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;
    const targetSentence =
      (formData.get("target_sentence") as string | null) ?? DIAGNOSIS_SENTENCE;
    const isDiagnosis = formData.get("is_diagnosis") === "true";

    if (!audioFile) {
      return NextResponse.json({ error: "No audio provided" }, { status: 400 });
    }

    const arrayBuffer = await audioFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Create temporary files for conversion
    const tempDir = os.tmpdir();
    const requestId = Math.random().toString(36).substring(7);
    tempInputPath = path.join(tempDir, `input_${requestId}`);
    tempOutputPath = path.join(tempDir, `output_${requestId}.wav`);

    await fs.writeFile(tempInputPath, buffer);

    // Convert to 16kHz mono WAV using ffmpeg
    // -ar 16000: set sample rate to 16kHz
    // -ac 1: set channels to 1 (mono)
    // -y: overwrite output file
    try {
      await execAsync(`ffmpeg -i ${tempInputPath} -ar 16000 -ac 1 -y ${tempOutputPath}`);
    } catch (ffmpegErr) {
      console.error("[ffmpeg error]", ffmpegErr);
      throw new Error("Audio conversion failed. Make sure ffmpeg is installed.");
    }

    const convertedBuffer = await fs.readFile(tempOutputPath);
    const base64Audio = convertedBuffer.toString("base64");

    const systemPrompt = getTutorSystemPrompt(targetSentence, isDiagnosis);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const response = await (openai.chat.completions.create as any)({
      model: "gpt-4o-audio-preview",
      modalities: ["text", "audio"],
      audio: { voice: "alloy", format: "pcm16" },
      messages: [
        { role: "system", content: systemPrompt },
        {
          role: "user",
          content: [
            {
              type: "input_audio",
              input_audio: { data: base64Audio, format: "wav" },
            },
          ],
        },
      ],
    });

    const message = response.choices[0].message as {
      content?: string | null;
      audio?: { transcript?: string; data?: string };
    };

    const audioPcm16 = message.audio?.data ?? null;

    // Parse structured JSON from text modality; fall back to transcript
    let feedbackText = "";
    let masteryUpdates: Array<{ skill_id: string; score_delta: number }> = [];

    const rawText = message.content ?? message.audio?.transcript ?? "";

    let nativeUpgrade: string | null = null;

    try {
      const jsonMatch = rawText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        feedbackText = parsed.feedback_text ?? "";
        nativeUpgrade = parsed.native_upgrade ?? null;
        masteryUpdates = (parsed.mastery_updates ?? []).filter(
          (u: { skill_id: string; score_delta: number }) =>
            typeof u.score_delta === "number" && Math.abs(u.score_delta) > 0.001
        );
      } else {
        feedbackText = rawText;
      }
    } catch {
      feedbackText = rawText;
    }

    const audioUrl = audioPcm16
      ? `data:audio/pcm16;base64,${audioPcm16}`
      : null;

    return NextResponse.json({
      audio_url: audioUrl,
      audioPcm16,                   // backwards compat with useRecorder
      feedback_text: feedbackText,
      critique: feedbackText,       // backwards compat
      mastery_updates: masteryUpdates,
      native_upgrade: nativeUpgrade,
    });
  } catch (err) {
    console.error("[analyze]", err);
    const message = err instanceof Error ? err.message : "Analysis failed";
    return NextResponse.json({ error: message }, { status: 500 });
  } finally {
    // Clean up temporary files
    if (tempInputPath) await fs.unlink(tempInputPath).catch(() => {});
    if (tempOutputPath) await fs.unlink(tempOutputPath).catch(() => {});
  }
}
