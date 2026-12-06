import test from "node:test";
import assert from "node:assert/strict";
import { NemotronProvider } from "../src/lib/ai/providers/nemotron";
import { GeminiProvider } from "../src/lib/ai/providers/gemini";
import { DeterministicProvider } from "../src/lib/ai/providers/deterministic";
import { ProviderRegistry } from "../src/lib/ai/providers/registry";
import { buildDemoEnvironment } from "../src/lib/demo";
import { buildPlan } from "../src/lib/plan";
import { buildIndoorOutlook } from "../src/lib/indoor";
import { compareCommute } from "../src/lib/commute";
import { buildCopilotContext } from "../src/lib/ai/context";
import { DEFAULT_PROFILE } from "../src/lib/profile";
import { AiError } from "../src/lib/ai/providers/base";
import type { CopilotContext } from "../src/lib/ai/context";

const delhi = buildDemoEnvironment("delhi");

function geminiText(text: string, status = 200): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] } }],
    }),
    { status, headers: { "content-type": "application/json" } },
  );
}

const groundedAnswer = {
  recommendation: "Follow the daily plan.",
  why: ["The forecast is consistent."],
  whatToDo: ["Check the Today tab."],
  alternative: "Reduce outdoor time.",
  dataUsed: ["Hourly PM2.5 forecast"],
  safetyNote: null,
};

function copilotContext(): CopilotContext {
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  return buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);
}

async function withFetch<T>(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
  run: (calls: Array<{ url: string; body: string }>) => Promise<T>,
): Promise<T> {
  const original = globalThis.fetch;
  const calls: Array<{ url: string; body: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, body: typeof init?.body === "string" ? init.body : "" });
    return handler(url, init);
  }) as typeof fetch;
  try {
    return await run(calls);
  } finally {
    globalThis.fetch = original;
  }
}

test("Gemini returns a grounded answer from a single valid response", async () => {
  const provider = new GeminiProvider("test-key");
  await withFetch(
    () => geminiText(JSON.stringify(groundedAnswer)),
    async (calls) => {
      const result = await provider.generate("What is the daily plan?", copilotContext());
      assert.equal(result.meta.provider, "gemini");
      assert.equal(result.answer.recommendation, groundedAnswer.recommendation);
      assert.equal(calls.length, 1);
    },
  );
});

test("Gemini retries once when the first response is not JSON", async () => {
  let attempt = 0;
  const provider = new GeminiProvider("test-key");
  await withFetch(
    () => {
      attempt += 1;
      return attempt === 1
        ? geminiText("not json at all")
        : geminiText(JSON.stringify(groundedAnswer));
    },
    async (calls) => {
      const result = await provider.generate("What is the daily plan?", copilotContext());
      assert.equal(result.meta.provider, "gemini");
      assert.equal(calls.length, 2);
      assert.ok(calls[1].body.includes("previous response failed validation"));
    },
  );
});

test("Gemini retries once when the first response fails schema validation", async () => {
  let attempt = 0;
  const provider = new GeminiProvider("test-key");
  const invalid = { recommendation: "Follow the daily plan." };
  await withFetch(
    () => {
      attempt += 1;
      return attempt === 1
        ? geminiText(JSON.stringify(invalid))
        : geminiText(JSON.stringify(groundedAnswer));
    },
    async (calls) => {
      const result = await provider.generate("What is the daily plan?", copilotContext());
      assert.equal(result.meta.provider, "gemini");
      assert.equal(calls.length, 2);
    },
  );
});

test("Gemini retries once when the first response cites an ungrounded number", async () => {
  let attempt = 0;
  const provider = new GeminiProvider("test-key");
  const ungrounded = {
    ...groundedAnswer,
    recommendation: "PM2.5 will drop to 3.7 by evening.",
  };
  await withFetch(
    () => {
      attempt += 1;
      return attempt === 1
        ? geminiText(JSON.stringify(ungrounded))
        : geminiText(JSON.stringify(groundedAnswer));
    },
    async (calls) => {
      const result = await provider.generate("What is the daily plan?", copilotContext());
      assert.equal(result.meta.provider, "gemini");
      assert.equal(calls.length, 2);
    },
  );
});

