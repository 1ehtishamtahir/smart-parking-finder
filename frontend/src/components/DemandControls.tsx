"use client";

import React from "react";
import type { DemandSettings } from "@/lib/types";
import { AlertCircle, Sliders } from "lucide-react";

interface DemandControlsProps {
  value: DemandSettings;
  onChange: (next: DemandSettings) => void;
  disabled?: boolean;
  compact?: boolean;
}

const VISITOR_DAY_PRESET: DemandSettings = {
  preset_name: "Visitor Day",
  total_drivers: 84,
  arrival_peak_hour: 10.0,
  arrival_spread_minutes: 145,
  mean_stay_minutes: 170,
  visitor_share: 14,
  ev_share: 17,
  permit_share: 12,
  seed: 2026,
};

const NORMAL_WEEKDAY_PRESET: DemandSettings = {
  preset_name: "Normal Weekday",
  total_drivers: 62,
  arrival_peak_hour: 9.5,
  arrival_spread_minutes: 150,
  mean_stay_minutes: 180,
  visitor_share: 6,
  ev_share: 12,
  permit_share: 8,
  seed: 2026,
};

export function DemandControls({
  value,
  onChange,
  disabled = false,
  compact = false,
}: DemandControlsProps) {
  const specialSum = value.visitor_share + value.ev_share + value.permit_share;
  const employeeShare = 100 - specialSum;
  const shareError = employeeShare < 0;

  const update = (patch: Partial<DemandSettings>) => {
    onChange({
      ...value,
      preset_name: "Custom",
      ...patch,
    });
  };

  return (
    <div className="rounded-xl border border-[#DCDFE4] bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#0C66E4]" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-[#172B4D]">
            Demand Settings
          </h3>
          <span className="inline-flex items-center rounded-full bg-[#FFF7D6] border border-[#F5CD47] px-2 py-0.5 text-[11px] font-semibold text-[#7F5F01]">
            Assumed Inputs — Not Measured Facts
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(VISITOR_DAY_PRESET)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition ${
              value.preset_name === "Visitor Day"
                ? "bg-[#E9F2FF] border-[#0C66E4] text-[#0055CC]"
                : "bg-white border-[#DCDFE4] text-[#44546F] hover:bg-[#F1F2F4]"
            } disabled:opacity-50`}
          >
            Visitor Day
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange(NORMAL_WEEKDAY_PRESET)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium border transition ${
              value.preset_name === "Normal Weekday"
                ? "bg-[#E9F2FF] border-[#0C66E4] text-[#0055CC]"
                : "bg-white border-[#DCDFE4] text-[#44546F] hover:bg-[#F1F2F4]"
            } disabled:opacity-50`}
          >
            Normal Weekday
          </button>
        </div>
      </div>

      <div className={`grid gap-3 ${compact ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2 sm:grid-cols-5"}`}>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Drivers (1–300)</span>
          <input
            type="number"
            min={1}
            max={300}
            disabled={disabled}
            value={value.total_drivers}
            onChange={(e) => {
              if (e.target.value === "") return;
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) update({ total_drivers: Math.max(1, Math.min(300, n)) });
            }}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Arrival Peak (hr)</span>
          <input
            type="number"
            step={0.5}
            min={6}
            max={18}
            disabled={disabled}
            value={value.arrival_peak_hour}
            onChange={(e) => {
              if (e.target.value === "") return;
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) update({ arrival_peak_hour: Math.max(6, Math.min(18, n)) });
            }}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Spread (±min)</span>
          <input
            type="number"
            min={1}
            max={300}
            step={15}
            disabled={disabled}
            value={value.arrival_spread_minutes}
            onChange={(e) => {
              if (e.target.value === "") return;
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) update({ arrival_spread_minutes: Math.max(1, Math.min(300, n)) });
            }}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Mean Stay (min)</span>
          <input
            type="number"
            min={30}
            max={600}
            step={10}
            disabled={disabled}
            value={value.mean_stay_minutes}
            onChange={(e) => {
              if (e.target.value === "") return;
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) update({ mean_stay_minutes: Math.max(30, Math.min(600, n)) });
            }}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Random Seed</span>
          <input
            type="number"
            disabled={disabled}
            value={value.seed}
            onChange={(e) => {
              if (e.target.value === "") return;
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) update({ seed: n });
            }}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Visitor Share (%)</span>
          <input
            type="number"
            min={0}
            max={100}
            disabled={disabled}
            value={value.visitor_share}
            onChange={(e) => update({ visitor_share: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">EV Share (%)</span>
          <input
            type="number"
            min={0}
            max={100}
            disabled={disabled}
            value={value.ev_share}
            onChange={(e) => update({ ev_share: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Permit Share (%)</span>
          <input
            type="number"
            min={0}
            max={100}
            disabled={disabled}
            value={value.permit_share}
            onChange={(e) => update({ permit_share: Math.max(0, Math.min(100, Number(e.target.value) || 0)) })}
            className="rounded-md border border-[#DCDFE4] px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums bg-white"
          />
        </label>

        <div className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Employee Share</span>
          <div
            className={`rounded-md border px-2.5 py-1.5 text-sm font-semibold tabular-nums ${
              shareError
                ? "border-[#C9372C] bg-[#FFECEB] text-[#AE2E24]"
                : "border-[#DCDFE4] bg-[#F7F8F9] text-[#172B4D]"
            }`}
          >
            {employeeShare}%
          </div>
        </div>
      </div>

      {shareError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-[#C9372C] bg-[#FFECEB] px-3 py-2 text-xs font-medium text-[#AE2E24]"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Visitor + EV + Permit shares sum to {specialSum}%, exceeding 100%. Reduce one share to run the simulation.
          </span>
        </div>
      )}
    </div>
  );
}
