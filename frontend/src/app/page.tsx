"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Search,
  SlidersHorizontal,
  Zap,
  Umbrella,
  Clock,
  DollarSign,
  Radio,
  MapPin,
  ChevronUp,
  ChevronDown,
  RefreshCw,
} from "lucide-react";
import { fetchLots, toggleFavoriteLot, WS_BASE } from "@/lib/api";
import type { LiveUpdatePayload, LotSummary, RankingPreset } from "@/lib/types";
import { LotCard } from "@/components/LotCard";
import { ReservationModal } from "@/components/ReservationModal";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

const ParkingMap = dynamic(() => import("@/components/ParkingMap"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full bg-[#F1F5F9] flex items-center justify-center text-sm text-[#64748B]">
      Loading interactive map...
    </div>
  ),
});

const SF_DESTINATIONS: { label: string; lat: number; lng: number }[] = [
  { label: "Union Square", lat: 37.7879, lng: -122.4075 },
  { label: "SoMa / Moscone", lat: 37.7839, lng: -122.4025 },
  { label: "Embarcadero", lat: 37.7946, lng: -122.3955 },
  { label: "Mission District", lat: 37.7595, lng: -122.4215 },
  { label: "Fisherman's Wharf", lat: 37.8070, lng: -122.4150 },
  { label: "Chase Center", lat: 37.7680, lng: -122.3877 },
];

const PRESETS: { id: RankingPreset; label: string }[] = [
  { id: "balanced", label: "Smart Pick" },
  { id: "closest", label: "Closest" },
  { id: "cheapest", label: "Cheapest" },
  { id: "safest", label: "Safest Bet" },
];

