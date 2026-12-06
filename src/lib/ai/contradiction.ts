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
 * Map a transport phrase to the canonical transport option value.
 */
function modeFromTerm(term: string): string | null {
  const normalized = term.toLowerCase();
  if (/\b(car|vehicle|driv\w*)\b/.test(normalized)) return "car";
  if (/\b(scooter|motorcycle|motor bike|two[- ]wheeler)\b/.test(normalized)) {
    return "two-wheeler";
  }
  if (/\b(cycle|bicycle|bike)\b/.test(normalized)) return "cycle";
  if (/\b(bus|metro|public transport|train)\b/.test(normalized)) return "transit";
  if (/\b(walk\w*)\b/.test(normalized)) return "walk";
  return null;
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
  const transportErrors: string[] = [];
  const checkMode = (mode: string) => {
    const label = TRANSPORT_OPTIONS.find((option) => option.value === mode)?.label;
    if (!label) return;
    if (!context.profile.transport.some((item) => item === label)) {
      transportErrors.push(
        `Transport mode "${label}" recommended but not selected in the profile`,
      );
    }
  };

  const transportVerb =
    "(?:take|takes|use|using|choose|choosing|switch to|go by|travel by|commute by|recommend|prefer)";
  const modeByWord: Array<[RegExp, string]> = [
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+|a\\s+)?(?:bus|metro|metro train|public transport|train|transit)\\b`, "i"), "transit"],
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+|a\\s+)?(?:car|vehicle|drive|driving)\\b`, "i"), "car"],
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+|a\\s+)?(?:two[- ]wheeler|scooter|motorcycle|motor bike)\\b`, "i"), "two-wheeler"],
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+|a\\s+)?(?:cycle|bicycle|bike|cycling)\\b`, "i"), "cycle"],
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+|a\\s+)?(?:walk|walking)\\b`, "i"), "walk"],
    [new RegExp(`\\b${transportVerb}\\s+(?:the\\s+)?(?:remote work|work from home|wfh)\\b`, "i"), "remote"],
  ];
  for (const [pattern, mode] of modeByWord) {
    if (pattern.test(text)) checkMode(mode);
  }

  // Endorsements without an explicit verb: "the car would be the best option".
  const endorsement =
    /\b(car|vehicle|driv\w+|scooter|motorcycle|motor bike|two[- ]wheeler|cycle|bicycle|bike|bus|metro|public transport|train|walk\w*)\b([^.]{0,40}?)\b(would be|is|remains)\b([^.]{0,25}?)\b(best|better|preferred|recommended)\b/gi;
  for (const match of text.matchAll(endorsement)) {
    const mode = modeFromTerm(match[1]);
    if (!mode) continue;
    const bridge = `${match[2]} ${match[3]} ${match[4]}`;
    if (
      /\b(?:not|never|n't|avoid|without|rather than|instead of)\b/i.test(bridge)
    ) {
      continue;
    }
    checkMode(mode);
  }

  // Imperative recommendations: "Drive to work.", "Walk there.".
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if (/^\s*(?:do not|don't|never|avoid)\b/i.test(sentence)) continue;
    const imperative = sentence.match(
      /^\s*(?:please\s+)?(drive|driving|walk|walking|cycle|cycling|bike|biking|ride|riding)\b([^.]*)/i,
    );
    if (!imperative) continue;
    const rest = imperative[2] ?? "";
    if (
      /^\s*(?:is|was|are|were|can|could|may|might|would|should|seems|looks|remains|means|helps)\b/i.test(
        rest,
      )
    ) {
      continue;
    }
    const mode = modeFromTerm(`${imperative[1]} ${rest}`);
    if (mode) checkMode(mode);
  }

  errors.push(...transportErrors);

  return { valid: errors.length === 0, errors };
}
