// User Identity Profile — built through onboarding chat

export interface UserProfile {
  work: string;           // e.g. "RL researcher", "product manager"
  goals: string;          // e.g. "more natural in presentations"
  interests: string[];    // e.g. ["machine learning", "hiking"]
  onboarding_done: boolean;
  onboarding_turn: number; // 0=not started, 1=work answered, 2=goals answered, 3=done
  next_sentence: string;  // AI-generated sentence for next coaching session
}

const PROFILE_KEY = "nativelab_profile_v1";

export function createProfile(): UserProfile {
  return {
    work: "",
    goals: "",
    interests: [],
    onboarding_done: false,
    onboarding_turn: 0,
    next_sentence: "",
  };
}

export function saveProfile(profile: UserProfile): void {
  if (typeof window !== "undefined") {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  }
}

export function loadProfile(): UserProfile {
  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      if (raw) return JSON.parse(raw) as UserProfile;
    } catch {
      // corrupt data — start fresh
    }
  }
  return createProfile();
}
