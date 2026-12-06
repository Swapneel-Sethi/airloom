import type { CopilotAnswer } from "@/lib/types";
import type { CopilotContext } from "@/lib/ai/context";
import { formatNumber } from "@/lib/format";
import { pm25, baseDataUsed, getThreshold } from "./helpers";

export function bestTimeAnswer(context: CopilotContext): CopilotAnswer {
  const best = context.bestWindow;
  const value = pm25(context);
  if (value === null) {
    return {
      recommendation: "Hold outdoor activity until a PM2.5 reading is available.",
      why: [
        "The provider did not return a usable PM2.5 value for this location.",
        "Airloom needs a verified hourly reading before it can judge outdoor exposure.",
      ],
      whatToDo: ["Refresh the reading.", "Keep the session indoors for now."],
      alternative: "An indoor session at home with the room closed.",
      dataUsed: ["Location", "Provider status"],
      safetyNote: null,
    };
  }

  if (!best) {
    return {
      recommendation:
        "No verified window remains today, so Airloom cannot recommend an outdoor slot yet.",
      why: [
        "Every verified two hour window in today's forecast has already passed.",
        "The next forecast refresh brings tomorrow's windows.",
      ],
      whatToDo: [
        "Refresh the reading after the next forecast update.",
        "Keep the session indoors for now.",
      ],
      alternative: "An indoor session at home with the room closed.",
      dataUsed: ["Location", "Provider status"],
      safetyNote: null,
    };
  }

  // Use canonical planning threshold from context
  const { value: threshold } = getThreshold(context);
  const recommended = value > threshold && best.pm25 < value * 0.85;
  const alternatives = [
    context.morningWindow,
    context.afternoonWindow,
    context.eveningWindow,
    context.tonightWindow,
  ]
    .filter((window): window is NonNullable<typeof window> => Boolean(window))
    .filter((window) => window.label !== best.label)
    .sort((a, b) => a.pm25 - b.pm25);
  const bestMatch = best.label.match(/(\d{2}):\d{2}\s+to\s+(\d{2}):\d{2}/);
  const bestStart = bestMatch ? Number(bestMatch[1]) : null;
  const bestEnd = bestMatch ? Number(bestMatch[2]) : null;
  const nonOverlapping = alternatives.filter((window) => {
    if (bestStart === null || bestEnd === null) return false;
    const match = window.label.match(/(\d{2}):\d{2}\s+to\s+(\d{2}):\d{2}/);
    if (!match) return false;
    const start = Number(match[1]);
    const end = Number(match[2]);
    return end <= bestStart || start >= bestEnd;
  });
  const nextBest = (nonOverlapping.length > 0 ? nonOverlapping : alternatives)[0] ?? null;

  return {
    recommendation: recommended
      ? `The best verified time to go outside is ${best.label}.`
      : `The lowest pollution window is ${best.label}, but current PM2.5 is already below the planning threshold.`,
    why: [
      `Current PM2.5 is ${formatNumber(value, 0)} µg/m³ with AQI ${context.aqi?.value ?? "unavailable"}.`,
      `The lowest two hour average is ${formatNumber(best.pm25, 0)} µg/m³ in the ${best.label} window.`,
      `Your household planning threshold is ${threshold} µg/m³.`,
    ],
    whatToDo: [
      recommended
        ? `Plan outdoor activity during ${best.label} for the lowest exposure.`
        : `Current conditions are acceptable; ${best.label} remains the optimal window.`,
      "Keep sessions short and choose routes away from main roads.",
    ],
    alternative: nextBest
      ? `If ${best.label} does not work, the next lowest verified window is ${nextBest.label} at ${formatNumber(nextBest.pm25, 0)} µg/m³.`
      : "No other verified window is available.",
    dataUsed: [...baseDataUsed(context), "Household sensitivity", "Hourly PM2.5 forecast"],
    safetyNote: null,
  };
}