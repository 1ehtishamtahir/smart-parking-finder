"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Building2,
  ClipboardList,
  Compass,
  Eye,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useParkTwin } from "@/context/ParkTwinContext";
import { RovoDrawer } from "./RovoDrawer";

const NAV_ITEMS = [
  { href: "/", label: "Smart Bay Finder", icon: Compass },
  { href: "/site-builder", label: "Site Builder", icon: Building2 },
  { href: "/work-items", label: "Jira Work Items", icon: ClipboardList },
];

export function JiraShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { role, setRole, site, rovoOpen, setRovoOpen } = useParkTwin();

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8F9]">
      <header className="sticky top-0 z-40 bg-white border-b border-[#DCDFE4]">
        <div className="max-w-[1400px] mx-auto px-4 h-14 flex items-center justify-between gap-3">
          {/* Left: Jira Brand + Apps -> ParkTwin Nav */}
          <div className="flex items-center gap-4 min-w-0">
            <Link href="/" className="flex items-center gap-2 shrink-0">
              <div className="w-8 h-8 rounded-lg bg-[#0C66E4] text-white font-extrabold text-sm flex items-center justify-center shadow-xs">
                PT
              </div>
              <div className="leading-tight">
                <div className="text-sm font-bold text-[#172B4D] flex items-center gap-1.5">
                  <span>ParkTwin</span>
                  <span className="hidden sm:inline rounded bg-[#E9F2FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0055CC]">
                    Jira App
                  </span>
                </div>
                <div className="text-[11px] text-[#626F86] hidden md:block">
                  Smart Parking Finder &amp; What-If Planner
                </div>
              </div>
            </Link>

            <nav aria-label="Primary navigation" className="flex items-center gap-1">
              {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
                const active = pathname === href;
                return (
                  <Link
                    key={href}
                    href={href}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition ${
                      active
                        ? "bg-[#E9F2FF] text-[#0055CC]"
                        : "text-[#44546F] hover:bg-[#F1F2F4] hover:text-[#172B4D]"
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">{label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Right: Site Version Badge + Role Switcher + Rovo Chat */}
          <div className="flex items-center gap-2 shrink-0">
            {site && (
              <span className="hidden lg:inline-flex items-center rounded-md bg-[#F1F2F4] border border-[#DCDFE4] px-2 py-1 text-xs font-medium text-[#44546F] tabular-nums">
                Site v{site.version} · {site.layout.bays.length} bays
              </span>
            )}

            <div
              className="inline-flex items-center rounded-lg border border-[#DCDFE4] bg-[#F7F8F9] p-0.5 text-xs"
              role="group"
              aria-label="Simulated Jira permission role"
            >
              <button
                type="button"
                aria-pressed={role === "editor"}
                onClick={() => setRole("editor")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  role === "editor"
                    ? "bg-white text-[#172B4D] shadow-xs"
                    : "text-[#44546F] hover:text-[#172B4D]"
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#1F845A]" aria-hidden="true" />
                <span>Editor</span>
              </button>
              <button
                type="button"
                aria-pressed={role === "viewer"}
                onClick={() => setRole("viewer")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                  role === "viewer"
                    ? "bg-white text-[#A54800] shadow-xs"
                    : "text-[#44546F] hover:text-[#172B4D]"
                }`}
              >
                <Eye className="w-3.5 h-3.5 text-[#A54800]" aria-hidden="true" />
                <span>Viewer</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setRovoOpen(!rovoOpen)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition border ${
                rovoOpen
                  ? "bg-[#5E4DB2] text-white border-[#5E4DB2]"
                  : "bg-[#F3F0FF] text-[#352C63] border-[#D8D0F7] hover:bg-[#E7E1FF]"
              }`}
            >
              <Sparkles className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Rovo Chat</span>
            </button>
          </div>
        </div>

        {/* Simulation Transparency Bar */}
        <div className="bg-[#FFF7D6] border-t border-[#F5CD47]/70 px-4 py-1 text-center text-[11px] font-medium text-[#7F5F01]">
          Simulation Mode — All availability, routes, and shortfalls are deterministic estimates under stated assumptions (no live sensors, cameras, booking, or personal data).
          {role === "viewer" && (
            <span className="ml-2 font-bold text-[#AE2E24]">
              [Read-Only Viewer Mode: site edits &amp; posting reports are disabled]
            </span>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 py-6">{children}</main>

      <RovoDrawer />
    </div>
  );
}
