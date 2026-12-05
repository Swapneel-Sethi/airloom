import { matchIntent } from "../src/lib/ai/fallback/intent";

/**
 * Test adapter over the production intent matcher. Keeping this thin stops the
 * test suite from drifting away from the routing rules it claims to cover.
 */
export function matchIntentForTest(normalized: string): { name: string } | null {
  const match = matchIntent(normalized);
  return match.intent ? { name: match.intent } : null;
}
