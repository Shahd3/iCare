// The user's profile: their first name and whether they've been through the
// welcome screens. Kept apart from reminders so neither can corrupt the other.

import AsyncStorage from "@react-native-async-storage/async-storage";

const PROFILE_KEY = "profile";
const EMPTY = { name: "", onboarded: false };

export async function loadProfile() {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return {
      name: typeof p?.name === "string" ? p.name : "",
      onboarded: p?.onboarded === true,
    };
  } catch {
    return { ...EMPTY };
  }
}

export async function saveProfile(changes) {
  const next = { ...(await loadProfile()), ...changes };
  next.name = String(next.name ?? "").trim().slice(0, 40);
  await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  return next;
}
