import {
  activityByHour,
  currentStreak,
  dayPart,
  peakWindow,
  suggestStartTime,
  todaySummary,
  weekAdherence,
} from "../src/domain/insights";
import { localDateKey } from "../src/lib/time";

const EVERY_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// Wednesday 10 June 2026, 10:00 local.
const NOW = new Date(2026, 5, 10, 10, 0);
const at = (daysAgo, h, m = 0) => new Date(2026, 5, 10 - daysAgo, h, m);
const dose = (d) => ({ date: localDateKey(d), ts: d.getTime() });
const med = (time, history = [], extra = {}) => ({
  id: time,
  medName: `Med ${time}`,
  days: EVERY_DAY,
  time,
  history,
  ...extra,
});

describe("dayPart", () => {
  it("splits the day at noon and 5 PM", () => {
    expect(dayPart(8 * 60)).toBe("morning");
    expect(dayPart(12 * 60)).toBe("afternoon");
    expect(dayPart(16 * 60 + 59)).toBe("afternoon");
    expect(dayPart(17 * 60)).toBe("evening");
  });
});

describe("todaySummary", () => {
  it("says when nothing is due", () => {
    const s = todaySummary([], NOW);
    expect(s).toMatchObject({ total: 0, taken: 0, next: null, title: "Nothing due today" });
  });

  it("points at the earliest open dose and counts overdue ones", () => {
    const s = todaySummary([med("08:00 PM"), med("08:00 AM"), med("09:00 AM", [dose(at(0, 9, 5))])], NOW);
    expect(s).toMatchObject({ total: 3, taken: 1, remaining: 2, overdue: 1, title: "Let's catch up" });
    expect(s.next.reminder.time).toBe("08:00 AM");
  });

  it("is upbeat when on track and done when everything is taken", () => {
    expect(todaySummary([med("08:00 PM")], NOW).title).toBe("Your day is set");
    expect(todaySummary([med("08:00 PM"), med("09:00 AM", [dose(at(0, 9))])], NOW).title).toBe("You're doing great");
    expect(todaySummary([med("09:00 AM", [dose(at(0, 9))])], NOW).title).toBe("All done for today");
  });

  it("ignores reminders not due today", () => {
    expect(todaySummary([med("08:00 PM", [], { days: ["Sun"] })], NOW).total).toBe(0);
  });
});

describe("activityByHour and peakWindow", () => {
  const history = [dose(at(1, 7, 10)), dose(at(2, 8, 5)), dose(at(3, 8, 20)), dose(at(4, 20, 0)), dose(at(40, 8, 0))];
  const bars = activityByHour([med("08:00 AM", history)], NOW);

  it("counts recent doses per hour from 6 AM to 10 PM", () => {
    expect(bars).toHaveLength(17);
    expect(bars.find((b) => b.hour === 7).count).toBe(1);
    expect(bars.find((b) => b.hour === 8).count).toBe(2); // the 40-day-old dose is out of range
    expect(bars.find((b) => b.hour === 20).count).toBe(1);
  });

  it("labels the busiest two hours", () => {
    expect(peakWindow(bars)).toEqual({ start: 7, end: 9, label: "Peak 7–9 AM" });
    expect(peakWindow(activityByHour([], NOW))).toBeNull();
    const late = activityByHour([med("11:00 AM", [dose(at(1, 11)), dose(at(2, 12))])], NOW);
    expect(peakWindow(late).label).toBe("Peak 11 AM–1 PM");
  });
});

describe("weekAdherence", () => {
  it("counts this week's due doses, today's only once their time has passed", () => {
    // Mon, Tue taken; today's 9 AM missed so far; the 8 PM dose isn't due yet.
    const r = med("09:00 AM", [dose(at(2, 9)), dose(at(1, 9))]);
    expect(weekAdherence([r, med("08:00 PM", [dose(at(2, 20)), dose(at(1, 20))])], NOW)).toBe(80);
  });

  it("is null when nothing was due", () => {
    expect(weekAdherence([], NOW)).toBeNull();
  });
});

describe("currentStreak", () => {
  it("counts complete days back from yesterday while today is still open", () => {
    const r = med("09:00 AM", [dose(at(1, 9)), dose(at(2, 9)), dose(at(4, 9))]);
    expect(currentStreak([r], NOW)).toBe(2);
  });

  it("includes today once it's complete", () => {
    const r = med("09:00 AM", [dose(at(0, 9)), dose(at(1, 9))]);
    expect(currentStreak([r], NOW)).toBe(2);
  });

  it("is zero without reminders", () => {
    expect(currentStreak([], NOW)).toBe(0);
  });
});

describe("suggestStartTime", () => {
  it("uses the median morning dose, to 5 minutes", () => {
    const r = med("08:00 AM", [dose(at(1, 7, 41)), dose(at(2, 7, 52)), dose(at(3, 8, 3)), dose(at(4, 21, 0))]);
    expect(suggestStartTime([r], NOW)).toEqual({ hour: 7, minute: 50, time: "07:50 AM" });
  });

  it("needs at least three morning doses", () => {
    expect(suggestStartTime([med("08:00 AM", [dose(at(1, 7)), dose(at(2, 7))])], NOW)).toBeNull();
  });
});
