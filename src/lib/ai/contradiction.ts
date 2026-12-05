import type { CopilotAnswer } from "../types";
import type { CopilotContext } from "./context";
import { TRANSPORT_OPTIONS } from "../constants";
import { PLANNING_THRESHOLDS } from "../profile";

const thresholdPattern = new RegExp(
  `\\b(${Object.values(PLANNING_THRESHOLDS).join("|")})\\s*(?:µg|ug)/m(?:³|3)(?!\\d)`,
  "gi",
);

/**
 * Parse a time label like "15:00 to 17:00" into start and end hours.
 */
function parseTimeRange(label: string): { startHour: number; endHour: number } | null {
  const match = label.match(/(\d{2}):\d{2}\s+to\s+(\d{2}):\d{2}/);
  if (!match) return null;
  return {
    startHour: parseInt(match[1], 10),
    endHour: parseInt(match[2], 10),
  };
}

/**
 * Check if a specific time (HH:MM) falls within a time range.
 */
function timeInRange(timeStr: string, range: { startHour: number; endHour: number }): boolean {
  const hour = parseInt(timeStr.split(":")[0], 10);
  return hour >= range.startHour && hour < range.endHour;
}

/**
 * Collect all valid time ranges from context.
 */
function getValidTimeRanges(context: CopilotContext): Array<{ label: string; startHour: number; endHour: number }> {
  const ranges: Array<{ label: string; startHour: number; endHour: number }> = [];

  const windows = [
    context.bestWindow,
    context.morningWindow,
    context.afternoonWindow,
    context.eveningWindow,
    context.tonightWindow,
  ];

  for (const window of windows) {
    if (window) {
      const parsed = parseTimeRange(window.label);
      if (parsed) {
        ranges.push({ label: window.label, ...parsed });
      }
    }
  }

  // Add plan blocks
  for (const block of context.plan) {
    const parsed = parseTimeRange(block.time);
    if (parsed) {
      ranges.push({ label: block.time, ...parsed });
    }
  }

  // Add requested time window if available
  if (context.requestedTime) {
    const hour = context.requestedTime.hour;
    ranges.push({
      label: context.requestedTime.label,
      startHour: hour,
      endHour: hour + 1,
    });
  }

  return ranges;
}

/**
 * Check if a time string (HH:MM) is contained within any valid time range from context.
 */
function isTimeInValidRanges(timeStr: string, context: CopilotContext): boolean {
  const ranges = getValidTimeRanges(context);
  for (const range of ranges) {
    if (timeInRange(timeStr, range)) {
      return true;
    }
  }
  return false;
}

/**
 * Detects contradictions between the answer and the canonical context.
 * Checks for:
 * 1. Contradictory time recommendations (answer says a time not in context)
 * 2. Contradictory PM2.5/AQI values
 * 3. Contradictory recommendations vs stated data
 * Returns an error message if contradictions found, or null.
 */
export function validateContradictions(
  answer: CopilotAnswer,
  context: CopilotContext,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const text = [
    answer.recommendation,
    ...answer.why,
    ...answer.whatToDo,
    answer.alternative,
  ].join(" ");

  // Extract time references from answer (HH:MM format)
  const timeMatches = text.match(/\d{2}:\d{2}/g) || [];

  // Check each time in answer against valid time ranges
  for (const time of timeMatches) {
    if (!isTimeInValidRanges(time, context)) {
      errors.push(`Time "${time}" not found in verified context windows`);
    }
  }

  // A "best window" claim needs a verified best window.
  if (/\bbest (?:verified )?(?:time|window)\b/i.test(text) && !context.bestWindow) {
    errors.push("Best window claimed but no verified best window exists");
  }

  // Purifier advice must match the saved home equipment.
  const mentionsPurifier = /\b(?:run|use|start|keep|switch on)\b[^.]*\bpurifier\b/i.test(text);
  if (mentionsPurifier && !context.profile.ventilation.includes("purifier")) {
    errors.push("Purifier advice given but the profile has no purifier");
  }

  // Natural ventilation advice must match the selected ventilation.
  if (
    /\bnatural ventilation\b/i.test(text) &&
    !context.profile.ventilation.includes("natural")
  ) {
    errors.push("Natural ventilation claimed but the profile did not select it");
  }

  // A stated policy threshold must match the canonical threshold.
  for (const match of text.matchAll(thresholdPattern)) {
    if (Number(match[1]) !== context.planningThreshold) {
      errors.push(
        `Threshold "${match[1]} µg/m³" contradicts the household threshold ${context.planningThreshold} µg/m³`,
      );
    }
  }

  // Transport recommendations must stay inside the selected modes.
  const modeByWord: Array<[RegExp, string]> = [
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?(?:bus|metro|train|transit)\b/i, "transit"],
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?(?:car|drive)\b/i, "car"],
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?(?:two wheeler|scooter|motorcycle)\b/i, "two-wheeler"],
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?(?:cycle|bicycle|bike)\b/i, "cycle"],
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?(?:walk|walking)\b/i, "walk"],
    [/\b(?:take|use|choose|switch to)\s+(?:the\s+)?remote work\b/i, "remote"],
  ];
  for (const [pattern, mode] of modeByWord) {
    if (!pattern.test(text)) continue;
    const label = TRANSPORT_OPTIONS.find((option) => option.value === mode)?.label;
    if (!label) continue;
    if (!context.profile.transport.some((item) => item === label)) {
      errors.push(`Transport mode "${label}" recommended but not selected in the profile`);
    }
  }

  return { valid: errors.length === 0, errors };
}