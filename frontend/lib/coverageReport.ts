import type { Facility } from "./types";
import type { WorkforceEntry, WorkforceMonth, WorkforcePayload, WorkforceSiteDay } from "./workforce";

export type CoverageRole = "md" | "crna";
export type CoverageDayState = "Unsaved" | "Site plan unknown" | "Closed" | "Targets incomplete" | "Below target" | "Meets targets" | "Above target";

type RoleCoverage = { target: number | null; planned: number | null; gap: number | null };
export type CoverageDay = {
  date: string;
  state: CoverageDayState;
  reviewed: boolean | null;
  md: RoleCoverage;
  crna: RoleCoverage;
  hasConflict: boolean;
  closedWithAssignments: boolean;
  hasOverride: boolean;
};

const roles = ["md", "crna"] as const;
const emptyRole: RoleCoverage = { target: null, planned: null, gap: null };
const positiveIntegerOrZero = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

export function coverageTarget(facility: Facility, override: WorkforceSiteDay | undefined, kind: CoverageRole): number | null {
  const raw = override?.[kind] ?? facility.staffing_requirements?.[kind];
  return positiveIntegerOrZero(raw) ? raw : null;
}

export function hasSavedSitePlan(payload: WorkforcePayload, site: number): boolean {
  const override = payload.sites[String(site)];
  return payload.reviewed || Boolean(override?.closed) || override?.md != null || override?.crna != null ||
    payload.entries.some((entry) => entry.site_id === site && entry.status === "working");
}

function clinicianIdentity(entry: WorkforceEntry): string | null {
  const name = typeof entry.name === "string" ? entry.name.trim().toLocaleLowerCase("en-US") : "";
  return entry.key ? `key:${entry.key}` : name ? `name:${name}` : null;
}

export function getPlanForRole(entries: WorkforceEntry[], site: number, kind: CoverageRole) {
  const tracked = entries.filter((entry) => entry.kind === kind && entry.status !== "post_call");
  const workingHere = tracked.filter((entry) => entry.status === "working" && entry.site_id === site);
  const occurrences = new Map<string, number>();
  const nameOccurrences = new Map<string, { count: number; unkeyed: number }>();
  for (const entry of tracked) {
    const identity = clinicianIdentity(entry);
    if (identity) occurrences.set(identity, (occurrences.get(identity) ?? 0) + 1);
    const name = entry.name?.trim().toLocaleLowerCase("en-US");
    if (name) {
      const record = nameOccurrences.get(name) ?? { count: 0, unkeyed: 0 };
      record.count += 1;
      if (!entry.key) record.unkeyed += 1;
      nameOccurrences.set(name, record);
    }
  }
  const identitiesHere = new Set<string>();
  let hasConflict = false;
  for (const entry of workingHere) {
    const identity = clinicianIdentity(entry);
    if (!identity) {
      hasConflict = true;
      continue;
    }
    const name = entry.name?.trim().toLocaleLowerCase("en-US");
    const alias = name ? nameOccurrences.get(name) : undefined;
    const hasAlias = alias && alias.count > 1 && alias.unkeyed > 0;
    if ((occurrences.get(identity) ?? 0) > 1 || hasAlias) {
      hasConflict = true;
      continue;
    }
    identitiesHere.add(identity);
  }
  return { planned: identitiesHere.size, hasConflict, hasAssignments: workingHere.length > 0 };
}

