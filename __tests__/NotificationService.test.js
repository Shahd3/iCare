import * as Notifications from "expo-notifications";
import {
  ACTION_TAKEN,
  CATEGORY_ID,
  initNotifications,
  parseNotificationResponse,
  registerNotificationResponseHandler,
  rescheduleReminderNotifications,
  scheduleReminderNotifications,
} from "../src/services/NotificationService";
import { response } from "./__helpers__/mockNotifications";

jest.mock("expo-notifications", () => require("./__helpers__/mockNotifications").factory());

const reminder = { id: "r1", medName: "Panadol", dosage: "1 pill", hour: 20, minute: 30, days: ["Sun", "Wed", "Sat"] };
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => Notifications.__reset());

describe("scheduling", () => {
  it("schedules one repeating weekly notification per day", async () => {
    const ids = await scheduleReminderNotifications(reminder);
    expect(ids).toHaveLength(3);

    const triggers = [...Notifications.__scheduled.values()].map((r) => r.trigger);
    expect(triggers).toEqual([
      { type: "weekly", weekday: 1, hour: 20, minute: 30, channelId: "reminders" },
      { type: "weekly", weekday: 4, hour: 20, minute: 30, channelId: "reminders" },
      { type: "weekly", weekday: 7, hour: 20, minute: 30, channelId: "reminders" },
    ]);
  });

  it("stays under iOS's 64-notification limit with daily reminders for many medicines", async () => {
    const everyDay = { ...reminder, days: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
    for (let i = 0; i < 9; i++) await scheduleReminderNotifications({ ...everyDay, id: `r${i}` });
    expect(Notifications.__scheduled.size).toBe(63);
  });

  it("attaches the 'Mark as taken' button and the reminder id", async () => {
    await scheduleReminderNotifications(reminder);
    const [req] = Notifications.__scheduled.values();
    expect(req.content.categoryIdentifier).toBe(CATEGORY_ID);
    expect(req.content.data).toEqual({ reminderId: "r1" });
    expect(req.content.body).toBe("Time for 1 pill");
  });

  it("reschedule replaces the old notifications instead of adding to them", async () => {
    const notificationIds = await scheduleReminderNotifications(reminder);
    await rescheduleReminderNotifications({ ...reminder, notificationIds, hour: 7 });
    const triggers = [...Notifications.__scheduled.values()].map((r) => r.trigger);
    expect(triggers).toHaveLength(3);
    expect(triggers.every((t) => t.hour === 7)).toBe(true);
  });

  it("registers a button that opens the app, so a press is never lost", async () => {
    await initNotifications();
    const [, actions] = Notifications.setNotificationCategoryAsync.mock.calls[0];
    expect(actions).toEqual([
      expect.objectContaining({ identifier: ACTION_TAKEN, options: { opensAppToForeground: true } }),
    ]);
  });

  it("reports when permission is refused", async () => {
    Notifications.getPermissionsAsync.mockResolvedValueOnce({ status: "undetermined" });
    Notifications.requestPermissionsAsync.mockResolvedValueOnce({ status: "denied" });
    jest.spyOn(console, "warn").mockImplementation(() => {});
    await expect(initNotifications()).resolves.toBe(false);
  });
});

describe("responses", () => {
  const delivered = new Date(2026, 11, 5, 20, 30);

  it("a plain tap only opens the app", () => {
    const parsed = parseNotificationResponse(
      response({ reminderId: "r1", action: Notifications.DEFAULT_ACTION_IDENTIFIER, date: delivered })
    );
    expect(parsed).toEqual({ reminderId: "r1", dateKey: "2026-12-05", taken: false });
  });

  it("the button records the dose for the day it was delivered", () => {
    const parsed = parseNotificationResponse(response({ reminderId: "r1", action: ACTION_TAKEN, date: delivered }));
    expect(parsed).toEqual({ reminderId: "r1", dateKey: "2026-12-05", taken: true });
  });

  it("ignores notifications that aren't ours", () => {
    expect(parseNotificationResponse({ notification: { request: { content: { data: {} } } } })).toBeNull();
  });

  it("calls onTaken for live presses only", async () => {
    const onTaken = jest.fn(async () => {});
    registerNotificationResponseHandler(onTaken);
    await Notifications.__emit(response({ reminderId: "r1", action: Notifications.DEFAULT_ACTION_IDENTIFIER, date: delivered }));
    await Notifications.__emit(response({ reminderId: "r1", action: ACTION_TAKEN, date: delivered }));
    expect(onTaken.mock.calls).toEqual([["r1", "2026-12-05"]]);
  });

  it("handles the press that launched the app, then forgets it", async () => {
    Notifications.__setLastResponse(response({ reminderId: "r1", action: ACTION_TAKEN, date: delivered }));
    const onTaken = jest.fn(async () => {});
    registerNotificationResponseHandler(onTaken);
    await flush();
    expect(onTaken).toHaveBeenCalledWith("r1", "2026-12-05");
    expect(await Notifications.getLastNotificationResponseAsync()).toBeNull();
  });
});
