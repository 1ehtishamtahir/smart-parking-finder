"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Grid,
  Save,
  Trash2,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { Bay, BayType, DemandSettings, SiteLayout } from "@/lib/types";
import { useParkTwin } from "@/context/ParkTwinContext";
import { useToast } from "@/components/ToastProvider";
import { CarParkMap } from "@/components/CarParkMap";
import { DemandControls } from "@/components/DemandControls";

type BrushTool =
  | BayType
  | "block_aisle"
  | "toggle_entrance"
  | "toggle_door";

const BRUSHES: { id: BrushTool; label: string; desc: string }[] = [
  { id: "standard", label: "Standard", desc: "Employee bay" },
  { id: "accessible", label: "Accessible", desc: "Permit holder only" },
  { id: "ev", label: "EV Charger", desc: "EV drivers only" },
  { id: "visitor", label: "Visitor", desc: "Visitors only" },
  { id: "closed", label: "Closed", desc: "Unavailable bay" },
  { id: "block_aisle", label: "Block Aisle", desc: "Click lane cell to test reachability" },
];

function makeBayId(row: string, col: number): string {
  return row.length === 1 ? `${row}${String(col).padStart(2, "0")}` : `${row}-${String(col).padStart(2, "0")}`;
}

function createBlankLayout(name: string, rowNames: string[], baysPerRow: number): SiteLayout {
  const bays: Bay[] = [];
  for (const r of rowNames) {
    for (let c = 1; c <= baysPerRow; c++) {
      bays.push({ id: makeBayId(r, c), row: r, col: c, bay_type: "standard" });
    }
  }
  return {
    name,
    rows: rowNames,
    bays_per_row: baysPerRow,
    bays,
    entrance: { x: 0, y: 1 },
    building_door: { x: 1, y: 0 },
    blocked_aisles: [],
  };
}

function validateClientLayout(layout: SiteLayout): { errors: string[]; unreachable: Set<string> } {
  const errors: string[] = [];
  const unreachable = new Set<string>();

  if (!layout.entrance) {
    errors.push("Missing entrance: toggle Entrance on before saving.");
  }
  if (!layout.building_door) {
    errors.push("Missing building door: toggle Building Door on before saving.");
  }
  const openBays = layout.bays.filter((b) => b.bay_type !== "closed");
  if (openBays.length === 0) {
    errors.push("No open bays: at least one bay must be open.");
  }

  if (layout.entrance) {
    const rowIdx = new Map(layout.rows.map((r, i) => [r, i]));
    const blocked = new Set(layout.blocked_aisles.map((a) => `${a.row}:${a.col}`));
    const drivable = new Set<string>();
    const maxY = 2 * layout.rows.length;
    for (let y = 1; y < maxY; y++) drivable.add(`0:${y}`);
    for (let r = 0; r < layout.rows.length; r++) {
      const ay = 2 * r + 1;
      for (let c = 1; c <= layout.bays_per_row; c++) {
        if (!blocked.has(`${layout.rows[r]}:${c}`)) drivable.add(`${c}:${ay}`);
      }
    }
    const startKey = `${layout.entrance.x}:${layout.entrance.y}`;
    drivable.add(startKey);
    const visited = new Set<string>([startKey]);
    const q: [number, number][] = [[layout.entrance.x, layout.entrance.y]];
    while (q.length > 0) {
      const [cx, cy] = q.shift()!;
      for (const [nx, ny] of [
        [cx + 1, cy],
        [cx - 1, cy],
        [cx, cy + 1],
        [cx, cy - 1],
      ]) {
        const k = `${nx}:${ny}`;
        if (drivable.has(k) && !visited.has(k)) {
          visited.add(k);
          q.push([nx, ny]);
        }
      }
    }
    for (const b of openBays) {
      const ri = rowIdx.get(b.row);
      if (ri === undefined) continue;
      const adj = `${b.col}:${2 * ri + 1}`;
      if (!visited.has(adj)) unreachable.add(b.id);
    }
    if (unreachable.size > 0) {
      const list = Array.from(unreachable).sort();
      errors.push(
        `Unreachable bays (${list.length}): ${list.slice(0, 8).join(", ")}${list.length > 8 ? ` (+${list.length - 8} more)` : ""}.`
      );
    }
  }
  return { errors, unreachable };
}

