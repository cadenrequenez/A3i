"use client";

import { useState } from "react";
import type { Facility } from "../lib/types";
import type { WorkforceMonth, WorkforceSettings } from "../lib/workforce";
import {
  previewCoverage,
  reviewRoster,
  type CoverageRole,
  type ScenarioChange,
} from "../lib/coverageScenario";

type Props = {
  facilities: Facility[];
  month: WorkforceMonth;
  settings?: WorkforceSettings;
  facilityId?: number;
};

const roles = ["md", "crna"] as const;
const fieldClass = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900";
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function count(value: number | null) {
  return value === null ? "—" : value;
}

function numberOrNull(value: string, max: number) {
  if (!value.trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number > 0 && number <= max ? number : null;
}

export default function CoverageScenario({ facilities, month, settings, facilityId }: Props) {
  const [localFacilityId, setLocalFacilityId] = useState<number>();
  const [localDate, setLocalDate] = useState("");
  const [mode, setMode] = useState<ScenarioChange["type"]>("extra");
  const [role, setRole] = useState<CoverageRole>("crna");
  const [positions, setPositions] = useState("1");
  const [entrySelection, setEntrySelection] = useState<{ date: string; facilityId: number; index: number }>();
  const [hours, setHours] = useState("");
  const [rate, setRate] = useState("");

  const facility = facilities.find(item => item.id === localFacilityId) ??
    facilities.find(item => item.id === facilityId) ?? facilities[0];
  if (!facility) return null;

  const labelDate = (date: string) => new Date(date + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric",
  });
  const prefix = `${month.year}-${String(month.month).padStart(2, "0")}-`;
  const dates = Array.from(
    { length: new Date(month.year, month.month, 0).getDate() },
    (_, index) => prefix + String(index + 1).padStart(2, "0"),
  );
  const daysByDate = new Map(month.days.map(day => [day.date, day]));
  const date = dates.includes(localDate)
    ? localDate
    : dates.find(item => daysByDate.has(item)) ?? dates[0];
  const day = daysByDate.get(date);
  const assignments = (day?.payload.entries ?? []).flatMap((entry, index) =>
    entry.status === "working" && entry.site_id === facility.id ? [{ entry, index }] : [],
  );
  const selectedIndex = entrySelection?.date === date && entrySelection.facilityId === facility.id
    ? entrySelection.index
    : undefined;
  const absent = assignments.find(item => item.index === selectedIndex) ?? assignments[0];
  const change = mode === "extra"
    ? { type: "extra" as const, role, positions: Number(positions) }
    : absent ? { type: "absence" as const, entryIndex: absent.index } : null;
  const result = change && previewCoverage(facilities, facility.id, day, change);
  const roster = result && settings
    ? reviewRoster(settings, facility, day, result.role, mode === "absence" ? absent?.entry : undefined)
    : [];
  const assumedHours = numberOrNull(hours, 24);
  const assumedRate = numberOrNull(rate, 100000);
  const estimate = result && result.additionalGap !== null && assumedHours !== null && assumedRate !== null
    ? result.additionalGap * assumedHours * assumedRate
    : null;

  return (
    <section aria-labelledby="coverage-scenario-title" className="coverage-scenario space-y-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
      <header>
        <h2 id="coverage-scenario-title" className="text-xl font-semibold text-slate-900">What if coverage changes?</h2>
        <p className="mt-1 text-sm text-slate-600">
          Preview an extra staffing need or a clinician absence against the saved Workforce plan. This preview leaves the schedule intact.
        </p>
      </header>

      <div className="scenario-controls grid gap-3 md:grid-cols-3">
        <label className="scenario-select min-w-0 text-sm font-medium">
          Facility
          <select className={fieldClass} value={facility.id} onChange={event => setLocalFacilityId(Number(event.target.value))}>
            {facilities.map(item => <option key={item.id} value={item.id}>{item.site_name}</option>)}
          </select>
        </label>
        <label className="scenario-select min-w-0 text-sm font-medium">
          Scenario day
          <select className={fieldClass} value={date} onChange={event => setLocalDate(event.target.value)}>
            {dates.map(item => <option key={item} value={item}>{labelDate(item)}{daysByDate.has(item) ? "" : " · No saved plan"}</option>)}
          </select>
        </label>
        <label className="scenario-select min-w-0 text-sm font-medium">
          Change to preview
          <select className={fieldClass} value={mode} onChange={event => setMode(event.target.value === "absence" ? "absence" : "extra")}>
            <option value="extra">Staffing for an added OR day or shift</option>
            <option value="absence">Remove a clinician for the day</option>
          </select>
        </label>
        {mode === "extra" ? (
          <>
            <label className="scenario-select min-w-0 text-sm font-medium">
              Role
              <select className={fieldClass} value={role} onChange={event => setRole(event.target.value === "md" ? "md" : "crna")}>
                <option value="crna">CRNA</option>
                <option value="md">MD</option>
              </select>
            </label>
            <label className="scenario-select min-w-0 text-sm font-medium">
              Additional positions needed
              <input className={fieldClass} type="number" min={1} max={100} step={1} value={positions} onChange={event => setPositions(event.target.value)} />
            </label>
          </>
        ) : (
          <label className="scenario-select min-w-0 text-sm font-medium md:col-span-2">
            Assigned clinician
            <select className={fieldClass} disabled={!absent} value={absent?.index ?? ""} onChange={event => setEntrySelection({ date, facilityId: facility.id, index: Number(event.target.value) })}>
              {assignments.length
                ? assignments.map(item => <option key={item.index} value={item.index}>{item.entry.name} · {item.entry.kind.toUpperCase()}</option>)
                : <option value="">No working assignments for this facility and day</option>}
            </select>
          </label>
        )}
      </div>

      {mode === "absence" && !absent && (
        <p className="text-sm text-slate-600">Select a saved day with a working assignment to preview an absence.</p>
      )}
      {change?.type === "extra" && !result && (
        <p className="text-sm text-slate-600">Enter a whole number from 1 to 100 for the additional positions.</p>
      )}

      {result && (
        <div className="scenario-result space-y-4">
          {result.assumedNewCoverage && (
            <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950">
              {day ? "The saved plan marks this facility closed." : "There is no saved plan for this date."}
              {" "}The preview assumes only the staffing you entered, starting from zero. The other role still needs a target.
            </p>
          )}
          {result.comparisons.map(comparison => (
            <div key={comparison.facility.id} className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm [&_td]:px-2 [&_td]:py-2 [&_th]:px-2 [&_th]:py-2 sm:[&_td]:px-4 sm:[&_th]:px-4">
                <caption className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-left font-semibold">
                  {comparison.facility.site_name}{comparison.previouslyClosed ? " · Closed in saved plan" : ""}
                </caption>
                <thead className="text-left text-xs text-slate-600">
                  <tr>
                    <th scope="col">Role</th>
                    <th scope="col">Saved / target</th>
                    <th scope="col">Preview / target</th>
                    <th scope="col">Preview gap</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map(kind => {
                    const before = comparison.baseline[kind];
                    const after = comparison.scenario[kind];
                    return (
                      <tr key={kind} className="border-t border-slate-100">
                        <th scope="row" className="text-left">{kind.toUpperCase()}</th>
                        <td>{count(before.assigned)} / {count(before.target)}</td>
                        <td>{count(after.assigned)} / {count(after.target)}</td>
                        <td className={after.gap ? "font-semibold text-amber-900" : "text-slate-700"}>
                          {count(after.gap)}{before.gap !== null && after.gap !== null && after.gap > before.gap ? ` (+${after.gap - before.gap})` : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
          <p className="text-sm text-slate-600">
            {result.additionalGap === null
              ? "The change in uncovered positions is unknown because coverage or a staffing target is missing."
              : `Additional ${result.role.toUpperCase()} positions left uncovered: ${result.additionalGap}.`}
            {" "}Counts omit conflicting saved entries. A dash means unknown or not applicable.
          </p>
        </div>
      )}

      {result && (
        <>
          <details className="scenario-candidates rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold">Review {result.role.toUpperCase()} roster for this facility</summary>
            <p className="my-2 text-sm text-slate-600">
              The current roster and saved Workforce entries help screen conflicts. Confirm credentials, schedule availability and facility approval separately.
            </p>
            {roster.length ? (
              <ul className="max-h-64 divide-y divide-slate-100 overflow-auto text-sm">
                {roster.map(item => (
                  <li key={item.member.key} className="flex flex-wrap justify-between gap-1 py-1.5">
                    <span className="font-medium">{item.member.name}</span>
                    <span className={item.state === "conflict" ? "text-amber-900" : "text-slate-600"}>{item.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">{settings ? "No active roster entries for this role and facility." : "The current roster is unavailable."}</p>
            )}
          </details>

          <details className="rounded-lg border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold">Estimate added staffing cost</summary>
            <p className="my-2 text-sm text-slate-600">
              Multiply the additional uncovered positions by the hours and rate you enter. The estimate is based on those assumptions.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-medium">
                Hours per position
                <input className={fieldClass} type="number" min="0.01" max={24} step="any" value={hours} onChange={event => setHours(event.target.value)} />
              </label>
              <label className="text-sm font-medium">
                Hourly rate (USD)
                <input className={fieldClass} type="number" min="0.01" max={100000} step="any" value={rate} onChange={event => setRate(event.target.value)} />
              </label>
            </div>
            {estimate !== null ? (
              <p className="mt-2 text-sm font-semibold">Estimated added staffing cost {money.format(estimate)}</p>
            ) : (
              <p className="mt-2 text-sm text-slate-600">
                {result.additionalGap === null ? "A coverage gap must be known before cost can be estimated." : "Enter an hourly rate and up to 24 hours per position."}
              </p>
            )}
          </details>
        </>
      )}
    </section>
  );
}
