import {
  expoWeekday,
  hourMinuteTo12h,
  localDateKey,
  minutesTo12h,
  minutesToHourMinute,
  parseTime12h,
  signedDayDiff,
  weekdayShort,
} from "../src/lib/time";

describe("parseTime12h", () => {
  it.each([
    ["12:00 AM", 0],
    ["12:30 AM", 30],
    ["01:05 AM", 65],
    ["12:00 PM", 720],
    ["08:30 PM", 1230],
    ["11:59 PM", 1439],
    [" 9:15 pm ", 21 * 60 + 15],
  ])("parses %s", (input, expected) => {
    expect(parseTime12h(input)).toBe(expected);
  });

  it.each(["", "25:00 PM", "00:30 AM", "10:60 AM", "10:30", null, undefined, 830])(
    "rejects %p",
    (input) => {
      expect(parseTime12h(input)).toBeNull();
    }
  );
});

describe("minutesTo12h", () => {
  it("formats and round-trips every minute of the day", () => {
    for (let m = 0; m < 1440; m++) {
      expect(parseTime12h(minutesTo12h(m))).toBe(m);
    }
  });

  it("wraps past midnight in both directions", () => {
    expect(minutesTo12h(1440 + 30)).toBe("12:30 AM");
    expect(minutesTo12h(-10)).toBe("11:50 PM");
  });

  it("matches hourMinuteTo12h", () => {
    expect(hourMinuteTo12h(20, 30)).toBe("08:30 PM");
    expect(hourMinuteTo12h(0, 0)).toBe("12:00 AM");
  });
});

describe("minutesToHourMinute", () => {
  it("splits and wraps", () => {
    expect(minutesToHourMinute(1230)).toEqual({ hour: 20, minute: 30 });
    expect(minutesToHourMinute(-10)).toEqual({ hour: 23, minute: 50 });
  });
});

describe("localDateKey", () => {
  it("uses the local calendar day, not UTC", () => {
    // 00:30 local time is still the 5th locally whatever the UTC date is.
    const justAfterMidnight = new Date(2026, 11, 5, 0, 30);
    expect(localDateKey(justAfterMidnight)).toBe("2026-12-05");
    const lateEvening = new Date(2026, 11, 5, 23, 59);
    expect(localDateKey(lateEvening)).toBe("2026-12-05");
  });

  it("pads month and day", () => {
    expect(localDateKey(new Date(2026, 0, 3))).toBe("2026-01-03");
  });
});

describe("weekdays", () => {
  it("names the local weekday", () => {
    expect(weekdayShort(new Date(2026, 11, 6))).toBe("Sun");
    expect(weekdayShort(new Date(2026, 11, 7))).toBe("Mon");
  });

  it("maps to Expo weekday numbers, Sunday = 1", () => {
    expect(expoWeekday("Sun")).toBe(1);
    expect(expoWeekday("Mon")).toBe(2);
    expect(expoWeekday("Sat")).toBe(7);
    expect(() => expoWeekday("Funday")).toThrow();
  });
});

describe("signedDayDiff", () => {
  it("takes the short way around midnight", () => {
    expect(signedDayDiff(10, 1430)).toBe(20); // 00:10 is 20 min after 23:50
    expect(signedDayDiff(1430, 10)).toBe(-20);
    expect(signedDayDiff(600, 540)).toBe(60);
  });
});

describe("display helpers", () => {
  const { displayTime, longDate, greeting, daysSummary } = require("../src/lib/time");

  it("drops the leading zero of the hour", () => {
    expect(displayTime("08:05 PM")).toBe("8:05 PM");
    expect(displayTime("12:00 AM")).toBe("12:00 AM");
    expect(displayTime(undefined)).toBe("");
  });

  it("writes the date out in full", () => {
    expect(longDate(new Date(2026, 11, 5))).toBe("Saturday, 5 December");
  });

  it("greets by time of day", () => {
    expect(greeting(new Date(2026, 0, 1, 8))).toBe("Good morning");
    expect(greeting(new Date(2026, 0, 1, 13))).toBe("Good afternoon");
    expect(greeting(new Date(2026, 0, 1, 21))).toBe("Good evening");
    expect(greeting(new Date(2026, 0, 1, 2))).toBe("Good evening");
  });

  it("summarises the days", () => {
    expect(daysSummary(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"])).toBe("Every day");
    expect(daysSummary(["Fri", "Mon", "Tue", "Wed", "Thu"])).toBe("Weekdays");
    expect(daysSummary(["Sat", "Sun"])).toBe("Weekends");
    expect(daysSummary(["Wed", "Mon"])).toBe("Mon, Wed");
    expect(daysSummary([])).toBe("No days");
  });
});
