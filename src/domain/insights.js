// What the Today and Rhythm screens say about the user's routine, worked out
// from the reminders' dose history. Pure functions only.

import { hasTakenOn, isDueOn } from "./reminder";
import { displayTime, localDateKey, minutesOfDay, minutesTo12h, parseTime12h } from "../lib/time";

const DAY_MS = 24 * 60 * 60 * 1000;

// "morning" before noon, "afternoon" until 5 PM, then "evening".
export function dayPart(minutes) {
  if (minutes < 12 * 60) return "morning";
  if (minutes < 17 * 60) return "afternoon";
  return "evening";
}

const atNoon = (date, plusDays = 0) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + plusDays, 12);

// The headline for today's progress card.
export function todaySummary(reminders, now = new Date()) {
  const key = localDateKey(now);
  const due = (reminders ?? []).filter((r) => isDueOn(r, now));
  const taken = due.filter((r) => hasTakenOn(r, key)).length;
  const open = due
    .filter((r) => !hasTakenOn(r, key))
    .map((r) => ({ reminder: r, at: parseTime12h(r.time) ?? 0 }))
    .sort((a, b) => a.at - b.at);
  const nowMin = minutesOfDay(now);
  const overdue = open.filter((o) => o.at < nowMin).length;
  const next = open[0] ?? null;
  const remaining = open.length;

  let title;
  let message;
  if (due.length === 0) {
    title = "Nothing due today";
    message = "Add a medication and iCare will remind you.";
  } else if (remaining === 0) {
    title = "All done for today";
    message = "Every dose taken. Nice work.";
  } else if (overdue > 0) {
    title = "Let's catch up";
    message = `${remaining} more to go. ${overdue === 1 ? "One is" : `${overdue} are`} past due.`;
  } else if (taken === 0) {
    title = "Your day is set";
    message = `${remaining} ${remaining === 1 ? "dose" : "doses"} today. First at ${displayTime(next.reminder.time)}.`;
  } else {
    title = "You're doing great";
    message = `${remaining} more to go, right on track.`;
  }
  return { total: due.length, taken, remaining, overdue, next, title, message };
}

// Every recorded dose with a timestamp in the last `days` days.
function recentDoses(reminders, now, days) {
  const since = now.getTime() - days * DAY_MS;
  const out = [];
  for (const r of reminders ?? []) {
    for (const h of r.history ?? []) {
      if (Number.isFinite(h?.ts) && h.ts >= since && h.ts <= now.getTime()) out.push(new Date(h.ts));
    }
  }
  return out;
}

// Doses taken per hour of the day, 6 AM to 10 PM, over the last `days` days.
export function activityByHour(reminders, now = new Date(), { days = 21, from = 6, to = 22 } = {}) {
  const bars = Array.from({ length: to - from + 1 }, (_, i) => ({ hour: from + i, count: 0 }));
  for (const d of recentDoses(reminders, now, days)) {
    const h = d.getHours();
    if (h >= from && h <= to) bars[h - from].count += 1;
  }
  return bars;
}

const hourLabel = (h) => `${h % 12 === 0 ? 12 : h % 12}`;
const ampm = (h) => (h % 24 < 12 ? "AM" : "PM");

// The busiest two-hour window, e.g. { start: 7, end: 9, label: "Peak 7–9 AM" },
// or null when there's no history yet.
export function peakWindow(bars) {
  let best = null;
  for (let i = 0; i + 1 < bars.length; i++) {
    const sum = bars[i].count + bars[i + 1].count;
    if (sum > 0 && (!best || sum > best.sum)) best = { start: bars[i].hour, sum };
  }
  if (!best) return null;
  const start = best.start;
  const end = start + 2;
  const label =
    ampm(start) === ampm(end)
      ? `Peak ${hourLabel(start)}–${hourLabel(end)} ${ampm(end)}`
      : `Peak ${hourLabel(start)} ${ampm(start)}–${hourLabel(end)} ${ampm(end)}`;
  return { start, end, label };
}

// Doses taken this week (Monday to now) out of those due so far, as a whole
// percent, or null when nothing was due yet.
export function weekAdherence(reminders, now = new Date()) {
  const monday = atNoon(now, -((now.getDay() + 6) % 7));
  const todayKey = localDateKey(now);
  const nowMin = minutesOfDay(now);
  let due = 0;
  let taken = 0;
  for (let i = 0; i < 7; i++) {
    const day = atNoon(monday, i);
    const key = localDateKey(day);
    if (key > todayKey) break;
    for (const r of reminders ?? []) {
      if (!isDueOn(r, day)) continue;
      const tookIt = hasTakenOn(r, key);
      // Today's doses count once they're taken or their time has passed.
      if (key === todayKey && !tookIt && (parseTime12h(r.time) ?? 0) > nowMin) continue;
      due += 1;
      if (tookIt) taken += 1;
    }
  }
  return due ? Math.round((taken / due) * 100) : null;
}

// Days in a row with every due dose taken. Today counts once it's complete;
// days with nothing due don't break the streak.
export function currentStreak(reminders, now = new Date(), maxDays = 366) {
  const list = reminders ?? [];
  if (!list.length) return 0;
  let streak = 0;
  for (let i = 0; i < maxDays; i++) {
    const day = atNoon(now, -i);
    const key = localDateKey(day);
    const due = list.filter((r) => isDueOn(r, day));
    if (!due.length) continue;
    const complete = due.every((r) => hasTakenOn(r, key));
    if (complete) streak += 1;
    else if (i === 0) continue; // today isn't over yet
    else break;
  }
  return streak;
}

// A first reminder time that fits the user's routine: the typical time they
// take their morning doses, to the nearest 5 minutes. Null without history.
export function suggestStartTime(reminders, now = new Date(), days = 21) {
  const mornings = recentDoses(reminders, now, days)
    .map((d) => minutesOfDay(d))
    .filter((m) => m >= 5 * 60 && m < 12 * 60)
    .sort((a, b) => a - b);
  if (mornings.length < 3) return null;
  const median = mornings[Math.floor(mornings.length / 2)];
  const rounded = Math.round(median / 5) * 5;
  return { hour: Math.floor(rounded / 60), minute: rounded % 60, time: minutesTo12h(rounded) };
}
