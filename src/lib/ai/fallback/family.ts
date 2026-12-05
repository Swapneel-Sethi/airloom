import type { CopilotAnswer } from "@/lib/types";
import type { CopilotContext } from "@/lib/ai/context";
import { formatNumber } from "@/lib/format";
import { pm25, householdPhrase, baseDataUsed, getThreshold } from "./helpers";

export function familyAnswer(context: CopilotContext): CopilotAnswer {
  const value = pm25(context);
  const { value: threshold } = getThreshold(context);
  const hasPurifier = context.profile.ventilation.includes("purifier");
  const hasNatural = context.profile.ventilation.includes("natural");
  const hasMechanical = context.profile.ventilation.includes("mechanical");

  const indoorAction = hasPurifier
    ? "Run the purifier in the room where the household spends the evening."
    : hasMechanical
      ? "Keep the mechanical ventilation running with its filter fitted."
      : hasNatural
        ? "Keep windows closed through the evening peak."
        : "Keep the occupied rooms closed where outdoor dust can enter.";

  return {
    recommendation: `Set the household routine around the ${context.bestWindow?.label ?? "lowest verified"} window and keep indoor air protected.`,
    why: [
      value !== null
        ? `PM2.5 is ${formatNumber(value, 0)} µg/m³, with AQI ${context.aqi?.value ?? "unavailable"}.`
        : "PM2.5 is unavailable for this location right now.",
      `Your household profile includes ${householdPhrase(context)}.`,
      `Airloom applies a ${context.profile.sensitivity} threshold of ${threshold} µg/m³ because of the selected sensitivities.`,
    ],
    whatToDo: [
      context.bestWindow
        ? `Plan outdoor time between ${context.bestWindow.label}.`
        : "Keep outdoor time short today.",
      indoorAction,
      "Watch for symptoms and follow a clinician's advice for any health concern.",
    ],
    alternative: "A shorter outdoor session in the low window instead of a full outing.",
    dataUsed: [...baseDataUsed(context), "Household profile", "Indoor infiltration model"],
    safetyNote: null,
  };
}