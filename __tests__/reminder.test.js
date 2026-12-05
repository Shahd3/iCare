import {
  buildReminder,
  groupByTime,
  hasTakenOn,
  isDueOn,
  needsReschedule,
  normalizeReminder,
  SCHEDULE_VERSION,
  validateReminderInput,
  withTaken,
  withTime,
  withoutTaken,
} from "../src/domain/reminder";

const input = {
  medName: "  Panadol ",
  type: "pill",
  dosage: "1 pill",
  days: ["Wed", "Mon"],
  hour: 20,
  minute: 30,
};

describe("validateReminderInput", () => {
  it("accepts complete input", () => {
    expect(validateReminderInput(input)).toEqual([]);
  });

  it("lists every missing field once", () => {
    const errors = validateReminderInput({ medName: " ", type: "", dosage: "", days: [], hour: null, minute: null });
    expect(errors).toEqual([
      "Medication name is required.",
      "Medication type is required.",
      "Dosage is required.",
      "Pick at least one day.",
      "Pick a time.",
    ]);
  });

  it("rejects unknown days and out-of-range times", () => {
    expect(validateReminderInput({ ...input, days: ["Mon", "Xyz"] })).toContain("Unknown day selected.");
    expect(validateReminderInput({ ...input, hour: 24 })).toContain("Pick a time.");
  });
});

describe("buildReminder", () => {
  it("trims, orders days and derives the display time", () => {
    const r = buildReminder(input, { now: new Date(1700000000000) });
    expect(r).toMatchObject({
      id: "1700000000000",
      medName: "Panadol",
      days: ["Mon", "Wed"],
      hour: 20,
      minute: 30,
      time: "08:30 PM",
      history: [],
      notificationIds: [],
    });
    expect(needsReschedule(r)).toBe(true);
  });

  it("throws with the validation errors", () => {
    expect(() => buildReminder({ ...input, days: [] })).toThrow("Pick at least one day.");
  });
});

describe("normalizeReminder", () => {
  it("fills hour/minute from an old time-only record", () => {
    const r = normalizeReminder({ id: "1", medName: "A", time: "07:15 AM", days: ["Mon"] });
    expect(r).toMatchObject({ hour: 7, minute: 15, time: "07:15 AM", history: [], scheduleVersion: 0 });
  });

  it("trusts the time string when it disagrees with hour/minute", () => {
    // The old dashboard changed `time` but left hour/minute behind.
    const r = normalizeReminder({ id: "1", time: "09:40 PM", hour: 21, minute: 0, days: ["Mon"] });
    expect(r).toMatchObject({ hour: 21, minute: 40 });
  });

  it("drops junk and fields nothing reads", () => {
    const r = normalizeReminder({ id: "1", time: "x", days: ["Mon", "Bad"], history: [null, { date: "2026-12-01" }], takenHistory: {} });
    expect(r.days).toEqual(["Mon"]);
    expect(r.history).toEqual([{ date: "2026-12-01" }]);
    expect(r).not.toHaveProperty("takenHistory");
    expect(normalizeReminder(null)).toBeNull();
  });
});

describe("taking doses", () => {
  const r = buildReminder(input);

  it("records one dose per day and ignores repeats", () => {
    const once = withTaken(r, "2026-12-05", { ts: 1 });
    expect(hasTakenOn(once, "2026-12-05")).toBe(true);
    expect(withTaken(once, "2026-12-05", { ts: 2 })).toBe(once);
    expect(once.history).toHaveLength(1);
    expect(r.history).toHaveLength(0); // input untouched
  });

  it("removes only that day", () => {
    const two = withTaken(withTaken(r, "2026-12-04"), "2026-12-05");
    const one = withoutTaken(two, "2026-12-05");
    expect(one.history.map((h) => h.date)).toEqual(["2026-12-04"]);
  });
});

describe("schedule helpers", () => {
  it("knows which days a reminder is due", () => {
    const r = buildReminder(input); // Mon, Wed
    expect(isDueOn(r, new Date(2026, 11, 7))).toBe(true); // Monday
    expect(isDueOn(r, new Date(2026, 11, 8))).toBe(false); // Tuesday
  });

  it("withTime keeps hour, minute and label in step", () => {
    expect(withTime(buildReminder(input), 6, 5)).toMatchObject({ hour: 6, minute: 5, time: "06:05 AM" });
  });

  it("groups by time, earliest first, unknown times last", () => {
    const { labels, grouped } = groupByTime([
      { id: "a", time: "08:30 PM" },
      { id: "b", time: "07:00 AM" },
      { id: "c", time: "" },
      { id: "d", time: "07:00 AM" },
    ]);
    expect(labels).toEqual(["07:00 AM", "08:30 PM", "--:--"]);
    expect(grouped["07:00 AM"].map((r) => r.id)).toEqual(["b", "d"]);
  });

  it("SCHEDULE_VERSION marks rescheduled reminders as current", () => {
    expect(needsReschedule({ scheduleVersion: SCHEDULE_VERSION })).toBe(false);
  });
});

describe("weekSummary", () => {
  const { weekSummary, takenAt } = require("../src/domain/reminder");
  const daily = {
    id: "a",
    days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    history: [{ date: "2026-12-01", ts: 1 }, { date: "2026-12-02", ts: 2 }],
  };
  const mondays = { id: "b", days: ["Mon"], history: [] };

  it("covers Monday to Sunday of the current week", () => {
    const week = weekSummary([daily, mondays], new Date(2026, 11, 2, 9)); // Wed 2 Dec
    expect(week.map((d) => d.letter).join("")).toBe("MTWTFSS");
    expect(week[0]).toMatchObject({ key: "2026-11-30", due: 2, taken: 0, today: false, future: false });
    expect(week[1]).toMatchObject({ key: "2026-12-01", due: 1, taken: 1 });
    expect(week[2]).toMatchObject({ key: "2026-12-02", today: true, taken: 1 });
    expect(week[6]).toMatchObject({ key: "2026-12-06", future: true, date: 6 });
  });

  it("starts on Monday even when today is Sunday", () => {
    expect(weekSummary([], new Date(2026, 11, 6, 9))[0].key).toBe("2026-11-30");
  });

  it("finds when a dose was taken", () => {
    expect(takenAt(daily, "2026-12-02")).toEqual(new Date(2));
    expect(takenAt(daily, "2026-12-03")).toBeNull();
  });
});
