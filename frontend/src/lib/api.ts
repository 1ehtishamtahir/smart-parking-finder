import type {
  BayFinderResult,
  DemandSettings,
  DriverType,
  FixSpec,
  FixTestResult,
  PostCommentResponse,
  ReportPreview,
  RovoTurnResult,
  SavedScenario,
  ScenarioReplayResponse,
  SiteLayout,
  SiteResponse,
  UserRole,
  WhatIfResult,
  WorkItem,
} from "./types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    role?: UserRole;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-ParkTwin-Role": options.role || "editor",
  };

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method || "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "Unable to reach the ParkTwin backend (port 8000). Confirm the FastAPI server is running."
    );
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (typeof data?.detail === "string") {
        message = data.detail;
      } else if (Array.isArray(data?.detail)) {
        message = data.detail
          .map((d: { msg?: string }) => d?.msg || "Validation error")
          .join("; ");
      }
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(res.status, message);
  }

  return (await res.json()) as T;
}

export const api = {
  getSite: (role: UserRole = "editor") => request<SiteResponse>("/api/site", { role }),

  loadSampleSite: (role: UserRole) =>
    request<SiteResponse>("/api/site/sample", { method: "POST", role }),

  saveSite: (layout: SiteLayout, defaultDemand: DemandSettings | undefined, role: UserRole) =>
    request<SiteResponse>("/api/site", {
      method: "POST",
      body: { layout, default_demand: defaultDemand },
      role,
    }),

  updateSiteDemand: (demand: DemandSettings, role: UserRole) =>
    request<SiteResponse>("/api/site/demand", {
      method: "PUT",
      body: { demand },
      role,
    }),

  deleteSite: (role: UserRole) =>
    request<{ deleted: boolean; message: string }>("/api/site", { method: "DELETE", role }),

  findBay: (
    payload: {
      driver_type: DriverType;
      time_minute: number;
      closed_rows?: string[];
      demand?: DemandSettings;
    },
    role: UserRole
  ) => request<BayFinderResult>("/api/find-bay", { method: "POST", body: payload, role }),

  runWhatIf: (
    payload: {
      closed_rows: string[];
      target_date: string;
      demand?: DemandSettings;
      site_version?: number;
    },
    role: UserRole
  ) => request<WhatIfResult>("/api/what-if", { method: "POST", body: payload, role }),

  testFix: (
    payload: {
      closed_rows: string[];
      target_date: string;
      fix: FixSpec;
      demand?: DemandSettings;
      site_version?: number;
    },
    role: UserRole
  ) => request<FixTestResult>("/api/test-fix", { method: "POST", body: payload, role }),

  previewReport: (
    payload: {
      work_item_id: number;
      closed_rows: string[];
      target_date: string;
      demand?: DemandSettings;
      fix?: FixSpec | null;
      site_version?: number;
    },
    role: UserRole
  ) => request<ReportPreview>("/api/report-preview", { method: "POST", body: payload, role }),

  listWorkItems: (role: UserRole) => request<{ items: WorkItem[] }>("/api/work-items", { role }),

  createDemoWorkItem: (role: UserRole) =>
    request<{ created: boolean; item: WorkItem }>("/api/work-items/demo", {
      method: "POST",
      role,
    }),

  createWorkItem: (
    payload: {
      title: string;
      description: string;
      default_rows: string[];
      target_date: string;
    },
    role: UserRole
  ) => request<{ item: WorkItem }>("/api/work-items", { method: "POST", body: payload, role }),

  getWorkItem: (id: number, role: UserRole) =>
    request<{ item: WorkItem }>(`/api/work-items/${id}`, { role }),

  postWorkItemComment: (
    workItemId: number,
    payload: {
      closed_rows: string[];
      target_date: string;
      demand?: DemandSettings;
      fix?: FixSpec | null;
      site_version?: number;
    },
    role: UserRole
  ) =>
    request<PostCommentResponse>(`/api/work-items/${workItemId}/comments`, {
      method: "POST",
      body: payload,
      role,
    }),

  listScenarios: (role: UserRole) =>
    request<{ scenarios: SavedScenario[] }>("/api/scenarios", { role }),

  saveScenario: (
    payload: {
      name: string;
      work_item_id?: number | null;
      closed_rows: string[];
      target_date: string;
      demand?: DemandSettings;
      fix?: FixSpec | null;
      site_version?: number;
    },
    role: UserRole
  ) => request<{ scenario: SavedScenario }>("/api/scenarios", { method: "POST", body: payload, role }),

  replayScenario: (id: number, useLatestSite: boolean, role: UserRole) =>
    request<ScenarioReplayResponse>(
      `/api/scenarios/${id}/replay?use_latest_site=${useLatestSite ? "true" : "false"}`,
      { role }
    ),

  deleteScenario: (id: number, role: UserRole) =>
    request<{ deleted: boolean }>(`/api/scenarios/${id}`, { method: "DELETE", role }),

  rovoChat: (
    payload: {
      session_id: string;
      message: string;
      demand_override?: DemandSettings | null;
    },
    role: UserRole
  ) => request<RovoTurnResult>("/api/rovo/chat", { method: "POST", body: payload, role }),

  resetRovoSession: (sessionId: string, role: UserRole) =>
    request<{ reset: boolean }>(`/api/rovo/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
      role,
    }),
};
