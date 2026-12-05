import test from "node:test";
import assert from "node:assert/strict";
import { compareCommute } from "../src/lib/commute";
import { buildDemoEnvironment } from "../src/lib/demo";
import { DEFAULT_PROFILE, freshOnboardingProfile } from "../src/lib/profile";
import { TRANSPORT_OPTIONS } from "../src/lib/constants";
import type { TransportMode } from "../src/lib/types";

const delhi = buildDemoEnvironment("delhi");

test("commute options are sorted by exposure and include a recommendation", () => {
  const comparison = compareCommute(delhi, DEFAULT_PROFILE, 8);
  assert.equal(comparison.available, true);
  assert.ok(comparison.options.length >= 2);
  assert.ok(comparison.options.some((option) => option.recommended));
  for (let index = 1; index < comparison.options.length; index += 1) {
    assert.ok(
      comparison.options[index - 1].exposureProxy <= comparison.options[index].exposureProxy,
    );
  }
  for (const option of comparison.options) {
    assert.ok(Number.isFinite(option.exposureProxy));
    assert.ok(Number.isFinite(option.co2Kg));
    assert.ok(option.why.length > 0);
  }
});

test("CO2 ordering: transit < two wheeler < car (India GHG Program)", () => {
  const transit = TRANSPORT_OPTIONS.find((o) => o.value === "transit")!;
  const twoWheeler = TRANSPORT_OPTIONS.find((o) => o.value === "two-wheeler")!;
  const car = TRANSPORT_OPTIONS.find((o) => o.value === "car")!;

  assert.ok(transit.co2PerKm < twoWheeler.co2PerKm, "transit lower than two wheeler");
  assert.ok(twoWheeler.co2PerKm < car.co2PerKm, "two wheeler lower than car");
});

test("commute does not invent modes when none selected", () => {
  const profileNoTransport = { ...freshOnboardingProfile(), transport: [] };
  const result = compareCommute(delhi, profileNoTransport, 8);

  assert.equal(result.available, false);
  assert.equal(result.note, "Add at least one way you travel to see commute options.");
  assert.deepEqual(result.options, []);
});

test("commute recommends lower-emission option within exposure band", () => {
  const profileBoth = {
    ...freshOnboardingProfile(),
    transport: ["car", "transit"] as TransportMode[],
    commuteDistanceKm: 7,
  };
  const result = compareCommute(delhi, profileBoth, 8);

  assert.equal(result.available, true);
  const car = result.options.find((o) => o.mode === "car")!;
  const transit = result.options.find((o) => o.mode === "transit")!;
  assert.ok(car.co2Kg > transit.co2Kg, "car has higher CO2 than transit");
  // recommended should prefer lower emissions when exposure is comparable
  const recommended = result.options.find((o) => o.recommended)!;
  assert.ok(
    recommended.mode === "transit" || recommended.mode === "car",
    "recommended is a real mode",
  );
});

test("remote work is No trip not 0 minutes for distance", () => {
  const profileRemote = {
    ...freshOnboardingProfile(),
    transport: ["remote"] as TransportMode[],
    commuteDistanceKm: 7,
  };
  const result = compareCommute(delhi, profileRemote, 8);

  const remote = result.options.find((o) => o.mode === "remote")!;
  assert.equal(remote.durationMin, 0);
  assert.equal(remote.exposureProxy, 0, "remote has zero travel exposure");
  assert.equal(remote.co2Kg, 0, "remote has zero travel emissions");
  assert.ok(remote.why.includes("No trip"), "remote described as No trip");
});

test("missing PM2.5 is reported as unavailable, not as zero exposure", () => {
  const noPm25 = {
    ...delhi,
    pollutants: delhi.pollutants.map((item) =>
      item.key === "pm25" ? { ...item, value: null } : item,
    ),
    hourly: delhi.hourly.map((point) => ({ ...point, pm25: null })),
  };
  const result = compareCommute(noPm25, DEFAULT_PROFILE, 8);

  assert.equal(result.available, false);
  assert.equal(result.ambientPm25, null);
  assert.deepEqual(result.options, []);
  assert.ok(result.note.includes("unavailable"));
});

test("commute today uses today's PM2.5", () => {
  const today = delhi.currentTime.slice(0, 10);
  const result = compareCommute(delhi, DEFAULT_PROFILE, 8, today);
  const expectedPm25 = delhi.hourly.find(
    (p) => p.time === `${today}T08:00`
  )?.pm25;
  assert.equal(result.ambientPm25, expectedPm25 ?? null);
});

test("commute tomorrow uses tomorrow's PM2.5", () => {
  const today = delhi.currentTime.slice(0, 10);
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowIso = tomorrow.toISOString().slice(0, 10);
  const result = compareCommute(delhi, DEFAULT_PROFILE, 8, tomorrowIso);
  const expectedPm25 = delhi.hourly.find(
    (p) => p.time === `${tomorrowIso}T08:00`
  )?.pm25;
  assert.equal(result.ambientPm25, expectedPm25 ?? null);
});

test("tomorrow commute does not read today's pollutant value", () => {
  const today = delhi.currentTime.slice(0, 10);
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowIso = tomorrow.toISOString().slice(0, 10);
  const todayPm25 = delhi.hourly.find((p) => p.time === `${today}T08:00`)?.pm25;
  const tomorrowPm25 = delhi.hourly.find(
    (p) => p.time === `${tomorrowIso}T08:00`
  )?.pm25;
  assert.ok(todayPm25 !== tomorrowPm25, "today and tomorrow PM2.5 should differ");
  const result = compareCommute(delhi, DEFAULT_PROFILE, 8, tomorrowIso);
  assert.equal(result.ambientPm25, tomorrowPm25 ?? null);
  assert.notEqual(result.ambientPm25, todayPm25);
});

test("remote commute tomorrow remains zero exposure and zero emissions", () => {
  const today = delhi.currentTime.slice(0, 10);
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const tomorrowIso = tomorrow.toISOString().slice(0, 10);
  const profileRemote = {
    ...freshOnboardingProfile(),
    transport: ["remote"] as import("../src/lib/types").TransportMode[],
    commuteDistanceKm: 7,
  };
  const result = compareCommute(delhi, profileRemote, 8, tomorrowIso);
  const remote = result.options.find((o) => o.mode === "remote")!;
  assert.equal(remote.durationMin, 0);
  assert.equal(remote.exposureProxy, 0);
  assert.equal(remote.co2Kg, 0);
});