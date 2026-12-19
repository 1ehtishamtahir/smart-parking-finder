"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  Clock,
  MapPin,
  Navigation,
  Zap,
  Umbrella,
  ShieldCheck,
  Accessibility,
  Star,
  Car,
} from "lucide-react";
import { fetchLotDetail, fetchLotForecast } from "@/lib/api";
import type { ForecastResponse, LotDetail } from "@/lib/types";
import { AvailabilityBadge } from "@/components/AvailabilityBadge";
import { ForecastChart } from "@/components/ForecastChart";
import { ReservationModal } from "@/components/ReservationModal";
import { useToast } from "@/components/ToastProvider";

export default function LotDetailPage() {
  const params = useParams();
  const lotId = Number(params?.id);
  const { showToast } = useToast();

  const [lot, setLot] = useState<LotDetail | null>(null);
  const [forecast, setForecast] = useState<ForecastResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [showReserve, setShowReserve] = useState(false);

  const loadData = useCallback(async () => {
    if (!lotId || Number.isNaN(lotId)) return;
    try {
      const [detailData, forecastData] = await Promise.all([
        fetchLotDetail(lotId),
        fetchLotForecast(lotId),
      ]);
      setLot(detailData);
      setForecast(forecastData);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not load lot details", "error");
    } finally {
      setLoading(false);
    }
  }, [lotId, showToast]);

  useEffect(() => {
    if (!lotId || Number.isNaN(lotId)) return;
    let cancelled = false;
    Promise.all([fetchLotDetail(lotId), fetchLotForecast(lotId)])
      .then(([detailData, forecastData]) => {
        if (!cancelled) {
          setLot(detailData);
          setForecast(forecastData);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : "Could not load lot details", "error");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [lotId, showToast]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto w-full p-6 space-y-4">
        <div className="h-8 w-40 bg-slate-200 rounded animate-pulse" />
        <div className="h-52 w-full bg-slate-200 rounded-2xl animate-pulse" />
        <div className="h-64 w-full bg-slate-200 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!lot) {
    return (
      <div className="max-w-4xl mx-auto w-full p-6 text-center">
        <h1 className="text-2xl font-bold text-[#0B1F3A]">Parking lot not found</h1>
        <Link
          href="/"
          className="mt-4 inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#2563EB] text-white text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Map
        </Link>
      </div>
    );
  }

  const directionsUrl = `https://www.openstreetmap.org/directions?from=37.7879,-122.4075&to=${lot.lat},${lot.lng}`;
  const disabled = !lot.is_active || lot.free_spots <= 0;

  return (
    <div className="max-w-4xl mx-auto w-full px-4 py-6 space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-[#2563EB] hover:underline min-h-[44px]"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Live Map
      </Link>

      {/* Hero Summary Card */}
      <section className="rounded-2xl bg-white border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-gradient-to-r from-[#0B1F3A] to-[#1E3A5F] text-white p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#5EEAD4] mb-1">
                <MapPin className="w-3.5 h-3.5" /> {lot.neighborhood} · Simulated Live Feed
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold">{lot.name}</h1>
              <p className="text-sm text-slate-300 mt-1">{lot.address}</p>
            </div>
            <div className="bg-white/10 backdrop-blur rounded-xl px-4 py-3 text-right">
              <div className="text-2xl font-bold tabular-nums">
                ${lot.price_per_hour.toFixed(2)}
                <span className="text-sm font-normal text-slate-300">/hr</span>
              </div>
              <div className="mt-1 inline-flex items-center gap-1 text-xs text-amber-300 font-medium">
                <Star className="w-3.5 h-3.5 fill-amber-300" /> {lot.rating.toFixed(1)} rating
              </div>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <AvailabilityBadge
              tier={lot.availability_tier}
              freeSpots={lot.free_spots}
              totalSpots={lot.total_spots}
              isStale={lot.is_stale}
              lastUpdated={lot.last_updated}
            />
            <div className="flex items-center gap-4 text-sm text-[#475569]">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#2563EB]" />
                {lot.amenities.open_24_7 ? "Open 24/7" : `${lot.open_time} – ${lot.close_time}`}
              </span>
              {lot.walk_minutes != null && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Navigation className="w-4 h-4 text-[#14B8A6]" />
                  {lot.walk_minutes} min walk ({lot.distance_km} km)
                </span>
              )}
            </div>
          </div>

          {lot.dynamic_price_hint && (
            <div className="rounded-xl bg-[#F1F5F9] px-4 py-2.5 text-sm text-[#0B1F3A] font-medium">
              Pricing insight: <span className="text-[#475569] font-normal">{lot.dynamic_price_hint}</span>
            </div>
          )}

          {/* Amenities Grid */}
          <div>
            <h2 className="text-sm font-semibold text-[#0B1F3A] mb-2.5">Amenities & Features</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { key: "ev", label: "EV Charging", icon: Zap, active: !!lot.amenities.ev },
                { key: "covered", label: "Covered Garage", icon: Umbrella, active: !!lot.amenities.covered },
                { key: "open_24_7", label: "24/7 Access", icon: Clock, active: !!lot.amenities.open_24_7 },
                { key: "security", label: "24h Security", icon: ShieldCheck, active: !!lot.amenities.security },
                { key: "accessible", label: "ADA Accessible", icon: Accessibility, active: !!lot.amenities.accessible },
                { key: "valet", label: "Valet Option", icon: Car, active: !!lot.amenities.valet },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.key}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm ${
                      item.active
                        ? "bg-white border-slate-200 text-[#0B1F3A] font-medium"
                        : "bg-slate-50 border-slate-100 text-slate-400 line-through"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${item.active ? "text-[#14B8A6]" : "text-slate-300"}`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Primary Actions */}
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => setShowReserve(true)}
              className="flex-1 min-w-[200px] min-h-[48px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold text-base shadow-xs transition-colors"
            >
              {disabled ? "Currently Full" : "Hold Spot for 10 Minutes"}
            </button>
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-xl border border-slate-300 hover:bg-slate-50 text-[#0B1F3A] font-semibold text-sm transition-colors"
            >
              <Navigation className="w-4 h-4 text-[#2563EB]" />
              Get Directions
            </a>
          </div>
        </div>
      </section>

      {/* 6-Hour Forecast Chart */}
      <ForecastChart
        points={forecast?.points ?? lot.forecast}
        summary={forecast?.summary}
        modelName={forecast?.model_name}
      />

      <ReservationModal
        lot={showReserve ? lot : null}
        onClose={() => setShowReserve(false)}
        onBooked={() => loadData()}
      />
    </div>
  );
}
