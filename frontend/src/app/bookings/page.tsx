"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  CalendarCheck,
  Clock,
  MapPin,
  Car,
  CheckCircle2,
  XCircle,
  Navigation,
  AlertTriangle,
} from "lucide-react";
import { cancelReservation, confirmReservation, fetchMyReservations } from "@/lib/api";
import type { Reservation } from "@/lib/types";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

export default function BookingsPage() {
  const { user, loading: authLoading } = useAuth();
  const { showToast } = useToast();
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const loadBookings = useCallback(async () => {
    if (!user) return;
    try {
      const data = await fetchMyReservations();
      setReservations(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load bookings", "error");
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    if (authLoading) return;
    let cancelled = false;
    if (!user) {
      Promise.resolve().then(() => {
        if (!cancelled) setLoading(false);
      });
      return () => {
        cancelled = true;
      };
    }
    fetchMyReservations()
      .then((data) => {
        if (!cancelled) setReservations(data);
      })
      .catch((err) => {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : "Failed to load bookings", "error");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, showToast]);

  // Tick down active hold timers every second
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
      setReservations((prev) =>
        prev.map((r) =>
          r.status === "held" && r.seconds_remaining && r.seconds_remaining > 0
            ? { ...r, seconds_remaining: r.seconds_remaining - 1 }
            : r
        )
      );
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const handleConfirm = async (id: number) => {
    setBusyId(id);
    try {
      await confirmReservation(id);
      showToast("Reservation confirmed!", "success");
      await loadBookings();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not confirm", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (id: number) => {
    setBusyId(id);
    try {
      await cancelReservation(id);
      showToast("Reservation cancelled and spot released.", "info");
      await loadBookings();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not cancel", "error");
    } finally {
      setBusyId(null);
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="max-w-xl mx-auto w-full px-4 py-16 text-center">
        <div className="rounded-2xl bg-white border border-slate-200 p-8 shadow-xs">
          <CalendarCheck className="w-12 h-12 text-[#2563EB] mx-auto mb-3" />
          <h1 className="text-2xl font-bold text-[#0B1F3A]">Your Parking Reservations</h1>
          <p className="text-sm text-[#64748B] mt-2">
            Sign in to view active 10-minute holds, confirmed bookings, and past parking history.
          </p>
          <Link
            href="/auth"
            className="mt-6 inline-flex items-center justify-center min-h-[44px] px-6 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-semibold text-sm"
          >
            Sign in / Quick Demo Login
          </Link>
        </div>
      </div>
    );
  }

  const activeHolds = reservations.filter((r) => r.status === "held");
  const confirmed = reservations.filter((r) => r.status === "confirmed");
  const past = reservations.filter((r) => r.status === "cancelled" || r.status === "expired");

  const statusPill = (status: Reservation["status"]) => {
    switch (status) {
      case "held":
        return "bg-amber-100 text-amber-800 border-amber-300";
      case "confirmed":
        return "bg-green-100 text-green-800 border-green-300";
      case "cancelled":
        return "bg-slate-100 text-slate-600 border-slate-300";
      case "expired":
        return "bg-red-100 text-red-700 border-red-300";
    }
  };

  const renderCard = (res: Reservation) => {
    const secs = res.seconds_remaining ?? 0;
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    const startStr = new Date(res.start_time).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
    const endStr = new Date(res.end_time).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });

    return (
      <article
        key={res.id}
        className="rounded-2xl bg-white border border-slate-200 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold uppercase ${statusPill(
                res.status
              )}`}
            >
              {res.status === "confirmed" && <CheckCircle2 className="w-3.5 h-3.5" />}
              {res.status === "held" && <AlertTriangle className="w-3.5 h-3.5" />}
              {(res.status === "cancelled" || res.status === "expired") && (
                <XCircle className="w-3.5 h-3.5" />
              )}
              {res.status}
            </span>
            {res.status === "held" && (
              <span className="text-xs font-bold tabular-nums text-[#B45309]">
                Expires in {String(mins).padStart(2, "0")}:{String(rem).padStart(2, "0")}
              </span>
            )}
            <span className="text-xs text-[#64748B]">Booking #{res.id}</span>
          </div>

          <Link
            href={`/lots/${res.lot_id}`}
            className="block text-lg font-bold text-[#0B1F3A] hover:text-[#2563EB]"
          >
            {res.lot_name}
          </Link>
          <p className="text-xs text-[#64748B] flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 shrink-0" /> {res.lot_address}
          </p>

          <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-[#475569]">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#2563EB]" /> {startStr} – {endStr}
            </span>
            <span className="inline-flex items-center gap-1 font-mono font-semibold">
              <Car className="w-3.5 h-3.5 text-[#14B8A6]" /> {res.plate}
            </span>
            <span className="font-bold text-[#0B1F3A] tabular-nums">
              ${res.price_total.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {res.status === "held" && (
            <button
              type="button"
              disabled={busyId === res.id || secs === 0}
              onClick={() => handleConfirm(res.id)}
              className="min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 text-white text-sm font-semibold"
            >
              Confirm Now
            </button>
          )}
          {res.status === "confirmed" && (
            <a
              href={`https://www.openstreetmap.org/directions?from=37.7879,-122.4075&to=${res.lot_lat},${res.lot_lng}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-[#0B1F3A]"
            >
              <Navigation className="w-4 h-4 text-[#2563EB]" /> Directions
            </a>
          )}
          {(res.status === "held" ||
            (res.status === "confirmed" && new Date(res.end_time).getTime() > nowMs)) && (
            <button
              type="button"
              disabled={busyId === res.id}
              onClick={() => handleCancel(res.id)}
              className="min-h-[44px] px-4 rounded-xl border border-red-200 text-[#DC2626] hover:bg-red-50 text-sm font-medium"
            >
              Cancel
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="max-w-4xl mx-auto w-full px-4 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#0B1F3A]">My Bookings</h1>
          <p className="text-sm text-[#64748B]">
            Manage your active holds, confirmed spots, and parking history.
          </p>
        </div>
        <Link
          href="/"
          className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
        >
          Find Another Spot
        </Link>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-slate-200 animate-pulse" />
          ))}
        </div>
      ) : reservations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="font-semibold text-[#0B1F3A]">No reservations yet</p>
          <p className="text-sm text-[#64748B] mt-1">
            Pick a lot on the live map and start a 10-minute hold to guarantee your spot.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {activeHolds.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#B45309]">
                Active 10-Min Holds ({activeHolds.length})
              </h2>
              {activeHolds.map(renderCard)}
            </section>
          )}

          {confirmed.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#15803D]">
                Confirmed Bookings ({confirmed.length})
              </h2>
              {confirmed.map(renderCard)}
            </section>
          )}

          {past.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-sm font-bold uppercase tracking-wider text-[#64748B]">
                Cancelled / Expired ({past.length})
              </h2>
              {past.map(renderCard)}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
