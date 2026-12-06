import test from "node:test";
import assert from "node:assert/strict";
import { clamp } from "../src/lib/format";
import { fetchLiveEnvironment } from "../src/lib/environment";

test("clamp helper keeps values within bounds", () => {
  assert.equal(clamp(0.5, 0.5, 80), 0.5);
  assert.equal(clamp(12, 0.5, 80), 12);
  assert.equal(clamp(100, 0.5, 80), 80);
  assert.equal(clamp(-5, 0.5, 80), 0.5);
});

test("live environment survives an all-null provider response", async () => {
  const originalFetch = globalThis.fetch;
  const date = "2026-12-06";
  const times = Array.from(
    { length: 24 },
    (_, hour) => `${date}T${String(hour).padStart(2, "0")}:00`,
  );

  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("air-quality")) {
      return {
        ok: true,
        json: async () => ({
          utc_offset_seconds: 19800,
          current: {
            time: `${date}T14:00`,
            pm2_5: null,
            pm10: null,
            nitrogen_dioxide: null,
            sulphur_dioxide: null,
            ozone: null,
            carbon_monoxide: null,
          },
          hourly: {
            time: times,
            pm2_5: times.map(() => null),
            pm10: times.map(() => null),
          },
        }),
      };
    }
    throw new Error("weather unavailable");
  }) as typeof fetch;

  try {
    const environment = await fetchLiveEnvironment({
      name: "Null Response Test",
      country: "",
      latitude: 12.345,
      longitude: 67.891,
      timezone: "Asia/Kolkata",
    });

    assert.equal(environment.aqi, null);
    assert.equal(environment.today, null);
    assert.equal(environment.pollutants.length, 0);
    assert.equal(environment.hourly.length, 24);
    assert.ok(
      environment.limitations.some((item) =>
        item.includes("No hourly PM2.5 values were returned"),
      ),
      environment.limitations.join(" | "),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});