export default function SiteBuilderPage() {
  const { site, baseline, loadingSite, siteError, role, loadSampleSite, refreshSite } = useParkTwin();
  const { showToast } = useToast();

  const [editedLayout, setEditedLayout] = useState<SiteLayout | null>(null);
  const [editedDemand, setEditedDemand] = useState<DemandSettings | null>(null);
  const [brush, setBrush] = useState<BrushTool>("accessible");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Build My Own generator controls
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState("Custom Campus Car Park");
  const [customRowsText, setCustomRowsText] = useState("A, B, C, D");
  const [customBaysPerRow, setCustomBaysPerRow] = useState(15);

  const deleteDialogRef = useRef<HTMLDialogElement>(null);

  const draftLayout = editedLayout ?? site?.layout ?? null;
  const draftDemand = editedDemand ?? site?.default_demand ?? null;
  const setDraftLayout = setEditedLayout;
  const setDraftDemand = setEditedDemand;

  const validation = useMemo(() => {
    if (!draftLayout) return { errors: [], unreachable: new Set<string>() };
    return validateClientLayout(draftLayout);
  }, [draftLayout]);

  const counts = useMemo(() => {
    const out: Record<BayType, number> = {
      standard: 0,
      accessible: 0,
      ev: 0,
      visitor: 0,
      closed: 0,
    };
    if (!draftLayout) return out;
    for (const b of draftLayout.bays) out[b.bay_type]++;
    return out;
  }, [draftLayout]);

  const handleBayClick = (bayId: string) => {
    if (!draftLayout || role === "viewer") return;
    if (
      brush === "standard" ||
      brush === "accessible" ||
      brush === "ev" ||
      brush === "visitor" ||
      brush === "closed"
    ) {
      setDraftLayout({
        ...draftLayout,
        bays: draftLayout.bays.map((b) => (b.id === bayId ? { ...b, bay_type: brush } : b)),
      });
    }
  };

  const handleAisleClick = (row: string, col: number) => {
    if (!draftLayout || role === "viewer" || brush !== "block_aisle") return;
    const exists = draftLayout.blocked_aisles.some(
      (a) => a.row.toLowerCase() === row.toLowerCase() && a.col === col
    );
    const nextBlocks = exists
      ? draftLayout.blocked_aisles.filter(
          (a) => !(a.row.toLowerCase() === row.toLowerCase() && a.col === col)
        )
      : [...draftLayout.blocked_aisles, { row, col }];
    setDraftLayout({ ...draftLayout, blocked_aisles: nextBlocks });
  };

  const toggleEntrance = () => {
    if (!draftLayout || role === "viewer") return;
    setDraftLayout({
      ...draftLayout,
      entrance: draftLayout.entrance ? null : { x: 0, y: 1 },
    });
  };

  const toggleDoor = () => {
    if (!draftLayout || role === "viewer") return;
    setDraftLayout({
      ...draftLayout,
      building_door: draftLayout.building_door ? null : { x: 1, y: 0 },
    });
  };

  const handleCreateBlank = () => {
    const rowNames = customRowsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 6);
    if (rowNames.length === 0) {
      showToast("Enter at least one row name (e.g. A, B, C, D).", "error");
      return;
    }
    const uniqueLower = new Set(rowNames.map((r) => r.toLowerCase()));
    if (uniqueLower.size !== rowNames.length) {
      showToast("Row names must be unique (case-insensitive).", "error");
      return;
    }
    const clampedBays = Math.max(5, Math.min(20, customBaysPerRow));
    setDraftLayout(createBlankLayout(customName.trim() || "Custom Car Park", rowNames, clampedBays));
    if (!draftDemand) {
      setDraftDemand({
        preset_name: "Visitor Day",
        total_drivers: 84,
        arrival_peak_hour: 10.0,
        arrival_spread_minutes: 145,
        mean_stay_minutes: 170,
        visitor_share: 14,
        ev_share: 17,
        permit_share: 12,
        seed: 2026,
      });
    }
    setShowCustomModal(false);
    showToast("Created custom blank car park draft. Paint bay types and save.", "info");
  };

  const handleSaveSite = async () => {
    if (!draftLayout || !draftDemand) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await api.saveSite(draftLayout, draftDemand, role);
      setEditedLayout(null);
      setEditedDemand(null);
      await refreshSite();
      showToast(`Saved "${res.site?.name}" as Site v${res.site?.version}.`, "success");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to save site.";
      setSaveError(msg);
      showToast(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDemandOnly = async () => {
    if (!draftDemand || !site) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api.updateSiteDemand(draftDemand, role);
      setEditedDemand(null);
      await refreshSite();
      showToast("Saved site default demand assumptions.", "success");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to save demand.";
      setSaveError(msg);
      showToast(msg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSite = async () => {
    try {
      await api.deleteSite(role);
      setEditedLayout(null);
      setEditedDemand(null);
      deleteDialogRef.current?.close();
      await refreshSite();
      showToast("Deleted saved car park site and saved scenarios.", "info");
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : "Delete failed.", "error");
    }
  };

  if (loadingSite) {
    return (
      <div className="rounded-xl border border-[#DCDFE4] bg-white p-12 text-center text-sm text-[#44546F]">
        Loading Site Builder...
      </div>
    );
  }

  if (siteError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-6 space-y-3"
      >
        <div className="flex items-center gap-2 text-[#AE2E24] font-semibold">
          <AlertTriangle className="w-5 h-5" aria-hidden="true" />
          <span>Unable to load car park site</span>
        </div>
        <p className="text-sm text-[#AE2E24]">{siteError}</p>
        <button
          type="button"
          onClick={() => void refreshSite()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#C9372C] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#AE2E24]"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Top Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#172B4D]">Site Builder &amp; Demand Setup</h1>
          <p className="text-sm text-[#44546F]">
            Configure rows, bay types, closures, aisle reachability, and baseline demand assumptions. Each save creates a traceable site version.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={role === "viewer"}
            onClick={async () => {
              setEditedLayout(null);
              setEditedDemand(null);
              await loadSampleSite();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0C66E4] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
          >
            <Building2 className="w-4 h-4" />
            Load 60-Bay Sample Site
          </button>
          <button
            type="button"
            disabled={role === "viewer"}
            onClick={() => setShowCustomModal((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCDFE4] bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#F1F2F4] disabled:opacity-50"
          >
            <Grid className="w-4 h-4" />
            Build My Own
          </button>
          {site && (
            <button
              type="button"
              disabled={role === "viewer"}
              onClick={() => deleteDialogRef.current?.showModal()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#F87168] bg-[#FFECEB] px-3 py-2 text-xs font-semibold text-[#AE2E24] hover:bg-[#FFD5D2] disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              Delete Site
            </button>
          )}
        </div>
      </div>

      {/* Build My Own Inline Configurator */}
      {showCustomModal && (
        <div className="rounded-xl border border-[#0C66E4] bg-[#E9F2FF]/40 p-4 space-y-3">
          <div className="text-sm font-bold text-[#172B4D]">Create Custom Car Park Grid</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#44546F]">Site Name</span>
              <input
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-1.5 text-sm text-[#172B4D]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#44546F]">Row Names (1–6, comma-separated)</span>
              <input
                type="text"
                value={customRowsText}
                onChange={(e) => setCustomRowsText(e.target.value)}
                placeholder="A, B, C, D or North, South"
                className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-1.5 text-sm text-[#172B4D]"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[#44546F]">Bays per Row (5–20)</span>
              <input
                type="number"
                min={5}
                max={20}
                value={customBaysPerRow}
                onChange={(e) => setCustomBaysPerRow(Number(e.target.value) || 15)}
                className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums"
              />
            </label>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCreateBlank}
              className="rounded-lg bg-[#0C66E4] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0055CC]"
            >
              Generate Blank Grid
            </button>
            <button
              type="button"
              onClick={() => setShowCustomModal(false)}
              className="rounded-lg border border-[#DCDFE4] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#44546F]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {!draftLayout ? (
        <div className="rounded-xl border border-[#DCDFE4] bg-white p-10 text-center space-y-3">
          <p className="text-sm text-[#44546F]">
            No car park layout loaded. Click <strong>Load 60-Bay Sample Site</strong> or <strong>Build My Own</strong> above to begin.
          </p>
        </div>
      ) : (
        <>
          {/* Brush & Structural Controls */}
          <div className="rounded-xl border border-[#DCDFE4] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#44546F]">
                  Paint Brush:
                </span>
                {BRUSHES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={brush === b.id}
                    disabled={role === "viewer"}
                    onClick={() => setBrush(b.id)}
                    title={b.desc}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                      brush === b.id
                        ? "bg-[#0C66E4] border-[#0C66E4] text-white"
                        : "bg-white border-[#DCDFE4] text-[#172B4D] hover:bg-[#F1F2F4]"
                    } disabled:opacity-50`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={role === "viewer"}
                  onClick={toggleEntrance}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    draftLayout.entrance
                      ? "bg-[#E9F2FF] border-[#0C66E4] text-[#0055CC]"
                      : "bg-[#FFECEB] border-[#C9372C] text-[#AE2E24]"
                  } disabled:opacity-50`}
                >
                  {draftLayout.entrance ? "Entrance: Present (Remove)" : "Entrance: Missing (Add)"}
                </button>
                <button
                  type="button"
                  disabled={role === "viewer"}
                  onClick={toggleDoor}
                  className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                    draftLayout.building_door
                      ? "bg-[#DCFFF1] border-[#1F845A] text-[#164B35]"
                      : "bg-[#FFECEB] border-[#C9372C] text-[#AE2E24]"
                  } disabled:opacity-50`}
                >
                  {draftLayout.building_door ? "Building Door: Present (Remove)" : "Building Door: Missing (Add)"}
                </button>
              </div>
            </div>

            {/* Live Bay Inventory Counts */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EBECF0] text-xs text-[#44546F] tabular-nums">
              <div className="flex flex-wrap gap-3">
                <span><strong>Total:</strong> {draftLayout.bays.length}</span>
                <span><strong>Accessible:</strong> {counts.accessible}</span>
                <span><strong>EV:</strong> {counts.ev}</span>
                <span><strong>Visitor:</strong> {counts.visitor}</span>
                <span><strong>Standard:</strong> {counts.standard}</span>
                <span><strong>Closed:</strong> {counts.closed}</span>
                <span><strong>Blocked Aisle Cells:</strong> {draftLayout.blocked_aisles.length}</span>
              </div>
              <button
                type="button"
                disabled={saving || role === "viewer" || validation.errors.length > 0}
                onClick={() => void handleSaveSite()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1F845A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#164B35] disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {saving
                  ? "Saving..."
                  : site
                  ? `Save as Site v${site.version + 1}`
                  : "Save Site v1"}
              </button>
            </div>
          </div>

          {/* Live Validation Errors */}
          {validation.errors.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-4 space-y-1 text-sm text-[#AE2E24]"
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                <span>Site Validation Blocked — Fix Before Saving or Simulating</span>
              </div>
              <ul className="list-disc pl-6 text-xs space-y-0.5">
                {validation.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-3.5 text-xs font-medium text-[#AE2E24]"
            >
              <strong>Save Failed:</strong> {saveError}
            </div>
          )}

          {role === "viewer" && (
            <div className="rounded-lg border border-[#F5CD47] bg-[#FFF7D6] px-3.5 py-2 text-xs font-medium text-[#7F5F01]">
              Read-only Viewer mode: switch to <strong>Editor</strong> in the top bar to edit bays, save site versions, or delete the site.
            </div>
          )}

          {/* Interactive SVG Map */}
          <CarParkMap
            layout={draftLayout}
            unreachableBayIds={validation.unreachable}
            interactive={role === "editor"}
            onBayClick={handleBayClick}
            onAisleClick={brush === "block_aisle" ? handleAisleClick : undefined}
            onEntranceClick={toggleEntrance}
            onDoorClick={toggleDoor}
            caption={`${draftLayout.name} — ${
              brush === "block_aisle"
                ? "Click any aisle lane cell to block/unblock reachability"
                : `Click any bay to paint (${brush})`
            }`}
          />

          {/* Default Demand + Baseline Summary */}
          {draftDemand && (
            <div className="space-y-3">
              <DemandControls
                value={draftDemand}
                onChange={setDraftDemand}
                disabled={role === "viewer"}
              />
              {site && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCDFE4] bg-white p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-bold text-[#172B4D]">
                      <CheckCircle2 className="w-4 h-4 text-[#1F845A]" />
                      <span>Normal Day Baseline (Site v{site.version}, Seed {site.default_demand.seed})</span>
                    </div>
                    {baseline ? (
                      <p className="text-xs text-[#44546F] tabular-nums">
                        Simulated {baseline.total_drivers} drivers · <strong>{baseline.parked_count} parked</strong> ·{" "}
                        <strong>{baseline.unserved_count} unserved</strong> · Peak occupancy{" "}
                        <strong>
                          {baseline.peak_occupancy_count}/{baseline.open_bay_count} ({baseline.peak_occupancy_pct}%)
                        </strong>{" "}
                        at {baseline.peak_occupancy_time}.
                      </p>
                    ) : (
                      <p className="text-xs text-[#44546F]">Save a valid site to compute the baseline day.</p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={saving || role === "viewer"}
                    onClick={() => void handleSaveDemandOnly()}
                    className="rounded-lg border border-[#0C66E4] bg-[#E9F2FF] px-3.5 py-2 text-xs font-semibold text-[#0055CC] hover:bg-[#CCE0FF] disabled:opacity-50"
                  >
                    Save Default Demand &amp; Re-run Baseline
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* Native <dialog> Confirmation for Deleting Saved Site */}
      <dialog
        ref={deleteDialogRef}
        className="rounded-xl border border-[#DCDFE4] p-0 max-w-md w-[calc(100%-2rem)] shadow-2xl m-auto"
      >
        <div className="p-5 space-y-4 bg-white">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-[#C9372C] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-bold text-[#172B4D]">Delete Saved Car Park Site?</h2>
              <p className="text-sm text-[#44546F] mt-1">
                This removes all saved site versions and saved scenarios and returns ParkTwin to a clean empty state. Existing Jira work items and posted decision comments are preserved.
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => deleteDialogRef.current?.close()}
              className="rounded-lg border border-[#DCDFE4] bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#F1F2F4]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteSite()}
              className="rounded-lg bg-[#C9372C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#AE2E24]"
            >
              Delete Site
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
