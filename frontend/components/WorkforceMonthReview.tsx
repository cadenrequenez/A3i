import type { WorkforceMonth } from "../lib/workforce";
import { reviewWorkforceMonth } from "../lib/workforceMonthReview";

type Props = {
  month: WorkforceMonth;
  canEdit: boolean;
  busy: boolean;
  unsaved: boolean;
  error: string;
  onOpenDay: (day: number) => void;
  onMarkReady: () => void;
  onReload: () => void;
};

const dayLabel = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const stateLabel = {
  missing: "No saved day",
  unreviewed: "Still needs review",
  warning: "Staffing warnings",
};

export default function WorkforceMonthReview({
  month, canEdit, busy, unsaved, error, onOpenDay, onMarkReady, onReload,
}: Props) {
  const review = reviewWorkforceMonth(month);
  const ready = month.status === "ready" && review.canMarkReady && !unsaved;

  return (
    <section
      aria-labelledby="workforce-month-review-title"
      className="mb-4 rounded-xl border border-slate-200 bg-white p-4 print:hidden"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 id="workforce-month-review-title" className="text-base font-semibold">
            Month review
          </h3>
          <p className="text-sm text-slate-600">Saved review and staffing checks across all workforce calendars.</p>
        </div>
        <span
          role="status"
          className={ready
            ? "rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800"
            : "rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700"}
        >
          {ready ? "Ready" : "Draft"}
        </span>
      </div>
      <dl className="my-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {[
          { label: "Reviewed and clear", value: `${review.totals.reviewed}/${review.daysInMonth}` },
          { label: "With staffing warnings", value: review.totals.warning },
          { label: "Still need review", value: review.totals.unreviewed },
          { label: "Days without a save", value: review.totals.missing },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg bg-slate-50 p-2.5 sm:p-3">
            <dt className="text-xs text-slate-600">{label}</dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {review.exceptions.length > 0 && (
        <details className="rounded-lg border border-slate-200">
          <summary className="cursor-pointer rounded-lg p-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            Days to review ({review.exceptions.length})
          </summary>
          <ul className="max-h-80 divide-y divide-slate-200 overflow-auto border-t border-slate-200">
            {review.exceptions.map(({ date, day, saved, state }) => {
              if (state === "reviewed") return null;
              const label = dayLabel.format(new Date(date + "T00:00:00Z"));
              return (
                <li key={date} className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm">
                  <div className="min-w-0 flex-1 space-y-1 [overflow-wrap:anywhere]">
                    <p><strong>{label}</strong> <span className="text-slate-600">· {stateLabel[state]}</span></p>
                    {saved && !saved.payload.reviewed && state === "warning" && (
                      <p className="text-xs text-slate-600">Still needs review</p>
                    )}
                    {saved && saved.warnings.length > 0 && (
                      <ul className="list-disc pl-4 text-xs text-slate-700">
                        {saved.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                      </ul>
                    )}
                  </div>
                  <button type="button" disabled={busy} aria-label={`Open day ${label}`} onClick={() => onOpenDay(day)}>
                    Open day
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600">
          {unsaved ? "Save the selected day to update the review." :
            review.canMarkReady ? "Every day is saved, reviewed, and clear." :
            "Mark each saved day Done and clear its staffing warnings before marking the month ready."}
        </p>
        {canEdit && !ready && (
          <button
            type="button"
            disabled={busy || unsaved || !review.canMarkReady}
            onClick={onMarkReady}
          >
            Mark month ready
          </button>
        )}
      </div>
      {error && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm">
          <p className="text-amber-900" role="alert">{error}</p>
          <button type="button" disabled={busy} onClick={onReload}>Reload month</button>
        </div>
      )}
    </section>
  );
}
