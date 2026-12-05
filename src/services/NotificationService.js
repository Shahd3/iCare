// Talks to the OS notification system and nothing else. It doesn't know how
// reminders are stored: App.js passes in what to do when "Taken" is pressed.

import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { expoWeekday, localDateKey } from "../lib/time";

export const CHANNEL_ID = "reminders";
export const CATEGORY_ID = "medication-reminder";
export const ACTION_TAKEN = "TAKEN";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Creates the Android channel and the "Taken" button, then asks for
// permission. Returns true when notifications are allowed.
export async function initNotifications() {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Medication reminders",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: "#FFFFFF",
    });
  }

  // opensAppToForeground stays true: with false, a press made while the app
  // is fully closed never reaches our listener and the dose would be lost.
  await Notifications.setNotificationCategoryAsync(CATEGORY_ID, [
    {
      identifier: ACTION_TAKEN,
      buttonTitle: "Mark as taken",
      options: { opensAppToForeground: true },
    },
  ]);

  const { status: existing } = await Notifications.getPermissionsAsync();
  if (existing === "granted") return true;
  const { status } = await Notifications.requestPermissionsAsync();
  if (status !== "granted") {
    console.warn("Notifications permission not granted");
    return false;
  }
  return true;
}

// One repeating weekly notification per selected day. Repeating triggers
// never run out and stay well under iOS's limit of 64 pending notifications.
export async function scheduleReminderNotifications(reminder) {
  const { id, medName, dosage, hour, minute, days, withFood } = reminder;
  const base = dosage ? `Time for ${dosage}` : "Time for your medication";
  const body = withFood ? `${base}. Have something to eat first.` : base;
  const ids = [];
  for (const day of days) {
    const notifId = await Notifications.scheduleNotificationAsync({
      content: {
        title: medName || "Medication reminder",
        body,
        data: { reminderId: id },
        categoryIdentifier: CATEGORY_ID,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: expoWeekday(day),
        hour,
        minute,
        channelId: CHANNEL_ID,
      },
    });
    ids.push(notifId);
  }
  return ids;
}

export async function cancelReminderNotifications(reminder) {
  for (const notifId of reminder?.notificationIds ?? []) {
    try {
      await Notifications.cancelScheduledNotificationAsync(notifId);
    } catch (e) {
      console.warn("Failed to cancel notification", notifId, e);
    }
  }
}

export async function rescheduleReminderNotifications(reminder) {
  await cancelReminderNotifications(reminder);
  return scheduleReminderNotifications(reminder);
}

// Turns a notification response into what the app should do with it.
// Only the "Mark as taken" button records a dose; a plain tap just opens
// the app, because people open a reminder to read it, not to confirm it.
// The dose is recorded for the day the notification was delivered.
export function parseNotificationResponse(response) {
  const notification = response?.notification;
  const reminderId = notification?.request?.content?.data?.reminderId;
  if (!reminderId) return null;
  const deliveredAt = notification.date ? new Date(notification.date) : new Date();
  return {
    reminderId,
    dateKey: localDateKey(deliveredAt),
    taken: response.actionIdentifier === ACTION_TAKEN,
  };
}

// Calls onTaken(reminderId, dateKey) for every "Mark as taken" press,
// including the one that launched the app from a closed state.
export function registerNotificationResponseHandler(onTaken) {
  const handle = async (response) => {
    const parsed = parseNotificationResponse(response);
    if (!parsed?.taken) return;
    try {
      await onTaken(parsed.reminderId, parsed.dateKey);
      // Forget it, so reopening the app later doesn't replay the press
      // (for example after the user unticked the dose on the dashboard).
      await Notifications.clearLastNotificationResponseAsync();
    } catch (e) {
      console.warn("Failed to record dose from notification:", e);
    }
  };

  Notifications.getLastNotificationResponseAsync()
    .then((last) => last && handle(last))
    .catch(() => {});

  return Notifications.addNotificationResponseReceivedListener(handle);
}
