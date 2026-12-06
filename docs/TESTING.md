# Testing

## Commands

- `npm run lint` - eslint across the project.
- `npm run typecheck` — `tsc --noEmit`.
- `npm run test` — `tsx --test tests/**/*.test.ts` (node:test).
- `npm run build` — `next build` (production build, static pages + TypeScript check).

## Unit tests

Canonical suite: `tests/**/*.test.ts` — **115 tests across 17 files, 0 failures**. `npm test` runs only this suite. The former monolithic `scripts/selfcheck.test.ts` has been retired; its unique profile-store tests were migrated into `tests/profiles.test.ts`.

| File | Tests | Focus |
| --- | ---: | --- |
| `tests/aq.test.ts` | 5 | EPA PM2.5 breakpoints, null/dominant pollutant handling, category boundaries, breakpoint edges, `categoryFor` |
| `tests/plan.test.ts` | 8 | Determinism, block contract, sensitive vs standard thresholds, no past windows, best/worst source of truth, shared household threshold, missing-data nulls, no transport |
| `tests/exposure.test.ts` | 1 | Exposure proxy formula and zero-baseline guard |
| `tests/indoor.test.ts` | 1 | Purifier scenario lowers indoor PM2.5 below outdoor |
| `tests/commute.test.ts` | 10 | Exposure ordering, CO2 ordering, no invented modes, lower-emission recommendation, remote-work zeroes, missing PM2.5, today/tomorrow date handling, remote zero exposure/emissions |
| `tests/swaps.test.ts` | 3 | Swap contract, rejection of non-positive savings, CO2 ranking |
| `tests/demo.test.ts` | 4 | Complete demo environment, honest provenance, demo-city consistency, freshness |
| `tests/profiles.test.ts` | 31 | Profile defaults and repair, demo profile, legacy migration, multi-profile CRUD, active-id rules, deletion behavior, store dedupe, time validation, storage bounds |
| `tests/ai-providers.test.ts` | 14 | Nemotron/Gemini availability, registry order, safety gate before model calls, mocked-fetch Gemini retry and no-retry paths |
| `tests/grounding.test.ts` | 8 | Unsupported-number rejection, verified-context acceptance, decimals, time ranges, derived percentages, zero/one/percentage edge cases |
| `tests/contradiction.test.ts` | 6 | Contradictory ranges, consistent answers, unsupported time recommendations, threshold/equipment semantics, transport paraphrase breadth |
| `tests/fallback.test.ts` | 5 | Model-free rule engine output, acute-scenario detection, late-night and tomorrow window labels |
| `tests/safety.test.ts` | 3 | Safety gate across acute phrases, non-acute pass-through, no outdoor windows in safety responses |
| `tests/api.test.ts` | 4 | Copilot schema rejection, required fields, empty `why`/`whatToDo`, empty `dataUsed` default |
| `tests/csp.test.ts` | 1 | CSP allows Next.js inline hydration scripts |
| `tests/intent-routing.test.ts` | 9 | Safety, off-topic, purifier, windows, commute, activity, family and swaps routing, window/pollution-time precedence, word boundaries |
| `tests/helpers.test.ts` | 2 | Clamp bounds, all-null environment safety |

Notable boundary coverage:

- AQI category edges (50/51/101/201/301) and EPA breakpoint edges.
- Plan determinism and the six-block contract: action, reason, at least two `why` items, basis and time range.
- Sensitive-household thresholds stay tighter than adult-only thresholds.
- Legacy profile migration preserves fields; repairs drop only invalid values; active-id and deletion paths keep the store consistent.
- Grounding rejects numbers not present in verified context, including decimal and time-range cases.
- Temporal regressions: late-night answers never recommend a window that has already passed, and explicit past clock times resolve to tomorrow.
- All-null provider responses produce an honest data-unavailable state instead of zero-filled readings.
- Safety interception is verified before any provider call, and safety answers contain no outdoor time window.
- Provider availability is tested for configured and missing keys; deterministic rules remain available without keys.
- API schema tests cover malformed output, missing fields, empty arrays and the `dataUsed` default.
- Intent routing covers 40+ question phrasings, including word-boundary false positives (`car`/`care`, `walk`/`sidewalk`).

## Type safety

TypeScript strict via `tsc --noEmit`. `satisfies CommuteOption` and a narrowed `CommuteOption | null` map are used in commute mapping.

## Lint

eslint-config-next (web vitals + typescript rules). Zero errors, zero warnings.

## Visual QA

Routes were checked during development at desktop (1440), tablet (820) and mobile (390) widths for horizontal overflow and layout breakage. Playwright is not a project dependency and is not required to run the suite.

## Production build

`next build` completes. The route table lists 19 routes: 14 prerendered entries and 5 dynamic API routes (`/api/copilot`, `/api/environment`, `/api/health`, `/api/locations`, `/api/reverse`), plus the framework `/_not-found` entry. The TypeScript check passes during the build.
