export interface WaterLog {
  id: string;
  amount_ml: number;
  logged_at: string; // ISO timestamptz
  local_date: string; // YYYY-MM-DD in Europe/Rome
  note: string | null;
  client_request_id: string | null;
}

export interface PodRecord {
  id: string;
  name: string;
  started_at: string; // ISO timestamptz
  ended_at: string | null; // ISO timestamptz or null if active
  is_active: boolean;
  rating?: number | null; // 1..5
  note?: string | null;
}

export interface PodSummary extends PodRecord {
  total_ml: number;
  logs_count: number;
  duration_hours: number;
  estimated_days_left?: number | null;
}

export interface PodLog {
  id: string;
  pod_id: string;
  pod_name?: string;
  amount_ml: number;
  logged_at: string; // ISO timestamptz
  local_date: string; // YYYY-MM-DD in Europe/Rome
  note: string | null;
  client_request_id: string | null;
}

export interface PodInventoryItem {
  id: string;
  flavor_name: string;
  quantity: number;
}

export interface FlavorStats {
  flavor_name: string;
  pods_count: number;
  avg_ml: number;
  avg_days: number;
  avg_rating: number | null;
}

export interface UserPreferences {
  display_name: string;
  daily_goal_ml: number;
  bottle_ml: number;
  quick_amounts: number[];
  day_start_hour: number;
  day_end_hour: number;
  pod_target_ml: number;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  display_name: '',
  daily_goal_ml: 2000,
  bottle_ml: 650,
  quick_amounts: [150, 250, 500, 750],
  day_start_hour: 8,
  day_end_hour: 23,
  pod_target_ml: 5000,
};

export interface DaySummary {
  local_date: string; // YYYY-MM-DD
  water_ml: number;
  water_count: number;
  pod_ml: number;
  pod_count: number;
  daily_note?: string | null;
}

export interface DayDetail {
  local_date: string;
  water_ml: number;
  pod_ml: number;
  daily_note: string | null;
  water_logs: WaterLog[];
  pod_logs: PodLog[];
}

export interface HistoryPayload {
  days: DaySummary[];
  notes_matches: Array<{
    kind: 'water' | 'pod' | 'day';
    local_date: string;
    amount_ml?: number;
    note: string;
    pod_name?: string;
    logged_at?: string;
  }>;
  year_water_ml: number;
  year_pod_ml: number;
  best_day: { local_date: string; water_ml: number } | null;
  current_month_water_ml: number;
  current_month_avg_ml: number;
  prev_month_water_ml: number;
  prev_month_avg_ml: number;
  streak_days: number;
  recent_7_days: DaySummary[];
  last_3_days_pod_avg_ml: number;
  daily_goal_ml: number;
}

export interface TodayState {
  local_date: string;
  water_total_ml: number;
  pod_today_ml: number;
  daily_note: string | null;
  active_pod: PodSummary | null;
  water_logs: WaterLog[];
  pod_logs: PodLog[];
  streak_days: number;
  recent_7_days_goal_hits: number;
  last_3_days_pod_avg_ml: number;
  preferences: UserPreferences;
  all_pods_brief: Array<{ id: string; name: string; is_active: boolean }>;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar_url?: string | null;
  mode: 'supabase' | 'local';
}

export type AppTab = 'oggi' | 'storico' | 'pod' | 'impostazioni';
