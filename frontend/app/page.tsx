"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import ScheduleWorkspace from "../components/ScheduleWorkspace";
import { getToken, watchAccountSession } from "../lib/auth";
import { API_BASE_URL } from "../lib/connection";
import { fetchProfile, type AccountProfile } from "../lib/api";

function SectionLoading() {
  return <p className="px-5 py-5 text-sm text-slate-600" role="status">Loading workspace section…</p>;
}

const WorkforceBoard = dynamic(() => import("../components/WorkforceBoard"), { loading: SectionLoading });
const TeamRoster = dynamic(() => import("../components/TeamRoster"), { loading: SectionLoading });
const SitesList = dynamic(() => import("../components/SitesList"), { loading: SectionLoading });
const AnalyticsPanel = dynamic(() => import("../components/AnalyticsPanel"), { loading: SectionLoading });
const CoverageReport = dynamic(() => import("../components/CoverageReport"), { loading: SectionLoading });
const FeedbackPanel = dynamic(() => import("../components/FeedbackPanel"), { loading: SectionLoading });

const TABS = ["Schedule", "Workforce", "Coverage", "Staff", "Sites", "Analytics", "Requests"] as const;
type WorkspaceTab = (typeof TABS)[number];
const icons = [
  "M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2Z",
  "M3 6h18M3 12h18M3 18h18M8 3v18M16 3v18",
  "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8m8 .13a4 4 0 0 1 0 7.75",
  "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  "M4 19V9m8 10V4m8 15v-7M2 22h20",
  "M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9H13a8.5 8.5 0 0 1 8 8v.5Z",
];
export default function DashboardPage() {
  useEffect(() => watchAccountSession(), []);
  const [activeTab, setActiveTab] = useState<WorkspaceTab | null>(null);
  const [visitedSchedule, setVisitedSchedule] = useState(false);
  const [visitedWorkforce, setVisitedWorkforce] = useState(false);
  const activateTab = useCallback((tab: WorkspaceTab) => {
    if (tab === "Schedule") setVisitedSchedule(true);
    if (tab === "Workforce") setVisitedWorkforce(true);
    setActiveTab(tab);
  }, []);
  useEffect(() => {
    const section = new URLSearchParams(window.location.search).get("section");
    activateTab(section === "requests" ? "Requests" : section === "coverage" ? "Coverage" : "Schedule");
  }, [activateTab]);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [profilePending, setProfilePending] = useState(true);
  useEffect(() => {
    let current = true;
    fetchProfile(getToken())
      .then((result) => { if (current) setProfile(result); })
      .catch(() => {})
      .finally(() => { if (current) setProfilePending(false); });
    return () => { current = false; };
  }, []);
  const [rosterVersion, setRosterVersion] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const workforceSave = useRef<(() => Promise<boolean>) | null>(null);
  const registerWorkforceSave = useCallback(
    (guard: (() => Promise<boolean>) | null) => {
      workforceSave.current = guard;
    },
    [],
  );
  async function chooseTab(tab: WorkspaceTab) {
    if (activeTab === tab) return;
    if (
      activeTab === "Workforce" &&
      workforceSave.current &&
      !(await workforceSave.current())
    )
      return;
    activateTab(tab);
  }
  async function signOut() {
    if (workforceSave.current && !(await workforceSave.current())) {
      activateTab("Workforce");
      return;
    }
    let token: string | undefined;
    try {
      token = getToken();
    } catch {
      return;
    }
    setSigningOut(true);
    try {
      await fetch(`${API_BASE_URL}/api/v1/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });
    } catch {
    } finally {
      localStorage.removeItem("a3i_token");
      localStorage.removeItem("a3i_role");
      document.cookie = "a3i_token=; path=/; Max-Age=0";
      document.cookie = "a3i_role=; path=/; Max-Age=0";
      window.location.assign("/login");
    }
  }
  return (
    <div className="workspace-shell">
      <a className="skip-link" href="#workspace-content">
        Skip to content
      </a>
      <aside className="workspace-sidebar">
        <a href="/" aria-label="A3i home" className="workspace-brand">
          <img src="/logos/a3i-sidebar.webp" alt="A3i" width="256" height="158" />
        </a>
        <nav aria-label="Workspace sections">
          {TABS.map((tab, i) => (
            <button
              key={tab}
              aria-current={activeTab === tab ? "page" : undefined}
              onClick={() => void chooseTab(tab)}
            >
              <svg
                aria-hidden="true"
                width="21"
                height="21"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={icons[i]} />
              </svg>
              {tab === "Staff" ? "Team" : tab === "Sites" ? "Facilities" : tab}
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <button onClick={signOut} disabled={signingOut}>
            <span aria-hidden="true">↗</span>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </aside>
      <main id="workspace-content" className="workspace-main" tabIndex={-1}>
        <header className="workspace-masthead">
          <div>
            <p className="masthead-kicker">Your scheduling workspace</p>
            <p className="workspace-owner">
              {profile?.display_name || profile?.username || "Welcome to A3i"}
              {profile?.title && <span>{profile.title}</span>}
            </p>
          </div>
          <span className="workspace-privacy">
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <rect x="5" y="10" width="14" height="11" rx="2" />
              <path d="M8 10V7a4 4 0 0 1 8 0v3" />
            </svg>{" "}
            Your private workspace
          </span>
        </header>
        {!activeTab && <SectionLoading />}
        {visitedSchedule && (
          <div hidden={activeTab !== "Schedule"}>
            <ScheduleWorkspace
              accountKey={profile?.username}
              onOpenWorkforce={() => activateTab("Workforce")}
            />
          </div>
        )}
        {visitedWorkforce && (
          <div hidden={activeTab !== "Workforce"}>
            {profilePending ? <SectionLoading /> : (
              <WorkforceBoard
                accountKey={profile?.username}
                onManageTeam={() => activateTab("Staff")}
                rosterVersion={rosterVersion}
                onSaveGuard={registerWorkforceSave}
              />
            )}
          </div>
        )}
        {activeTab === "Coverage" && <CoverageReport />}
        {activeTab === "Requests" && <FeedbackPanel />}
        {(activeTab === "Staff" || activeTab === "Sites" || activeTab === "Analytics") && (
          <div className="workspace-section">
            <p className="eyebrow">A3i workspace</p>
            <h1 className="section-title">
              {activeTab === "Analytics"
                ? "Team workload"
                : activeTab === "Sites"
                  ? "Your facilities"
                  : "Your team"}
            </h1>
            {activeTab === "Staff" ? (
              <TeamRoster
                onSaved={() => {
                  setRosterVersion((v) => v + 1);
                  window.dispatchEvent(new Event("a3i-team-saved"));
                }}
              />
            ) : activeTab === "Sites" ? (
              <SitesList />
            ) : (
              <AnalyticsPanel />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
