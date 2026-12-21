"use client";

import React from "react";
import type { BayTypeUtilization } from "@/lib/types";

const META: {
  key: string;
  label: string;
  code: string;
  barColor: string;
  badgeStyle: string;
}[] = [
  {
    key: "accessible",
    label: "Accessible",
    code: "ACC",
    barColor: "#0C66E4",
    badgeStyle: "bg-[#E9F2FF] text-[#0055CC] border-[#0C66E4]/40",
  },
  {
    key: "ev",
    label: "EV Charger",
    code: "EV",
    barColor: "#1F845A",
    badgeStyle: "bg-[#DCFFF1] text-[#164B35] border-[#1F845A]/40",
  },
  {
    key: "visitor",
    label: "Visitor",
    code: "VIS",
    barColor: "#5E4DB2",
    badgeStyle: "bg-[#F3F0FF] text-[#352C63] border-[#5E4DB2]/40",
  },
  {
    key: "standard",
    label: "Standard",
    code: "STD",
    barColor: "#44546F",
    badgeStyle: "bg-[#F1F2F4] text-[#172B4D] border-[#8993A4]/50",
  },
];

export function BayTypeGauges({
  byType,
  timeLabel,
}: {
  byType?: Record<string, BayTypeUtilization>;
  timeLabel: string;
}) {
  if (!byType) return null;

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
      {META.map(({ key, label, code, barColor, badgeStyle }) => {
        const u = byType[key];
        if (!u) return null;
        const isFull = u.free === 0 && (u.open > 0 || u.closed > 0);
        const pct = Math.min(100, Math.max(0, u.utilization_pct));

        return (
          <div
            key={key}
            className={`rounded-lg border p-2.5 bg-white space-y-1.5 tabular-nums ${
              isFull ? "border-[#C9372C] bg-[#FFECEB]/30" : "border-[#DCDFE4]"
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#172B4D]">
                <span className={`rounded border px-1 py-0.2 text-[10px] font-bold ${badgeStyle}`}>
                  {code}
                </span>
                {label}
              </span>
              {isFull ? (
                <span className="rounded bg-[#C9372C] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  FULL
                </span>
              ) : (
                <span className="text-[11px] font-semibold text-[#1F845A]">
                  {u.free} free
                </span>
              )}
            </div>

            <div
              className="h-2 w-full rounded-full bg-[#EBECF0] overflow-hidden"
              role="progressbar"
              aria-label={`${label} utilization at ${timeLabel}`}
              aria-valuenow={Math.round(pct)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className="h-full rounded-full transition-all duration-200"
                style={{
                  width: `${pct}%`,
                  backgroundColor: isFull ? "#C9372C" : barColor,
                }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#44546F]">
              <span>
                {u.occupied}/{u.open} open
              </span>
              <span>{u.closed > 0 ? `${u.closed} closed` : `${Math.round(pct)}%`}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
