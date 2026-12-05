// Learns, per reminder, the time of day the user actually takes the dose,
// and suggests moving the reminder there once the evidence is strong enough.
//
// Each "arm" is an offset from the scheduled time, from -12h to +12h in
// 10-minute steps. When a dose is taken, the arm nearest to the real delay
// is nudged toward a reward that is 1 for an exact match and fades to 0 at
// SCALE minutes away. A suggestion is made only when the best arm has at
// least MIN_OBS observations and beats "no change" by at least MIN_GAIN.
//
// With EPSILON = 0 there is no exploration: in practice this is a smoothed
// estimate of "when do you usually take it", which is what we want here.

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  localDateKey,
  minutesOfDay,
  minutesTo12h,
  parseTime12h,
  signedDayDiff,
} from "../lib/time";
import { reminderId } from "../domain/reminder";

export const OFFSETS = Array.from({ length: 145 }, (_, i) => (i - 72) * 10);
export const BASE_IDX = OFFSETS.indexOf(0);
export const EPSILON = 0;
export const ALPHA = 0.2;
export const MIN_OBS = 5;
export const MIN_GAIN = 0.03;
export const REWARD_WINDOW_MIN = 15;
export const SCALE = 120;

const key = (id) => `policy:${id}`;

function freshPolicy() {
  return {
    q: Array(OFFSETS.length).fill(0.5),
    n: Array(OFFSETS.length).fill(1),
    last: null,
  };
}

export async function getPolicy(id) {
  try {
    const raw = await AsyncStorage.getItem(key(id));
    if (raw) {
      const p = JSON.parse(raw);
      if (p && Array.isArray(p.q) && Array.isArray(p.n) && p.q.length === OFFSETS.length) {
        return { q: p.q, n: p.n, last: p.last ?? null };
      }
    }
  } catch {
    // corrupted policy: start over below
  }
  const policy = freshPolicy();
  await savePolicy(id, policy);
  return policy;
}

export async function savePolicy(id, policy) {
  await AsyncStorage.setItem(key(id), JSON.stringify(policy));
}

export async function resetLearning(id) {
  await AsyncStorage.removeItem(key(id));
}

// Greedy choice; ties go to the smaller change.
export function chooseAction(policy, eps = EPSILON, random = Math.random) {
  if (random() < eps) return Math.floor(random() * OFFSETS.length);
  let bestIdx = 0;
  let bestQ = -Infinity;
  for (let i = 0; i < policy.q.length; i++) {
    const v = policy.q[i];
    if (v > bestQ || (v === bestQ && Math.abs(OFFSETS[i]) < Math.abs(OFFSETS[bestIdx]))) {
      bestQ = v;
      bestIdx = i;
    }
  }
  return bestIdx;
}

// Pure decision: which offset to suggest for this policy.
export function decideOffset(policy) {
  const bestIdx = chooseAction(policy, 0);
  const gain = policy.q[bestIdx] - policy.q[BASE_IDX];
  const confident = policy.n[bestIdx] >= MIN_OBS && gain >= MIN_GAIN;
  return confident ? chooseAction(policy, EPSILON) : BASE_IDX;
}

// Works out today's suggestion once per local day and remembers it.
// Returns { date, arm, offset, suggested }.
export async function setTodayAction(reminder, baseTime12h = reminder.time, now = new Date()) {
  const today = localDateKey(now);
  const id = reminderId(reminder);
  const policy = await getPolicy(id);

  if (policy.last?.date === today) return policy.last;

  const arm = decideOffset(policy);
  const baseMin = parseTime12h(baseTime12h);
  const offset = OFFSETS[arm];
  const suggested = baseMin != null ? minutesTo12h(baseMin + offset) : baseTime12h;

  policy.last = { date: today, arm, offset, suggested };
  await savePolicy(id, policy);
  return policy.last;
}

// 1 if the dose was taken within REWARD_WINDOW_MIN of today's suggestion.
export async function computeReward(reminder, now = new Date()) {
  const policy = await getPolicy(reminderId(reminder));
  const last = policy.last;
  if (!last?.suggested || last.date !== localDateKey(now)) {
    return { reward: 0, suggested: reminder.time ?? null, offset: 0 };
  }
  const suggestedMin = parseTime12h(last.suggested);
  const diff = suggestedMin == null ? Infinity : Math.abs(signedDayDiff(minutesOfDay(now), suggestedMin));
  return {
    reward: diff <= REWARD_WINDOW_MIN ? 1 : 0,
    suggested: last.suggested,
    offset: last.offset ?? 0,
  };
}

// Pure learning step: returns a new policy after observing a dose taken at
// `nowMin` for a reminder scheduled at `baseMin`.
export function learn(policy, baseMin, nowMin) {
  const delta = signedDayDiff(nowMin, baseMin);
  let nearestIdx = 0;
  let bestAbs = Infinity;
  OFFSETS.forEach((o, i) => {
    const a = Math.abs(o - delta);
    if (a < bestAbs) {
      bestAbs = a;
      nearestIdx = i;
    }
  });
  const shaped = Math.max(0, 1 - bestAbs / SCALE);
  const q = [...policy.q];
  const n = [...policy.n];
  n[nearestIdx] += 1;
  q[nearestIdx] = Math.max(0, Math.min(1, q[nearestIdx] + ALPHA * (shaped - q[nearestIdx])));
  return { ...policy, q, n };
}

export async function updateWithReward(reminder, now = new Date()) {
  const baseMin = parseTime12h(reminder.time);
  if (baseMin == null) return;
  const id = reminderId(reminder);
  const policy = await getPolicy(id);
  await savePolicy(id, learn(policy, baseMin, minutesOfDay(now)));
}

export async function applyTaken(reminder, now = new Date()) {
  const result = await computeReward(reminder, now);
  await updateWithReward(reminder, now);
  return result;
}

// Today's suggestion plus how much evidence backs it, for the Rhythm screen.
// Returns null when the model has nothing better than the current time.
export async function suggestionDetails(reminder, now = new Date()) {
  const last = await setTodayAction(reminder, reminder.time, now);
  if (!last?.suggested || last.suggested === reminder.time) return null;
  const policy = await getPolicy(reminderId(reminder));
  const doses = Math.max(0, (policy.n[last.arm] ?? 1) - 1);
  const match = Math.round((policy.q[last.arm] ?? 0) * 100);
  return { suggested: last.suggested, offset: last.offset, doses, match };
}
