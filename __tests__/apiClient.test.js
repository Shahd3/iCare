import { ApiError, api, request } from "../src/api/client";

const reply = (status, body) =>
  Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve(body == null ? "" : JSON.stringify(body)) });

beforeEach(() => {
  global.fetch = jest.fn();
});

it("returns parsed JSON", async () => {
  fetch.mockReturnValueOnce(reply(200, { symptoms: [] }));
  await expect(request("/symptoms", { baseUrl: "http://x" })).resolves.toEqual({ symptoms: [] });
  expect(fetch.mock.calls[0][0]).toBe("http://x/symptoms");
});

it("surfaces the server's error detail", async () => {
  fetch.mockReturnValueOnce(reply(422, { detail: "Upload an image." }));
  await expect(request("/ocr/brand-info")).rejects.toMatchObject({ name: "ApiError", status: 422, message: "Upload an image." });
});

it("explains a network failure in plain words", async () => {
  fetch.mockRejectedValueOnce(new TypeError("Network request failed"));
  const err = await request("/symptoms", { baseUrl: "http://10.0.0.9:8000" }).catch((e) => e);
  expect(err).toBeInstanceOf(ApiError);
  expect(err.message).toContain("Can't reach the iCare server at http://10.0.0.9:8000");
});

it("gives up after the timeout", async () => {
  jest.useFakeTimers();
  fetch.mockImplementationOnce((_url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
  }));
  const pendingRequest = request("/slow", { timeoutMs: 1000 });
  jest.advanceTimersByTime(1000);
  await expect(pendingRequest).rejects.toThrow("took too long");
  jest.useRealTimers();
});

it("builds the pharmacy query", async () => {
  fetch.mockReturnValueOnce(reply(200, { pharmacies: [] }));
  await api.nearbyPharmacies({ lat: 24.3, lon: 54.5 });
  expect(fetch.mock.calls[0][0]).toMatch(/\/pharmacy\/nearby\?lat=24.3&lon=54.5&radius=3000$/);
});

it("posts symptoms as JSON", async () => {
  fetch.mockReturnValueOnce(reply(200, { top: [] }));
  await api.predict(["cough"]);
  const [, init] = fetch.mock.calls[0];
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toEqual({ symptoms: ["cough"] });
  expect(init.headers["Content-Type"]).toBe("application/json");
});
