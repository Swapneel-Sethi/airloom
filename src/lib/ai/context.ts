import type {
  CommuteComparison,
  DailyPlan,
  Environment,
  HourPoint,
  IndoorOutlook,
  UserProfile,
} from "../types";
import { HOUSEHOLD_OPTIONS, TRANSPORT_OPTIONS } from "../constants";
import { PLANNING_THRESHOLDS } from "../profile";
import { findBestWindow } from "../windows";
import { shiftDate } from "../plan/helpers";
import { formatNumber } from "../format";

export interface CopilotWindow {
  label: string;
  pm25: number;
  aqi: number;
  day: "today" | "tomorrow";
}

export interface CopilotContext {
  location: string;
  localTime: string;
  currentHour: number;
  dataSource: string;
  freshness: string;
  aqi: { value: number; category: string; dominant: string } | null;
  pollutants: Array<{
    label: string;
    value: number;
    unit: string;
    timesGuideline: number | null;
  }>;
  weather: { temperature: number; humidity: number; wind: number; condition: string } | null;
  dayAverages: { averageAqi: number; peakAqi: number; peakHour: string } | null;
  bestWindow: CopilotWindow | null;
  worstWindow: CopilotWindow | null;
  morningWindow: CopilotWindow | null;
  afternoonWindow: CopilotWindow | null;
  eveningWindow: CopilotWindow | null;
  tonightWindow: CopilotWindow | null;
  exposure: { plannedProxy: number | null; currentRoutineProxy: number | null };
  plan: Array<{
    block: string;
    time: string;
    action: string;
    reason: string;
    impact: string | null;
  }>;
  indoor: {
    outdoorPm25: number | null;
    estimatedPm25: number | null;
    ventilationWindow: string | null;
    actions: string[];
  };
  commute: {
    ambientPm25: number | null;
    distanceKm: number;
    departureHour: string;
    options: Array<{
      mode: string;
      minutes: number;
      exposureProxy: number;
      co2Kg: number;
      recommended: boolean;
    }>;
  };
  profile: {
    household: string[];
    transport: string[];
    ventilation: string[];
    cooking: string;
    workspace: string;
    commuteTime: string;
    activity: string;
    activityTime: string;
    sensitivity: string;
  };
  // Canonical planning threshold (derived from household sensitivity)
  planningThreshold: number;
  planningThresholdBasis: "standard" | "sensitive";
  // Optional: populated when user explicitly asks about a specific clock time
  requestedTime?: { hour: number; minute: number; label: string } | null;
}

function householdLabel(tag: string): string {
  return HOUSEHOLD_OPTIONS.find((option) => option.value === tag)?.label ?? tag;
}

function transportLabel(mode: string): string {
  return TRANSPORT_OPTIONS.find((option) => option.value === mode)?.label ?? mode;
}

/**
 * Compute the average PM2.5/AQI over a named time window on a given date.
 * Returns null if no valid hourly points exist in the window.
 */
function windowAverage(
  hourly: HourPoint[],
  date: string,
  fromHour: number,
  toHour: number,
): { label: string; pm25: number; aqi: number } | null {
  const points = hourly.filter(
    (point): point is HourPoint & { pm25: number; aqi: number } =>
      point.time.slice(0, 10) === date &&
      point.hour >= fromHour &&
      point.hour < toHour &&
      point.pm25 !== null &&
      point.aqi !== null,
  );
  if (points.length === 0) return null;
  const avgPm25 =
    points.reduce((sum, p) => sum + p.pm25, 0) / points.length;
  const avgAqi =
    points.reduce((sum, p) => sum + p.aqi, 0) / points.length;
  return {
    label: `${String(fromHour).padStart(2, "0")}:00 to ${String(toHour).padStart(2, "0")}:00`,
    pm25: Math.round(avgPm25 * 10) / 10,
    aqi: Math.round(avgAqi),
  };
}

/**
 * Compute the best (lowest PM2.5) 2-hour window within a named time range.
 */
