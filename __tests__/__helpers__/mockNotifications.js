// A fake expo-notifications that remembers what is scheduled, so tests can
// assert on the real effect (what would ring) rather than on call counts.
// Use from a test file with:
//   jest.mock("expo-notifications", () => require("./__helpers__/mockNotifications").factory());

export function factory() {
  const scheduled = new Map();
  let nextId = 1;
  let lastResponse = null;
  const listeners = new Set();

  return {
    __scheduled: scheduled,
    __setLastResponse: (r) => {
      lastResponse = r;
    },
    __emit: (r) => Promise.all([...listeners].map((fn) => fn(r))),
    __reset: () => {
      scheduled.clear();
      nextId = 1;
      lastResponse = null;
      listeners.clear();
    },

    SchedulableTriggerInputTypes: { WEEKLY: "weekly", DAILY: "daily", DATE: "date" },
    AndroidImportance: { HIGH: 4 },
    DEFAULT_ACTION_IDENTIFIER: "expo.modules.notifications.actions.DEFAULT",

    setNotificationHandler: jest.fn(),
    setNotificationChannelAsync: jest.fn(async () => null),
    setNotificationCategoryAsync: jest.fn(async () => null),
    getPermissionsAsync: jest.fn(async () => ({ status: "granted" })),
    requestPermissionsAsync: jest.fn(async () => ({ status: "granted" })),

    scheduleNotificationAsync: jest.fn(async (req) => {
      const id = `n${nextId++}`;
      scheduled.set(id, req);
      return id;
    }),
    cancelScheduledNotificationAsync: jest.fn(async (id) => {
      scheduled.delete(id);
    }),

    getLastNotificationResponseAsync: jest.fn(async () => lastResponse),
    clearLastNotificationResponseAsync: jest.fn(async () => {
      lastResponse = null;
    }),
    addNotificationResponseReceivedListener: jest.fn((fn) => {
      listeners.add(fn);
      return { remove: () => listeners.delete(fn) };
    }),
  };
}

// A notification response as the OS would deliver it.
export function response({ reminderId, action, date }) {
  return {
    actionIdentifier: action,
    notification: {
      date: date.getTime(),
      request: { content: { data: { reminderId } } },
    },
  };
}
