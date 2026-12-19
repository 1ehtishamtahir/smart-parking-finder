"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Car, LayoutDashboard, LogIn, UserPlus } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/components/ToastProvider";

export default function AuthPage() {
  const router = useRouter();
  const { login, register } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"driver" | "operator">("driver");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user =
        mode === "login"
          ? await login(email, password)
          : await register(name, email, password, role);
      showToast(`Welcome, ${user.name}!`, "success");
      router.push(user.role === "operator" ? "/operator" : "/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (demoEmail: string, targetPath: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(demoEmail, "demo1234");
      showToast(`Signed in as ${user.name} (${user.role})`, "success");
      router.push(targetPath);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quick demo login failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-md mx-auto w-full px-4 py-10">
      <div className="rounded-2xl bg-white border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-[#0B1F3A]">
            {mode === "login" ? "Sign in to Smart Parking" : "Create your account"}
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            {mode === "login"
              ? "Reserve spots in seconds or manage your parking lots."
              : "Choose Driver to book spots or Operator to manage lots."}
          </p>
        </div>

        {/* One-click Hackathon Demo Accounts */}
        <div className="rounded-xl bg-[#F1F5F9] p-3.5 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
            One-Click Demo Accounts
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickLogin("driver@smartpark.demo", "/")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold px-3 transition-colors"
            >
              <Car className="w-4 h-4" /> Demo Driver
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => quickLogin("operator@smartpark.demo", "/operator")}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] rounded-lg bg-[#0B1F3A] hover:bg-[#1E3A5F] text-white text-xs font-semibold px-3 transition-colors"
            >
              <LayoutDashboard className="w-4 h-4 text-[#14B8A6]" /> Demo Operator
            </button>
          </div>
        </div>

        {/* Mode toggle */}
        <div className="grid grid-cols-2 gap-1 bg-[#F1F5F9] p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setMode("login")}
            className={`min-h-[40px] rounded-lg text-sm font-semibold transition-all ${
              mode === "login" ? "bg-white text-[#2563EB] shadow-xs" : "text-[#64748B]"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode("register")}
            className={`min-h-[40px] rounded-lg text-sm font-semibold transition-all ${
              mode === "register" ? "bg-white text-[#2563EB] shadow-xs" : "text-[#64748B]"
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" && (
            <>
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-[#0B1F3A] mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ayesha Khan"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 text-sm"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#0B1F3A] mb-1">Account Role</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setRole("driver")}
                    className={`min-h-[44px] rounded-lg border text-sm font-semibold flex items-center justify-center gap-1.5 ${
                      role === "driver"
                        ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                        : "border-slate-200 text-[#64748B]"
                    }`}
                  >
                    <Car className="w-4 h-4" /> Driver
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole("operator")}
                    className={`min-h-[44px] rounded-lg border text-sm font-semibold flex items-center justify-center gap-1.5 ${
                      role === "operator"
                        ? "border-[#2563EB] bg-[#EFF6FF] text-[#2563EB]"
                        : "border-slate-200 text-[#64748B]"
                    }`}
                  >
                    <LayoutDashboard className="w-4 h-4" /> Operator
                  </button>
                </div>
              </div>
            </>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 text-sm"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-semibold text-[#0B1F3A] mb-1">
              Password
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 text-sm"
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-300 text-white font-semibold text-sm transition-colors"
          >
            {mode === "login" ? <LogIn className="w-4 h-4" /> : <UserPlus className="w-4 h-4" />}
            {submitting
              ? "Please wait..."
              : mode === "login"
              ? "Sign In"
              : "Create Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
