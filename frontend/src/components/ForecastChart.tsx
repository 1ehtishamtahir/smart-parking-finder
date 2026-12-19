"use client";

import React from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Sparkles } from "lucide-react";
import type { ForecastPoint } from "@/lib/types";

interface ForecastChartProps {
  points: ForecastPoint[];
  summary?: string;
  modelName?: string;
}

export function ForecastChart({ points, summary, modelName }: ForecastChartProps) {
  if (!points || points.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-[#64748B]">
        Forecast data is currently unavailable.
      </div>
    );
  }

  return (
    <div className="rounded-xl border-2 border-dashed border-[#14B8A6]/50 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-[#14B8A6]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[#0B1F3A]">
            Predicted Availability (Next 6 Hours)
          </h3>
        </div>
        <span className="inline-flex items-center rounded-full border border-dashed border-[#14B8A6] bg-[#F0FDFA] px-2.5 py-0.5 text-xs font-medium text-[#0F766E]">
          Forecast · {modelName || "Seasonal + Trend"}
        </span>
      </div>

      {summary && (
        <p className="text-sm text-[#475569] mb-4 leading-relaxed">{summary}</p>
      )}

      <div className="h-56 w-full" aria-label="6-hour predicted occupancy line chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
            <XAxis dataKey="label" tick={{ fill: "#64748B", fontSize: 12 }} />
            <YAxis
              domain={[0, 100]}
              tickFormatter={(v) => `${v}%`}
              tick={{ fill: "#64748B", fontSize: 12 }}
            />
            <Tooltip
              contentStyle={{
                borderRadius: "10px",
                border: "1px solid #CBD5E1",
                fontSize: "12px",
              }}
              formatter={(value: unknown, _name: unknown, item: { payload?: ForecastPoint }) => {
                const pt = item?.payload;
                return [
                  `${value}% occupied (~${pt?.predicted_free_spots ?? 0} free · ${pt?.confidence ?? ""} confidence)`,
                  "Predicted",
                ];
              }}
            />
            <Line
              type="monotone"
              dataKey="predicted_occupancy_pct"
              stroke="#14B8A6"
              strokeWidth={3}
              strokeDasharray="6 4"
              dot={{ r: 4, fill: "#14B8A6", stroke: "#ffffff", strokeWidth: 2 }}
              activeDot={{ r: 6, fill: "#0B1F3A" }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Honest confidence strip */}
      <div className="mt-4 grid grid-cols-3 sm:grid-cols-6 gap-2">
        {points.map((pt) => (
          <div
            key={pt.hour_offset}
            className="rounded-lg bg-[#F8FAFC] border border-slate-200 px-2.5 py-2 text-center"
          >
            <div className="text-[11px] font-semibold text-[#0B1F3A]">{pt.label}</div>
            <div className="text-sm font-bold text-[#14B8A6] tabular-nums mt-0.5">
              {pt.predicted_free_spots} free
            </div>
            <div className="text-[10px] text-[#64748B] mt-0.5">{pt.confidence} conf.</div>
          </div>
        ))}
      </div>
    </div>
  );
}
