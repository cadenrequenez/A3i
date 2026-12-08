import type { WorkforceDay, WorkforceMonth } from "./workforce";

type ReviewDay = {
  day: number;
  date: string;
  state: "missing" | "unreviewed" | "warning" | "reviewed";
  saved: WorkforceDay | undefined;
};

export function reviewWorkforceMonth(month: WorkforceMonth) {
  const daysInMonth = new Date(month.year, month.month, 0).getDate();
  const savedDays = new Map(month.days.map((day) => [day.date, day]));
  const totals = { missing: 0, unreviewed: 0, warning: 0, reviewed: 0 };
  const prefix = `${month.year}-${String(month.month).padStart(2, "0")}-`;
  const days: ReviewDay[] = [];

  for (let day = 1; day <= daysInMonth; day += 1) {
    const date = prefix + String(day).padStart(2, "0");
    const saved = savedDays.get(date);
    let state: ReviewDay["state"] = "reviewed";
    if (!saved) state = "missing";
    else if (saved.warnings.length) state = "warning";
    else if (!saved.payload.reviewed) state = "unreviewed";
    totals[state] += 1;
    days.push({ day, date, state, saved });
  }

  return {
    daysInMonth,
    totals,
    exceptions: days.filter(({ state }) => state !== "reviewed"),
    canMarkReady: totals.reviewed === daysInMonth,
  };
}
