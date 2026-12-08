"use client";

import { useEffect, useMemo, useState } from "react";
import { fetchFacilities } from "../lib/api";
import { getToken } from "../lib/auth";
import {
  buildCoverageReport,
  coverageReportCsv,
  isCoverageException,
  type CoverageDay,
} from "../lib/coverageReport";
import type { Facility } from "../lib/types";
import { workforceRequest, type WorkforceMonth, type WorkforceSettings } from "../lib/workforce";
import CoverageScenario from "./CoverageScenario";

const monthFormatter = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const dayFormatter = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const months = Array.from({ length: 12 }, (_, index) => monthFormatter.format(new Date(Date.UTC(2026, index, 1))));
const years = Array.from({ length: 101 }, (_, index) => 2000 + index);
const formatDay = (date: string) => dayFormatter.format(new Date(`${date}T12:00:00Z`));

function initialMonth() {
  const today = new Date();
  return { month: today.getMonth() + 1, year: Math.min(2100, Math.max(2000, today.getFullYear())) };
}

function statusTone(row: CoverageDay) {
  if (isCoverageException(row)) return "warning";
  if (row.state === "Meets targets") return "ok";
  return "neutral";
}

function statusDetails(row: CoverageDay) {
  if (row.state === "Unsaved") return "No plan saved for this date.";
  if (row.state === "Site plan unknown") return "Another part of the workforce plan was saved. Coverage for this facility is unknown.";
  const details: string[] = [];
  if (row.hasConflict) details.push("Conflicting assignments excluded from headcounts.");
  if (row.closedWithAssignments) details.push("Working assignments remain at this closed facility.");
  if (row.state !== "Closed" && (row.md.target === null || row.crna.target === null)) {
    details.push("One or more staffing targets are missing.");
  }
  if (row.hasOverride) details.push("Daily override.");
  return details.join(" ");
}

function PlanCell({ role }: { role: CoverageDay["md"] }) {
  if (role.planned === null) return <span aria-label="Not assessed">—</span>;
  return <>
    <strong>{role.planned}</strong> / {role.target ?? "—"}
    {role.gap !== null && role.gap > 0 && <span className="coverage-report-gap"> · {role.gap} short</span>}
  </>;
}

