"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { X, Clock, Car, CheckCircle2, AlertTriangle, ShieldCheck } from "lucide-react";
import type { LotSummary, Reservation } from "@/lib/types";
import { confirmReservation, createHold, cancelReservation } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "./ToastProvider";

interface ReservationModalProps {
  lot: LotSummary | null;
  onClose: () => void;
  onBooked?: (reservation: Reservation) => void;
}

export function ReservationModal({ lot, onClose, onBooked }: ReservationModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { user } = useAuth();
  const { showToast } = useToast();

  const [durationHours, setDurationHours] = useState<number>(2);
  const [plate, setPlate] = useState<string>("7TRK904");
  const [submitting, setSubmitting] = useState(false);
  const [hold, setHold] = useState<Reservation | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(600);
  const [confirmed, setConfirmed] = useState<Reservation | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sync native <dialog> open/close via showModal() (Modern Web Guidance)
  const lotId = lot?.id ?? null;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (lotId !== null) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [lotId]);

  // Countdown timer while hold is active
  useEffect(() => {
    if (!hold || hold.status !== "held") return;
    const interval = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [hold]);

  const handleClose = () => {
    dialogRef.current?.close();
    setHold(null);
    setConfirmed(null);
    setError(null);
    setDurationHours(2);
    onClose();
  };

  const handleCreateHold = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lot) return;
    setError(null);
    setSubmitting(true);
    try {
      const start = new Date(Date.now() + 5 * 60 * 1000);
      const end = new Date(start.getTime() + durationHours * 3600 * 1000);
      const res = await createHold({
        lot_id: lot.id,
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        plate: plate.trim(),
      });
      setHold(res);
      setSecondsLeft(res.seconds_remaining ?? 600);
      showToast("Spot held for 10 minutes! Confirm to lock it in.", "info");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not hold spot");
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (!hold) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await confirmReservation(hold.id);
      setConfirmed(res);
      setHold(null);
      showToast(`Spot confirmed at ${res.lot_name}!`, "success");
      onBooked?.(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm booking");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!hold) return;
    setSubmitting(true);
    try {
      await cancelReservation(hold.id);
      setHold(null);
      showToast("Hold released and spot returned to pool.", "info");
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to release hold");
    } finally {
      setSubmitting(false);
    }
  };

  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const isWarning = secondsLeft > 0 && secondsLeft <= 120;
  const isExpired = hold !== null && secondsLeft === 0;
  const progressPct = Math.min(100, (secondsLeft / 600) * 100);
  const circumference = 2 * Math.PI * 36;
  const strokeOffset = circumference * (1 - progressPct / 100);
  const estimatedTotal = lot ? (lot.price_per_hour * durationHours).toFixed(2) : "0.00";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="reserve-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-white p-0 shadow-2xl border border-slate-200 text-[#0B1F3A]"
    >
      {lot && (
        <div className="p-6">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h1 id="reserve-dialog-title" className="text-xl font-bold text-[#0B1F3A]">
                {confirmed
                  ? "Reservation Confirmed"
                  : hold
                  ? "Confirm Your 10-Min Hold"
                  : "Hold & Reserve Spot"}
              </h1>
              <p className="text-sm text-[#64748B] mt-0.5">{lot.name}</p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close reservation dialog"
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {!user ? (
            <div className="rounded-xl bg-[#F1F5F9] p-5 text-center">
              <p className="text-sm text-[#0B1F3A] font-medium mb-3">
                Sign in as a driver to hold a spot for 10 minutes and lock in your reservation.
              </p>
              <Link
                href="/auth"
                onClick={handleClose}
                className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
              >
                Sign in / Quick Demo Login
              </Link>
            </div>
          ) : confirmed ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#DCFCE7] border border-[#86EFAC] p-4 flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-[#16A34A] shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-[#15803D]">Spot Guaranteed on Arrival</div>
                  <p className="text-xs text-[#166534] mt-1">
                    Booking #{confirmed.id} · Plate{" "}
                    <span className="font-mono font-bold">{confirmed.plate}</span> · Total{" "}
                    <span className="font-bold tabular-nums">${confirmed.price_total.toFixed(2)}</span>
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Link
                  href="/bookings"
                  onClick={handleClose}
                  className="flex-1 inline-flex items-center justify-center min-h-[44px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-sm font-semibold"
                >
                  View My Bookings
                </Link>
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-4 rounded-lg border border-slate-200 text-sm font-medium hover:bg-slate-50"
                >
                  Done
                </button>
              </div>
            </div>
          ) : hold ? (
            <div className="space-y-5">
              {/* Circular countdown timer (Section 2.6) */}
              <div className="flex flex-col items-center py-2">
                <div className="relative w-24 h-24 flex items-center justify-center">
                  <svg className="w-24 h-24 -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
                    <circle
                      cx="44"
                      cy="44"
                      r="36"
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="7"
                    />
                    <circle
                      cx="44"
                      cy="44"
                      r="36"
                      fill="none"
                      stroke={isExpired ? "#DC2626" : isWarning ? "#F59E0B" : "#14B8A6"}
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeOffset}
                      className="transition-all duration-700"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span
                      className={`text-lg font-bold tabular-nums ${
                        isExpired ? "text-[#DC2626]" : isWarning ? "text-[#B45309]" : "text-[#0B1F3A]"
                      }`}
                    >
                      {String(mins).padStart(2, "0")}:{String(secs).padStart(2, "0")}
                    </span>
                    <span className="text-[10px] uppercase tracking-wide text-[#64748B]">
                      {isExpired ? "Expired" : "Hold Left"}
                    </span>
                  </div>
                </div>
                {isWarning && (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[#B45309]">
                    <AlertTriangle className="w-3.5 h-3.5" /> Under 2 minutes remaining!
                  </p>
                )}
              </div>

              <div className="rounded-xl bg-[#F1F5F9] p-4 space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Vehicle Plate</span>
                  <span className="font-mono font-semibold">{hold.plate}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64748B]">Duration</span>
                  <span className="font-medium tabular-nums">
                    {Math.max(
                      0.25,
                      Math.round(
                        ((new Date(hold.end_time).getTime() - new Date(hold.start_time).getTime()) /
                          3600000) *
                          10
                      ) / 10
                    )}{" "}
                    hours
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2">
                  <span className="font-semibold">Estimated Total</span>
                  <span className="font-bold text-base tabular-nums">
                    ${hold.price_total.toFixed(2)}
                  </span>
                </div>
              </div>

              {error && (
                <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={submitting || isExpired}
                  onClick={handleConfirm}
                  className="flex-1 min-h-[44px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-200 disabled:text-slate-400 text-white text-sm font-semibold transition-colors"
                >
                  {submitting ? "Confirming..." : "Confirm Booking"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleReleaseHold}
                  className="min-h-[44px] px-4 rounded-lg border border-slate-200 text-sm font-medium text-[#DC2626] hover:bg-red-50 transition-colors"
                >
                  Release
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCreateHold} className="space-y-4">
              <div>
                <label htmlFor="duration-select" className="block text-sm font-medium text-[#0B1F3A] mb-1.5">
                  <Clock className="w-4 h-4 inline mr-1.5 text-[#2563EB]" aria-hidden="true" />
                  Parking Duration
                </label>
                <div id="duration-select" className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 5].map((hrs) => (
                    <button
                      key={hrs}
                      type="button"
                      onClick={() => setDurationHours(hrs)}
                      className={`min-h-[44px] rounded-lg border text-sm font-semibold tabular-nums transition-colors ${
                        durationHours === hrs
                          ? "bg-[#2563EB] text-white border-[#2563EB]"
                          : "bg-white text-[#0B1F3A] border-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      {hrs}h
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="vehicle-plate" className="block text-sm font-medium text-[#0B1F3A] mb-1.5">
                  <Car className="w-4 h-4 inline mr-1.5 text-[#2563EB]" aria-hidden="true" />
                  License Plate
                </label>
                <input
                  id="vehicle-plate"
                  type="text"
                  required
                  minLength={2}
                  maxLength={24}
                  autoFocus
                  value={plate}
                  onChange={(e) => setPlate(e.target.value.toUpperCase())}
                  placeholder="e.g. 7ABC123"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 text-sm font-mono uppercase tracking-wider focus:border-[#2563EB]"
                />
              </div>

              <div className="rounded-xl bg-[#F1F5F9] p-3.5 flex items-center justify-between text-sm">
                <div className="flex items-center gap-2 text-[#475569]">
                  <ShieldCheck className="w-4 h-4 text-[#14B8A6]" aria-hidden="true" />
                  <span>10-min atomic hold (no charge yet)</span>
                </div>
                <span className="font-bold text-base tabular-nums">${estimatedTotal}</span>
              </div>

              {error && (
                <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[44px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white text-sm font-semibold transition-colors"
              >
                {submitting ? "Holding Spot..." : "Start 10-Min Hold"}
              </button>
            </form>
          )}
        </div>
      )}
    </dialog>
  );
}
