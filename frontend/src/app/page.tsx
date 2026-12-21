"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Accessibility,
  AlertTriangle,
  Building2,
  Car,
  CheckCircle2,
  Clock,
  Compass,
  Navigation,
  RefreshCw,
  SlidersHorizontal,
  UserCheck,
  Zap,
} from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { BayFinderResult, DemandSettings, DriverType } from "@/lib/types";
import { useParkTwin } from "@/context/ParkTwinContext";
import { CarParkMap } from "@/components/CarParkMap";
import { DemandControls } from "@/components/DemandControls";
import { BayTypeGauges } from "@/components/BayTypeGauges";

const DRIVER_OPTIONS: {
  id: DriverType;
  label: string;
  bayRule: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "employee", label: "Employee", bayRule: "Standard bays only", icon: Car },
  { id: "visitor", label: "Visitor", bayRule: "Visitor bays only", icon: UserCheck },
  { id: "ev", label: "EV Driver", bayRule: "EV charger bays only", icon: Zap },
  {
    id: "permit_holder",
    label: "Permit Holder",
    bayRule: "Accessible bays only (never standard)",
    icon: Accessibility,
  },
];

function formatMinute(m: number): string {
  const h = Math.floor(m / 60);
  const mins = m % 60;
  return `${String(h).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

export default function SmartBayFinderPage() {
  const { site, loadingSite, siteError, role, loadSampleSite, refreshSite } = useParkTwin();

  const [driverType, setDriverType] = useState<DriverType>("visitor");
  const [timeMinute, setTimeMinute] = useState<number>(540); // 09:00
  const [closedRows, setClosedRows] = useState<string[]>([]);
  const [demand, setDemand] = useState<DemandSettings | null>(null);
  const [showDemand, setShowDemand] = useState(false);

  const [finding, setFinding] = useState(false);
  const [findError, setFindError] = useState<string | null>(null);
  const [result, setResult] = useState<BayFinderResult | null>(null);

  const activeDemand = demand || site?.default_demand || null;

  const toggleRowClosure = (row: string) => {
    setResult(null);
    setFindError(null);
    setClosedRows((prev) =>
      prev.includes(row) ? prev.filter((r) => r !== row) : [...prev, row]
    );
  };

  const handleFindBay = async () => {
    if (!site || !activeDemand) return;
    if (activeDemand.visitor_share + activeDemand.ev_share + activeDemand.permit_share > 100) {
      setFindError("Driver type shares exceed 100%. Adjust Demand Settings before searching.");
      setResult(null);
      return;
    }

    setFinding(true);
    setFindError(null);
    try {
      const res = await api.findBay(
        {
          driver_type: driverType,
          time_minute: timeMinute,
          closed_rows: closedRows,
          demand: activeDemand,
        },
        role
      );
      setResult(res);
    } catch (err) {
      setResult(null);
      setFindError(err instanceof ApiError ? err.message : "Failed to run Smart Bay Finder.");
    } finally {
      setFinding(false);
    }
  };

  // Loading state
  if (loadingSite) {
    return (
      <div className="rounded-xl border border-[#DCDFE4] bg-white p-12 text-center text-sm text-[#44546F]">
        Loading ParkTwin car park model...
      </div>
    );
  }

  // Error state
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
          <RefreshCw className="w-4 h-4" />
          Retry
        </button>
      </div>
    );
  }

  // Empty state (clean site)
  if (!site) {
    return (
      <div className="max-w-2xl mx-auto rounded-2xl border border-[#DCDFE4] bg-white p-8 text-center space-y-5 shadow-xs">
        <div className="w-12 h-12 rounded-xl bg-[#E9F2FF] text-[#0C66E4] flex items-center justify-center mx-auto">
          <Compass className="w-6 h-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-[#172B4D]">Welcome to ParkTwin</h1>
          <p className="text-sm text-[#44546F]">
            No car park site is configured yet. Load the 60-bay, 4-row sample car park in one click to start finding bays and running what-if simulations, or build your own layout.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={role === "viewer"}
            onClick={() => void loadSampleSite()}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0C66E4] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
          >
            <Building2 className="w-4 h-4" />
            Load 60-Bay Sample Site
          </button>
          <Link
            href="/site-builder"
            className="inline-flex items-center gap-2 rounded-lg border border-[#DCDFE4] bg-white px-5 py-2.5 text-sm font-semibold text-[#172B4D] hover:bg-[#F1F2F4]"
          >
            Build My Own
          </Link>
        </div>
        {role === "viewer" && (
          <p className="text-xs text-[#A54800]">
            Switch to <strong>Editor</strong> in the top bar to initialize or edit the site.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#172B4D]">Smart Bay Finder</h1>
          <p className="text-sm text-[#44546F]">
            Choose a simulated driver type and time of day to find the nearest compatible free bay and route.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowDemand((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCDFE4] bg-white px-3 py-1.5 text-xs font-semibold text-[#172B4D] hover:bg-[#F1F2F4]"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {showDemand ? "Hide Demand Assumptions" : "Demand Assumptions"}
          </button>
          <Link
            href="/work-items"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E9F2FF] border border-[#CCE0FF] px-3 py-1.5 text-xs font-semibold text-[#0055CC] hover:bg-[#CCE0FF]"
          >
            Test a Row Closure in Jira →
          </Link>
        </div>
      </div>

      {/* Controls Card */}
      <div className="rounded-xl border border-[#DCDFE4] bg-white p-4 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          {/* Driver Type Picker */}
          <div className="lg:col-span-6 space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#44546F]">
              1. Driver Type
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {DRIVER_OPTIONS.map(({ id, label, bayRule, icon: Icon }) => {
                const active = driverType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setDriverType(id);
                      setResult(null);
                    }}
                    className={`flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition ${
                      active
                        ? "border-[#0C66E4] bg-[#E9F2FF] text-[#0055CC]"
                        : "border-[#DCDFE4] bg-white text-[#172B4D] hover:bg-[#F7F8F9]"
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-bold">
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </div>
                    <span className="text-[10px] leading-tight opacity-85">{bayRule}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time of Day Picker */}
          <div className="lg:col-span-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[#44546F]">
                2. Time of Day
              </span>
              <span className="inline-flex items-center gap-1 text-sm font-bold text-[#0C66E4] tabular-nums">
                <Clock className="w-3.5 h-3.5" />
                {formatMinute(timeMinute)}
              </span>
            </div>
            <input
              type="range"
              min={420}
              max={1200}
              step={15}
              value={timeMinute}
              onChange={(e) => {
                setTimeMinute(Number(e.target.value));
                setResult(null);
              }}
              aria-label="Time of day"
              className="w-full accent-[#0C66E4]"
            />
            <div className="flex justify-between text-[10px] text-[#626F86] tabular-nums">
              <span>07:00</span>
              <span>10:00</span>
              <span>13:00</span>
              <span>16:00</span>
              <span>20:00</span>
            </div>
          </div>

          {/* Find a Bay CTA */}
          <div className="lg:col-span-2">
            <button
              type="button"
              disabled={finding}
              onClick={() => void handleFindBay()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#0C66E4] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50 shadow-xs"
            >
              <Navigation className="w-4 h-4" />
              {finding ? "Searching..." : "Find a Bay"}
            </button>
          </div>
        </div>

        {/* Optional Quick What-If Row Closure Preview */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#EBECF0] text-xs">
          <span className="font-semibold text-[#44546F]">
            Optional what-if closure preview:
          </span>
          {site.layout.rows.map((r) => {
            const closed = closedRows.includes(r);
            return (
              <button
                key={r}
                type="button"
                onClick={() => toggleRowClosure(r)}
                className={`rounded-md px-2.5 py-1 font-semibold border transition ${
                  closed
                    ? "bg-[#FFECEB] border-[#C9372C] text-[#AE2E24]"
                    : "bg-white border-[#DCDFE4] text-[#44546F] hover:bg-[#F1F2F4]"
                }`}
              >
                {closed ? `Row ${r} Closed ×` : `Close Row ${r}`}
              </button>
            );
          })}
          {closedRows.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setClosedRows([]);
                setResult(null);
              }}
              className="text-xs font-medium text-[#0C66E4] hover:underline ml-1"
            >
              Clear closures
            </button>
          )}
        </div>
      </div>

      {/* Optional Demand Controls */}
      {showDemand && activeDemand && (
        <DemandControls
          value={activeDemand}
          onChange={(next) => {
            setDemand(next);
            setResult(null);
          }}
        />
      )}

      {/* Error State (never looks like 0 shortfall or valid result) */}
      {findError && (
        <div
          role="alert"
          className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-4 flex items-start gap-3 text-sm text-[#AE2E24]"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <div className="font-bold">Simulation Could Not Run</div>
            <p>{findError}</p>
          </div>
        </div>
      )}

      {/* Result Banner */}
      {result && !findError && (
        <div className="space-y-3">
          {result.found ? (
            <div className="rounded-xl border border-[#1F845A] bg-[#DCFFF1] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#1F845A] shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-[#164B35]">
                        Recommended Bay: {result.bay_id}
                      </span>
                      <span className="rounded-full bg-white border border-[#1F845A]/30 px-2.5 py-0.5 text-xs font-semibold text-[#164B35] tabular-nums">
                        {result.drive_distance_m}m drive + {result.walk_distance_m}m walk = {result.total_distance_m}m total
                      </span>
                    </div>
                    <p className="text-sm text-[#164B35] mt-1">{result.explanation}</p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[#164B35]/80">
                  Seed {activeDemand?.seed} · Site v{site.version} · Simulated
                </span>
              </div>

              {result.route_steps && result.route_steps.length > 0 && (
                <div className="rounded-lg bg-white/85 border border-[#1F845A]/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#164B35]">
                  <ol className="flex flex-wrap items-center gap-x-4 gap-y-1 list-decimal list-inside">
                    {result.route_steps.map((step, idx) => (
                      <li key={idx}>{step}</li>
                    ))}
                  </ol>
                  {result.alternative_free_bays && result.alternative_free_bays.length > 0 && (
                    <span className="font-semibold">
                      Next nearest compatible: {result.alternative_free_bays.join(", ")}
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div
              role="alert"
              className="rounded-xl border border-[#C9372C] bg-[#FFECEB] p-4 flex items-start gap-3"
            >
              <AlertTriangle className="w-6 h-6 text-[#C9372C] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="text-base font-bold text-[#AE2E24]">
                  No Suitable Bay Free at {result.time_label}
                </div>
                <p className="text-sm text-[#AE2E24] mt-0.5">{result.reason}</p>
              </div>
            </div>
          )}

          {/* Live per-bay-type saturation gauges at the queried time */}
          <BayTypeGauges byType={result.by_type} timeLabel={result.time_label} />
        </div>
      )}

      {/* Car Park Map */}
      <CarParkMap
        layout={site.layout}
        occupiedBayIds={new Set(result?.occupied_bay_ids || [])}
        highlightedBayId={result?.found ? result.bay_id : null}
        drivePath={result?.found ? result.drive_path : []}
        walkPath={result?.found ? result.walk_path : []}
        closedRows={closedRows}
        caption={
          result
            ? `${site.name} — Simulated occupancy at ${result.time_label}${closedRows.length ? ` (Row ${closedRows.join(", ")} closed)` : ""}`
            : `${site.name} — Press "Find a Bay" to highlight the best compatible space & route`
        }
      />
    </div>
  );
}
