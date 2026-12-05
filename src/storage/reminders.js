// The only module that reads or writes reminders in AsyncStorage.
// Screens and services go through these functions instead of touching the
// "reminders" key directly, so the stored shape lives in one place.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { normalizeReminder, reminderId } from "../domain/reminder";

const REMINDERS_KEY = "reminders";

// Serialises writes so two quick taps (or a tap racing a notification
// response) can't both read the old list and overwrite each other.
// Don't call a serialized function from inside another one's callback:
// it would wait on itself.
let queue = Promise.resolve();
function serialized(fn) {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export async function loadReminders() {
  const json = await AsyncStorage.getItem(REMINDERS_KEY);
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.map(normalizeReminder).filter(Boolean) : [];
  } catch {
    return [];
  }
}

const listeners = new Set();

// Calls `fn(reminders)` after every save. Returns an unsubscribe function.
export function subscribeToReminders(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export async function saveReminders(reminders) {
  await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
  for (const fn of listeners) {
    try {
      fn(reminders);
    } catch (e) {
      console.warn("Reminder listener failed:", e);
    }
  }
}

export async function getReminder(id) {
  const list = await loadReminders();
  return list.find((r) => reminderId(r) === id) ?? null;
}

export function upsertReminder(reminder) {
  return serialized(async () => {
    const list = await loadReminders();
    const idx = list.findIndex((r) => reminderId(r) === reminderId(reminder));
    if (idx === -1) list.push(reminder);
    else list[idx] = reminder;
    await saveReminders(list);
    return list;
  });
}

// Applies `fn` to one reminder and saves the result. `fn` may be async and
// may return the same object to mean "no change".
// Resolves to { reminders, reminder, changed }; reminder is null when the id
// doesn't exist.
export function updateReminder(id, fn) {
  return serialized(async () => {
    const list = await loadReminders();
    const idx = list.findIndex((r) => reminderId(r) === id);
    if (idx === -1) return { reminders: list, reminder: null, changed: false };
    const before = list[idx];
    const after = await fn(before);
    if (!after || after === before) return { reminders: list, reminder: before, changed: false };
    list[idx] = after;
    await saveReminders(list);
    return { reminders: list, reminder: after, changed: true };
  });
}

export function removeReminder(id) {
  return serialized(async () => {
    const list = await loadReminders();
    const next = list.filter((r) => reminderId(r) !== id);
    await saveReminders(next);
    return next;
  });
}
