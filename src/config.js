// App-wide settings.
//
// The backend address comes from EXPO_PUBLIC_API_URL, read when the app is
// bundled. Put it in a .env file at the project root (see .env.example):
//   EXPO_PUBLIC_API_URL=http://192.168.0.119:8000
// Restart `expo start` after changing it.

const DEFAULT_API_URL = "http://localhost:8000";

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || DEFAULT_API_URL).replace(/\/+$/, "");

export const REQUEST_TIMEOUT_MS = 20000;
// The assistant searches the labels, then waits for the language model, which
// may queue a few seconds when the free tier is busy.
export const CHAT_TIMEOUT_MS = 45000;
// Reading a label runs two models on the server, so give it longer.
export const SCAN_TIMEOUT_MS = 60000;
// The map servers behind the pharmacy search can be slow; the API tries a
// second one if the first doesn't answer in 20 s.
export const PHARMACY_TIMEOUT_MS = 50000;

// Used only when the user doesn't allow location access.
export const FALLBACK_COORDS = { lat: 24.345942, lon: 54.539434 };
