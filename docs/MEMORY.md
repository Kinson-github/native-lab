# NativeLab Memory System

## Architecture

```
┌─────────────────────┐     POST/GET/DELETE      ┌──────────────────────┐
│  React (useRecorder) │ ──────────────────────▶ │  /api/memory route   │
│                     │                           │  (Next.js API route) │
└─────────────────────┘                           └──────────┬───────────┘
                                                             │
                                                             ▼
                                                  ┌──────────────────────┐
                                                  │   src/lib/memory.ts  │
                                                  │  (ChromaDB client)   │
                                                  └──────────┬───────────┘
                                                             │
                                                             ▼
                                                  ┌──────────────────────┐
                                                  │  ChromaDB (local)    │
                                                  │  http://localhost:8000│
                                                  │  collection:         │
                                                  │  nativelab_sessions  │
                                                  └──────────────────────┘
```

Each user session is stored as a JSON document (profile + mastery) with `userId` as the document ID. No semantic search is performed — lookups are always by exact ID.

## Starting ChromaDB

```bash
pip install chromadb
chroma run --port 8000
```

Leave this running in a terminal while using NativeLab. Data is persisted to `./chroma_db/` by default.

## Fallback Behavior

If ChromaDB is not running:
- On load: the hook silently falls back to `localStorage` (existing behavior)
- On save: the `fetch` call to `/api/memory` fails silently; `localStorage` still receives the update via `saveMastery`/`saveProfile`

The app is **fully functional** without ChromaDB — it just won't persist data across different browsers or devices.

## Data Schema

```json
{
  "profile": {
    "work": "...",
    "goals": "...",
    "interests": ["..."],
    "onboarding_done": true,
    "onboarding_turn": 3,
    "next_sentence": "..."
  },
  "mastery": {
    "nodes": { "ipa": {...}, "rhythm": {...}, ... },
    "session_count": 12,
    "daily_goal": 10,
    "placement_done": true
  }
}
```
