"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Bookmark,
  Calendar,
  ClipboardList,
  Clock,
  FileText,
  History,
  MessageSquare,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type {
  DemandSettings,
  FixSpec,
  FixTestResult,
  ReportPreview,
  SavedScenario,
  SiteLayout,
  WhatIfResult,
  WorkItem,
} from "@/lib/types";
import { useParkTwin } from "@/context/ParkTwinContext";
import { useToast } from "@/components/ToastProvider";
import { CarParkMap } from "@/components/CarParkMap";
import { BayTypeGauges } from "@/components/BayTypeGauges";
import { DemandControls } from "@/components/DemandControls";
import { ShortfallPanel } from "@/components/ShortfallPanel";
import { FixTesterCard } from "@/components/FixTesterCard";
import { ReportPreviewModal } from "@/components/ReportPreviewModal";
import { MarkdownReport } from "@/components/MarkdownReport";

function upcomingFridayIso(): string {
  const now = new Date();
  const delta = (5 - now.getDay() + 7) % 7;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function WorkItemsPage() {
  const {
    site,
    role,
    loadSampleSite,
    setRovoOpen,
    setPanelDemandOverride,
  } = useParkTwin();
  const { showToast } = useToast();

  const [items, setItems] = useState<WorkItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [loadingItems, setLoadingItems] = useState(true);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const [scenarios, setScenarios] = useState<SavedScenario[]>([]);
  const [scenarioName, setScenarioName] = useState("");
  const [historicalNotice, setHistoricalNotice] = useState<{
    scenarioId: number;
    savedVersion: number;
    latestVersion: number;
  } | null>(null);

  // New work item mini-form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newDate, setNewDate] = useState("");

  // Embedded ParkTwin Panel state
  const [closedRows, setClosedRows] = useState<string[]>(["C"]);
  const [targetDate, setTargetDate] = useState<string>("");
  const [demand, setDemand] = useState<DemandSettings | null>(null);

  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [whatIf, setWhatIf] = useState<WhatIfResult | null>(null);
  const [replayedLayout, setReplayedLayout] = useState<SiteLayout | null>(null);
  const [fixResult, setFixResult] = useState<FixTestResult | null>(null);
  const [testingFix, setTestingFix] = useState(false);

  // Day View Time Slider
  const [sliderIdx, setSliderIdx] = useState<number>(12); // ~10:00
  const [mapMode, setMapMode] = useState<"changed" | "baseline" | "fix">("changed");

  // Report Preview Modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [reportPreview, setReportPreview] = useState<ReportPreview | null>(null);
  const [postingReport, setPostingReport] = useState(false);
  const [alreadyPostedMsg, setAlreadyPostedMsg] = useState<string | null>(null);

  const selectedItem = items.find((i) => i.id === selectedId) || null;
  const activeDemand = demand ?? site?.default_demand ?? null;

  const selectItem = useCallback((item: WorkItem | null) => {
    setSelectedId(item?.id ?? null);
    if (item) {
      setClosedRows(item.default_rows.length ? item.default_rows : ["C"]);
      setTargetDate(item.target_date);
      setWhatIf(null);
      setFixResult(null);
      setRunError(null);
      setHistoricalNotice(null);
    }
  }, []);

  const fetchAll = useCallback(async () => {
    setLoadingItems(true);
    setItemsError(null);
    try {
      const [wiRes, scRes] = await Promise.all([
        api.listWorkItems(role),
        api.listScenarios(role),
      ]);
      setItems(wiRes.items);
      setScenarios(scRes.scenarios);
      setSelectedId((prev) =>
        prev && wiRes.items.some((x) => x.id === prev)
          ? prev
          : wiRes.items[0]?.id ?? null
      );
    } catch (err) {
      setItemsError(err instanceof ApiError ? err.message : "Failed to load Jira work items.");
    } finally {
      setLoadingItems(false);
    }
  }, [role]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [wiRes, scRes] = await Promise.all([
          api.listWorkItems(role),
          api.listScenarios(role),
        ]);
        if (!cancelled) {
          setItems(wiRes.items);
          setScenarios(scRes.scenarios);
          setItemsError(null);
          const defaultFri = upcomingFridayIso();
          setNewDate((prev) => prev || defaultFri);
          if (wiRes.items.length > 0) {
            const first = wiRes.items[0];
            setSelectedId((prev) => {
              const keep = prev && wiRes.items.some((x) => x.id === prev);
              if (!keep) {
                setClosedRows(first.default_rows.length ? first.default_rows : ["C"]);
                setTargetDate(first.target_date);
              }
              return keep ? prev : first.id;
            });
          } else {
            setSelectedId(null);
            setTargetDate((prev) => prev || defaultFri);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setItemsError(err instanceof ApiError ? err.message : "Failed to load Jira work items.");
        }
      } finally {
        if (!cancelled) {
          setLoadingItems(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role]);

  // Sync panel demand override to context for Rovo parity
  useEffect(() => {
    setPanelDemandOverride(activeDemand);
    return () => setPanelDemandOverride(null);
  }, [activeDemand, setPanelDemandOverride]);

  const handleCreateDemo = async () => {
    try {
      const res = await api.createDemoWorkItem(role);
      await fetchAll();
      selectItem(res.item);
      showToast(
        res.created
          ? `Created demo work item ${res.item.key}: ${res.item.title}`
          : `Opened existing demo work item ${res.item.key}`,
        "success"
      );
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to create demo work item.", "error");
    }
  };

  const handleCreateCustomItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    try {
      const res = await api.createWorkItem(
        {
          title: newTitle.trim(),
          description: newDesc.trim() || "Planned car park change request.",
          default_rows: ["C"],
          target_date: newDate,
        },
        role
      );
      setNewTitle("");
      setNewDesc("");
      setShowNewForm(false);
      await fetchAll();
      selectItem(res.item);
      showToast(`Created work item ${res.item.key}.`, "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to create work item.", "error");
    }
  };

  const toggleRow = (row: string) => {
    setWhatIf(null);
    setFixResult(null);
    setReplayedLayout(null);
    setHistoricalNotice(null);
    setClosedRows((prev) =>
      prev.includes(row) ? prev.filter((r) => r !== row) : [...prev, row]
    );
  };

  const handleRunWhatIf = async () => {
    if (!site) {
      setRunError("No car park site is loaded. Load the sample site first.");
      setWhatIf(null);
      return;
    }
    const activeDemand = demand || site.default_demand;
    if (activeDemand.visitor_share + activeDemand.ev_share + activeDemand.permit_share > 100) {
      setRunError("Driver shares exceed 100%. Adjust Demand Settings first.");
      setWhatIf(null);
      return;
    }

    setRunning(true);
    setRunError(null);
    setFixResult(null);
    setReplayedLayout(null);
    setHistoricalNotice(null);
    try {
      const res = await api.runWhatIf(
        {
          closed_rows: closedRows,
          target_date: targetDate,
          demand: activeDemand,
        },
        role
      );
      setWhatIf(res);
      setMapMode("changed");
      // Snap slider near peak occupancy time
      const peakIdx = res.changed.snapshots.findIndex(
        (s) => s.time_label >= res.changed.peak_occupancy_time
      );
      setSliderIdx(peakIdx >= 0 ? peakIdx : 12);
    } catch (err) {
      setWhatIf(null);
      setRunError(err instanceof ApiError ? err.message : "What-if simulation failed.");
    } finally {
      setRunning(false);
    }
  };

  const handleTestFix = async (fix: FixSpec) => {
    if (!site) return;
    setTestingFix(true);
    setRunError(null);
    try {
      const res = await api.testFix(
        {
          closed_rows: closedRows,
          target_date: targetDate,
          fix,
          demand: demand || site.default_demand,
          site_version: whatIf?.site_version,
        },
        role
      );
      setFixResult(res);
      if (res.with_fix) setMapMode("fix");
    } catch (err) {
      setFixResult(null);
      showToast(err instanceof ApiError ? err.message : "Fix test failed.", "error");
    } finally {
      setTestingFix(false);
    }
  };

  const handlePreviewReport = async () => {
    if (!selectedItem || !site) return;
    setAlreadyPostedMsg(null);
    try {
      const prev = await api.previewReport(
        {
          work_item_id: selectedItem.id,
          closed_rows: closedRows,
          target_date: targetDate,
          demand: demand || site.default_demand,
          fix: fixResult?.fix || null,
          site_version: whatIf?.site_version,
        },
        role
      );
      setReportPreview(prev);
      setPreviewOpen(true);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not generate report preview.", "error");
    }
  };

  const handlePostReport = async () => {
    if (!selectedItem || !site) return;
    setPostingReport(true);
    try {
      const res = await api.postWorkItemComment(
        selectedItem.id,
        {
          closed_rows: closedRows,
          target_date: targetDate,
          demand: demand || site.default_demand,
          fix: fixResult?.fix || null,
          site_version: whatIf?.site_version,
        },
        role
      );
      await fetchAll();
      if (res.duplicate_prevented) {
        setAlreadyPostedMsg("Already posted to this work item — duplicate comment prevented.");
        showToast("Report already posted (duplicate prevented).", "info");
      } else {
        setAlreadyPostedMsg("Decision report posted to Jira work item.");
        showToast(`Posted decision report to ${selectedItem.key}.`, "success");
      }
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Failed to post report.", "error");
    } finally {
      setPostingReport(false);
    }
  };

  const handleSaveScenario = async () => {
    if (!site || !whatIf) return;
    const label =
      scenarioName.trim() ||
      `${selectedItem ? selectedItem.key + " — " : ""}Close Row ${closedRows.join(",")} (${targetDate})`;
    try {
      await api.saveScenario(
        {
          name: label,
          work_item_id: selectedItem?.id ?? null,
          closed_rows: closedRows,
          target_date: targetDate,
          demand: demand || site.default_demand,
          fix: fixResult?.fix || null,
          site_version: whatIf.site_version,
        },
        role
      );
      setScenarioName("");
      await fetchAll();
      showToast(`Saved scenario "${label}".`, "success");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not save scenario.", "error");
    }
  };

  const handleReplayScenario = async (scenarioId: number, useLatest = false) => {
    setRunning(true);
    setRunError(null);
    try {
      const res = await api.replayScenario(scenarioId, useLatest, role);
      setClosedRows(res.scenario.closed_rows);
      setTargetDate(res.scenario.target_date);
      setDemand(res.scenario.demand);
      setWhatIf(res.what_if);
      setReplayedLayout(res.layout);
      setFixResult(res.fix_result);
      setMapMode("changed");
      if (res.is_historical_site && res.latest_site_version) {
        setHistoricalNotice({
          scenarioId,
          savedVersion: res.what_if.site_version,
          latestVersion: res.latest_site_version,
        });
      } else {
        setHistoricalNotice(null);
      }
      showToast(
        `Loaded saved scenario "${res.scenario.name}" (Site v${res.what_if.site_version}).`,
        "info"
      );
    } catch (err) {
      setRunError(err instanceof ApiError ? err.message : "Could not replay scenario.");
    } finally {
      setRunning(false);
    }
  };

  const handleDeleteScenario = async (scenarioId: number) => {
    try {
      await api.deleteScenario(scenarioId, role);
      await fetchAll();
      showToast("Deleted saved scenario.", "info");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Could not delete scenario.", "error");
    }
  };

  const activeSim =
    mapMode === "fix" && fixResult?.with_fix
      ? fixResult.with_fix
      : mapMode === "baseline"
      ? whatIf?.baseline
      : whatIf?.changed;
  const activeSnapshot = activeSim?.snapshots[Math.min(sliderIdx, (activeSim?.snapshots.length ?? 1) - 1)];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left Sidebar: Jira Work Items + Saved Scenarios */}
      <aside className="lg:col-span-3 space-y-4">
        <div className="rounded-xl border border-[#DCDFE4] bg-white p-3.5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-sm font-bold text-[#172B4D]">
              <ClipboardList className="w-4 h-4 text-[#0C66E4]" />
              <span>Jira Work Items</span>
            </div>
            <button
              type="button"
              disabled={role === "viewer"}
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-[#DCDFE4] px-2 py-1 text-[11px] font-semibold text-[#172B4D] hover:bg-[#F1F2F4] disabled:opacity-50"
            >
              <Plus className="w-3 h-3" />
              New
            </button>
          </div>

          <button
            type="button"
            disabled={role === "viewer"}
            onClick={() => void handleCreateDemo()}
            className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0C66E4] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Create Demo Work Item (FAC-101)
          </button>

          {showNewForm && (
            <form onSubmit={handleCreateCustomItem} className="space-y-2 pt-2 border-t border-[#EBECF0]">
              <input
                type="text"
                required
                placeholder="Summary (e.g. EV charger install in Row B)"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-xs text-[#172B4D]"
              />
              <textarea
                rows={2}
                placeholder="Description..."
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-xs text-[#172B4D]"
              />
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-xs text-[#172B4D]"
              />
              <button
                type="submit"
                className="w-full rounded-md bg-[#1F845A] py-1.5 text-xs font-semibold text-white hover:bg-[#164B35]"
              >
                Create Work Item
              </button>
            </form>
          )}

          {loadingItems ? (
            <div className="py-4 text-center text-xs text-[#626F86]">Loading work items...</div>
          ) : itemsError ? (
            <div className="rounded-lg bg-[#FFECEB] p-2.5 text-xs text-[#AE2E24]">{itemsError}</div>
          ) : items.length === 0 ? (
            <div className="py-4 text-center text-xs text-[#626F86]">
              No work items yet. Click <strong>Create Demo Work Item</strong> above to start Journey C.
            </div>
          ) : (
            <ul className="space-y-1.5">
              {items.map((item) => {
                const active = item.id === selectedId;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectItem(item)}
                      className={`w-full text-left rounded-lg border p-2.5 transition ${
                        active
                          ? "border-[#0C66E4] bg-[#E9F2FF]"
                          : "border-[#EBECF0] bg-white hover:bg-[#F7F8F9]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[#0055CC]">{item.key}</span>
                        <span className="rounded bg-[#F1F2F4] px-1.5 py-0.5 text-[10px] font-semibold text-[#44546F]">
                          {item.comments.length} report{item.comments.length === 1 ? "" : "s"}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#172B4D] mt-0.5 line-clamp-2">
                        {item.title}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Saved Scenarios Box */}
        <div className="rounded-xl border border-[#DCDFE4] bg-white p-3.5 space-y-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-[#172B4D]">
            <History className="w-4 h-4 text-[#5E4DB2]" />
            <span>Saved Scenarios</span>
          </div>

          {scenarios.length === 0 ? (
            <p className="text-xs text-[#626F86]">
              Run a what-if analysis and save it to reopen or compare later.
            </p>
          ) : (
            <ul className="space-y-2">
              {scenarios.map((sc) => (
                <li
                  key={sc.id}
                  className="rounded-lg border border-[#EBECF0] bg-[#F7F8F9] p-2.5 space-y-1.5"
                >
                  <div className="text-xs font-semibold text-[#172B4D]">{sc.name}</div>
                  <div className="text-[11px] text-[#626F86] tabular-nums">
                    Site v{sc.site_version} · Row {sc.closed_rows.join(",") || "None"} · {sc.target_date} · Seed{" "}
                    {sc.demand.seed}
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => void handleReplayScenario(sc.id, false)}
                      className="rounded bg-white border border-[#DCDFE4] px-2 py-1 text-[11px] font-semibold text-[#0055CC] hover:bg-[#E9F2FF]"
                    >
                      Reopen
                    </button>
                    <button
                      type="button"
                      disabled={role === "viewer"}
                      onClick={() => void handleDeleteScenario(sc.id)}
                      aria-label={`Delete scenario ${sc.name}`}
                      className="p-1 rounded text-[#626F86] hover:text-[#C9372C] disabled:opacity-40"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      {/* Main Content: Selected Jira Work Item + Embedded ParkTwin Panel */}
      <section className="lg:col-span-9 space-y-5">
        {!site && (
          <div className="rounded-xl border border-[#F5CD47] bg-[#FFF7D6] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-[#7F5F01]">
              <strong>No car park site loaded.</strong> Load the 60-bay sample site to run what-if planning on work items.
            </div>
            <button
              type="button"
              disabled={role === "viewer"}
              onClick={() => void loadSampleSite()}
              className="rounded-lg bg-[#0C66E4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
            >
              Load Sample Site
            </button>
          </div>
        )}

        {!selectedItem ? (
          <div className="rounded-xl border border-[#DCDFE4] bg-white p-10 text-center space-y-3">
            <h2 className="text-base font-bold text-[#172B4D]">Select or Create a Jira Work Item</h2>
            <p className="text-sm text-[#44546F] max-w-md mx-auto">
              Create the demo work item (<strong>FAC-101: Resurface row C on Friday</strong>) from the left panel to test row closures, review hourly shortfalls, test a fix, and post a decision report.
            </p>
          </div>
        ) : (
          <>
            {/* Jira Work Item Header Card */}
            <div className="rounded-xl border border-[#DCDFE4] bg-white p-5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-[#E9F2FF] px-2 py-0.5 text-xs font-bold text-[#0055CC]">
                    {selectedItem.key}
                  </span>
                  <span className="rounded-full bg-[#FFF7D6] border border-[#F5CD47] px-2.5 py-0.5 text-[11px] font-semibold text-[#7F5F01]">
                    {selectedItem.status}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setRovoOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#F3F0FF] border border-[#D8D0F7] px-3 py-1.5 text-xs font-semibold text-[#352C63] hover:bg-[#E7E1FF]"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ask Rovo Planner
                </button>
              </div>
              <h1 className="text-lg font-bold text-[#172B4D]">{selectedItem.title}</h1>
              <p className="text-sm text-[#44546F]">{selectedItem.description}</p>
            </div>

            {/* Embedded ParkTwin Issue Panel */}
            <div className="rounded-xl border-2 border-[#0C66E4]/25 bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EBECF0] pb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#172B4D]">
                    ParkTwin What-If Planning Panel
                  </h2>
                  <p className="text-xs text-[#44546F]">
                    Select rows to close and a planned date, confirm demand assumptions, and run the deterministic day simulation.
                  </p>
                </div>
                {site && (
                  <Link
                    href="/site-builder"
                    className="text-xs font-semibold text-[#0C66E4] hover:underline"
                  >
                    Edit Site v{site.version} →
                  </Link>
                )}
              </div>

              {/* Row Selection + Date Picker + Run CTA */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
                <div className="md:col-span-5 space-y-1.5">
                  <span className="text-xs font-semibold text-[#44546F]">Rows to Close</span>
                  <div className="flex flex-wrap gap-2">
                    {(site?.layout.rows || ["A", "B", "C", "D"]).map((row) => {
                      const active = closedRows.includes(row);
                      return (
                        <button
                          key={row}
                          type="button"
                          onClick={() => toggleRow(row)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                            active
                              ? "bg-[#FFECEB] border-[#C9372C] text-[#AE2E24]"
                              : "bg-white border-[#DCDFE4] text-[#172B4D] hover:bg-[#F1F2F4]"
                          }`}
                        >
                          Row {row} {active ? "✓" : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="md:col-span-4 flex flex-col gap-1 text-xs">
                  <span className="font-semibold text-[#44546F] flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Planned Date (today or future)
                  </span>
                  <input
                    type="date"
                    value={targetDate}
                    onChange={(e) => {
                      setTargetDate(e.target.value);
                      setWhatIf(null);
                      setFixResult(null);
                      setReplayedLayout(null);
                      setHistoricalNotice(null);
                    }}
                    className="rounded-lg border border-[#DCDFE4] px-3 py-1.5 text-sm text-[#172B4D] bg-white"
                  />
                </label>

                <div className="md:col-span-3">
                  <button
                    type="button"
                    disabled={running || !site}
                    onClick={() => void handleRunWhatIf()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0C66E4] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
                  >
                    <Play className="w-4 h-4" />
                    {running ? "Running..." : "Run What-If"}
                  </button>
                </div>
              </div>

              {/* Demand Assumptions */}
              {activeDemand && (
                <DemandControls
                  value={activeDemand}
                  onChange={(next) => {
                    setDemand(next);
                    setWhatIf(null);
                    setFixResult(null);
                    setReplayedLayout(null);
                    setHistoricalNotice(null);
                  }}
                  compact
                />
              )}

              {/* Error State — hides all results so a failed run NEVER looks like 0 shortfall */}
              {runError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-4 flex items-start gap-2.5 text-sm text-[#AE2E24]"
                >
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold">Simulation Blocked / Failed</div>
                    <p>{runError}</p>
                  </div>
                </div>
              )}

              {/* Historical Replay Notice */}
              {historicalNotice && (
                <div className="rounded-lg border border-[#5E4DB2]/40 bg-[#F3F0FF] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#352C63]">
                  <span>
                    Showing saved scenario replayed on historical <strong>Site v{historicalNotice.savedVersion}</strong>{" "}
                    (current active site is <strong>v{historicalNotice.latestVersion}</strong>).
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleReplayScenario(historicalNotice.scenarioId, true)}
                    className="rounded-md bg-[#5E4DB2] px-2.5 py-1 font-semibold text-white hover:bg-[#4B3C94]"
                  >
                    Re-run on current v{historicalNotice.latestVersion}
                  </button>
                </div>
              )}

              {/* Results Area */}
              {whatIf && !runError && site && (
                <div className="space-y-5 pt-2">
                  <ShortfallPanel whatIf={whatIf} />

                  {/* Day View Time Slider + Map (FR-15) */}
                  {activeSim && activeSnapshot && (
                    <div className="rounded-xl border border-[#DCDFE4] bg-[#F7F8F9] p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-[#0C66E4]" />
                          <span className="text-sm font-bold text-[#172B4D]">
                            Day View Time Slider: {activeSnapshot.time_label}
                          </span>
                          <span className="rounded-full bg-white border border-[#DCDFE4] px-2 py-0.5 text-xs font-semibold text-[#172B4D] tabular-nums">
                            {activeSnapshot.occupied_count}/{activeSnapshot.open_bay_count} occupied (
                            {activeSnapshot.occupancy_pct}%)
                          </span>
                        </div>
                        <div className="inline-flex rounded-lg border border-[#DCDFE4] bg-white p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setMapMode("baseline")}
                            className={`px-2.5 py-1 rounded-md font-semibold ${
                              mapMode === "baseline" ? "bg-[#0C66E4] text-white" : "text-[#44546F]"
                            }`}
                          >
                            Normal Day
                          </button>
                          <button
                            type="button"
                            onClick={() => setMapMode("changed")}
                            className={`px-2.5 py-1 rounded-md font-semibold ${
                              mapMode === "changed" ? "bg-[#C9372C] text-white" : "text-[#44546F]"
                            }`}
                          >
                            Changed Day
                          </button>
                          {fixResult?.with_fix && (
                            <button
                              type="button"
                              onClick={() => setMapMode("fix")}
                              className={`px-2.5 py-1 rounded-md font-semibold ${
                                mapMode === "fix" ? "bg-[#5E4DB2] text-white" : "text-[#44546F]"
                              }`}
                            >
                              With Fix
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0, activeSim.snapshots.length - 1)}
                          value={Math.min(sliderIdx, Math.max(0, activeSim.snapshots.length - 1))}
                          onChange={(e) => setSliderIdx(Number(e.target.value))}
                          aria-label="Simulated day time slider"
                          className="flex-1 min-w-[200px] accent-[#0C66E4]"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const idx = activeSim.snapshots.findIndex(
                                (s) => s.time_label >= activeSim.peak_occupancy_time
                              );
                              if (idx >= 0) setSliderIdx(idx);
                            }}
                            className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#172B4D] hover:bg-[#E9F2FF]"
                          >
                            Jump to Peak ({activeSim.peak_occupancy_time})
                          </button>
                          {activeSim.first_shortfall_time && (
                            <button
                              type="button"
                              onClick={() => {
                                const idx = activeSim.snapshots.findIndex(
                                  (s) => s.time_label >= (activeSim.first_shortfall_time || "")
                                );
                                if (idx >= 0) setSliderIdx(idx);
                              }}
                              className="rounded-md border border-[#F87168] bg-[#FFECEB] px-2.5 py-1 text-[11px] font-semibold text-[#AE2E24] hover:bg-[#FFD5D2]"
                            >
                              Jump to First Shortfall ({activeSim.first_shortfall_time})
                            </button>
                          )}
                        </div>
                      </div>

                      <BayTypeGauges
                        byType={activeSnapshot.by_type}
                        timeLabel={activeSnapshot.time_label}
                      />

                      <CarParkMap
                        layout={
                          mapMode === "fix" && fixResult?.with_fix
                            ? {
                                ...(replayedLayout ?? site.layout),
                                bays: fixResult.with_fix.effective_bays.filter((b) => !b.is_overflow),
                              }
                            : (replayedLayout ?? site.layout)
                        }
                        occupiedBayIds={new Set(activeSnapshot.occupied_bay_ids)}
                        closedRows={mapMode === "baseline" ? [] : whatIf.closed_rows}
                        overflowBays={mapMode === "fix" ? fixResult?.overflow_bays || [] : []}
                        reassignedBayIds={
                          mapMode === "fix"
                            ? new Set(fixResult?.reassigned_bay_ids || [])
                            : undefined
                        }
                        caption={`${
                          mapMode === "baseline"
                            ? "Normal Day"
                            : mapMode === "fix"
                            ? "Changed Day + Tested Fix"
                            : `Changed Day (Row ${whatIf.closed_rows.join(", ")} Closed)`
                        } at ${activeSnapshot.time_label}`}
                      />
                    </div>
                  )}

                  {/* Fix Tester (FR-14) */}
                  <FixTesterCard
                    onTestFix={handleTestFix}
                    testing={testingFix}
                    fixResult={fixResult}
                    onClearFix={() => {
                      setFixResult(null);
                      setMapMode("changed");
                    }}
                  />

                  {/* Save Scenario + Preview & Post Report Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#EBECF0]">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={scenarioName}
                        onChange={(e) => setScenarioName(e.target.value)}
                        placeholder="Scenario name (optional)"
                        className="rounded-lg border border-[#DCDFE4] px-3 py-1.5 text-xs text-[#172B4D] bg-white w-56"
                      />
                      <button
                        type="button"
                        disabled={role === "viewer"}
                        onClick={() => void handleSaveScenario()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCDFE4] bg-white px-3 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#F1F2F4] disabled:opacity-50"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                        Save Scenario
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handlePreviewReport()}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#1F845A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#164B35]"
                    >
                      <FileText className="w-4 h-4" />
                      Preview &amp; Post Decision Report
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Jira Work Item Comments / Decision Log */}
            <div className="rounded-xl border border-[#DCDFE4] bg-white p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
                <MessageSquare className="w-4 h-4 text-[#44546F]" />
                <span>Decision Log / Work Item Comments ({selectedItem.comments.length})</span>
              </div>

              {selectedItem.comments.length === 0 ? (
                <p className="text-xs text-[#626F86]">
                  No decision reports posted yet. Run a what-if analysis above, preview the report, and post it once to record the reasoning on this work item.
                </p>
              ) : (
                <div className="space-y-3">
                  {selectedItem.comments.map((c) => (
                    <article
                      key={c.id}
                      className="rounded-xl border border-[#DCDFE4] bg-[#F7F8F9] p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#44546F]">
                        <span className="font-bold text-[#172B4D]">{c.author_role}</span>
                        <span className="tabular-nums">
                          Posted {new Date(c.created_at).toLocaleString()} · Key{" "}
                          <code>{c.idempotency_key.slice(0, 10)}</code>
                        </span>
                      </div>
                      <div className="bg-white rounded-lg border border-[#EBECF0] p-3.5">
                        <MarkdownReport markdown={c.body_markdown} />
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>

      <ReportPreviewModal
        open={previewOpen}
        preview={reportPreview}
        role={role}
        posting={postingReport}
        alreadyPostedMessage={alreadyPostedMsg}
        onClose={() => setPreviewOpen(false)}
        onPost={handlePostReport}
      />
    </div>
  );
}
