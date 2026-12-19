"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MapPin, CalendarCheck, LayoutDashboard, LogIn, LogOut, User as UserIcon } from "lucide-react";
import { useAuth } from "@/context/AuthContext";

export function Navbar() {
  const pathname = usePathname();
  const { user, logout } = useAuth();

  const navItems = [
    { href: "/", label: "Find Parking", icon: MapPin, show: true },
    { href: "/bookings", label: "My Bookings", icon: CalendarCheck, show: true },
    {
      href: "/operator",
      label: "Operator",
      icon: LayoutDashboard,
      show: !user || user.role === "operator" || user.role === "admin",
    },
  ];

  return (
    <header className="sticky top-0 z-40 h-16 bg-[#0B1F3A] text-white border-b border-white/10 shadow-sm">
      <div className="max-w-[1440px] mx-auto h-full px-4 flex items-center justify-between gap-4">
        <Link
          href="/"
          className="flex items-center gap-2.5 min-h-[44px] pr-2 group"
          aria-label="Smart Parking Finder Home"
        >
          <span className="relative flex items-center justify-center w-9 h-9 rounded-xl bg-[#2563EB] font-bold text-lg shadow-sm group-hover:bg-[#1D4ED8] transition-colors">
            P
            <span
              className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-[#F59E0B] ring-2 ring-[#0B1F3A]"
              aria-hidden="true"
            />
          </span>
          <div className="leading-tight">
            <span className="block text-sm sm:text-base font-bold tracking-tight">
              Smart Parking Finder
            </span>
            <span className="hidden sm:block text-[11px] text-[#14B8A6] font-medium">
              San Francisco · Live Simulated Feed
            </span>
          </div>
        </Link>

        <nav aria-label="Main navigation" className="flex items-center gap-1 sm:gap-2">
          {navItems
            .filter((item) => item.show)
            .map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                    active
                      ? "bg-[#2563EB] text-white"
                      : "text-slate-200 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">{item.label}</span>
                </Link>
              );
            })}
        </nav>

        <div className="flex items-center gap-2">
          {user ? (
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/10 text-xs">
                <UserIcon className="w-3.5 h-3.5 text-[#14B8A6]" aria-hidden="true" />
                <span className="font-medium max-w-[110px] truncate">{user.name}</span>
                <span className="uppercase text-[10px] px-1.5 py-0.5 rounded bg-[#14B8A6]/20 text-[#5EEAD4] font-semibold">
                  {user.role}
                </span>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-lg text-sm font-medium text-slate-200 hover:bg-white/10 hover:text-white transition-colors"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" aria-hidden="true" />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          ) : (
            <Link
              href="/auth"
              className="inline-flex items-center gap-1.5 px-3.5 min-h-[44px] rounded-lg bg-[#14B8A6] hover:bg-[#0D9488] text-[#0B1F3A] text-sm font-semibold transition-colors"
            >
              <LogIn className="w-4 h-4" aria-hidden="true" />
              <span>Sign in</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
