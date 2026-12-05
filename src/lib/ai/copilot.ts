import { buildDemoEnvironment } from "../demo";
import { fetchLiveEnvironment } from "../environment";
import { buildIndoorOutlook } from "../indoor";
import { buildPlan } from "../plan";
import { compareCommute } from "../commute";
import { resolveDate } from "../plan/helpers";
import type {
  CommuteComparison,
  CopilotAnswer,
  CopilotMeta,
  Environment,
  IndoorOutlook,
  UserProfile,
} from "../types";
import { buildCopilotContext, type CopilotContext } from "./context";
import { ProviderRegistry } from "./providers/registry";
import { PROMPT_VERSION } from "./schema";

export interface CopilotResult {
  answer: CopilotAnswer;
  meta: CopilotMeta;
  context: CopilotContext;
  environment: Environment;
}

export async function loadEnvironmentForProfile(
  profile: UserProfile,
): Promise<Environment> {
  if (profile.dataMode === "demo" || !profile.location) {
    return buildDemoEnvironment(profile.demoCity);
  }
  return fetchLiveEnvironment(profile.location);
}

export async function runCopilot(
  question: string,
  profile: UserProfile,
): Promise<CopilotResult> {
  const environment = await loadEnvironmentForProfile(profile);
  const plan = buildPlan(environment, profile);
  const indoor: IndoorOutlook = buildIndoorOutlook(environment, profile);
  const commuteHour = Number(profile.commuteTime.slice(0, 2));
  const currentHour = Number(environment.currentTime.slice(11, 13));
  const today = environment.currentTime.slice(0, 10);
  const commuteDate = resolveDate(commuteHour, commuteHour + 1, currentHour, today);
  const commute: CommuteComparison = compareCommute(
    environment,
    profile,
    commuteHour,
    commuteDate,
  );
  const context = buildCopilotContext(environment, profile, plan, indoor, commute);

  const startedAt = Date.now();

  const registry = new ProviderRegistry();
  const result = await registry.generate({
    question,
    context,
  });

  return {
    answer: result.answer,
    meta: {
      provider: result.provider as "gemini" | "rules" | "nemotron",
      model: result.model,
      fallbackReason: result.fallbackReason,
      promptVersion: PROMPT_VERSION,
      latencyMs: Date.now() - startedAt,
    },
    context,
    environment,
  };
}
