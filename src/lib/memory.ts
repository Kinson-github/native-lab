// ChromaDB local vector memory — cross-session persistence for NativeLab
// Falls back gracefully if ChromaDB is not running.

import { ChromaClient } from "chromadb";
import type { MasteryGraph } from "@/lib/mastery";
import type { UserProfile } from "@/lib/profile";

const CHROMA_URL = "http://localhost:8000";
const COLLECTION_NAME = "nativelab_sessions";

// Dummy embedding function — we only do key-value lookups by ID, no semantic search.
const dummyEmbeddingFn = {
  name: "nativelab_dummy",
  generate: async (texts: string[]): Promise<number[][]> =>
    texts.map(() => new Array(16).fill(0.0)),
};

interface SessionDocument {
  profile: UserProfile;
  mastery: MasteryGraph;
}

async function getCollection() {
  const client = new ChromaClient({ path: CHROMA_URL });
  return client.getOrCreateCollection({
    name: COLLECTION_NAME,
    embeddingFunction: dummyEmbeddingFn,
  });
}

export async function saveUserSession(
  userId: string,
  profile: UserProfile,
  mastery: MasteryGraph
): Promise<void> {
  try {
    const collection = await getCollection();
    const doc: SessionDocument = { profile, mastery };
    await collection.upsert({
      ids: [userId],
      documents: [JSON.stringify(doc)],
      metadatas: [{ userId, timestamp: Date.now() }],
    });
  } catch (err) {
    console.warn("[memory] ChromaDB unavailable — session not saved:", err);
  }
}

export async function loadUserSession(
  userId: string
): Promise<{ profile: UserProfile; mastery: MasteryGraph } | null> {
  try {
    const collection = await getCollection();
    const result = await collection.get({ ids: [userId] });
    const doc = result.documents?.[0];
    if (!doc) return null;
    const parsed = JSON.parse(doc) as SessionDocument;
    return { profile: parsed.profile, mastery: parsed.mastery };
  } catch (err) {
    console.warn("[memory] ChromaDB unavailable — session not loaded:", err);
    return null;
  }
}

export async function deleteUserSession(userId: string): Promise<void> {
  try {
    const collection = await getCollection();
    await collection.delete({ ids: [userId] });
  } catch (err) {
    console.warn("[memory] ChromaDB unavailable — session not deleted:", err);
  }
}
