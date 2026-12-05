// Use cases for reminders. Screens call these; each one keeps storage,
// notifications and the time-learning model in step with each other.

import {
  buildReminder,
  hasTakenOn,
  needsReschedule,
  reminderId,
  SCHEDULE_VERSION,
  withTaken,
  withTime,
  withoutTaken,
} from "../domain/reminder";
import { localDateKey, minutesToHourMinute, parseTime12h } from "../lib/time";
import { applyTaken, resetLearning } from "../RL/bandit";
import {
  cancelReminderNotifications,
  rescheduleReminderNotifications,
  scheduleReminderNotifications,
} from "./NotificationService";
import {
  loadReminders,
  removeReminder,
  updateReminder,
  upsertReminder,
} from "../storage/reminders";

// Validates the form input, schedules notifications and saves.
// Throws an Error with a `validation` array when the input is incomplete.
export async function createReminder(input, { now = new Date() } = {}) {
  const reminder = buildReminder(input, { now });
  const notificationIds = await scheduleReminderNotifications(reminder);
  const saved = { ...reminder, notificationIds, scheduleVersion: SCHEDULE_VERSION };
  try {
    await upsertReminder(saved);
  } catch (e) {
    // Don't leave notifications behind for a reminder that was never saved.
    await cancelReminderNotifications(saved);
    throw e;
  }
  return saved;
}

export async function deleteReminder(id) {
  const list = await loadReminders();
  const reminder = list.find((r) => reminderId(r) === id);
  if (reminder) await cancelReminderNotifications(reminder);
  await resetLearning(id);
  return removeReminder(id);
}

// Records a dose. Idempotent: taking it again on the same day changes
// nothing. Only a dose taken today teaches the time-learning model, since
// the time of a late confirmation says nothing about when it was taken.
export async function markTaken(id, dateKey = localDateKey(), now = new Date()) {
  return updateReminder(id, async (r) => {
    if (hasTakenOn(r, dateKey)) return r;
    if (dateKey !== localDateKey(now)) return withTaken(r, dateKey, { ts: now.getTime() });
    const { reward, suggested, offset } = await applyTaken(r, now);
    return withTaken(r, dateKey, { ts: now.getTime(), scheduled: suggested, offset, reward });
  });
}

export async function unmarkTaken(id, dateKey = localDateKey()) {
  return updateReminder(id, (r) => (hasTakenOn(r, dateKey) ? withoutTaken(r, dateKey) : r));
}

// The dashboard checkbox.
export async function toggleTakenToday(id, now = new Date()) {
  const dateKey = localDateKey(now);
  const reminder = (await loadReminders()).find((r) => reminderId(r) === id);
  if (!reminder) return { reminders: await loadReminders(), reminder: null, changed: false };
  return hasTakenOn(reminder, dateKey) ? unmarkTaken(id, dateKey) : markTaken(id, dateKey, now);
}

// Moves the reminder to a new time (e.g. "08:40 PM") and moves its
// notifications with it, then starts learning afresh from the new time.
export async function changeReminderTime(id, time12h) {
  const mins = parseTime12h(time12h);
  if (mins == null) throw new Error(`Invalid time: ${time12h}`);
  const { hour, minute } = minutesToHourMinute(mins);

  const result = await updateReminder(id, async (r) => {
    const moved = withTime(r, hour, minute);
    const notificationIds = await rescheduleReminderNotifications(moved);
    return { ...moved, notificationIds, scheduleVersion: SCHEDULE_VERSION };
  });
  if (result.changed) await resetLearning(id);
  return result;
}

// The user turned a suggestion down: forget what was learned so the same
// suggestion isn't offered again tomorrow. Dose history is kept.
export async function declineSuggestedTime(id) {
  await resetLearning(id);
}

// Run once at startup. Reminders saved by older versions of the app used
// 15 weeks of one-off notifications; replace those with weekly ones.
export async function syncNotificationSchedules() {
  const list = await loadReminders();
  let changed = 0;
  for (const r of list) {
    if (!needsReschedule(r)) continue;
    if (!Number.isInteger(r.hour) || !Number.isInteger(r.minute)) continue; // no usable time
    await updateReminder(reminderId(r), async (current) => {
      const notificationIds = await rescheduleReminderNotifications(current);
      return { ...current, notificationIds, scheduleVersion: SCHEDULE_VERSION };
    });
    changed += 1;
  }
  return changed;
}