function downloadReport(facility: Facility, month: WorkforceMonth, days: CoverageDay[]) {
  const contents = coverageReportCsv(facility, month, days);
  const blob = new Blob([contents], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `a3i-planned-coverage-${facility.id}-${month.year}-${String(month.month).padStart(2, "0")}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type MonthResult =
  | { key: string; data: WorkforceMonth; error?: never }
  | { key: string; data?: never; error: string };

export default function CoverageReport() {
  const [{ year, month }, setPeriod] = useState(initialMonth);
  const [facilities, setFacilities] = useState<Facility[] | null>(null);
  const [settings, setSettings] = useState<WorkforceSettings>();
  const [facilityError, setFacilityError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [filter, setFilter] = useState<"all" | "exceptions" | "unsaved">("all");
  const [generation, refresh] = useState(0);
  const [result, setResult] = useState<MonthResult | null>(null);
  const key = `${year}-${month}-${generation}`;

  useEffect(() => {
    let current = true;
    async function loadFacilities() {
      try {
        const data = await fetchFacilities(getToken());
        if (!Array.isArray(data)) throw new Error("Invalid facilities response.");
        if (current) {
          setFacilities(data);
          setFacilityError("");
        }
      } catch {
        if (current) setFacilityError("Couldn’t load facilities. Refresh to try again.");
      }
    }
    async function loadSettings() {
      try {
        const data = await workforceRequest<WorkforceSettings>("settings", getToken());
        if (current) setSettings(data);
      } catch {
        if (current) setSettings(undefined);
      }
    }
    void loadFacilities();
    void loadSettings();
    return () => { current = false; };
  }, [generation]);

  useEffect(() => {
    let current = true;
    async function loadMonth() {
      try {
        const data = await workforceRequest<WorkforceMonth>(`month?year=${year}&month=${month}`, getToken());
        if (data.year !== year || data.month !== month) throw new Error("Invalid month response.");
        if (current) setResult({ key, data });
      } catch {
        if (current) setResult({ key, error: "Couldn’t load the saved workforce plan. Refresh to try again." });
      }
    }
    void loadMonth();
    return () => { current = false; };
  }, [year, month, key]);

  const selectedSite = facilities?.find((site) => String(site.id) === selectedId) ?? facilities?.[0];
  const data = result?.key === key ? result.data : undefined;
  const monthError = result?.key === key ? result.error : undefined;
  const report = useMemo(() => data && selectedSite ? buildCoverageReport(data, selectedSite) : undefined, [data, selectedSite]);
  const visibleRows = report?.rows.filter((row) => filter === "all" ||
    (filter === "unsaved" ? row.state === "Unsaved" || row.state === "Site plan unknown" : isCoverageException(row)));
  const pending = !monthError && (!data || (!facilities && !facilityError));

  return (
    <section className="coverage-report workspace-section" aria-labelledby="coverage-report-title">
      <header className="coverage-report-heading">
        <div>
          <p className="eyebrow">Planning and operations</p>
          <h1 id="coverage-report-title" className="section-title">Coverage report</h1>
          <p>Compare saved Workforce assignments with each facility’s staffing targets.</p>
        </div>
        {report && data && selectedSite && !facilityError && (
          <button className="secondary-button" onClick={() => downloadReport(selectedSite, data, report.rows)}>Download CSV</button>
        )}
      </header>
      <div className="coverage-report-controls">
        <label>Facility
          <select value={selectedSite?.id ?? ""} onChange={(event) => setSelectedId(event.target.value)} disabled={!facilities?.length}>
            {!facilities?.length && <option value="">No facilities</option>}
            {facilities?.map((facility) => <option value={facility.id} key={facility.id}>{facility.site_name}</option>)}
          </select>
        </label>
        <label>Report month
          <select value={month} onChange={(event) => setPeriod({ year, month: Number(event.target.value) })}>
            {months.map((name, index) => <option value={index + 1} key={name}>{name}</option>)}
          </select>
        </label>
        <label>Report year
          <select value={year} onChange={(event) => setPeriod({ year: Number(event.target.value), month })}>
            {years.map((value) => <option value={value} key={value}>{value}</option>)}
          </select>
        </label>
        <button className="secondary-button" disabled={pending} onClick={() => refresh((value) => value + 1)}>Refresh</button>
      </div>
      {pending && <p role="status">Loading coverage report…</p>}
      {facilityError && <p role="alert">{facilityError}</p>}
      {monthError && <p role="alert">{monthError}</p>}
      {!facilityError && facilities?.length === 0 && <p>Add a facility before reviewing coverage.</p>}
      {report && data && selectedSite && !facilityError && (
        <>
          <div className="coverage-report-summary">
            <div className="coverage-report-card">
              <span>Plan status</span>
              <strong>{data.status === "ready" ? "Ready to share" : "Draft"}</strong>
              <small>Revision {data.revision} · {report.reviewedDays} of {report.totalDays} dates reviewed</small>
            </div>
            <div className="coverage-report-card">
              <span>Dates with a site plan</span>
              <strong>{report.savedDays} of {report.totalDays}</strong>
              <small>{report.totalDays - report.savedDays} unknown · {report.closedDays} marked closed</small>
            </div>
            <div className="coverage-report-card">
              <span>Days below target</span>
              <strong>{report.gapDays}</strong>
              <small>{report.missingTargetDays} open with missing targets · {report.conflictDays} with assignment conflicts</small>
            </div>
            <div className="coverage-report-card">
              <span>Known planned shortfall</span>
              <strong>{report.assessedDays.md ? report.missing.md : "—"} MD · {report.assessedDays.crna ? report.missing.crna : "—"} CRNA</strong>
              <small>Summed across saved dates with a target for that role</small>
            </div>
          </div>
          {report.savedDays === 0 && (
            <p className="coverage-report-empty">No coverage is recorded for this facility and month. Save assignments, a closure, or staffing targets in Workforce to start the report.</p>
          )}
          <div className="coverage-report-table-head">
            <h2 id="coverage-daily-title">Daily coverage</h2>
            <label>Show dates
              <select value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
                <option value="all">All dates</option>
                <option value="exceptions">Coverage exceptions</option>
                <option value="unsaved">Unknown or unsaved dates</option>
              </select>
            </label>
          </div>
          <p className="coverage-report-footnote">Counts are planned people per date. Targets use current facility settings and any saved daily overrides. Actual hours and case activity aren’t captured here.</p>
          <div className="coverage-report-table-wrap" role="region" tabIndex={0} aria-labelledby="coverage-daily-title">
            <table className="coverage-report-table">
              <caption className="sr-only">{selectedSite.site_name} planned coverage for {months[month - 1]} {year}</caption>
              <thead>
                <tr><th scope="col">Date</th><th scope="col">MD planned / target</th><th scope="col">CRNA planned / target</th><th scope="col">Coverage</th><th scope="col">Review</th></tr>
              </thead>
              <tbody>
                {visibleRows?.map((row) => (
                  <tr key={row.date}>
                    <th scope="row"><time dateTime={row.date}>{formatDay(row.date)}</time></th>
                    <td><PlanCell role={row.md} /></td>
                    <td><PlanCell role={row.crna} /></td>
                    <td>
                      <span className="coverage-report-status" data-tone={statusTone(row)}>{row.state}</span>
                      {statusDetails(row) && <small>{statusDetails(row)}</small>}
                    </td>
                    <td>{row.reviewed === null ? "—" : row.reviewed ? "Reviewed" : "In progress"}</td>
                  </tr>
                ))}
                {!visibleRows?.length && <tr><td colSpan={5}>No dates match this filter.</td></tr>}
              </tbody>
            </table>
          </div>
          <CoverageScenario facilities={facilities ?? []} month={data} settings={settings} facilityId={selectedSite.id} />
        </>
      )}
    </section>
  );
}
