"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Accessibility, AlertTriangle } from "lucide-react";
import type { WhatIfResult } from "@/lib/types";

const BAY_TYPE_META = [
  { key: "accessible", label: "Accessible (Permit)", badge: "ACC" },
  { key: "ev", label: "EV Charger", badge: "EV" },
  { key: "visitor", label: "Visitor", badge: "VIS" },
  { key: "standard", label: "Standard (Employee)", badge: "STD" },
];

const HOURS = Array.from({ length: 13 }, (_, i) => i + 7); // 07..19

export function ShortfallPanel({ whatIf }: { whatIf: WhatIfResult }) {
  const { baseline, changed } = whatIf;

  const chartData = baseline.hourly_occupancy.map((bPt, idx) => {
    const cPt = changed.hourly_occupancy[idx];
    return {
      label: bPt.label,
      normalOccupied: bPt.peak_occupied,
      changedOccupied: cPt?.peak_occupied ?? 0,
      changedUnserved: cPt?.unserved ?? 0,
    };
  });

  return (
    <div className="space-y-4">
      {/* Prominent Accessibility First Warning */}
      {whatIf.accessibility_alert && whatIf.accessibility_warning && (
        <div
          role="alert"
          className="rounded-xl border-2 border-[#C9372C] bg-[#FFECEB] p-4 flex items-start gap-3"
        >
          <div className="w-9 h-9 rounded-lg bg-[#C9372C] text-white flex items-center justify-center shrink-0">
            <Accessibility className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <div className="text-sm font-extrabold text-[#AE2E24] uppercase tracking-wide">
              Accessibility First Alert
            </div>
            <p className="text-sm font-medium text-[#AE2E24] mt-0.5">
              {whatIf.accessibility_warning}
            </p>
          </div>
        </div>
      )}

      {/* Side-by-side Normal vs Changed Comparison */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#DCDFE4] bg-white p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-[#44546F]">
              Normal Day (Baseline)
            </span>
            <span className="rounded-full bg-[#F1F2F4] px-2 py-0.5 text-[11px] font-semibold text-[#44546F] tabular-nums">
              Seed {baseline.seed} · Site v{whatIf.site_version}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
            <div className="rounded-lg bg-[#F7F8F9] p-2.5">
              <div className="text-[11px] text-[#44546F]">Open Bays</div>
              <div className="text-lg font-bold text-[#172B4D]">{baseline.open_bay_count}</div>
            </div>
            <div className="rounded-lg bg-[#F7F8F9] p-2.5">
              <div className="text-[11px] text-[#44546F]">Unserved</div>
              <div className="text-lg font-bold text-[#1F845A]">{baseline.unserved_count}</div>
            </div>
            <div className="rounded-lg bg-[#F7F8F9] p-2.5">
              <div className="text-[11px] text-[#44546F]">Peak Occ.</div>
              <div className="text-sm font-bold text-[#172B4D]">
                {baseline.peak_occupancy_count} ({baseline.peak_occupancy_pct}%)
              </div>
              <div className="text-[10px] text-[#626F86]">at {baseline.peak_occupancy_time}</div>
            </div>
          </div>
        </div>

        <div
          className={`rounded-xl border p-4 space-y-2 ${
            changed.unserved_count > 0
              ? "border-[#C9372C] bg-[#FFECEB]/40"
              : "border-[#1F845A] bg-[#DCFFF1]/40"
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-[#172B4D]">
              Changed Day (Row {whatIf.closed_rows.join(", ") || "None"} Closed)
            </span>
            <span className="rounded-full bg-white border border-[#DCDFE4] px-2 py-0.5 text-[11px] font-semibold text-[#172B4D] tabular-nums">
              {whatIf.target_date}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2 pt-1 tabular-nums">
            <div className="rounded-lg bg-white border border-[#DCDFE4] p-2.5">
              <div className="text-[11px] text-[#44546F]">Open Bays</div>
              <div className="text-lg font-bold text-[#172B4D]">{changed.open_bay_count}</div>
            </div>
            <div className="rounded-lg bg-white border border-[#DCDFE4] p-2.5">
              <div className="text-[11px] text-[#44546F]">Unserved</div>
              <div
                className={`text-lg font-bold ${
                  changed.unserved_count > 0 ? "text-[#C9372C]" : "text-[#1F845A]"
                }`}
              >
                {changed.unserved_count}{" "}
                <span className="text-xs font-semibold">
                  ({whatIf.added_unserved >= 0 ? `+${whatIf.added_unserved}` : whatIf.added_unserved})
                </span>
              </div>
            </div>
            <div className="rounded-lg bg-white border border-[#DCDFE4] p-2.5">
              <div className="text-[11px] text-[#44546F]">Peak Occ.</div>
              <div className="text-sm font-bold text-[#172B4D]">
                {changed.peak_occupancy_count} ({changed.peak_occupancy_pct}%)
              </div>
              <div className="text-[10px] text-[#626F86]">at {changed.peak_occupancy_time}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Shortfall Matrix by Bay Type and Hour */}
      <div className="rounded-xl border border-[#DCDFE4] bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8F9] border-b border-[#DCDFE4]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#A54800]" aria-hidden="true" />
            <h3 className="text-sm font-bold text-[#172B4D]">
              Changed-Day Shortfall by Bay Type &amp; Hour (Simulated)
            </h3>
          </div>
          <span className="text-[11px] text-[#44546F]">
            Numbers show unserved drivers arriving in each hour
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead>
              <tr className="bg-[#F7F8F9] border-b border-[#DCDFE4] text-[#44546F]">
                <th className="text-left px-3 py-2 font-semibold sticky left-0 bg-[#F7F8F9]">
                  Bay Type
                </th>
                <th className="text-center px-2 py-2 font-semibold">Total</th>
                {HOURS.map((h) => (
                  <th key={h} className="text-center px-2 py-2 font-semibold">
                    {String(h).padStart(2, "0")}:00
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BAY_TYPE_META.map(({ key, label, badge }) => {
                const total = changed.shortfall_by_type[key] ?? 0;
                const hourMap = changed.shortfall_by_type_and_hour[key] || {};
                const isAccWarn = key === "accessible" && total > 0;
                return (
                  <tr
                    key={key}
                    className={`border-b border-[#EBECF0] ${isAccWarn ? "bg-[#FFF5F4]" : "bg-white"}`}
                  >
                    <td
                      className={`px-3 py-2 font-semibold text-[#172B4D] whitespace-nowrap sticky left-0 ${
                        isAccWarn ? "bg-[#FFF5F4]" : "bg-white"
                      }`}
                    >
                      <span className="inline-block rounded bg-[#F1F2F4] border border-[#DCDFE4] px-1.5 py-0.5 text-[10px] font-bold mr-1.5">
                        {badge}
                      </span>
                      {label}
                    </td>
                    <td
                      className={`text-center px-2 py-2 font-bold ${
                        total > 0 ? "text-[#C9372C]" : "text-[#626F86]"
                      }`}
                    >
                      {total}
                    </td>
                    {HOURS.map((h) => {
                      const val = hourMap[String(h)] ?? 0;
                      return (
                        <td
                          key={h}
                          className={`text-center px-2 py-2 ${
                            val > 0
                              ? isAccWarn
                                ? "bg-[#C9372C] text-white font-bold"
                                : "bg-[#FFECEB] text-[#AE2E24] font-bold"
                              : "text-[#97A0AF]"
                          }`}
                        >
                          {val > 0 ? val : "–"}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hourly Occupancy & Unserved Chart */}
      <div className="rounded-xl border border-[#DCDFE4] bg-white p-4">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-bold text-[#172B4D]">
            Hourly Peak Occupancy &amp; Unserved Drivers (Simulated)
          </h3>
          <span className="text-[11px] text-[#44546F]">Normal vs. Changed Day</span>
        </div>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EBECF0" />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#44546F" }} />
              <YAxis tick={{ fontSize: 11, fill: "#44546F" }} allowDecimals={false} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="normalOccupied" name="Normal Peak Occupied" fill="#8993A4" radius={[3, 3, 0, 0]} />
              <Bar dataKey="changedOccupied" name="Changed Peak Occupied" fill="#0C66E4" radius={[3, 3, 0, 0]} />
              <Bar dataKey="changedUnserved" name="Changed Unserved" fill="#C9372C" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
