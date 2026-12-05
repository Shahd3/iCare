import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  BASE_IDX,
  MIN_OBS,
  OFFSETS,
  applyTaken,
  chooseAction,
  decideOffset,
  getPolicy,
  learn,
  setTodayAction,
} from "../src/RL/bandit";

const reminder = { id: "r1", medName: "Panadol", time: "08:00 PM" };
const at = (h, m, day = 5) => new Date(2026, 11, day, h, m);

beforeEach(() => AsyncStorage.clear());

describe("pure policy logic", () => {
  const fresh = () => ({ q: Array(OFFSETS.length).fill(0.5), n: Array(OFFSETS.length).fill(1), last: null });

  it("prefers no change on a tie", () => {
    expect(chooseAction(fresh(), 0)).toBe(BASE_IDX);
  });

  it("does not suggest anything without enough evidence", () => {
    let p = fresh();
    for (let i = 0; i < MIN_OBS - 2; i++) p = learn(p, 20 * 60, 20 * 60 + 40);
    expect(decideOffset(p)).toBe(BASE_IDX);
  });

  it("suggests the usual delay once it has seen it enough", () => {
    let p = fresh();
    for (let i = 0; i < 10; i++) p = learn(p, 20 * 60, 20 * 60 + 40);
    expect(OFFSETS[decideOffset(p)]).toBe(40);
  });

  it("learns across midnight the short way", () => {
    // Scheduled 11:50 PM, taken 00:10 AM: 20 minutes late, not 23h40 early.
    const p = learn(fresh(), 23 * 60 + 50, 10);
    const changed = p.q.findIndex((v) => v !== 0.5);
    expect(OFFSETS[changed]).toBe(20);
  });

  it("never mutates the policy it is given", () => {
    const p = fresh();
    learn(p, 0, 30);
    expect(p).toEqual(fresh());
  });
});

describe("stored policy", () => {
  it("decides once per local day", async () => {
    const first = await setTodayAction(reminder, reminder.time, at(9, 0));
    expect(first).toMatchObject({ date: "2026-12-05", offset: 0, suggested: "08:00 PM" });

    // Same day, a different "now": same answer, no re-decision.
    const again = await setTodayAction(reminder, reminder.time, at(23, 30));
    expect(again).toEqual(first);

    // 00:30 the next local day is a new day, whatever the UTC date says.
    const next = await setTodayAction(reminder, reminder.time, at(0, 30, 6));
    expect(next.date).toBe("2026-12-06");
  });

  it("rewards a dose taken close to the suggestion", async () => {
    await setTodayAction(reminder, reminder.time, at(9, 0));
    expect((await applyTaken(reminder, at(20, 10))).reward).toBe(1);
  });

  it("gives no reward when there is no suggestion for today", async () => {
    await setTodayAction(reminder, reminder.time, at(9, 0, 4)); // yesterday
    expect((await applyTaken(reminder, at(20, 0))).reward).toBe(0);
  });

  it("starts over when the stored policy is corrupted", async () => {
    await AsyncStorage.setItem("policy:r1", "{not json");
    const p = await getPolicy("r1");
    expect(p.q).toHaveLength(OFFSETS.length);
  });

  it("ends up suggesting the real habit after a week of late doses", async () => {
    for (let day = 1; day <= 8; day++) {
      await setTodayAction(reminder, reminder.time, at(9, 0, day));
      await applyTaken(reminder, at(20, 40, day));
    }
    const suggestion = await setTodayAction(reminder, reminder.time, at(9, 0, 9));
    expect(suggestion.suggested).toBe("08:40 PM");
  });
});
