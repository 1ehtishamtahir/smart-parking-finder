"use client";

import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Wrench } from "lucide-react";
import type { FixSpec, FixTestResult, FixType, TargetBayType } from "@/lib/types";

interface FixTesterCardProps {
  onTestFix: (fix: FixSpec) => Promise<void>;
  testing: boolean;
  fixResult: FixTestResult | null;
  onClearFix: () => void;
}

export function FixTesterCard({
  onTestFix,
  testing,
  fixResult,
  onClearFix,
}: FixTesterCardProps) {
  const [fixType, setFixType] = useState<FixType>("overflow_bays");
  const [targetBayType, setTargetBayType] = useState<TargetBayType>("ev");
  const [count, setCount] = useState<number>(5);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void onTestFix({ fix_type: fixType, target_bay_type: targetBayType, count });
  };

  return (
    <div className="rounded-xl border border-[#DCDFE4] bg-white p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-[#5E4DB2]" aria-hidden="true" />
          <h3 className="text-sm font-bold text-[#172B4D]">Test a Fix (Same Seed)</h3>
        </div>
        {fixResult && (
          <button
            type="button"
            onClick={onClearFix}
            className="text-xs font-medium text-[#44546F] hover:text-[#172B4D] underline"
          >
            Clear tested fix
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Remedy Type</span>
          <select
            value={fixType}
            onChange={(e) => setFixType(e.target.value as FixType)}
            className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-2 text-xs text-[#172B4D]"
          >
            <option value="overflow_bays">Temporary Overflow Bays</option>
            <option value="reassign_bays">Reassign Suitable Standard Bays</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Target Short Bay Type</span>
          <select
            value={targetBayType}
            onChange={(e) => setTargetBayType(e.target.value as TargetBayType)}
            className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-2 text-xs text-[#172B4D]"
          >
            <option value="accessible">Accessible (Permit)</option>
            <option value="ev">EV Charger</option>
            <option value="visitor">Visitor</option>
            <option value="standard">Standard (Employee)</option>
          </select>
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-[#44546F]">Bay Count</span>
          <input
            type="number"
            min={1}
            max={20}
            value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
            className="rounded-md border border-[#DCDFE4] bg-white px-2.5 py-1.5 text-sm text-[#172B4D] tabular-nums"
          />
        </label>

        <button
          type="submit"
          disabled={testing}
          className="rounded-lg bg-[#5E4DB2] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4B3C94] disabled:opacity-50"
        >
          {testing ? "Simulating Fix..." : "Simulate Fix"}
        </button>
      </form>

      {fixResult && (
        <div
          className={`rounded-xl border p-3.5 space-y-2 text-xs ${
            fixResult.helped
              ? "border-[#1F845A] bg-[#DCFFF1]/50 text-[#164B35]"
              : "border-[#C9372C] bg-[#FFECEB]/70 text-[#AE2E24]"
          }`}
        >
          <div className="flex items-start gap-2 font-bold text-sm">
            {fixResult.helped ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#1F845A]" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#C9372C]" />
            )}
            <span>{fixResult.verdict}</span>
          </div>
          <div className="flex flex-wrap gap-4 tabular-nums font-medium">
            <span>
              Total Unserved: {fixResult.unserved_before} → {fixResult.unserved_after} (
              {fixResult.unserved_reduced > 0 ? `-${fixResult.unserved_reduced}` : "0 change"})
            </span>
            <span>
              {fixResult.fix.target_bay_type.toUpperCase()} Shortfall: {fixResult.target_shortfall_before} →{" "}
              {fixResult.target_shortfall_after}
            </span>
            {fixResult.side_effect_standard_shortfall_delta > 0 && (
              <span className="font-bold text-[#AE2E24]">
                Side effect: +{fixResult.side_effect_standard_shortfall_delta} standard shortfall
              </span>
            )}
          </div>
          <p className="opacity-90">{fixResult.feasibility_note}</p>
        </div>
      )}
    </div>
  );
}
