"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { DemandSettings, SimulationResult, SiteRecord, UserRole } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

interface ParkTwinContextValue {
  role: UserRole;
  setRole: (role: UserRole) => void;
  site: SiteRecord | null;
  baseline: SimulationResult | null;
  loadingSite: boolean;
  siteError: string | null;
  refreshSite: () => Promise<void>;
  loadSampleSite: () => Promise<SiteRecord | null>;
  rovoOpen: boolean;
  setRovoOpen: (open: boolean) => void;
  panelDemandOverride: DemandSettings | null;
  setPanelDemandOverride: (demand: DemandSettings | null) => void;
}

const ParkTwinContext = createContext<ParkTwinContextValue | undefined>(undefined);

export function ParkTwinProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  const [role, setRole] = useState<UserRole>("editor");
  const [site, setSite] = useState<SiteRecord | null>(null);
  const [baseline, setBaseline] = useState<SimulationResult | null>(null);
  const [loadingSite, setLoadingSite] = useState(true);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [rovoOpen, setRovoOpen] = useState(false);
  const [panelDemandOverride, setPanelDemandOverride] = useState<DemandSettings | null>(null);

  const refreshSite = useCallback(async () => {
    setLoadingSite(true);
    setSiteError(null);
    try {
      const data = await api.getSite(role);
      setSite(data.site);
      setBaseline(data.baseline);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to load site.";
      setSiteError(msg);
    } finally {
      setLoadingSite(false);
    }
  }, [role]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.getSite(role);
        if (!cancelled) {
          setSite(data.site);
          setBaseline(data.baseline);
          setSiteError(null);
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof ApiError ? err.message : "Failed to load site.";
          setSiteError(msg);
        }
      } finally {
        if (!cancelled) {
          setLoadingSite(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [role]);

  const loadSampleSite = useCallback(async () => {
    try {
      const data = await api.loadSampleSite(role);
      setSite(data.site);
      setBaseline(data.baseline);
      setSiteError(null);
      showToast(
        `Loaded 60-bay sample site (v${data.site?.version ?? 1}) with Visitor Day assumptions.`,
        "success"
      );
      return data.site;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to load sample site.";
      showToast(msg, "error");
      return null;
    }
  }, [role, showToast]);

  return (
    <ParkTwinContext.Provider
      value={{
        role,
        setRole,
        site,
        baseline,
        loadingSite,
        siteError,
        refreshSite,
        loadSampleSite,
        rovoOpen,
        setRovoOpen,
        panelDemandOverride,
        setPanelDemandOverride,
      }}
    >
      {children}
    </ParkTwinContext.Provider>
  );
}

export function useParkTwin() {
  const ctx = useContext(ParkTwinContext);
  if (!ctx) throw new Error("useParkTwin must be used inside ParkTwinProvider");
  return ctx;
}
