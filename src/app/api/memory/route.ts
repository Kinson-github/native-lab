import { NextRequest, NextResponse } from "next/server";
import { loadUserSession, saveUserSession, deleteUserSession } from "@/lib/memory";
import type { MasteryGraph } from "@/lib/mastery";
import type { UserProfile } from "@/lib/profile";

export async function GET(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ error: "Missing userId" }, { status: 400 });
    }
    const session = await loadUserSession(userId);
    return NextResponse.json({ session });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

interface SaveBody {
  userId: string;
  profile: UserProfile;
  mastery: MasteryGraph;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as SaveBody;
    const { userId, profile, mastery } = body;
    if (!userId || !profile || !mastery) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    await saveUserSession(userId, profile, mastery);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = req.nextUrl.searchParams.get("userId");
    if (!userId) {
      return NextResponse.json({ error: "Missing userId" }, { status: 400 });
    }
    await deleteUserSession(userId);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
