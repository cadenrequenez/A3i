import type { Facility } from "./types";
import type { WorkforceEntry, WorkforcePayload } from "./workforce";

const statusLabel: Record<WorkforceEntry["status"], string> = {
  working: "Working",
  off: "Off",
  admin: "Administrative",
  post_call: "Post-call",
};

function entriesByClinician(entries: WorkforceEntry[]) {
  const groups = new Map<string, WorkforceEntry[]>();
  for (const entry of entries) {
    // Combine duplicate roles for a clinician so conflicting assignments are all visible.
    const key = JSON.stringify([entry.kind, entry.key === null, entry.key ?? entry.name.trim().toLocaleLowerCase("en-US")]);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return groups;
}

export function compareWorkforceAssignments(
  previous: WorkforcePayload,
  current: WorkforcePayload,
  facilities: Facility[],
) {
  const facilityNames = new Map(facilities.map(({ id, site_name }) => [id, site_name]));
  const before = entriesByClinician(previous.entries);
  const after = entriesByClinician(current.entries);
  const describe = (entry: WorkforceEntry) => {
    const site = entry.site_id === null ? "" : facilityNames.get(entry.site_id) ?? "Unknown facility";
    return [statusLabel[entry.status], site].filter(Boolean).join(" · ");
  };

  const roleKeys = (entries: WorkforceEntry[]) => entries.map(({ status, site_id }) => JSON.stringify([status, site_id])).sort();

  return [...new Set([...before.keys(), ...after.keys()])].flatMap((key) => {
    const past = before.get(key) ?? [];
    const now = after.get(key) ?? [];
    const previousRoles = past.map(describe).sort();
    const currentRoles = now.map(describe).sort();
    if (JSON.stringify(roleKeys(past)) === JSON.stringify(roleKeys(now))) return [];
    const clinician = now[0] ?? past[0];
    return [{
      key,
      name: clinician.name,
      kind: clinician.kind,
      previous: previousRoles,
      current: currentRoles,
    }];
  }).sort((a, b) => a.name.localeCompare(b.name));
}
