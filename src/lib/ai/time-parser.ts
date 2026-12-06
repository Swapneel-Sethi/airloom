import type { CopilotContext, CopilotWindow } from "./context";

export interface ExplicitTime {
  hour: number;
  minute: number;
  label: string;
}

/**
 * Extract the start and end hour from a window label such as
 * "06:00 to 11:00" or "Tomorrow, 06:00 to 11:00".
 */
function labelHours(label: string): { start: number; end: number } | null {
  const match = label.match(/(\d{1,2}):\d{2}\s+to\s+(\d{1,2}):\d{2}/);
  if (!match) return null;
  return { start: Number(match[1]), end: Number(match[2]) };
}

/**
 * Parse explicit clock times from user questions.
 * Supports formats: "6 pm", "6:00 pm", "18:00", "5 pm", "7:30 pm", "at 6", "around 6 pm", etc.
 */
export function parseExplicitTime(question: string): ExplicitTime | null {
  const normalized = question.toLowerCase();

  // Check for evening/night context to infer PM for 1-12 hour values
  const isEveningContext = /\b(tonight|evening|night)\b/.test(normalized);

  // Pattern: "at 6", "around 6", "at 6 pm", "around 6 pm", "6 pm", "6:00 pm", "18:00", "18", "7:30 pm"
  const patterns = [
    // "at 6 pm", "around 6 pm", "at 6:00 pm", "6 pm", "6:00 pm"
    /\b(?:at|around)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/,
    // "6 pm", "6:00 pm", "7:30 pm"
    /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/,
    // "18:00" standalone (24-hour with minutes)
    /\b(\d{1,2}):(\d{2})\b/,
    // "at 18", "at 6" (bare hour with at/around) - check evening context for 1-12
    /\b(?:at|around)\s+(\d{1,2})(?::(\d{2}))?\b/,
    // "18" standalone (24-hour without minutes) - only if >= 13 or in evening context
    /\b(\d{1,2})\b/,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) {
      let hour = parseInt(match[1], 10);
      const minute = match[2] ? parseInt(match[2], 10) : 0;
      const meridiem = match[3] as "am" | "pm" | undefined;

      if (meridiem === "pm" && hour !== 12) hour += 12;
      if (meridiem === "am" && hour === 12) hour = 0;

      // Handle bare hour without meridiem
      if (!meridiem) {
        // If hour is 13-23, it's 24-hour format
        // If hour is 1-12 and evening context, treat as PM
        // If hour is 1-12 and no evening context, ambiguous - skip this pattern
        if (hour >= 13 && hour <= 23) {
          // 24-hour format, keep as is
        } else if (hour >= 1 && hour <= 12) {
          if (isEveningContext) {
            hour += 12; // Treat as PM
          } else {
            continue; // Ambiguous, try next pattern
          }
        } else if (hour === 0) {
          // Midnight, keep as 0
        } else {
          continue; // Invalid hour
        }
      }

      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        const label = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
        return { hour, minute, label };
      }
    }
  }

  return null;
}

/**
 * Evaluate a user-requested outdoor time against verified forecast data.
 */
export function evaluateRequestedOutdoorTime(
  requestedHour: number,
  requestedMinute: number,
  context: CopilotContext
): {
  requestedTimeLabel: string;
  requestedDay: "today" | "tomorrow";
  requestedPm25: number | null;
  requestedAqi: number | null;
  isWithinBestWindow: boolean;
  isWithinEveningWindow: boolean;
  bestWindow: CopilotWindow | null;
  eveningWindow: CopilotWindow | null;
} {
  // A clock time that already passed today is answered for its next occurrence.
  const requestedDay: "today" | "tomorrow" =
    requestedHour < context.currentHour ? "tomorrow" : "today";
  const clock = `${String(requestedHour).padStart(2, "0")}:${String(requestedMinute).padStart(2, "0")}`;
  const requestedTimeLabel =
    requestedDay === "tomorrow" ? `Tomorrow ${clock}` : clock;

  // Check if requested time falls within best window
  let isWithinBestWindow = false;
  let requestedPm25: number | null = null;
  let requestedAqi: number | null = null;

  const bestRange = context.bestWindow
    ? labelHours(context.bestWindow.label)
    : null;
  if (context.bestWindow && context.bestWindow.day === requestedDay && bestRange) {
    isWithinBestWindow =
      requestedHour >= bestRange.start && requestedHour < bestRange.end;
  }

  // Check evening window
  let isWithinEveningWindow = false;
  const eveningRange = context.eveningWindow
    ? labelHours(context.eveningWindow.label)
    : null;
  if (
    context.eveningWindow &&
    context.eveningWindow.day === requestedDay &&
    eveningRange
  ) {
    isWithinEveningWindow =
      requestedHour >= eveningRange.start && requestedHour < eveningRange.end;
    requestedPm25 = context.eveningWindow.pm25;
    requestedAqi = context.eveningWindow.aqi;
  }

  // Also check morning/afternoon/tonight windows for the specific hour
  const windows = [
    { name: "morning", window: context.morningWindow },
    { name: "afternoon", window: context.afternoonWindow },
    { name: "evening", window: context.eveningWindow },
    { name: "tonight", window: context.tonightWindow },
  ];

  for (const { window } of windows) {
    if (!window || window.day !== requestedDay) continue;
    const range = labelHours(window.label);
    if (!range) continue;
    if (requestedHour >= range.start && requestedHour < range.end) {
      requestedPm25 = window.pm25;
      requestedAqi = window.aqi;
      break;
    }
  }

  return {
    requestedTimeLabel,
    requestedDay,
    requestedPm25,
    requestedAqi,
    isWithinBestWindow,
    isWithinEveningWindow,
    bestWindow: context.bestWindow,
    eveningWindow: context.eveningWindow,
  };
}