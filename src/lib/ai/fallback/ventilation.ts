import type { CopilotAnswer } from "@/lib/types";
import type { CopilotContext } from "@/lib/ai/context";
import { formatNumber } from "@/lib/format";
import { baseDataUsed, getThreshold } from "./helpers";

export function ventilationAnswer(context: CopilotContext): CopilotAnswer {
  const indoor = context.indoor;
  const outdoor = indoor.outdoorPm25;
  const inside = indoor.estimatedPm25;
    const hasPurifier = context.profile.ventilation.includes("purifier");
  const { value: threshold } = getThreshold(context);

  if (outdoor === null) {
    return {
      recommendation: "Keep windows closed until a reading is available.",
      why: ["There is no PM2.5 value for this location right now."],
      whatToDo: [
        "Refresh the reading.",
        hasPurifier
          ? "Run the purifier if the room needs it."
          : "Keep the occupied room closed for now.",
      ],
      alternative: "Brief ventilation after cooking only.",
      dataUsed: ["Provider status"],
      safetyNote: null,
    };
  }

  if (indoor.ventilationWindow) {
    return {
      recommendation: `Ventilate between ${indoor.ventilationWindow}.`,
      why: [
        `Outdoor PM2.5 is ${formatNumber(outdoor, 0)} µg/m³ now${inside !== null ? `, and your indoor estimate is ${formatNumber(inside, 0)} µg/m³` : ""}.`,
        `The two hour average in ${indoor.ventilationWindow} is the lowest of the day.`,
      ],
      whatToDo: [
        "Open opposite windows for 10 to 20 minutes.",
        "Close them when the exchange is done.",
        hasPurifier
          ? "Run the purifier afterwards in the room you use."
          : "Keep the room closed after the exchange.",
      ],
      alternative: "If you cook today, ventilate right after cooking instead.",
      dataUsed: [...baseDataUsed(context), "Indoor infiltration model"],
      safetyNote: null,
    };
  }

  return {
    recommendation: "Keep windows closed today.",
    why: [
      `Outdoor PM2.5 is ${formatNumber(outdoor, 0)} µg/m³.`,
      context.bestWindow
        ? `The lowest two hour window is ${context.bestWindow.label} at ${formatNumber(context.bestWindow.pm25, 0)} µg/m³, still above the ${threshold} µg/m³ ventilation threshold.`
        : `No verified two hour window falls below the ${threshold} µg/m³ ventilation threshold.`,
      inside !== null
        ? `With your setup the indoor estimate is ${formatNumber(inside, 0)} µg/m³.`
        : "An indoor estimate is unavailable without a PM2.5 reading.",
    ],
    whatToDo: [
      "Close windows and balcony doors before the evening peak.",
      hasPurifier
        ? "Run the purifier in the occupied room with the door closed."
        : "Keep the occupied room closed and use the kitchen extractor while cooking.",
      "Use the kitchen extractor while cooking.",
    ],
    alternative: "Short ventilation after cooking, then close up again.",
    dataUsed: [...baseDataUsed(context), "Indoor infiltration model"],
    safetyNote: null,
  };
}