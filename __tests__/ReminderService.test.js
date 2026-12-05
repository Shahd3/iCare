import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import {
  changeReminderTime,
  createReminder,
  declineSuggestedTime,
  deleteReminder,
  markTaken,
  syncNotificationSchedules,
  toggleTakenToday,
} from "../src/services/ReminderService";
import { getPolicy, setTodayAction } from "../src/RL/bandit";
import { loadReminders, subscribeToReminders } from "../src/storage/reminders";
import { SCHEDULE_VERSION } from "../src/domain/reminder";

jest.mock("expo-notifications", () => require("./__helpers__/mockNotifications").factory());

const input = { medName: "Panadol", type: "pill", dosage: "1 pill", days: ["Mon", "Thu"], hour: 20, minute: 0 };
const at = (h, m, day = 5) => new Date(2026, 11, day, h, m);
const pending = () => [...Notifications.__scheduled.values()];

beforeEach(async () => {
  await AsyncStorage.clear();
  Notifications.__reset();
});

describe("createReminder", () => {
  it("saves the reminder with its notifications", async () => {
    const saved = await createReminder(input, { now: at(9, 0) });
    const [stored] = await loadReminders();
    expect(stored).toEqual(saved);
    expect(stored.notificationIds).toHaveLength(2);
    expect(stored.scheduleVersion).toBe(SCHEDULE_VERSION);
    expect(pending()).toHaveLength(2);
  });

  it("refuses incomplete input without scheduling anything", async () => {
    await expect(createReminder({ ...input, medName: "" })).rejects.toThrow("Medication name is required.");
    expect(pending()).toHaveLength(0);
    expect(await loadReminders()).toEqual([]);
  });

  it("cancels the notifications if saving fails", async () => {
    AsyncStorage.setItem.mockRejectedValueOnce(new Error("disk full"));
    await expect(createReminder(input)).rejects.toThrow("disk full");
    expect(pending()).toHaveLength(0);
  });
});

describe("taking doses", () => {
  let id;
  beforeEach(async () => {
    id = (await createReminder(input, { now: at(9, 0) })).id;
  });

  it("marking twice records one dose (duplicate notification responses)", async () => {
    await markTaken(id, "2026-12-05", at(20, 5));
    await markTaken(id, "2026-12-05", at(20, 6));
    const [r] = await loadReminders();
    expect(r.history).toHaveLength(1);
  });

  it("concurrent marks don't overwrite each other", async () => {
    const other = (await createReminder({ ...input, medName: "Vitamin D" }, { now: at(9, 1) })).id;
    await Promise.all([markTaken(id, "2026-12-05", at(20, 5)), markTaken(other, "2026-12-05", at(20, 5))]);
    const list = await loadReminders();
    expect(list.every((r) => r.history.length === 1)).toBe(true);
  });

  it("the dashboard checkbox toggles today's dose", async () => {
    await toggleTakenToday(id, at(20, 5));
    expect((await loadReminders())[0].history).toHaveLength(1);
    await toggleTakenToday(id, at(20, 6));
    expect((await loadReminders())[0].history).toHaveLength(0);
  });

  it("a late confirmation for yesterday doesn't teach the time model", async () => {
    await markTaken(id, "2026-12-04", at(9, 0));
    const [r] = await loadReminders();
    expect(r.history.map((h) => h.date)).toEqual(["2026-12-04"]);
    const policy = await getPolicy(id);
    expect(new Set(policy.n)).toEqual(new Set([1])); // nothing observed
  });

  it("notifies subscribers, so the dashboard updates after a notification press", async () => {
    const seen = jest.fn();
    const unsubscribe = subscribeToReminders(seen);
    await markTaken(id, "2026-12-05", at(20, 5));
    unsubscribe();
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0][0][0].history).toHaveLength(1);
  });

  it("ignores unknown ids", async () => {
    await expect(markTaken("nope")).resolves.toMatchObject({ changed: false, reminder: null });
  });
});

describe("changeReminderTime", () => {
  it("moves the notifications, not just the label", async () => {
    const { id } = await createReminder(input, { now: at(9, 0) });
    await changeReminderTime(id, "08:40 PM");

    const [r] = await loadReminders();
    expect(r).toMatchObject({ time: "08:40 PM", hour: 20, minute: 40 });
    expect(pending()).toHaveLength(2);
    expect(pending().every((req) => req.trigger.hour === 20 && req.trigger.minute === 40)).toBe(true);
  });

  it("restarts learning but keeps dose history", async () => {
    const { id } = await createReminder(input, { now: at(9, 0) });
    await markTaken(id, "2026-12-05", at(20, 40));
    await changeReminderTime(id, "08:40 PM");
    const [r] = await loadReminders();
    expect(r.history).toHaveLength(1);
    expect((await getPolicy(id)).last).toBeNull();
  });

  it("rejects a bad time", async () => {
    const { id } = await createReminder(input);
    await expect(changeReminderTime(id, "later")).rejects.toThrow("Invalid time");
  });
});

it("declining a suggestion keeps the dose history", async () => {
  const { id } = await createReminder(input, { now: at(9, 0) });
  await setTodayAction({ id, time: "08:00 PM" }, "08:00 PM", at(9, 0));
  await markTaken(id, "2026-12-05", at(20, 0));
  await declineSuggestedTime(id);
  expect((await loadReminders())[0].history).toHaveLength(1);
  expect((await getPolicy(id)).last).toBeNull();
});

it("deleteReminder cancels its notifications and forgets it", async () => {
  const { id } = await createReminder(input);
  const keep = await createReminder({ ...input, medName: "Other" }, { now: new Date(1) });
  await deleteReminder(id);
  expect((await loadReminders()).map((r) => r.id)).toEqual([keep.id]);
  expect(pending()).toHaveLength(2);
});

describe("syncNotificationSchedules", () => {
  it("replaces the old 15-weeks-of-one-off notifications with weekly ones, once", async () => {
    // What the previous version of the app left behind.
    const oldIds = [];
    for (let i = 0; i < 30; i++) {
      oldIds.push(await Notifications.scheduleNotificationAsync({ content: {}, trigger: { type: "date" } }));
    }
    await AsyncStorage.setItem(
      "reminders",
      JSON.stringify([{ id: "old", medName: "Panadol", time: "09:00 PM", hour: 21, minute: 0, days: ["Mon", "Thu"], notificationIds: oldIds }])
    );

    expect(await syncNotificationSchedules()).toBe(1);
    expect(pending()).toHaveLength(2);
    expect(pending().every((req) => req.trigger.type === "weekly")).toBe(true);

    expect(await syncNotificationSchedules()).toBe(0); // already current
    expect(pending()).toHaveLength(2);
  });

  it("uses the time the user last chose when the old record disagreed", async () => {
    await AsyncStorage.setItem(
      "reminders",
      JSON.stringify([{ id: "old", time: "09:40 PM", hour: 21, minute: 0, days: ["Mon"], notificationIds: [] }])
    );
    await syncNotificationSchedules();
    expect(pending()[0].trigger).toMatchObject({ hour: 21, minute: 40 });
  });
});
