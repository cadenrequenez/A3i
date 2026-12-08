"use client";

import { useEffect, useRef, useState } from "react";
import { fetchApi, type TimeOff } from "../lib/api";
import { getToken } from "../lib/auth";
import type { ScheduleEntry } from "../lib/types";

type RuleIssue = {
  code: string;
  date: string | null;
  message: string;
  people: string[];
  severity: "error" | "warning" | "info";
};

type CallReview = { violations: RuleIssue[] };
type Props = {
  facilityId: number;
  year: number;
  month: number;
  monthLabel: string;
  savedSchedules: ScheduleEntry[];
  savedTimeOff: TimeOff[] | null;
  disabled: boolean;
  dirty: boolean;
  onOpenDate: (date: string) => void;
};

function isCallReview(value: unknown): value is CallReview {
  if (!value || typeof value !== "object" || !("violations" in value) || !Array.isArray(value.violations)) return false;
  return value.violations.every((issue: unknown) => {
    if (!issue || typeof issue !== "object") return false;
    const row = issue as Partial<RuleIssue>;
    const date = typeof row.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
      ? new Date(`${row.date}T00:00:00Z`)
      : null;
    return typeof row.code === "string" && typeof row.message === "string" &&
      (row.severity === "error" || row.severity === "warning" || row.severity === "info") &&
      (row.date === null || date !== null && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === row.date) &&
      Array.isArray(row.people) && row.people.every(person => typeof person === "string");
  });
}

const dateFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", timeZone: "UTC",
});

export default function CallRuleReview({
  facilityId, year, month, monthLabel, savedSchedules, savedTimeOff, disabled, dirty, onOpenDate,
}: Props) {
  const [snapshot, setSnapshot] = useState<{ rows: RuleIssue[]; schedules: ScheduleEntry[]; timeOff: TimeOff[] | null }>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  async function check() {
    setError("");
    setSnapshot(undefined);
    setPending(true);
    const signal = new AbortController();
    controller.current = signal;
    try {
      const response = await fetchApi(
        `/api/v1/schedules/call-review?facility_id=${facilityId}&year=${year}&month=${month}`,
        {
          headers: { Authorization: `Bearer ${getToken()}` },
          cache: "no-store",
          signal: AbortSignal.any([signal.signal, AbortSignal.timeout(45000)]),
        },
      );
      if (!response.ok) throw new Error("A3i couldn’t check the saved month. Try again.");
      const result: unknown = await response.json();
      if (!isCallReview(result)) throw new Error("A3i returned an unreadable review. Try again.");
      if (!signal.signal.aborted) setSnapshot({ rows: result.violations, schedules: savedSchedules, timeOff: savedTimeOff });
    } catch (cause) {
      if (!signal.signal.aborted) {
        const timeout = cause instanceof DOMException && cause.name === "TimeoutError";
        setError(timeout ? "The rule check took too long. Try again." : cause instanceof Error ? cause.message : "The rule check could not finish.");
      }
    } finally {
      if (!signal.signal.aborted) setPending(false);
    }
  }

  const stale = snapshot && (snapshot.schedules !== savedSchedules || snapshot.timeOff !== savedTimeOff);
  const byDate = new Map<string | null, RuleIssue[]>();
  if (snapshot && !stale) {
    for (const issue of snapshot.rows) {
      const group = byDate.get(issue.date) ?? [];
      group.push(issue);
      byDate.set(issue.date, group);
    }
  }

  return (
    <section className="call-rule-review" aria-labelledby="rio-rule-review-heading" aria-busy={pending}>
      <header className="coverage-panel-heading">
        <div>
          <h2 id="rio-rule-review-heading">Call rule review</h2>
          <p>Check the saved Rio Grande schedule for {monthLabel}, then open a flagged day to review it.</p>
        </div>
        <button type="button" className="primary-button" disabled={disabled || dirty || pending} onClick={() => void check()}>
          {pending ? "Checking…" : snapshot ? "Run check again" : "Check saved month"}
        </button>
      </header>
      {dirty && <p role="status">Save the current day before running a new check.</p>}
      {stale && <p role="status">The saved schedule changed. Run the check again for current results.</p>}
      {error && <p className="coverage-error" role="alert">{error}</p>}
      {snapshot && !stale && (
        <>
          <p className="coverage-review-summary" role="status">
            {snapshot.rows.length === 0
              ? "No issues found by the implemented Rio Grande checks."
              : `${snapshot.rows.length} ${snapshot.rows.length === 1 ? "finding" : "findings"} across ${byDate.size - Number(byDate.has(null))} flagged days.`}
          </p>
          {snapshot.rows.length > 0 && (
            <ul className="coverage-findings" aria-label="Call schedule findings">
              {[...byDate].sort(([a], [b]) => (a ?? "").localeCompare(b ?? "")).map(([date, issues]) => (
                <li key={date ?? "month"}>
                  <div className="coverage-finding-date">
                    <strong>{date ? dateFormat.format(new Date(`${date}T00:00:00Z`)) : "Month-wide"}</strong>
                    {date && (
                      <button type="button" className="secondary-button" disabled={disabled} onClick={() => onOpenDate(date)}
                        aria-label={`Open ${dateFormat.format(new Date(`${date}T00:00:00Z`))}`}>
                        Open day
                      </button>
                    )}
                  </div>
                  <ul>{issues.map((issue, i) => (
                    <li key={`${issue.code}-${i}`}>
                      <span className="coverage-report-status" data-tone={issue.severity === "error" ? "danger" : issue.severity === "warning" ? "warning" : "neutral"}>
                        {issue.severity === "error" ? "Conflict" : issue.severity === "warning" ? "Review" : "Note"}
                      </span>
                      <span>{issue.message}{issue.people.length > 0 && <small>{issue.people.join(", ")}</small>}</span>
                    </li>
                  ))}</ul>
                </li>
              ))}
            </ul>
          )}
          <p className="coverage-scope-note">Review covers the rules implemented in A3i. Confirm facility policy and guest privileges before distribution.</p>
        </>
      )}
    </section>
  );
}