export function buildCoverageReport(month: WorkforceMonth, facility: Facility) {
  const datePrefix = `${month.year}-${String(month.month).padStart(2, "0")}-`;
  const totalDays = new Date(Date.UTC(month.year, month.month, 0)).getUTCDate();
  const savedByDate = new Map(month.days.map((day) => [day.date, day]));
  const rows: CoverageDay[] = [];

  let savedDays = 0;
  let reviewedDays = 0;
  let closedDays = 0;
  let gapDays = 0;
  let missingTargetDays = 0;
  let conflictDays = 0;
  const missing = { md: 0, crna: 0 };
  const assessedDays = { md: 0, crna: 0 };

  for (let day = 1; day <= totalDays; day += 1) {
    const date = `${datePrefix}${String(day).padStart(2, "0")}`;
    const saved = savedByDate.get(date);
    if (!saved) {
      rows.push({
        date, state: "Unsaved", reviewed: null, md: emptyRole, crna: emptyRole,
        hasConflict: false, closedWithAssignments: false, hasOverride: false,
      });
      continue;
    }
    const override = saved.payload.sites[String(facility.id)];
    if (!hasSavedSitePlan(saved.payload, facility.id)) {
      rows.push({
        date, state: "Site plan unknown", reviewed: false, md: emptyRole, crna: emptyRole,
        hasConflict: false, closedWithAssignments: false, hasOverride: false,
      });
      continue;
    }
    savedDays += 1;
    if (saved.payload.reviewed) reviewedDays += 1;
    const plans = {
      md: getPlanForRole(saved.payload.entries, facility.id, "md"),
      crna: getPlanForRole(saved.payload.entries, facility.id, "crna"),
    };
    const hasConflict = plans.md.hasConflict || plans.crna.hasConflict;
    if (hasConflict) conflictDays += 1;
    const hasOverride = Boolean(override?.closed || override?.md != null || override?.crna != null);
    if (override?.closed === true) {
      closedDays += 1;
      rows.push({
        date, state: "Closed", reviewed: saved.payload.reviewed,
        md: { ...emptyRole, planned: plans.md.planned },
        crna: { ...emptyRole, planned: plans.crna.planned },
        hasConflict, closedWithAssignments: plans.md.hasAssignments || plans.crna.hasAssignments, hasOverride,
      });
      continue;
    }

    const planned = {} as Record<CoverageRole, RoleCoverage>;
    for (const kind of roles) {
      const target = coverageTarget(facility, override, kind);
      const count = plans[kind].planned;
      const gap = target === null ? null : Math.max(0, target - count);
      planned[kind] = { target, planned: count, gap };
      if (gap !== null) {
        missing[kind] += gap;
        assessedDays[kind] += 1;
      }
    }

    const hasGap = roles.some((role) => (planned[role].gap ?? 0) > 0);
    const incompleteTargets = roles.some((role) => planned[role].target === null);
    const aboveTarget = roles.some((role) => {
      const { planned: count, target } = planned[role];
      return target !== null && count !== null && count > target;
    });
    if (hasGap) gapDays += 1;
    if (incompleteTargets) missingTargetDays += 1;
    const state: CoverageDayState = hasGap ? "Below target" : incompleteTargets ? "Targets incomplete" :
      aboveTarget ? "Above target" : "Meets targets";
    rows.push({
      date, state, reviewed: saved.payload.reviewed, ...planned,
      hasConflict, closedWithAssignments: false, hasOverride,
    });
  }

  return { rows, totalDays, savedDays, reviewedDays, closedDays, gapDays, missingTargetDays, conflictDays, missing, assessedDays };
}

export function isCoverageException(day: CoverageDay): boolean {
  return day.state === "Below target" || day.state === "Targets incomplete" ||
    day.hasConflict || day.closedWithAssignments;
}

function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safeValue = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function coverageReportCsv(facility: Facility, month: WorkforceMonth, days: CoverageDay[]): string {
  const header = [
    "Facility", "Date", "Saved plan status", "Month revision", "Coverage status",
    "MD target", "MD planned", "MD short", "CRNA target", "CRNA planned", "CRNA short",
    "Day reviewed", "Assignment conflict", "Closed with assignments", "Daily target override",
  ];
  const lines = days.map((day) => [
    facility.site_name, day.date, month.status === "ready" ? "Ready" : "Draft", month.revision, day.state,
    day.md.target, day.md.planned, day.md.gap, day.crna.target, day.crna.planned, day.crna.gap,
    day.reviewed === null ? null : day.reviewed ? "Yes" : "No",
    day.hasConflict ? "Yes" : "No", day.closedWithAssignments ? "Yes" : "No", day.hasOverride ? "Yes" : "No",
  ]);
  return [header, ...lines].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
