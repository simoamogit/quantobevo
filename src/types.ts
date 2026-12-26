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
}

export interface PodSummary extends PodRecord {
  total_ml: number;
  logs_count: number;
  duration_hours: number;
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

export interface DaySummary {
  local_date: string; // YYYY-MM-DD
  water_ml: number;
  water_count: number;
  pod_ml: number;
  pod_count: number;
}

export interface DayDetail {
  local_date: string;
  water_ml: number;
  pod_ml: number;
  water_logs: WaterLog[];
  pod_logs: PodLog[];
}

export interface TodayState {
  local_date: string;
  water_total_ml: number;
  pod_today_ml: number;
  active_pod: PodSummary | null;
  water_logs: WaterLog[];
  pod_logs: PodLog[];
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatar_url?: string | null;
  mode: 'supabase' | 'local';
}

export type AppTab = 'oggi' | 'storico' | 'pod';
