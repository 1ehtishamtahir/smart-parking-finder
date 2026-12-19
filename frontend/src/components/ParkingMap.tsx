"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import type { LotSummary } from "@/lib/types";
import { getTierMeta } from "./AvailabilityBadge";

interface ParkingMapProps {
  lots: LotSummary[];
  center: [number, number];
  selectedLotId: number | null;
  onSelectLot: (lot: LotSummary) => void;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default function ParkingMap({
  lots,
  center,
  selectedLotId,
  onSelectLot,
}: ParkingMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<number, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectLot);
  useEffect(() => {
    onSelectRef.current = onSelectLot;
  }, [onSelectLot]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const markers = markersRef.current;

    const map = L.map(containerRef.current, {
      center,
      zoom: 13,
      zoomControl: false,
    });

    L.control.zoom({ position: "bottomright" }).addTo(map);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    const resizeTimer = setTimeout(() => map.invalidateSize(), 150);

    return () => {
      clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markers.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-center when search location changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView(center, Math.max(map.getZoom(), 13), { animate: true });
  }, [center]);

  // Sync markers with live lots
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const activeIds = new Set(lots.map((l) => l.id));

    // Remove stale markers
    for (const [id, marker] of markersRef.current.entries()) {
      if (!activeIds.has(id)) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }

    // Add or update markers
    lots.forEach((lot, index) => {
      const meta = getTierMeta(lot.availability_tier);
      const isSelected = lot.id === selectedLotId;
      const isTopPick = index === 0 && lot.is_active && lot.free_spots > 0;

      const labelText = `${lot.name}, ${
        lot.availability_tier === "closed" ? "Closed" : `${lot.free_spots} spots free`
      }, $${lot.price_per_hour.toFixed(2)} per hour${
        lot.walk_minutes ? `, ${lot.walk_minutes} minute walk` : ""
      }`;

      const html = `
        <button
          type="button"
          aria-label="${escapeHtml(labelText)}"
          class="spf-marker-pin ${isSelected ? "spf-selected" : ""}"
          style="
            display:flex;
            align-items:center;
            gap:5px;
            padding:${isSelected ? "6px 11px" : "4px 9px"};
            border-radius:9999px;
            background:${meta.hex};
            color:#ffffff;
            font-weight:700;
            font-size:${isSelected ? "13px" : "12px"};
            border:${isSelected ? "3px solid #0B1F3A" : isTopPick ? "2px solid #0B1F3A" : "2px solid #ffffff"};
            box-shadow:0 4px 12px rgba(11,31,58,${isSelected ? "0.38" : "0.22"});
            white-space:nowrap;
            cursor:pointer;
          "
        >
          <span style="
            display:inline-flex;
            align-items:center;
            justify-content:center;
            width:18px;
            height:18px;
            border-radius:9999px;
            background:rgba(255,255,255,0.22);
            font-size:11px;
            font-weight:800;
          ">P</span>
          <span style="font-variant-numeric:tabular-nums;">${
            lot.availability_tier === "closed" ? "—" : lot.free_spots
          }</span>
          ${
            isTopPick
              ? `<span style="font-size:10px;background:#0B1F3A;color:#5EEAD4;padding:1px 5px;border-radius:9999px;margin-left:2px;">#1</span>`
              : ""
          }
        </button>
      `;

      const icon = L.divIcon({
        html,
        className: "spf-leaflet-divicon",
        iconSize: [0, 0],
        iconAnchor: [28, 16],
      });

      const existing = markersRef.current.get(lot.id);
      if (existing) {
        existing.setLatLng([lot.lat, lot.lng]);
        existing.setIcon(icon);
        existing.setZIndexOffset(isSelected ? 1000 : isTopPick ? 500 : 0);
      } else {
        const marker = L.marker([lot.lat, lot.lng], {
          icon,
          zIndexOffset: isSelected ? 1000 : isTopPick ? 500 : 0,
        }).addTo(map);
        marker.on("click", () => onSelectRef.current(lot));
        markersRef.current.set(lot.id, marker);
      }
    });
  }, [lots, selectedLotId]);

  // Smooth pan to selected lot (Section 2.8)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedLotId) return;
    const lot = lots.find((l) => l.id === selectedLotId);
    if (lot) {
      map.panTo([lot.lat, lot.lng], { animate: true, duration: 0.45 });
    }
  }, [selectedLotId, lots]);

  return (
    <div className="relative w-full h-full">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label="Interactive parking availability map of San Francisco"
      />
      {/* Legend pill */}
      <div
        className="hidden sm:flex items-center gap-3 absolute bottom-4 left-4 z-[400] bg-white/95 backdrop-blur px-3.5 py-2 rounded-full shadow-md border border-slate-200 text-xs font-medium text-[#0B1F3A]"
        aria-label="Availability legend"
      >
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
          Plenty (&gt;40%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" aria-hidden="true" />
          Filling (10–40%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" aria-hidden="true" />
          Almost full (&lt;10%)
        </span>
      </div>
    </div>
  );
}
