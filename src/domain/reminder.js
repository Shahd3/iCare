// The reminder model and the rules that change it. Pure functions only:
// no storage, no notifications, no React. Every function returns a new
// object and never mutates its input, which keeps them easy to test.
//
// Shape of a reminder:
// {
//   id: string,
//   medName: string,
//   type: "pill" | "capsule" | "solution" | "needle" | ...,
//   dosage: string,
//   days: ["Mon", "Wed", ...],
//   hour: 0-23, minute: 0-59,     // the source of truth for the time
//   time: "08:30 PM",             // display copy, always derived from hour/minute
//   withFood: boolean,            // remind the user to eat first
//   history: [{ date: "YYYY-MM-DD", ts, scheduled, offset, reward }],
//   notificationIds: [string],
//   scheduleVersion: number,      // which notification scheme the ids belong to
// }

import { DAY_SHORT, hourMinuteTo12h, localDateKey, parseTime12h, weekdayShort } from "../lib/time";

// Bump when the way notifications are scheduled changes, so old reminders
// get rescheduled once on the next app start.
export const SCHEDULE_VERSION = 2;

export function reminderId(r) {
  return r?.id ?? r?.medName;
}

export function validateReminderInput({ medName, type, dosage, days, hour, minute }) {
  const errors = [];
  if (!medName || !medName.trim()) errors.push("Medication name is required.");
  if (!type) errors.push("Medication type is required.");
  if (!dosage || !String(dosage).trim()) errors.push("Dosage is required.");
  if (!Array.isArray(days) || days.length === 0) errors.push("Pick at least one day.");
  else if (days.some((d) => !DAY_SHORT.includes(d))) errors.push("Unknown day selected.");
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) errors.push("Pick a time.");
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) errors.push("Pick a time.");
  return [...new Set(errors)];
}

export function buildReminder(input, { now = new Date(), id } = {}) {
  const errors = validateReminderInput(input);
  if (errors.length) {
    const err = new Error(errors.join(" "));
    err.validation = errors;
    throw err;
  }
  // Keep days in calendar order regardless of tap order.
  const days = DAY_SHORT.filter((d) => input.days.includes(d));
  return {
    id: id ?? String(now.getTime()),
    medName: input.medName.trim(),
    type: input.type,
    dosage: String(input.dosage).trim(),
    days,
    hour: input.hour,
    minute: input.minute,
    time: hourMinuteTo12h(input.hour, input.minute),
    withFood: input.withFood === true,
    history: [],
    notificationIds: [],
    scheduleVersion: 0,
  };
}

// Bring a stored reminder up to the current shape. Older versions of the
// app saved only a "08:30 PM" string, or a `time` that disagreed with
// hour/minute after a suggested time was accepted. `time` wins when both
// exist, because it is what the user saw and chose last.
export function normalizeReminder(raw) {
  if (!raw || typeof raw !== "object") return null;
  const r = { ...raw };
  const parsed = parseTime12h(r.time);
  if (parsed != null) {
    r.hour = Math.floor(parsed / 60);
    r.minute = parsed % 60;
  }
  if (Number.isInteger(r.hour) && Number.isInteger(r.minute)) {
    r.time = hourMinuteTo12h(r.hour, r.minute);
  }
  r.days = Array.isArray(r.days) ? r.days.filter((d) => DAY_SHORT.includes(d)) : [];
  r.history = Array.isArray(r.history) ? r.history.filter((h) => h && h.date) : [];
  r.notificationIds = Array.isArray(r.notificationIds) ? r.notificationIds : [];
  r.scheduleVersion = Number.isInteger(r.scheduleVersion) ? r.scheduleVersion : 0;
  delete r.takenHistory; // written by an old version, never read
  return r;
}

export function isDueOn(reminder, date = new Date()) {
  return Array.isArray(reminder?.days) && reminder.days.includes(weekdayShort(date));
}

export function hasTakenOn(reminder, dateKey = localDateKey()) {
  return Array.isArray(reminder?.history) && reminder.history.some((h) => h?.date === dateKey);
}

// Records a dose for `dateKey`. Taking it twice on the same day is a no-op,
// so a duplicate notification response can never double-count.
export function withTaken(reminder, dateKey, entry = {}) {
  if (hasTakenOn(reminder, dateKey)) return reminder;
  const record = {
    date: dateKey,
    ts: entry.ts ?? Date.now(),
    scheduled: entry.scheduled ?? reminder.time ?? null,
    offset: entry.offset ?? 0,
    reward: entry.reward ?? null,
  };
  return { ...reminder, history: [...(reminder.history ?? []), record] };
}

export function withoutTaken(reminder, dateKey) {
  return {
    ...reminder,
    history: (reminder.history ?? []).filter((h) => h?.date !== dateKey),
  };
}

export function withTime(reminder, hour, minute) {
  return { ...reminder, hour, minute, time: hourMinuteTo12h(hour, minute) };
}

export function needsReschedule(reminder) {
  return (reminder.scheduleVersion ?? 0) < SCHEDULE_VERSION;
}

// Groups reminders by their time label, earliest first.
export function groupByTime(reminders) {
  const grouped = {};
  for (const r of reminders) {
    const label = r.time?.trim() || "--:--";
    (grouped[label] = grouped[label] || []).push(r);
  }
  const labels = Object.keys(grouped).sort((a, b) => {
    const ta = parseTime12h(a) ?? Number.MAX_SAFE_INTEGER;
    const tb = parseTime12h(b) ?? Number.MAX_SAFE_INTEGER;
    return ta - tb;
  });
  return { grouped, labels };
}

// Monday-to-Sunday overview of the week containing `now`: for each day,
// how many doses were due and how many were taken.
export function weekSummary(reminders, now = new Date()) {
  const todayKey = localDateKey(now);
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7), 12);
  return Array.from({ length: 7 }, (_, i) => {
    const day = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i, 12);
    const key = localDateKey(day);
    const due = (reminders ?? []).filter((r) => isDueOn(r, day));
    return {
      key,
      letter: "MTWTFSS"[i],
      date: day.getDate(),
      due: due.length,
      taken: due.filter((r) => hasTakenOn(r, key)).length,
      today: key === todayKey,
      future: key > todayKey,
    };
  });
}

// When the dose for `dateKey` was marked taken, or null.
export function takenAt(reminder, dateKey) {
  const entry = (reminder?.history ?? []).find((h) => h?.date === dateKey);
  return entry?.ts ? new Date(entry.ts) : null;
}
