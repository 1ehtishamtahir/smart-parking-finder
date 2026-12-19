import type {
  ForecastResponse,
  LotDetail,
  LotListResponse,
  LotSummary,
  OperatorLotStats,
  RankingPreset,
  Reservation,
  TokenResponse,
  User,
} from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
export const WS_BASE = API_BASE.replace(/^http/, "ws");

const TOKEN_KEY = "spf_access_token";
const REFRESH_KEY = "spf_refresh_token";
const USER_KEY = "spf_user";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

export function saveAuthSession(data: TokenResponse): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(TOKEN_KEY, data.access_token);
  localStorage.setItem(REFRESH_KEY, data.refresh_token);
  localStorage.setItem(USER_KEY, JSON.stringify(data.user));
}

export function clearAuthSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const refresh = localStorage.getItem(REFRESH_KEY);
  if (!refresh) return null;

  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const refRes = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!refRes.ok) {
          clearAuthSession();
          window.dispatchEvent(new Event("spf:auth-expired"));
          return null;
        }
        const refData = (await refRes.json()) as TokenResponse;
        saveAuthSession(refData);
        return refData.access_token;
      } catch {
        return null;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

const NO_REFRESH_PATHS = new Set(["/auth/login", "/auth/register", "/auth/refresh"]);

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let res = await fetch(`${API_BASE}${path}`, { ...init, headers });

  // Attempt transparent, deduplicated refresh on 401 (including /auth/me)
  if (res.status === 401 && typeof window !== "undefined" && !NO_REFRESH_PATHS.has(path)) {
    const newToken = await refreshAccessToken();
    if (newToken) {
      headers.set("Authorization", `Bearer ${newToken}`);
      res = await fetch(`${API_BASE}${path}`, { ...init, headers });
    }
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) {
        detail = typeof err.detail === "string" ? err.detail : JSON.stringify(err.detail);
      }
    } catch {
      // ignore
    }
    throw new Error(detail);
  }

  return res.json() as Promise<T>;
}

// --- Auth ---
export async function loginUser(email: string, password: string): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function registerUser(
  name: string,
  email: string,
  password: string,
  role: "driver" | "operator"
): Promise<TokenResponse> {
  return apiFetch<TokenResponse>("/auth/register", {
    method: "POST",
    body: JSON.stringify({ name, email, password, role }),
  });
}

export async function fetchCurrentUser(): Promise<User> {
  return apiFetch<User>("/auth/me");
}

// --- Lots ---
export interface LotQueryParams {
  lat?: number;
  lng?: number;
  radius_km?: number;
  q?: string;
  max_price?: number | null;
  ev?: boolean;
  covered?: boolean;
  open_24_7?: boolean;
  available_only?: boolean;
  preset?: RankingPreset;
}

export async function fetchLots(
  params: LotQueryParams = {},
  signal?: AbortSignal
): Promise<LotListResponse> {
  const qs = new URLSearchParams();
  if (params.lat !== undefined) qs.set("lat", String(params.lat));
  if (params.lng !== undefined) qs.set("lng", String(params.lng));
  if (params.radius_km !== undefined) qs.set("radius_km", String(params.radius_km));
  if (params.q) qs.set("q", params.q);
  if (params.max_price !== undefined && params.max_price !== null) {
    qs.set("max_price", String(params.max_price));
  }
  if (params.ev) qs.set("ev", "true");
  if (params.covered) qs.set("covered", "true");
  if (params.open_24_7) qs.set("open_24_7", "true");
  if (params.available_only) qs.set("available_only", "true");
  if (params.preset) qs.set("preset", params.preset);
  return apiFetch<LotListResponse>(`/lots?${qs.toString()}`, { signal });
}

export async function fetchLotDetail(id: number, lat?: number, lng?: number): Promise<LotDetail> {
  const qs = new URLSearchParams();
  if (lat !== undefined) qs.set("lat", String(lat));
  if (lng !== undefined) qs.set("lng", String(lng));
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return apiFetch<LotDetail>(`/lots/${id}${suffix}`);
}

export async function fetchLotForecast(id: number): Promise<ForecastResponse> {
  return apiFetch<ForecastResponse>(`/lots/${id}/forecast`);
}

export async function toggleFavoriteLot(id: number, currentlyFav: boolean): Promise<{ favorited: boolean }> {
  return apiFetch<{ favorited: boolean }>(`/lots/${id}/favorite`, {
    method: currentlyFav ? "DELETE" : "POST",
  });
}

// --- Reservations ---
export async function createHold(payload: {
  lot_id: number;
  start_time: string;
  end_time: string;
  plate: string;
}): Promise<Reservation> {
  return apiFetch<Reservation>("/reservations/hold", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function confirmReservation(id: number): Promise<Reservation> {
  return apiFetch<Reservation>(`/reservations/${id}/confirm`, {
    method: "POST",
  });
}

export async function cancelReservation(id: number): Promise<Reservation> {
  return apiFetch<Reservation>(`/reservations/${id}`, {
    method: "DELETE",
  });
}

export async function fetchMyReservations(): Promise<Reservation[]> {
  return apiFetch<Reservation[]>("/me/reservations");
}

// --- Operator ---
export async function fetchOperatorLots(): Promise<LotSummary[]> {
  return apiFetch<LotSummary[]>("/operator/lots");
}

export async function updateOperatorLot(
  lotId: number,
  payload: {
    total_spots?: number;
    price_per_hour?: number;
    open_time?: string;
    close_time?: string;
    is_active?: boolean;
    free_spots?: number;
  }
): Promise<LotSummary> {
  return apiFetch<LotSummary>(`/operator/lots/${lotId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function fetchOperatorLotStats(lotId: number): Promise<OperatorLotStats> {
  return apiFetch<OperatorLotStats>(`/operator/lots/${lotId}/stats`);
}

// --- Simulator ---
export async function toggleSimulator(): Promise<{ enabled: boolean }> {
  return apiFetch<{ enabled: boolean }>("/sim/toggle", { method: "POST" });
}
