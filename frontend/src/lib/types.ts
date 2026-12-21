export type BayType = "standard" | "accessible" | "ev" | "visitor" | "closed";
export type DriverType = "employee" | "visitor" | "ev" | "permit_holder";
export type FixType = "overflow_bays" | "reassign_bays";
export type TargetBayType = "standard" | "accessible" | "ev" | "visitor";
export type UserRole = "editor" | "viewer";

export interface GridPoint {
  x: number;
  y: number;
}

export interface Bay {
  id: string;
  row: string;
  col: number;
  bay_type: BayType;
  is_overflow?: boolean;
}

export interface AisleBlock {
  row: string;
  col: number;
}

export interface SiteLayout {
  name: string;
  rows: string[];
  bays_per_row: number;
  bays: Bay[];
  entrance: GridPoint | null;
  building_door: GridPoint | null;
  blocked_aisles: AisleBlock[];
}

export interface DemandSettings {
  preset_name: string;
  total_drivers: number;
  arrival_peak_hour: number;
  arrival_spread_minutes: number;
  mean_stay_minutes: number;
  visitor_share: number;
  ev_share: number;
  permit_share: number;
  employee_share?: number;
  seed: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  unreachable_bays: string[];
}

export interface BayTypeUtilization {
  bay_type: string;
  occupied: number;
  open: number;
  closed: number;
  free: number;
  utilization_pct: number;
}

export interface TimeSnapshot {
  minute: number;
  time_label: string;
  occupied_bay_ids: string[];
  occupied_count: number;
  open_bay_count: number;
  occupancy_pct: number;
  by_type?: Record<string, BayTypeUtilization>;
}

export interface HourlyOccupancyPoint {
  hour: number;
  label: string;
  peak_occupied: number;
  occupancy_pct: number;
  unserved: number;
}

export interface SimulationResult {
  is_simulation: boolean;
  simulation_label: string;
  seed: number;
  total_drivers: number;
  parked_count: number;
  unserved_count: number;
  open_bay_count: number;
  closed_bay_count: number;
  peak_occupancy_count: number;
  peak_occupancy_pct: number;
  peak_occupancy_time: string;
  first_shortfall_time?: string | null;
  shortfall_by_type: Record<string, number>;
  shortfall_by_type_and_hour: Record<string, Record<string, number>>;
  hourly_occupancy: HourlyOccupancyPoint[];
  accessible_shortfall_alert: boolean;
  snapshots: TimeSnapshot[];
  effective_bays: Bay[];
}

export interface SiteRecord {
  version: number;
  name: string;
  layout: SiteLayout;
  default_demand: DemandSettings;
  validation: ValidationResult;
  created_at: string;
}

export interface SiteResponse {
  site: SiteRecord | null;
  baseline: SimulationResult | null;
}

export interface BayFinderResult {
  is_simulation: boolean;
  simulation_label: string;
  found: boolean;
  driver_type: DriverType;
  time_minute: number;
  time_label: string;
  bay_id: string | null;
  row: string | null;
  bay_type: BayType | null;
  drive_distance_m: number | null;
  walk_distance_m: number | null;
  total_distance_m: number | null;
  drive_path: GridPoint[];
  walk_path: GridPoint[];
  route_steps?: string[];
  alternative_free_bays?: string[];
  explanation: string;
  reason: string;
  compatible_free_count: number;
  compatible_open_count: number;
  occupied_bay_ids: string[];
  closed_rows: string[];
  by_type?: Record<string, BayTypeUtilization>;
}

export interface FixSpec {
  fix_type: FixType;
  target_bay_type: TargetBayType;
  count: number;
}

export interface WhatIfResult {
  is_simulation: boolean;
  simulation_label: string;
  site_version: number;
  target_date: string;
  closed_rows: string[];
  demand: DemandSettings;
  baseline: SimulationResult;
  changed: SimulationResult;
  added_unserved: number;
  added_unserved_by_type: Record<string, number>;
  accessibility_alert: boolean;
  accessibility_warning: string | null;
}

export interface FixTestResult {
  is_simulation: boolean;
  simulation_label: string;
  fix: FixSpec;
  effective_count?: number;
  applied: boolean;
  helped: boolean;
  resolved_all_shortfall: boolean;
  unserved_before: number;
  unserved_after: number;
  unserved_reduced: number;
  target_shortfall_before: number;
  target_shortfall_after: number;
  side_effect_standard_shortfall_delta: number;
  feasibility_note: string;
  verdict: string;
  reassigned_bay_ids: string[];
  overflow_bays: Bay[];
  with_fix: SimulationResult | null;
}

export interface ReportPreview {
  idempotency_key: string;
  work_item_id: number;
  work_item_key: string;
  site_version: number;
  target_date: string;
  closed_rows: string[];
  seed: number;
  markdown: string;
}

export interface WorkItemComment {
  id: number;
  work_item_id: number;
  idempotency_key: string;
  author_role: string;
  body_markdown: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface WorkItem {
  id: number;
  key: string;
  title: string;
  description: string;
  status: string;
  default_rows: string[];
  target_date: string;
  created_at: string;
  comments: WorkItemComment[];
}

export interface PostCommentResponse {
  created: boolean;
  duplicate_prevented: boolean;
  comment: WorkItemComment;
}

export interface SavedScenario {
  id: number;
  name: string;
  work_item_id: number | null;
  site_version: number;
  closed_rows: string[];
  target_date: string;
  demand: DemandSettings;
  fix: FixSpec | null;
  created_at: string;
}

export interface ScenarioReplayResponse {
  scenario: SavedScenario;
  layout: SiteLayout;
  latest_site_version: number | null;
  is_historical_site: boolean;
  what_if: WhatIfResult;
  fix_result: FixTestResult | null;
}

export interface RovoTurnResult {
  reply: string;
  what_if: WhatIfResult | null;
  fix_result: FixTestResult | null;
  finder_result: BayFinderResult | null;
  error: boolean;
}