export function buildCopilotContext(
  environment: Environment,
  profile: UserProfile,
  plan: DailyPlan,
  indoor: IndoorOutlook,
  commute: CommuteComparison,
): CopilotContext {
  const date = environment.currentTime.slice(0, 10);
  const currentHour = Number(environment.currentTime.slice(11, 13));
  const tomorrow = shiftDate(date, 1);

  /**
   * Rolling window: today's window while it still has time left, otherwise the
   * same window tomorrow with a truthful day label. Never returns a window that
   * has already fully passed.
   */
  const rollingWindow = (fromHour: number, toHour: number): CopilotWindow | null => {
    const todayWindow =
      toHour > currentHour
        ? windowAverage(environment.hourly, date, fromHour, toHour)
        : null;
    if (todayWindow) return { ...todayWindow, day: "today" };
    const tomorrowWindow = windowAverage(
      environment.hourly,
      tomorrow,
      fromHour,
      toHour,
    );
    return tomorrowWindow
      ? {
          ...tomorrowWindow,
          label: `Tomorrow ${tomorrowWindow.label}`,
          day: "tomorrow",
        }
      : null;
  };

  const planBest: CopilotWindow | null = plan.bestWindow
    ? {
        label: plan.bestWindow.label,
        pm25: plan.bestWindow.avgPm25,
        aqi: plan.bestWindow.avgAqi,
        day: "today",
      }
    : null;
  const tomorrowBest = planBest
    ? null
    : findBestWindow(environment.hourly, tomorrow, 6);
  const bestWindow: CopilotWindow | null =
    planBest ??
    (tomorrowBest
      ? {
          label: `Tomorrow ${tomorrowBest.label}`,
          pm25: tomorrowBest.avgPm25,
          aqi: tomorrowBest.avgAqi,
          day: "tomorrow",
        }
      : null);

  return {
    location: environment.location.name,
    localTime: `${environment.currentTime.slice(0, 10)} ${environment.currentTime.slice(11, 16)} local`,
    currentHour,
    dataSource:
      environment.source === "demo"
        ? "Demo scenario with seeded values"
        : environment.source === "cached"
          ? "Cached reading from an earlier request"
          : "Live Open-Meteo model output",
    freshness:
      environment.source === "demo"
        ? "Seeded scenario, not a live reading"
        : `${environment.freshnessMinutes} minutes since the model timestamp`,
    aqi: environment.aqi
      ? {
          value: environment.aqi.value,
          category: environment.aqi.categoryLabel,
          dominant: environment.aqi.dominantLabel,
        }
      : null,
    pollutants: environment.pollutants
      .filter((item): item is typeof item & { value: number } => item.value !== null)
      .map((item) => ({
        label: item.label,
        value: item.value,
        unit: item.unit,
        timesGuideline: item.multipleOfGuideline,
      })),
    weather: environment.weather
      ? {
          temperature: environment.weather.temperature,
          humidity: environment.weather.humidity,
          wind: environment.weather.windSpeed,
          condition: environment.weather.weatherLabel,
        }
      : null,
    dayAverages: environment.today
      ? {
          averageAqi: environment.today.avgAqi,
          peakAqi: environment.today.peakAqi,
          peakHour: `${String(environment.today.peakHour).padStart(2, "0")}:00`,
        }
      : null,
    bestWindow,
    worstWindow: plan.worstWindow
      ? {
          label: plan.worstWindow.label,
          pm25: plan.worstWindow.avgPm25,
          aqi: plan.worstWindow.avgAqi,
          day: "today",
        }
      : null,
    morningWindow: rollingWindow(6, 11),
    afternoonWindow: rollingWindow(12, 17),
    eveningWindow: rollingWindow(17, 22),
    tonightWindow: rollingWindow(20, 23),
    exposure: {
      plannedProxy: plan.outdoorExposureProxy,
      currentRoutineProxy: plan.baselineExposureProxy,
    },
    plan: plan.blocks.map((block) => ({
      block: block.blockLabel,
      time: block.timeRange,
      action: block.action,
      reason: block.reason,
      impact: block.impact
        ? `${block.impact.label}: ${block.impact.value} (${block.impact.basis})`
        : null,
    })),
    indoor: {
      outdoorPm25: indoor.outdoorPm25,
      estimatedPm25: indoor.estimatedPm25,
      ventilationWindow: indoor.ventilationWindow?.label ?? null,
      actions: indoor.actions.map((action) => action.title),
    },
    commute: {
      ambientPm25: commute.ambientPm25,
      distanceKm: commute.distanceKm,
      departureHour: `${String(commute.departureHour).padStart(2, "0")}:00`,
      options: commute.options.map((option) => ({
        mode: transportLabel(option.mode),
        minutes: option.durationMin,
        exposureProxy: option.exposureProxy,
        co2Kg: option.co2Kg,
        recommended: option.recommended,
      })),
    },
    profile: {
      household: profile.household.map(householdLabel),
      transport: profile.transport.map(transportLabel),
      ventilation: profile.ventilation,
      cooking: profile.cooking,
      workspace: profile.workspace,
      commuteTime: profile.commuteTime,
      activity: profile.activity,
      activityTime: profile.activityTime,
      sensitivity: plan.sensitivity,
    },
    // Canonical planning threshold (single source of truth for all providers/validators)
    planningThreshold:
      plan.sensitivity === "sensitive"
        ? PLANNING_THRESHOLDS.sensitive
        : PLANNING_THRESHOLDS.standard,
    planningThresholdBasis: plan.sensitivity === "sensitive" ? "sensitive" : "standard",
  };
}

export function contextSummary(context: CopilotContext): string {
  const parts: string[] = [];
  if (context.aqi) {
    parts.push(
      `AQI ${context.aqi.value} (${context.aqi.category}), driven by ${context.aqi.dominant}`,
    );
  }
  const pm25 = context.pollutants.find((item) => item.label === "PM2.5");
  if (pm25) {
    parts.push(`PM2.5 ${formatNumber(pm25.value, 0)} ${pm25.unit}`);
  }
  if (context.bestWindow) {
    parts.push(`best window ${context.bestWindow.label}`);
  }
  if (context.indoor.estimatedPm25 !== null) {
    parts.push(`indoor estimate ${formatNumber(context.indoor.estimatedPm25, 0)} µg/m³`);
  }
  return parts.join(". ");
}