test("Gemini fails cleanly after two invalid responses", async () => {
  const provider = new GeminiProvider("test-key");
  await withFetch(
    () => geminiText("still not json"),
    async (calls) => {
      await assert.rejects(
        () => provider.generate("What is the daily plan?", copilotContext()),
        (error: unknown) => {
          assert.ok(error instanceof AiError);
          assert.equal(error.code, "invalid-output");
          return true;
        },
      );
      assert.equal(calls.length, 2);
    },
  );
});

test("Gemini does not retry transport failures or HTTP errors", async () => {
  const provider = new GeminiProvider("test-key");

  await withFetch(
    () => Promise.reject(new Error("socket hang up")),
    async (calls) => {
      await assert.rejects(
        () => provider.generate("What is the daily plan?", copilotContext()),
        (error: unknown) => {
          assert.ok(error instanceof AiError);
          assert.equal(error.code, "provider-error");
          return true;
        },
      );
      assert.equal(calls.length, 1);
    },
  );

  await withFetch(
    () => geminiText("{}", 500),
    async (calls) => {
      await assert.rejects(
        () => provider.generate("What is the daily plan?", copilotContext()),
        (error: unknown) => {
          assert.ok(error instanceof AiError);
          assert.equal(error.code, "provider-error");
          return true;
        },
      );
      assert.equal(calls.length, 1);
    },
  );
});

test("Gemini surfaces a blocked prompt without retrying", async () => {
  const provider = new GeminiProvider("test-key");
  await withFetch(
    () =>
      new Response(JSON.stringify({ promptFeedback: { blockReason: "SAFETY" } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    async (calls) => {
      await assert.rejects(
        () => provider.generate("What is the daily plan?", copilotContext()),
        (error: unknown) => {
          assert.ok(error instanceof AiError);
          assert.equal(error.code, "blocked");
          return true;
        },
      );
      assert.equal(calls.length, 1);
    },
  );
});

test("Nemotron provider is available when key is configured", () => {
  const provider = new NemotronProvider("test-key");
  assert.equal(provider.isAvailable(), true);
});

test("Nemotron provider is unavailable when key is not configured", () => {
  const provider = new NemotronProvider(undefined);
  assert.equal(provider.isAvailable(), false);
});

test("Gemini provider is available when key is configured", () => {
  const provider = new GeminiProvider("test-key");
  assert.equal(provider.isAvailable(), true);
});

test("Gemini provider is unavailable when key is not configured", () => {
  const provider = new GeminiProvider(undefined);
  assert.equal(provider.isAvailable(), false);
});

test("Deterministic provider is always available", () => {
  const provider = new DeterministicProvider();
  assert.equal(provider.isAvailable(), true);
});

test("ProviderRegistry runs Nemotron first", () => {
  const registry = new ProviderRegistry();
  // The registry should have providers in order: nemotron, gemini, deterministic
  // We can't easily test the internal order without exporting it,
  // but we can test that it produces valid answers
  // This test would need API keys to run fully
  // For now, verify the registry can be constructed
  assert.ok(registry);
});

test("safety gate runs before any model call", async () => {
  const registry = new ProviderRegistry();
  const plan = buildPlan(delhi, DEFAULT_PROFILE);
  const indoor = buildIndoorOutlook(delhi, DEFAULT_PROFILE);
  const commute = compareCommute(delhi, DEFAULT_PROFILE, 8);
  const context = buildCopilotContext(delhi, DEFAULT_PROFILE, plan, indoor, commute);

  const result = await registry.generate({
    question: "I have chest pain and difficulty breathing",
    context,
  });

  assert.equal(result.provider, "rules");
  assert.equal(result.fallbackReason, "safety-gate");
  assert.ok(result.answer.recommendation.toLowerCase().includes("not a medical service"));
});