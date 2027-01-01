use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WaterLog {
    pub id: String,
    pub amount_ml: i32,
    pub logged_at: String,
    pub local_date: String,
    pub note: Option<String>,
    pub client_request_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodRecord {
    pub id: String,
    pub name: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub is_active: bool,
    #[serde(default)]
    pub rating: Option<i32>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodSummary {
    pub id: String,
    pub name: String,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub is_active: bool,
    #[serde(default)]
    pub rating: Option<i32>,
    #[serde(default)]
    pub note: Option<String>,
    #[serde(default)]
    pub total_ml: i32,
    #[serde(default)]
    pub logs_count: i32,
    #[serde(default)]
    pub duration_hours: f64,
    #[serde(default)]
    pub estimated_days_left: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodLog {
    pub id: String,
    pub pod_id: String,
    #[serde(default)]
    pub pod_name: Option<String>,
    pub amount_ml: i32,
    pub logged_at: String,
    pub local_date: String,
    pub note: Option<String>,
    pub client_request_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodInventoryItem {
    pub id: String,
    pub flavor_name: String,
    pub quantity: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FlavorStats {
    pub flavor_name: String,
    pub pods_count: i32,
    pub avg_ml: i32,
    pub avg_days: f64,
    pub avg_rating: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UserPreferences {
    #[serde(default)]
    pub display_name: String,
    #[serde(default = "default_goal")]
    pub daily_goal_ml: i32,
    #[serde(default = "default_bottle")]
    pub bottle_ml: i32,
    #[serde(default = "default_quick_amounts")]
    pub quick_amounts: Vec<i32>,
    #[serde(default = "default_start_hour")]
    pub day_start_hour: i32,
    #[serde(default = "default_end_hour")]
    pub day_end_hour: i32,
    #[serde(default = "default_pod_target")]
    pub pod_target_ml: i32,
}

fn default_goal() -> i32 {
    2000
}
fn default_bottle() -> i32 {
    650
}
fn default_quick_amounts() -> Vec<i32> {
    vec![150, 250, 500, 750]
}
fn default_start_hour() -> i32 {
    8
}
fn default_end_hour() -> i32 {
    23
}
fn default_pod_target() -> i32 {
    5000
}

impl Default for UserPreferences {
    fn default() -> Self {
        Self {
            display_name: String::new(),
            daily_goal_ml: default_goal(),
            bottle_ml: default_bottle(),
            quick_amounts: default_quick_amounts(),
            day_start_hour: default_start_hour(),
            day_end_hour: default_end_hour(),
            pod_target_ml: default_pod_target(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DaySummary {
    pub local_date: String,
    pub water_ml: i32,
    pub water_count: i32,
    pub pod_ml: i32,
    pub pod_count: i32,
    #[serde(default)]
    pub daily_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodBrief {
    pub id: String,
    pub name: String,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TodayState {
    pub local_date: String,
    pub water_total_ml: i32,
    pub pod_today_ml: i32,
    pub daily_note: Option<String>,
    pub active_pod: Option<PodSummary>,
    pub water_logs: Vec<WaterLog>,
    pub pod_logs: Vec<PodLog>,
    #[serde(default)]
    pub streak_days: i32,
    #[serde(default)]
    pub recent_7_days_goal_hits: i32,
    #[serde(default)]
    pub last_3_days_pod_avg_ml: i32,
    #[serde(default)]
    pub preferences: UserPreferences,
    #[serde(default)]
    pub all_pods_brief: Vec<PodBrief>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PodsPayload {
    pub pods: Vec<PodSummary>,
    #[serde(default)]
    pub flavor_stats: Vec<FlavorStats>,
    #[serde(default)]
    pub inventory: Vec<PodInventoryItem>,
    #[serde(default = "default_pod_target")]
    pub pod_target_ml: i32,
    #[serde(default)]
    pub last_3_days_pod_avg_ml: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BestDay {
    pub local_date: String,
    pub water_ml: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NoteMatch {
    pub kind: String,
    pub local_date: String,
    #[serde(default)]
    pub amount_ml: Option<i32>,
    pub note: String,
    #[serde(default)]
    pub pod_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryPayload {
    pub days: Vec<DaySummary>,
    #[serde(default)]
    pub notes_matches: Vec<NoteMatch>,
    #[serde(default)]
    pub year_water_ml: i32,
    #[serde(default)]
    pub year_pod_ml: i32,
    #[serde(default)]
    pub best_day: Option<BestDay>,
    #[serde(default)]
    pub current_month_water_ml: i32,
    #[serde(default)]
    pub current_month_avg_ml: i32,
    #[serde(default)]
    pub prev_month_water_ml: i32,
    #[serde(default)]
    pub prev_month_avg_ml: i32,
    #[serde(default)]
    pub streak_days: i32,
    #[serde(default)]
    pub recent_7_days: Vec<DaySummary>,
    #[serde(default)]
    pub last_3_days_pod_avg_ml: i32,
    #[serde(default = "default_goal")]
    pub daily_goal_ml: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuthSession {
    pub mode: String, // "local" | "supabase"
    pub user_id: String,
    pub email: String,
    pub access_token: Option<String>,
    pub refresh_token: Option<String>,
    pub expires_at_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncQueueItem {
    pub id: i64,
    pub method: String,
    pub path: String,
    pub body_json: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub supabase_url: String,
    pub supabase_anon_key: String,
    pub api_url: String,
}

impl AppConfig {
    pub fn from_env() -> Self {
        let supabase_url = option_env!("QB_SUPABASE_URL")
            .unwrap_or("")
            .trim()
            .trim_end_matches('/')
            .to_string();
        let supabase_anon_key = option_env!("QB_SUPABASE_ANON_KEY")
            .unwrap_or("")
            .trim()
            .to_string();
        let api_url = option_env!("QB_API_URL")
            .unwrap_or("https://quantobevo.onrender.com")
            .trim()
            .trim_end_matches('/')
            .to_string();
        Self {
            supabase_url,
            supabase_anon_key,
            api_url,
        }
    }

    pub fn is_cloud_configured(&self) -> bool {
        !self.supabase_url.is_empty() && !self.supabase_anon_key.is_empty() && !self.api_url.is_empty()
    }
}
