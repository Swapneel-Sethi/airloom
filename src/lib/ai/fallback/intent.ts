import type { CopilotContext } from "@/lib/ai/context";
import type { CopilotAnswer } from "@/lib/types";

import { isAcuteHealthScenario, acuteHealthAnswer, safetyNote } from "./safety";
import { parseExplicitTime } from "../time-parser";
import { activityAnswer, outdoorActivityAnswer } from "./activity";
import { ventilationAnswer } from "./ventilation";
import { commuteAnswer } from "./commute";
import { indoorAnswer } from "./indoor";
import { familyAnswer } from "./family";
import { swapsAnswer } from "./swaps";
import { bestTimeAnswer } from "./best-time";
import { genericAnswer } from "./generic";

function remoteWorkAnswer(context: CopilotContext): CopilotAnswer {
  if (context.profile.transport.includes("Remote work")) {
    return commuteAnswer(context);
  }
  return {
    recommendation: "Remote work is not in your saved commute modes, so Airloom cannot compare it for you.",
    why: [
      "The assistant only recommends modes you selected in your profile.",
      "Your saved commute modes are the ones used for the exposure comparison.",
    ],
    whatToDo: [
      "Open settings and add Remote work if it is realistic for your role.",
      "Keep the saved commute plan until then.",
    ],
    alternative: context.bestWindow
      ? `If you travel, use the lower pollution window near ${context.bestWindow.label}.`
      : "Keep the trip short and away from main roads.",
    dataUsed: ["Profile", "Transport mode list"],
    safetyNote: null,
  };
}

const INTENT_PATTERNS: Array<{
  name: string;
  pattern: RegExp;
  handler: (context: CopilotContext) => CopilotAnswer;
}> = [
  { name: "purifier", pattern: /\b(purifier|filter|air cleaner|hepa)\b/, handler: indoorAnswer },
  { name: "remote-work", pattern: /\b(work from home|wfh|remote work|remote)\b/, handler: remoteWorkAnswer },
  { name: "commute", pattern: /\b(commute|travel|leave|office|workplace|bus|metro|train|cab|scooter|trip|ride|drive|transport|cycle|compare)\b/, handler: commuteAnswer },
  // Best time queries take precedence over generic window and family wording.
  { name: "best-time", pattern: /\b(best time|safest time|lowest pollution|when should i go|when can i go|when to go|better than)\b/, handler: bestTimeAnswer },
  { name: "indoor-windows", pattern: /\b(window|ventilate|open|fresh air|air out)\b/, handler: ventilationAnswer },
  { name: "family", pattern: /\b(family|child|kid|school|parent|mother|baby|infant|toddler|older adult|elderly|grandparent)\b/, handler: familyAnswer },
  { name: "activity", pattern: /\b(run|jog|exercise|walk|walking|work\s?out|workout|cycle|cycling|gym|cricket|sport|session|play|playing|outside|outdoor)\b/, handler: activityAnswer },
  { name: "swaps", pattern: /\b(swap|swaps|sustain|carbon|co2|emission|impact|change mode|reduce emission|change first|what should i change)\b/, handler: swapsAnswer },
];

interface IntentMatch {
  intent: string | null;
  hasChild: boolean;
  hasActivity: boolean;
  hasTime: boolean;
  hasExplicitTime: boolean;
  requestedHour: number | null;
  requestedMinute: number | null;
}

export function matchIntent(normalized: string): IntentMatch {
  const hasChild = /\b(child|kid|kids|son|daughter|baby|toddler|infant)\b/.test(normalized);
  const hasActivity = /\b(run|jog|exercise|walk|walking|work\s?out|workout|cycle|cycling|gym|cricket|sport|session|play|playing|outside|outdoor)\b/.test(normalized);
  const hasTime = /\b(morning|afternoon|evening|tonight|night|when|what time|best time)\b/.test(normalized);

  // Check for explicit clock time
  const explicitTime = parseExplicitTime(normalized);
  const hasExplicitTime = explicitTime !== null;

  // Explicit time + activity → outdoor activity (highest priority)
  if (hasExplicitTime && hasActivity) {
    return {
      intent: "outdoor-activity",
      hasChild,
      hasActivity,
      hasTime: true,
      hasExplicitTime: true,
      requestedHour: explicitTime.hour,
      requestedMinute: explicitTime.minute,
    };
  }

  // Child + activity + time → outdoor activity (beats family)
  if (hasChild && hasActivity && hasTime) {
    return { intent: "outdoor-activity", hasChild, hasActivity, hasTime, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
  }

  // Pollution-related time queries → best-time (before activity+time)
  // e.g., "lowest pollution time", "best pollution time", "when is pollution lowest"
  const hasPollutionTime = /\b(lowest pollution|best.*pollution|safest.*pollution|pollution.*time|when.*pollution)\b/.test(normalized);
  if (hasPollutionTime && hasTime) {
    return { intent: "best-time", hasChild, hasActivity, hasTime: true, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
  }

  // Activity + time (no child) → outdoor activity
  if (hasActivity && hasTime) {
    return { intent: "outdoor-activity", hasChild, hasActivity, hasTime, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
  }

  // Window/ventilation + time → indoor windows (before best-time pattern)
  const hasWindowVent = /\b(window|ventilate|open|fresh air|air out)\b/.test(normalized);
  const hasTimeWord = /\b(when|what time|best time|tonight|evening|morning|afternoon|night|time to)\b/.test(normalized);
  if (hasWindowVent && hasTimeWord) {
    return { intent: "indoor-windows", hasChild, hasActivity, hasTime: true, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
  }

  // Check patterns in order for everything else
  for (const intent of INTENT_PATTERNS) {
    if (intent.pattern.test(normalized)) {
      return { intent: intent.name, hasChild, hasActivity, hasTime, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
    }
  }
  return { intent: null, hasChild, hasActivity, hasTime, hasExplicitTime: false, requestedHour: null, requestedMinute: null };
}

export function deterministicAnswer(
  question: string,
  context: CopilotContext,
): import("@/lib/types").CopilotAnswer {
  const normalized = question.toLowerCase();

  if (isAcuteHealthScenario(question)) {
    return acuteHealthAnswer();
  }

  const intent = matchIntent(normalized);
  let answer: import("@/lib/types").CopilotAnswer;

  if (intent.intent === "outdoor-activity") {
    answer = outdoorActivityAnswer(context, question);
  } else if (intent.intent) {
    const handler = INTENT_PATTERNS.find((p) => p.name === intent.intent)?.handler;
    if (handler) {
      answer = handler(context);
    } else {
      answer = genericAnswer(context);
    }
  } else {
    answer = genericAnswer(context);
  }

  return { ...answer, safetyNote: safetyNote(question) };
}