export default function HomePage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [lots, setLots] = useState<LotSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [center, setCenter] = useState<[number, number]>([37.7879, -122.4075]);
  const [searchText, setSearchText] = useState("");
  const [preset, setPreset] = useState<RankingPreset>("balanced");
  const [evOnly, setEvOnly] = useState(false);
  const [coveredOnly, setCoveredOnly] = useState(false);
  const [open24Only, setOpen24Only] = useState(false);
  const [underSixOnly, setUnderSixOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(false);

  const [selectedLotId, setSelectedLotId] = useState<number | null>(null);
  const [reserveLot, setReserveLot] = useState<LotSummary | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);

  const loadLots = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetchLots(
        {
          lat: center[0],
          lng: center[1],
          radius_km: 12,
          q: searchText.trim() || undefined,
          max_price: underSixOnly ? 6.0 : null,
          ev: evOnly,
          covered: coveredOnly,
          open_24_7: open24Only,
          available_only: availableOnly,
          preset,
        },
        signal
      );
      setLots(res.lots);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      showToast(err instanceof Error ? err.message : "Failed to load parking lots", "error");
    } finally {
      setLoading(false);
    }
  }, [center, searchText, underSixOnly, evOnly, coveredOnly, open24Only, availableOnly, preset, showToast]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      loadLots(controller.signal);
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [loadLots]);

  // Live WebSocket feed with automatic reconnect + fallback polling (FR-2)
  const wsRef = useRef<WebSocket | null>(null);
  const loadLotsRef = useRef(loadLots);
  useEffect(() => {
    loadLotsRef.current = loadLots;
  }, [loadLots]);

  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    const applyUpdates = (updates: LiveUpdatePayload[]) => {
      const byId = new Map(updates.map((u) => [u.lot_id, u]));
      setLots((prev) =>
        prev.map((lot) => {
          const u = byId.get(lot.id);
          if (!u) return lot;
          return {
            ...lot,
            free_spots: u.free_spots,
            total_spots: u.total_spots,
            occupancy_pct: u.occupancy_pct,
            availability_tier: u.availability_tier,
            price_per_hour: u.price_per_hour,
            is_active: u.is_active,
            last_updated: u.last_updated,
            is_stale: false,
          };
        })
      );
    };

    const connect = () => {
      try {
        const ws = new WebSocket(`${WS_BASE}/ws/availability`);
        wsRef.current = ws;

        ws.onopen = () => {
          setWsConnected(true);
          if (pollInterval) {
            clearInterval(pollInterval);
            pollInterval = null;
          }
        };

        ws.onmessage = (event) => {
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "availability_update") {
              applyUpdates([msg as LiveUpdatePayload]);
            } else if (msg.type === "snapshot" && Array.isArray(msg.lots)) {
              applyUpdates(msg.lots as LiveUpdatePayload[]);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUnmount) {
            if (!pollInterval) {
              pollInterval = setInterval(() => loadLotsRef.current(), 8000);
            }
            reconnectTimeout = setTimeout(connect, 3500);
          }
        };

        ws.onerror = () => {
          ws.close();
        };
      } catch {
        setWsConnected(false);
      }
    };

    connect();
    return () => {
      closedByUnmount = true;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (pollInterval) clearInterval(pollInterval);
      wsRef.current?.close();
    };
  }, []);

  const handleToggleFavorite = async (lot: LotSummary) => {
    if (!user) {
      showToast("Sign in to save favourite parking lots.", "info");
      return;
    }
    try {
      const res = await toggleFavoriteLot(lot.id, lot.is_favorite);
      setLots((prev) =>
        prev.map((l) => (l.id === lot.id ? { ...l, is_favorite: res.favorited } : l))
      );
      showToast(res.favorited ? `Saved ${lot.name}` : `Removed ${lot.name}`, "success");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not update favorite", "error");
    }
  };

  const activeFilterCount = useMemo(
    () => [evOnly, coveredOnly, open24Only, underSixOnly, availableOnly].filter(Boolean).length,
    [evOnly, coveredOnly, open24Only, underSixOnly, availableOnly]
  );

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100vh-4rem)] max-h-[calc(100vh-4rem)] min-h-0 overflow-hidden relative">
      {/* Left / Bottom Panel: Search, Filters & Ranked Lots */}
      <aside
        aria-label="Parking search and recommendations"
        className={`order-2 lg:order-1 w-full lg:w-[440px] xl:w-[480px] min-h-0 overflow-hidden bg-[#F8FAFC] border-t lg:border-t-0 lg:border-r border-slate-200 flex flex-col z-20 transition-all duration-300 ${
          sheetExpanded ? "h-[75%] lg:h-full" : "h-[45%] lg:h-full"
        }`}
      >
        {/* Mobile sheet drag/toggle handle */}
        <button
          type="button"
          onClick={() => setSheetExpanded((prev) => !prev)}
          className="lg:hidden w-full py-2 flex items-center justify-center gap-1.5 bg-white border-b border-slate-200 text-xs font-semibold text-[#0B1F3A]"
          aria-label={sheetExpanded ? "Collapse lot list" : "Expand lot list"}
        >
          {sheetExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          <span>{lots.length} lots found · {sheetExpanded ? "Show more map" : "Expand list"}</span>
        </button>

        {/* Search & Filter Header */}
        <div className="p-4 bg-white border-b border-slate-200 space-y-3 shrink-0">
          {/* Search input */}
          <div className="relative">
            <Search
              className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search neighborhood, garage, or street..."
              aria-label="Search parking lots"
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-300 bg-[#F8FAFC] text-sm text-[#0B1F3A] placeholder:text-[#64748B] focus:bg-white focus:border-[#2563EB]"
            />
          </div>

          {/* Quick SF destinations */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {SF_DESTINATIONS.map((dest) => {
              const active =
                Math.abs(center[0] - dest.lat) < 0.001 && Math.abs(center[1] - dest.lng) < 0.001;
              return (
                <button
                  key={dest.label}
                  type="button"
                  onClick={() => {
                    setCenter([dest.lat, dest.lng]);
                    setSearchText("");
                  }}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[#0B1F3A] text-white"
                      : "bg-[#F1F5F9] text-[#0B1F3A] hover:bg-slate-200"
                  }`}
                >
                  <MapPin className="w-3 h-3 text-[#14B8A6]" aria-hidden="true" />
                  {dest.label}
                </button>
              );
            })}
          </div>

          {/* Ranking Presets (Section 3.4) */}
          <div className="flex items-center gap-1.5 bg-[#F1F5F9] p-1 rounded-xl" role="group" aria-label="Recommendation preset">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold transition-all ${
                  preset === p.id
                    ? "bg-white text-[#2563EB] shadow-xs"
                    : "text-[#64748B] hover:text-[#0B1F3A]"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Filter chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#64748B] mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              {activeFilterCount > 0 ? `Filters (${activeFilterCount})` : "Filters"}
            </span>

            <button
              type="button"
              onClick={() => setEvOnly((v) => !v)}
              aria-pressed={evOnly}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${
                evOnly
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Zap className="w-3 h-3" aria-hidden="true" /> EV
            </button>

            <button
              type="button"
              onClick={() => setCoveredOnly((v) => !v)}
              aria-pressed={coveredOnly}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${
                coveredOnly
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Umbrella className="w-3 h-3" aria-hidden="true" /> Covered
            </button>

            <button
              type="button"
              onClick={() => setOpen24Only((v) => !v)}
              aria-pressed={open24Only}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${
                open24Only
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
              }`}
            >
              <Clock className="w-3 h-3" aria-hidden="true" /> 24/7
            </button>

            <button
              type="button"
              onClick={() => setUnderSixOnly((v) => !v)}
              aria-pressed={underSixOnly}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${
                underSixOnly
                  ? "bg-[#2563EB] text-white border-[#2563EB]"
                  : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
              }`}
            >
              <DollarSign className="w-3 h-3" aria-hidden="true" /> ≤ $6/hr
            </button>

            <button
              type="button"
              onClick={() => setAvailableOnly((v) => !v)}
              aria-pressed={availableOnly}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium border transition-colors ${
                availableOnly
                  ? "bg-[#16A34A] text-white border-[#16A34A]"
                  : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
              }`}
            >
              Open Spots Only
            </button>
          </div>
        </div>

        {/* Live feed status strip */}
        <div className="px-4 py-2 bg-[#F1F5F9] border-b border-slate-200 flex items-center justify-between text-xs">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B1F3A]">
              <Radio
                className={`w-3.5 h-3.5 ${wsConnected ? "text-[#16A34A] animate-pulse" : "text-[#F59E0B]"}`}
                aria-hidden="true"
              />
              {wsConnected ? "Live WebSocket Feed" : "Polling Fallback"}
            </span>
            <span className="text-[#64748B]">· Simulated SF Sensors</span>
          </div>
          <button
            type="button"
            onClick={() => loadLots()}
            aria-label="Refresh parking lots"
            className="inline-flex items-center gap-1 text-[#2563EB] hover:underline font-medium"
          >
            <RefreshCw className="w-3 h-3" /> {lots.length} lots
          </button>
        </div>

        {/* Scrollable Ranked Lot List */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {loading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 animate-pulse"
              >
                <div className="h-4 w-2/3 bg-slate-200 rounded" />
                <div className="h-3 w-1/2 bg-slate-100 rounded" />
                <div className="h-6 w-1/3 bg-slate-200 rounded-full" />
                <div className="h-10 w-full bg-slate-100 rounded-lg" />
              </div>
            ))
          ) : lots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <p className="text-sm font-semibold text-[#0B1F3A]">No parking lots match your filters</p>
              <p className="text-xs text-[#64748B] mt-1">
                Try clearing a filter chip or picking another San Francisco neighborhood.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchText("");
                  setEvOnly(false);
                  setCoveredOnly(false);
                  setOpen24Only(false);
                  setUnderSixOnly(false);
                  setAvailableOnly(false);
                }}
                className="mt-4 min-h-[44px] px-4 rounded-lg bg-[#2563EB] text-white text-xs font-semibold"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            lots.map((lot, idx) => (
              <LotCard
                key={lot.id}
                lot={lot}
                rank={idx + 1}
                selected={selectedLotId === lot.id}
                onSelect={(l) => setSelectedLotId(l.id)}
                onReserve={(l) => setReserveLot(l)}
                onToggleFavorite={handleToggleFavorite}
              />
            ))
          )}
        </div>
      </aside>

      {/* Right / Top: Map-First Canvas */}
      <section className="order-1 lg:order-2 flex-1 min-h-0 h-full relative">
        <ParkingMap
          lots={lots}
          center={center}
          selectedLotId={selectedLotId}
          onSelectLot={(lot) => setSelectedLotId(lot.id)}
        />
      </section>

      {/* Native <dialog> Hold & Confirm Modal */}
      <ReservationModal
        key={reserveLot?.id ?? "closed"}
        lot={reserveLot}
        onClose={() => setReserveLot(null)}
        onBooked={() => loadLots()}
      />
    </div>
  );
}
