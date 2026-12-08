import { coverageTarget, getPlanForRole, hasSavedSitePlan, type CoverageRole } from "./coverageReport";
import type { Facility } from "./types";
import type { RosterMember, WorkforceDay, WorkforceEntry, WorkforceSettings } from "./workforce";

export type { CoverageRole } from "./coverageReport";

export type ScenarioChange =
  | { type: "extra"; role: CoverageRole; positions: number }
  | { type: "absence"; entryIndex: number };

type CoverageCount = {
  assigned: number | null;
  target: number | null;
  gap: number | null;
};

export type ScenarioComparison = {
  facility: Facility;
  baseline: Record<CoverageRole, CoverageCount>;
  scenario: Record<CoverageRole, CoverageCount>;
  previouslyClosed: boolean;
};

export type ScenarioResult = {
  comparisons: ScenarioComparison[];
  role: CoverageRole;
  additionalGap: number | null;
  assumedNewCoverage: boolean;
};

export type RosterReview = {
  member: RosterMember;
  state: "review" | "unverified" | "conflict";
  reason: string;
};

const roles = ["md", "crna"] as const;

function validTarget(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function coverage(assigned: number | null, target: number | null): CoverageCount {
  return {
    assigned,
    target,
    gap: assigned === null || target === null ? null : Math.max(0, target - assigned),
  };
}

function getCoverage(
  day: WorkforceDay | undefined,
  entries: WorkforceEntry[],
  facility: Facility,
  role: CoverageRole,
) {
  if (!day || !hasSavedSitePlan(day.payload, facility.id)) return coverage(null, null);
  const override = day.payload.sites[String(facility.id)];
  const { planned } = getPlanForRole(entries, facility.id, role);
  return coverage(planned, override?.closed ? null : coverageTarget(facility, override, role));
}

function sameRegisteredClinician(a: WorkforceEntry, b: WorkforceEntry) {
  return a.kind === b.kind && !a.guest && !b.guest && a.key !== null && a.key === b.key;
}

export function previewCoverage(
  facilities: Facility[],
  selectedFacilityId: number,
  day: WorkforceDay | undefined,
  change: ScenarioChange,
): ScenarioResult | null {
  const selectedFacility = facilities.find(facility => facility.id === selectedFacilityId);
  if (!selectedFacility) return null;

  const removed = change.type === "absence" ? day?.payload.entries[change.entryIndex] : undefined;
  if (change.type === "absence" && (removed?.status !== "working" || removed.site_id !== selectedFacilityId)) return null;
  if (change.type === "extra" && (!validTarget(change.positions) || change.positions < 1 || change.positions > 100)) return null;

  const role = change.type === "extra" ? change.role : removed?.kind;
  if (!role) return null;

  const entries = day?.payload.entries ?? [];
  const removedEntries = removed
    ? entries.filter(entry => entry.status === "working" && (entry === removed || sameRegisteredClinician(entry, removed)))
    : [];
  const removedSet = new Set(removedEntries);
  const scenarioEntries = removed ? entries.filter(entry => !removedSet.has(entry)) : entries;
  const affectedIds = new Set(removedEntries.map(entry => entry.site_id));
  const assumedNewCoverage = change.type === "extra" && (!day || Boolean(day.payload.sites[String(selectedFacilityId)]?.closed));
  const comparisons = facilities.flatMap(facility => {
    const previouslyClosed = Boolean(day?.payload.sites[String(facility.id)]?.closed);
    const before = Object.fromEntries(roles.map(kind =>
      [kind, getCoverage(day, entries, facility, kind)],
    )) as Record<CoverageRole, CoverageCount>;
    const after = { ...before };
    if (change.type === "absence") {
      after[role] = getCoverage(day, scenarioEntries, facility, role);
    } else if (facility.id === selectedFacilityId) {
      if (assumedNewCoverage) {
        after[role] = coverage(0, change.positions);
        const otherRole: CoverageRole = role === "md" ? "crna" : "md";
        after[otherRole] = coverage(null, null);
      } else {
        const previous = before[role];
        after[role] = coverage(previous.assigned, previous.target === null ? null : previous.target + change.positions);
      }
    }
    if (facility.id !== selectedFacilityId && !affectedIds.has(facility.id) && before[role].assigned === after[role].assigned) return [];
    return [{ facility, baseline: before, scenario: after, previouslyClosed }];
  });
  comparisons.sort((a, b) => Number(b.facility.id === selectedFacilityId) - Number(a.facility.id === selectedFacilityId));

  let additionalGap: number | null = 0;
  for (const comparison of comparisons) {
    const before = comparison.baseline[role].gap;
    const after = comparison.scenario[role].gap;
    if (comparison.previouslyClosed && change.type === "absence") continue;
    if (after === null || (before === null && !assumedNewCoverage)) {
      additionalGap = null;
      break;
    }
    additionalGap += Math.max(0, after - (before ?? 0));
  }

  return { comparisons, role, additionalGap, assumedNewCoverage };
}

export function reviewRoster(
  settings: WorkforceSettings,
  facility: Facility,
  day: WorkforceDay | undefined,
  role: CoverageRole,
  absent?: WorkforceEntry,
): RosterReview[] {
  const site = String(facility.id);
  const roster = role === "md"
    ? settings.rosters[site] ?? []
    : /driscoll/i.test(facility.site_name)
      ? settings.site_crnas?.[site] ?? []
      : [...(settings.site_crnas?.[site] ?? []), ...settings.crnas];
  const active = new Map(roster.filter(member => member.active).map(member => [member.key, member]));
  const normalizeName = (name: string) => name.trim().toLowerCase();
  const reviews: RosterReview[] = [];
  for (const member of active.values()) {
    const matches = (entry: WorkforceEntry) => entry.kind === role &&
      (entry.key === member.key || normalizeName(entry.name) === normalizeName(member.name));
    if (absent && matches(absent)) {
      reviews.push({ member, state: "conflict", reason: "Removed by this scenario." });
      continue;
    }
    if (!day) {
      reviews.push({ member, state: "unverified", reason: "No saved day to check for conflicts." });
      continue;
    }
    const entries = day.payload.entries.filter(matches);
    const status = entries.some(entry => entry.status === "off") ? "Marked off in the saved plan."
      : entries.some(entry => entry.status === "working") ? "Already assigned in the saved plan."
      : entries.some(entry => entry.status === "admin") ? "Assigned admin time in the saved plan."
      : entries.some(entry => entry.status === "post_call") ? "Marked post-call in the saved plan."
      : "";
    reviews.push(status
      ? { member, state: "conflict", reason: status }
      : { member, state: "review", reason: "No matching entry on the saved day." });
  }
  return reviews.sort((a, b) =>
    Number(a.state === "conflict") - Number(b.state === "conflict") ||
    a.member.name.localeCompare(b.member.name),
  );
}
