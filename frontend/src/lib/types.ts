export type AvailabilityTier = "plenty" | "filling" | "almost_full" | "closed";
export type RankingPreset = "balanced" | "closest" | "cheapest" | "safest";

export interface User {
  id: number;
  name: string;
  email: string;
  role: "driver" | "operator" | "admin";
  created_at: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  user: User;
}

export interface LotAmenities {
  ev?: boolean;
  covered?: boolean;
  open_24_7?: boolean;
  security?: boolean;
  accessible?: boolean;
  valet?: boolean;
}

export interface ForecastPoint {
  hour_offset: number;
  timestamp: string;
  label: string;
  predicted_free_spots: number;
  predicted_occupancy_pct: number;
  confidence: "High" | "Medium" | "Low";
}

export interface LotSummary {
  id: number;
  operator_id: number;
  name: string;
  neighborhood: string;
  address: string;
  lat: number;
  lng: number;
  total_spots: number;
  free_spots: number;
  occupancy_pct: number;
  availability_tier: AvailabilityTier;
  price_per_hour: number;
  dynamic_price_hint?: string | null;
  open_time: string;
  close_time: string;
  amenities: LotAmenities;
  is_active: boolean;
  rating: number;
  distance_km?: number | null;
  walk_minutes?: number | null;
  score?: number | null;
  recommendation_reason?: string | null;
  last_updated: string;
  is_stale: boolean;
  is_simulated: boolean;
  is_favorite: boolean;
}

export interface LotDetail extends LotSummary {
  forecast: ForecastPoint[];
}

export interface LotListResponse {
  lots: LotSummary[];
  total: number;
  center_lat: number;
  center_lng: number;
  preset: RankingPreset;
  is_simulated: boolean;
}

export interface ForecastResponse {
  lot_id: number;
  lot_name: string;
  total_spots: number;
  current_free_spots: number;
  model_name: string;
  summary: string;
  points: ForecastPoint[];
}

export interface Reservation {
  id: number;
  user_id: number;
  lot_id: number;
  lot_name: string;
  lot_address: string;
  lot_lat: number;
  lot_lng: number;
  start_time: string;
  end_time: string;
  plate: string;
  status: "held" | "confirmed" | "cancelled" | "expired";
  price_total: number;
  hold_expires_at?: string | null;
  seconds_remaining?: number | null;
  created_at: string;
}

export interface HourlyStat {
  hour: string;
  occupancy_pct: number;
  revenue: number;
}

export interface OperatorLotStats {
  lot_id: number;
  lot_name: string;
  total_spots: number;
  free_spots: number;
  occupied_spots: number;
  occupancy_pct: number;
  price_per_hour: number;
  active_holds: number;
  confirmed_bookings_today: number;
  estimated_daily_revenue: number;
  peak_hour: string;
  hourly_stats: HourlyStat[];
}

export interface LiveUpdatePayload {
  lot_id: number;
  free_spots: number;
  total_spots: number;
  occupancy_pct: number;
  availability_tier: AvailabilityTier;
  price_per_hour: number;
  is_active: boolean;
  last_updated: string;
}
