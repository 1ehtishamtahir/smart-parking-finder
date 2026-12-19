"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import {
  LayoutDashboard,
  DollarSign,
  Car,
  TrendingUp,
  Save,
  Radio,
  Power,
} from "lucide-react";
import {
  fetchOperatorLots,
  fetchOperatorLotStats,
  toggleSimulator,
  updateOperatorLot,
  WS_BASE,
} from "@/lib/api";
import type { LiveUpdatePayload, LotSummary, OperatorLotStats } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";
import { AvailabilityBadge } from "@/components/AvailabilityBadge";

export default function OperatorDashboardPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();

  const [lots, setLots] = useState<LotSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [stats, setStats] = useState<OperatorLotStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Editable form fields
  const [priceInput, setPriceInput] = useState("");
  const [totalSpotsInput, setTotalSpotsInput] = useState("");
  const [freeSpotsInput, setFreeSpotsInput] = useState("");
  const [freeSpotsDirty, setFreeSpotsDirty] = useState(false);
  const [openTimeInput, setOpenTimeInput] = useState("00:00");
  const [closeTimeInput, setCloseTimeInput] = useState("23:59");
  const [isActiveInput, setIsActiveInput] = useState(true);

  const selectedLot = lots.find((l) => l.id === selectedId) || null;

  const loadStats = useCallback(async (lotId: number) => {
    try {
      const data = await fetchOperatorLotStats(lotId);
      setStats(data);
    } catch {
      // ignore
    }
  }, []);

  const selectLot = useCallback(
    (lot: LotSummary) => {
      setSelectedId(lot.id);
      setPriceInput(String(lot.price_per_hour));
      setTotalSpotsInput(String(lot.total_spots));
      setFreeSpotsInput(String(lot.free_spots));
      setFreeSpotsDirty(false);
      setOpenTimeInput(lot.open_time);
      setCloseTimeInput(lot.close_time);
      setIsActiveInput(lot.is_active);
      loadStats(lot.id);
    },
    [loadStats]
  );

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    if (!user || (user.role !== "operator" && user.role !== "admin")) {
      Promise.resolve().then(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    fetchOperatorLots()
      .then((data) => {
        if (cancelled) return;
        setLots(data);
        if (data.length > 0) {
          selectLot(data[0]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : "Failed to load operator lots", "error");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, selectLot, showToast]);

  // Subscribe to live WebSocket updates so the occupancy gauge and free spots stay live
  useEffect(() => {
    if (!user || (user.role !== "operator" && user.role !== "admin")) return;
    let closed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const applyUpdates = (updates: LiveUpdatePayload[]) => {
      const byId = new Map(updates.map((u) => [u.lot_id, u]));
      setLots((prev) =>
        prev.map((l) => {
          const u = byId.get(l.id);
          if (!u) return l;
          return {
            ...l,
            free_spots: u.free_spots,
            total_spots: u.total_spots,
            occupancy_pct: u.occupancy_pct,
            availability_tier: u.availability_tier,
            price_per_hour: u.price_per_hour,
            is_active: u.is_active,
            last_updated: u.last_updated,
          };
        })
      );
      setStats((prev) => {
        if (!prev) return prev;
        const u = byId.get(prev.lot_id);
        if (!u) return prev;
        return {
          ...prev,
          free_spots: u.free_spots,
          total_spots: u.total_spots,
          occupied_spots: Math.max(0, u.total_spots - u.free_spots),
          occupancy_pct: u.occupancy_pct,
          price_per_hour: u.price_per_hour,
        };
      });
    };

    const connect = () => {
      try {
        ws = new WebSocket(`${WS_BASE}/ws/availability`);
        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "availability_update") {
              applyUpdates([msg as LiveUpdatePayload]);
            } else if (msg.type === "snapshot" && Array.isArray(msg.lots)) {
              applyUpdates(msg.lots as LiveUpdatePayload[]);
            }
          } catch {
            // ignore
          }
        };
        ws.onclose = () => {
          if (!closed) {
            reconnectTimer = setTimeout(connect, 4000);
          }
        };
      } catch {
        // ignore
      }
    };

    connect();
    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLot) return;
    const price = parseFloat(priceInput);
    const total = parseInt(totalSpotsInput, 10);
    const free = parseInt(freeSpotsInput, 10);
    if (
      !Number.isFinite(price) ||
      !Number.isFinite(total) ||
      (freeSpotsDirty && !Number.isFinite(free))
    ) {
      showToast("Please enter valid numbers for price, capacity, and free spots.", "error");
      return;
    }
    setSaving(true);
    try {
      const updated = await updateOperatorLot(selectedLot.id, {
        price_per_hour: price,
        total_spots: total,
        ...(freeSpotsDirty ? { free_spots: free } : {}),
        open_time: openTimeInput,
        close_time: closeTimeInput,
        is_active: isActiveInput,
      });
      setLots((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setFreeSpotsInput(String(updated.free_spots));
      setFreeSpotsDirty(false);
      await loadStats(updated.id);
      showToast(
        `Updated ${updated.name} ($${updated.price_per_hour.toFixed(2)}/hr) — pushed live to all drivers!`,
        "success"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update lot", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSim = async () => {
    try {
      const res = await toggleSimulator();
      showToast(
        res.enabled ? "Sensor simulator resumed." : "Sensor simulator paused.",
        "info"
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not toggle simulator", "error");
    }
  };

  if (!authLoading && (!user || (user.role !== "operator" && user.role !== "admin"))) {
    return (
      <div className="max-w-xl mx-auto w-full px-4 py-16 text-center">
        <div className="rounded-2xl bg-white border border-slate-200 p-8 shadow-xs">
          <LayoutDashboard className="w-12 h-12 text-[#14B8A6] mx-auto mb-3" />
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Operator Dashboard</h1>
          <p className="text-sm text-[#64748B] mt-2">
            Sign in with an operator account to edit live capacity and pricing, view occupancy
            gauges, and monitor revenue charts.
          </p>
          <Link
            href="/auth"
            className="mt-6 inline-flex items-center justify-center min-h-[44px] px-6 rounded-xl bg-[#0B1F3A] hover:bg-[#1E3A5F] text-white font-semibold text-sm"
          >
            Sign in as Demo Operator
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-4 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Operator Dashboard</h1>
          <p className="text-sm text-[#64748B]">
            Changes to price, capacity, or open spots broadcast immediately to the driver map.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleSim}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-[#0B1F3A]"
          >
            <Radio className="w-4 h-4 text-[#14B8A6]" /> Toggle Sensor Simulator
          </button>
          <Link
            href="/"
            className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
          >
            Open Driver Map
          </Link>
        </div>
      </div>

      {loading ? (
        <div className="h-64 rounded-2xl bg-slate-200 animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Managed Lots List */}
          <div className="lg:col-span-4 rounded-2xl bg-white border border-slate-200 p-4 space-y-2 max-h-[700px] overflow-y-auto">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B] px-1 mb-2">
              Managed Lots ({lots.length})
            </h2>
            {lots.map((lot) => (
              <button
                key={lot.id}
                type="button"
                onClick={() => selectLot(lot)}
                className={`w-full text-left rounded-xl p-3 border transition-all ${
                  selectedId === lot.id
                    ? "bg-[#EFF6FF] border-[#2563EB] ring-1 ring-[#2563EB]"
                    : "bg-white border-slate-200 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm text-[#0B1F3A] truncate">{lot.name}</span>
                  <span className="font-bold text-sm tabular-nums text-[#2563EB]">
                    ${lot.price_per_hour.toFixed(2)}
                  </span>
                </div>
                <div className="mt-1.5">
                  <AvailabilityBadge
                    tier={lot.availability_tier}
                    freeSpots={lot.free_spots}
                    totalSpots={lot.total_spots}
                    compact
                  />
                </div>
              </button>
            ))}
          </div>

          {/* Right: Live KPIs, Editor, and Revenue / Peak Charts */}
          <div className="lg:col-span-8 space-y-6">
            {stats && selectedLot && (
              <>
                {/* KPI Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-2xl bg-white border border-slate-200 p-4">
                    <div className="text-xs text-[#64748B] font-medium">Live Occupancy</div>
                    <div className="mt-1 text-2xl font-bold text-[#0B1F3A] tabular-nums">
                      {stats.occupancy_pct}%
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          stats.occupancy_pct >= 90
                            ? "bg-[#DC2626]"
                            : stats.occupancy_pct >= 60
                            ? "bg-[#F59E0B]"
                            : "bg-[#16A34A]"
                        }`}
                        style={{ width: `${stats.occupancy_pct}%` }}
                      />
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white border border-slate-200 p-4">
                    <div className="text-xs text-[#64748B] font-medium flex items-center gap-1">
                      <Car className="w-3.5 h-3.5 text-[#2563EB]" /> Free Spots
                    </div>
                    <div className="mt-1 text-2xl font-bold text-[#16A34A] tabular-nums">
                      {stats.free_spots}
                      <span className="text-sm font-normal text-[#64748B]">/{stats.total_spots}</span>
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-1">
                      {stats.active_holds} active holds
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white border border-slate-200 p-4">
                    <div className="text-xs text-[#64748B] font-medium flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-[#14B8A6]" /> Est. Daily Rev
                    </div>
                    <div className="mt-1 text-2xl font-bold text-[#0B1F3A] tabular-nums">
                      ${stats.estimated_daily_revenue.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-1">
                      {stats.confirmed_bookings_today} bookings today
                    </div>
                  </div>

                  <div className="rounded-2xl bg-white border border-slate-200 p-4">
                    <div className="text-xs text-[#64748B] font-medium flex items-center gap-1">
                      <TrendingUp className="w-3.5 h-3.5 text-[#F59E0B]" /> Peak Hour
                    </div>
                    <div className="mt-1 text-2xl font-bold text-[#0B1F3A]">
                      {stats.peak_hour}
                    </div>
                    <div className="text-[11px] text-[#64748B] mt-1">Highest demand</div>
                  </div>
                </div>

                {/* Live Capacity & Pricing Editor */}
                <form
                  onSubmit={handleSave}
                  className="rounded-2xl bg-white border border-slate-200 p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-[#0B1F3A]">
                      Live Controls — {selectedLot.name}
                    </h2>
                    <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isActiveInput}
                        onChange={(e) => setIsActiveInput(e.target.checked)}
                        className="w-4 h-4 accent-[#16A34A]"
                      />
                      <Power className="w-4 h-4 text-[#16A34A]" />
                      Lot Open
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="op-price" className="block text-xs font-semibold text-[#475569] mb-1">
                        Price per Hour ($ USD)
                      </label>
                      <input
                        id="op-price"
                        type="number"
                        step="0.25"
                        min="0"
                        max="200"
                        required
                        value={priceInput}
                        onChange={(e) => setPriceInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="op-total" className="block text-xs font-semibold text-[#475569] mb-1">
                        Total Capacity
                      </label>
                      <input
                        id="op-total"
                        type="number"
                        min="1"
                        max="5000"
                        required
                        value={totalSpotsInput}
                        onChange={(e) => setTotalSpotsInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="op-free" className="block text-xs font-semibold text-[#475569] mb-1">
                        Manual Free Spots Override
                      </label>
                      <input
                        id="op-free"
                        type="number"
                        min="0"
                        max={totalSpotsInput || "5000"}
                        required
                        value={freeSpotsInput}
                        onChange={(e) => {
                          setFreeSpotsInput(e.target.value);
                          setFreeSpotsDirty(true);
                        }}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 items-end">
                    <div>
                      <label htmlFor="op-open" className="block text-xs font-semibold text-[#475569] mb-1">
                        Open Time
                      </label>
                      <input
                        id="op-open"
                        type="time"
                        value={openTimeInput}
                        onChange={(e) => setOpenTimeInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="op-close" className="block text-xs font-semibold text-[#475569] mb-1">
                        Close Time
                      </label>
                      <input
                        id="op-close"
                        type="time"
                        value={closeTimeInput}
                        onChange={(e) => setCloseTimeInput(e.target.value)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3 text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={saving}
                      className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-sm font-semibold"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? "Publishing..." : "Publish Live"}
                    </button>
                  </div>
                </form>

                {/* Revenue & Peak Hour Bar Chart */}
                <div className="rounded-2xl bg-white border border-slate-200 p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-[#0B1F3A]">
                        Hourly Revenue & Demand Profile
                      </h2>
                      <p className="text-xs text-[#64748B]">
                        Peak demand occurs around {stats.peak_hour}. Consider raising rates during peak blocks.
                      </p>
                    </div>
                  </div>
                  <div className="h-60 w-full" aria-label="Hourly revenue bar chart">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={stats.hourly_stats} margin={{ top: 8, right: 12, left: -8, bottom: 4 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                        <XAxis dataKey="hour" tick={{ fill: "#64748B", fontSize: 11 }} />
                        <YAxis tickFormatter={(v) => `$${v}`} tick={{ fill: "#64748B", fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{ borderRadius: "10px", border: "1px solid #CBD5E1", fontSize: "12px" }}
                          formatter={(val: unknown, _name: unknown, item: { payload?: { occupancy_pct: number } }) => [
                            `$${val} (${item?.payload?.occupancy_pct ?? 0}% full)`,
                            "Est. Revenue",
                          ]}
                        />
                        <Bar dataKey="revenue" fill="#2563EB" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
