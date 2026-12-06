// Every call to the iCare backend goes through here: one base URL, one
// timeout, and one error type the screens can show to the user.

import { API_BASE_URL, CHAT_TIMEOUT_MS, PHARMACY_TIMEOUT_MS, REQUEST_TIMEOUT_MS, SCAN_TIMEOUT_MS } from "../config";

export class ApiError extends Error {
  constructor(message, { status = null, cause } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.cause = cause;
  }
}

export async function request(path, { method = "GET", body, headers, timeoutMs = REQUEST_TIMEOUT_MS, baseUrl = API_BASE_URL } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { Accept: "application/json", ...headers },
      body,
      signal: controller.signal,
    });
  } catch (e) {
    const timedOut = e?.name === "AbortError";
    throw new ApiError(
      timedOut
        ? "The server took too long to answer. Please try again."
        : `Can't reach the iCare server at ${baseUrl}. Check your connection.`,
      { cause: e }
    );
  } finally {
    clearTimeout(timer);
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const detail = typeof data?.detail === "string" ? data.detail : null;
    throw new ApiError(detail || `The server returned an error (${res.status}).`, { status: res.status });
  }
  return data;
}

const json = (value) => ({
  body: JSON.stringify(value),
  headers: { "Content-Type": "application/json" },
});

export const api = {
  // Medication assistant: { answer, answerable, sources: [{ drug, section, text, ... }], disclaimer }
  // history: earlier messages, oldest first, as [{ role: "user" | "assistant", content }],
  // so the assistant understands follow-ups like "can I take it at night?".
  chat: (question, history = []) =>
    request("/chat", { method: "POST", ...json({ question, history }), timeoutMs: CHAT_TIMEOUT_MS }),

  scanLabel: (imageUri) => {
    const form = new FormData();
    form.append("file", { uri: imageUri, name: "scan.jpg", type: "image/jpeg" });
    return request("/ocr/brand-info", { method: "POST", body: form, timeoutMs: SCAN_TIMEOUT_MS });
  },

  nearbyPharmacies: ({ lat, lon, radius = 3000 }) => {
    const params = new URLSearchParams({ lat: String(lat), lon: String(lon), radius: String(radius) });
    return request(`/pharmacy/nearby?${params}`, { timeoutMs: PHARMACY_TIMEOUT_MS });
  },
};
