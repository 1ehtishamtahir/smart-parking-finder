"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, AlertTriangle, XCircle, Clock } from "lucide-react";
import type { AvailabilityTier } from "@/lib/types";

interface AvailabilityBadgeProps {
  tier: AvailabilityTier;
  freeSpots: number;
  totalSpots: number;
  isStale?: boolean;
  lastUpdated?: string;
  compact?: boolean;
}

export function formatRelativeTime(iso?: string): string {
  if (!iso) return "just now";
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

export function getTierMeta(tier: AvailabilityTier) {
  switch (tier) {
    case "plenty":
      return {
        label: "Plenty",
        bg: "bg-[#DCFCE7]",
        text: "text-[#15803D]",
        border: "border-[#86EFAC]",
        hex: "#16A34A",
        Icon: CheckCircle2,
      };
    case "filling":
      return {
        label: "Filling up",
        bg: "bg-[#FEF3C7]",
        text: "text-[#B45309]",
        border: "border-[#FCD34D]",
        hex: "#F59E0B",
        Icon: AlertTriangle,
      };
    case "almost_full":
      return {
        label: "Almost full",
        bg: "bg-[#FEE2E2]",
        text: "text-[#B91C1C]",
        border: "border-[#FCA5A5]",
        hex: "#DC2626",
        Icon: XCircle,
      };
    case "closed":
    default:
      return {
        label: "Closed",
        bg: "bg-[#F1F5F9]",
        text: "text-[#475569]",
        border: "border-[#CBD5E1]",
        hex: "#64748B",
        Icon: Clock,
      };
  }
}

export function AvailabilityBadge({
  tier,
  freeSpots,
  totalSpots,
  isStale: isStaleProp = false,
  lastUpdated,
  compact = false,
}: AvailabilityBadgeProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!lastUpdated) return;
    const interval = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, [lastUpdated]);

  const isStale =
    isStaleProp ||
    (lastUpdated ? nowMs - new Date(lastUpdated).getTime() > 300_000 : false);

  const meta = getTierMeta(tier);
  const Icon = isStale ? Clock : meta.Icon;

  const badgeClasses = isStale
    ? "bg-[#F1F5F9] text-[#475569] border-[#CBD5E1]"
    : `${meta.bg} ${meta.text} border ${meta.border}`;

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${badgeClasses}`}
      >
        <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span className="tabular-nums">
          {tier === "closed" ? "Closed" : `${freeSpots} / ${totalSpots} free`}
        </span>
        {!compact && <span className="opacity-85">· {isStale ? "Stale" : meta.label}</span>}
      </span>
      {!compact && lastUpdated && (
        <span className="text-[11px] text-[#64748B] tabular-nums">
          {isStale ? "Last seen " : "Updated "}
          {formatRelativeTime(lastUpdated)}
        </span>
      )}
    </div>
  );
}
