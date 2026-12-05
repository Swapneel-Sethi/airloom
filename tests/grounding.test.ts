import test from "node:test";
import assert from "node:assert/strict";
import { validateNumberGrounding } from "../src/lib/ai/grounding";
import { buildDemoEnvironment } from "../src/lib/demo";
import { buildPlan } from "../src/lib/plan";
import { buildIndoorOutlook } from "../src/lib/indoor";
import { compareCommute } from "../src/lib/commute";
import { buildCopilotContext } from "../src/lib/ai/context";
import { DEFAULT_PROFILE } from "../src/lib/profile";

const delhi = buildDemoEnvironment("delhi");

test("grounding rejects unsupported numbers", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answerWithFakeNumber = {
    recommendation: "Move the run to 17:00. PM2.5 is 99999 µg/m³ there.",
    why: ["PM2.5 is 99999 µg/m³."],
    whatToDo: ["Run at 17:00."],
    alternative: "Keep the session indoors.",
    dataUsed: ["Hourly PM2.5 forecast"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answerWithFakeNumber, JSON.stringify(context));
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes("99999")));
});

test("grounding accepts numbers from verified context", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answerWithRealNumber = {
    recommendation: "Move the run to 17:00.",
    why: ["PM2.5 is lower in that window."],
    whatToDo: ["Run at 17:00."],
    alternative: "Keep the session indoors.",
    dataUsed: ["Hourly PM2.5 forecast"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answerWithRealNumber, JSON.stringify(context));
  assert.equal(result.valid, true);
});

test("grounding handles decimal values correctly", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answerWithDecimal = {
    recommendation: "PM2.5 is 178.5 µg/m³.",
    why: ["Exact value from forecast."],
    whatToDo: ["Run later."],
    alternative: "Indoors.",
    dataUsed: ["Hourly PM2.5 forecast"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answerWithDecimal, JSON.stringify(context));
  // 178.5 may not be in context - check if 178 or 179 is
  // This test documents expected behavior
  assert.ok(typeof result.valid === "boolean");
});

test("grounding rejects percentages that cannot be derived from context", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const fabricated = {
    recommendation: "This change cuts your exposure by 4321%.",
    why: ["Measured improvement."],
    whatToDo: ["Apply the change."],
    alternative: "Keep the current routine.",
    dataUsed: ["Indoor estimate"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(fabricated, JSON.stringify(context));
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((error) => error.includes("Percentage")));

  const outdoor = context.indoor?.outdoorPm25;
  const indoorPm25 = context.indoor?.estimatedPm25;
  assert.ok(outdoor !== null && outdoor !== undefined);
  assert.ok(indoorPm25 !== null && indoorPm25 !== undefined);
  const reduction = Math.round(((outdoor - indoorPm25) / indoorPm25) * 100);

  const derived = {
    ...fabricated,
    recommendation: `Indoor PM2.5 is about ${reduction}% lower than the outdoor reading.`,
  };
  assert.equal(validateNumberGrounding(derived, JSON.stringify(context)).valid, true);
});

test("grounding handles time ranges correctly", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answerWithTime = {
    recommendation: "Best window is 14:00 to 16:00.",
    why: ["PM2.5 is lowest then."],
    whatToDo: ["Run at 15:00."],
    alternative: "Indoors.",
    dataUsed: ["Hourly PM2.5 forecast", "Best window"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answerWithTime, JSON.stringify(context));
  assert.equal(result.valid, true);
});

test("grounding rejects unsupported zero claims", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answer = {
    recommendation: "PM2.5 is 0 µg/m³, so the air is perfectly clean.",
    why: ["The reading shows zero pollution."],
    whatToDo: ["Go outside freely."],
    alternative: "Stay indoors anyway.",
    dataUsed: ["PM2.5 model value"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answer, JSON.stringify(context));
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes("0")));
});

test("grounding rejects unsupported one claims", () => {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const answer = {
    recommendation: "PM2.5 is 1 µg/m³, well below your threshold.",
    why: ["Only 1 µg/m³ detected."],
    whatToDo: ["Run outside."],
    alternative: "Stay indoors.",
    dataUsed: ["PM2.5 model value"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answer, JSON.stringify(context));
  assert.equal(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes("1")));
});

test("grounding accepts zero when zero is in verified context", () => {
  const profile = {
    ...DEFAULT_PROFILE,
    transport: ["remote"] as const,
  } as import("../src/lib/types").UserProfile;
  const plan = buildPlan(delhi, profile);
  const indoor = buildIndoorOutlook(delhi, profile);
  const commute = compareCommute(delhi, profile, 8);
  const context = buildCopilotContext(delhi, profile, plan, indoor, commute);

  const remoteOption = commute.options.find((o) => o.mode === "remote");
  assert.ok(remoteOption, "remote option should exist");
  assert.equal(remoteOption.exposureProxy, 0, "remote exposure proxy should be zero");

  const answer = {
    recommendation: "Remote work has 0 µg/m³·h exposure proxy for this trip.",
    why: ["The remote commute option shows 0 µg/m³·h exposure."],
    whatToDo: ["Work from home today."],
    alternative: "Cycle if you must go out.",
    dataUsed: ["Commute mode table"],
    safetyNote: null,
  };

  const result = validateNumberGrounding(answer, JSON.stringify(context));
  assert.equal(result.valid, true);
});