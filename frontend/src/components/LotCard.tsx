"use client";

import React from "react";
import Link from "next/link";
import {
  Zap,
  ShieldCheck,
  Clock,
  Umbrella,
  Navigation,
  Sparkles,
  Heart,
  ChevronRight,
} from "lucide-react";
import type { LotSummary } from "@/lib/types";
import { AvailabilityBadge } from "./AvailabilityBadge";

interface LotCardProps {
  lot: LotSummary;
  rank?: number;
  selected?: boolean;
  onSelect?: (lot: LotSummary) => void;
  onReserve?: (lot: LotSummary) => void;
  onToggleFavorite?: (lot: LotSummary) => void;
}

export function LotCard({
  lot,
  rank,
  selected = false,
  onSelect,
  onReserve,
  onToggleFavorite,
}: LotCardProps) {
  const isTopPick = rank === 1 && lot.is_active && lot.free_spots > 0;
  const disabled = !lot.is_active || lot.free_spots <= 0;

  return (
    <article
      onClick={() => onSelect?.(lot)}
      className={`rounded-xl border transition-all cursor-pointer bg-white p-4 ${
        selected
          ? "border-[#2563EB] ring-2 ring-[#2563EB]/20 shadow-md"
          : "border-slate-200 hover:border-slate-300 shadow-xs hover:shadow-sm"
      }`}
    >
      {/* Top recommendation strip */}
      {isTopPick && lot.recommendation_reason && (
        <div className="mb-2.5 inline-flex items-center gap-1.5 rounded-full bg-[#0B1F3A] text-white px-2.5 py-1 text-xs font-semibold">
          <Sparkles className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
          <span>#1 Top Pick · {lot.recommendation_reason}</span>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-[#0B1F3A] truncate">{lot.name}</h3>
            {onToggleFavorite && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFavorite(lot);
                }}
                aria-label={lot.is_favorite ? `Remove ${lot.name} from favorites` : `Save ${lot.name} to favorites`}
                className="p-1 rounded-full hover:bg-slate-100 text-slate-400 hover:text-rose-500 transition-colors shrink-0"
              >
                <Heart
                  className={`w-4 h-4 ${lot.is_favorite ? "fill-rose-500 text-rose-500" : ""}`}
                />
              </button>
            )}
          </div>
          <p className="text-xs text-[#64748B] truncate mt-0.5">
            {lot.neighborhood} · {lot.address}
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="text-lg font-bold text-[#0B1F3A] tabular-nums leading-none">
            ${lot.price_per_hour.toFixed(2)}
            <span className="text-xs font-normal text-[#64748B]">/hr</span>
          </div>
          {lot.walk_minutes != null && (
            <div className="mt-1 inline-flex items-center gap-1 text-xs text-[#64748B] tabular-nums">
              <Navigation className="w-3 h-3 text-[#2563EB]" aria-hidden="true" />
              {lot.walk_minutes} min walk
            </div>
          )}
        </div>
      </div>

      {/* Availability badge */}
      <div className="mt-3">
        <AvailabilityBadge
          tier={lot.availability_tier}
          freeSpots={lot.free_spots}
          totalSpots={lot.total_spots}
          isStale={lot.is_stale}
          lastUpdated={lot.last_updated}
        />
      </div>

      {/* Reason for non-#1 cards */}
      {!isTopPick && lot.recommendation_reason && (
        <p className="mt-2 text-xs font-medium text-[#0B1F3A]/80 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" aria-hidden="true" />
          <span>{lot.recommendation_reason}</span>
        </p>
      )}

      {/* Dynamic pricing hint */}
      {lot.dynamic_price_hint && (
        <p className="mt-1 text-[11px] text-[#64748B]">{lot.dynamic_price_hint}</p>
      )}

      {/* Amenity tags */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {lot.amenities.ev && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 text-[11px] font-medium">
            <Zap className="w-3 h-3" aria-hidden="true" /> EV
          </span>
        )}
        {lot.amenities.covered && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[11px] font-medium">
            <Umbrella className="w-3 h-3" aria-hidden="true" /> Covered
          </span>
        )}
        {lot.amenities.open_24_7 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 text-[11px] font-medium">
            <Clock className="w-3 h-3" aria-hidden="true" /> 24/7
          </span>
        )}
        {lot.amenities.security && (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[11px] font-medium">
            <ShieldCheck className="w-3 h-3" aria-hidden="true" /> Secure
          </span>
        )}
      </div>

      {/* Actions (44px min touch target) */}
      <div className="mt-3.5 pt-3 border-t border-slate-100 flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onReserve?.(lot);
          }}
          className={`flex-1 min-h-[44px] rounded-lg px-4 text-sm font-semibold transition-colors ${
            disabled
              ? "bg-slate-100 text-slate-400 cursor-not-allowed"
              : "bg-[#2563EB] hover:bg-[#1D4ED8] text-white shadow-xs"
          }`}
        >
          {disabled ? "No Spots Available" : "Hold & Reserve"}
        </button>
        <Link
          href={`/lots/${lot.id}`}
          onClick={(e) => e.stopPropagation()}
          className="inline-flex items-center justify-center gap-1 min-h-[44px] px-3.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#0B1F3A] transition-colors"
        >
          Details
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
