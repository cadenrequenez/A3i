"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import ScheduleBoard from "./ScheduleBoard";
import { fetchFacilities } from "../lib/api";
import { getToken } from "../lib/auth";
import type { Facility } from "../lib/types";

const DriscollCalendar = dynamic(() => import("./DriscollCalendar"), {
  loading: () => <p className="px-5 py-5 text-sm text-slate-600" role="status">Loading Driscoll calendar…</p>,
});

export default function ScheduleWorkspace({ accountKey, onOpenWorkforce }: { accountKey?: string; onOpenWorkforce:()=>void }) {
  const [calendar, setCalendar] = useState<"rio" | "driscoll">("rio");
  const [locked, setLocked] = useState(true);
  const [driscoll, setDriscoll] = useState<Facility | null>(null);
  useEffect(() => {
    let current = true;
    fetchFacilities(getToken())
      .then(sites => {
        if (current) setDriscoll(sites.find(site => /driscoll/i.test(site.site_name)) ?? null);
      })
      .catch(() => {});
    return () => { current = false; };
  }, []);
  function selectCalendar(next: typeof calendar) {
    if (locked || next === calendar) return;
    setLocked(true);
    setCalendar(next);
  }
  return <>
    <div className="facility-calendar-picker">
      <span className="eyebrow">Call calendar</span>
      <div role="group" aria-label="Choose call calendar">
        <button type="button" aria-pressed={calendar === "rio"} disabled={locked && calendar !== "rio"} onClick={() => selectCalendar("rio")}>Rio Grande</button>
        <button type="button" aria-pressed={calendar === "driscoll"} disabled={locked && calendar !== "driscoll"} onClick={() => selectCalendar("driscoll")}>Driscoll Pediatrics</button>
      </div>
      {locked && <small>Finish loading or save your day before switching calendars.</small>}
    </div>
    {calendar === "rio" ? <ScheduleBoard accountKey={accountKey} onNavigationLockChange={setLocked}/> : <DriscollCalendar facility={driscoll} accountKey={accountKey} onNavigationLockChange={setLocked} onOpenWorkforce={onOpenWorkforce}/>}
  </>;
}
