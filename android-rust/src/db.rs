use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

use crate::models::{
    AuthSession, BestDay, DaySummary, FlavorStats, HistoryPayload, NoteMatch, PodBrief,
    PodInventoryItem, PodLog, PodRecord, PodSummary, PodsPayload, SyncQueueItem, TodayState,
    UserPreferences, WaterLog,
};
use crate::rome_time::{
    hours_between_iso, iso_for_date_at_current_rome_time, iso_to_rome_date_key, now_utc_iso,
    shift_date_key, today_rome_key,
};

pub struct LocalDb {
    conn: Mutex<Connection>,
}

impl LocalDb {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS kv (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS water_logs (
                id TEXT PRIMARY KEY,
                amount_ml INTEGER NOT NULL,
                logged_at TEXT NOT NULL,
                local_date TEXT NOT NULL,
                note TEXT,
                client_request_id TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_water_date ON water_logs (local_date DESC, logged_at DESC);

            CREATE TABLE IF NOT EXISTS pods (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                is_active INTEGER NOT NULL DEFAULT 0,
                rating INTEGER,
                note TEXT
            );

            CREATE TABLE IF NOT EXISTS pod_logs (
                id TEXT PRIMARY KEY,
                pod_id TEXT NOT NULL,
                pod_name TEXT,
                amount_ml INTEGER NOT NULL,
                logged_at TEXT NOT NULL,
                local_date TEXT NOT NULL,
                note TEXT,
                client_request_id TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_pod_logs_date ON pod_logs (local_date DESC, logged_at DESC);
            CREATE INDEX IF NOT EXISTS idx_pod_logs_pod ON pod_logs (pod_id);

            CREATE TABLE IF NOT EXISTS daily_notes (
                local_date TEXT PRIMARY KEY,
                note TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pod_inventory (
                id TEXT PRIMARY KEY,
                flavor_name TEXT NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS sync_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                method TEXT NOT NULL,
                path TEXT NOT NULL,
                body_json TEXT,
                created_at TEXT NOT NULL
            );
            ",
        )?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.ensure_active_pod()?;
        Ok(db)
    }

    // ---- Key-Value helpers (session, preferences, theme) ----

    pub fn get_theme_dark(&self) -> bool {
        self.get_kv("theme")
            .ok()
            .flatten()
            .map(|v| v == "dark")
            .unwrap_or(false)
    }

    pub fn set_theme_dark(&self, dark: bool) -> rusqlite::Result<()> {
        self.set_kv("theme", if dark { "dark" } else { "light" })
    }

    pub fn get_session(&self) -> Option<AuthSession> {
        let raw = self.get_kv("auth_session").ok().flatten()?;
        serde_json::from_str(&raw).ok()
    }

    pub fn set_session(&self, session: Option<&AuthSession>) -> rusqlite::Result<()> {
        match session {
            Some(s) => {
                let raw = serde_json::to_string(s).unwrap_or_default();
                self.set_kv("auth_session", &raw)
            }
            None => self.delete_kv("auth_session"),
        }
    }

    pub fn get_preferences(&self) -> UserPreferences {
        let raw = self.get_kv("preferences").ok().flatten();
        raw.and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn set_preferences(&self, prefs: &UserPreferences) -> rusqlite::Result<()> {
        let raw = serde_json::to_string(prefs).unwrap_or_default();
        self.set_kv("preferences", &raw)
    }

    fn get_kv(&self, key: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row("SELECT value FROM kv WHERE key = ?1", params![key], |r| {
            r.get(0)
        })
        .optional()
    }

    fn set_kv(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    fn delete_kv(&self, key: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM kv WHERE key = ?1", params![key])?;
        Ok(())
    }

    // ---- Sync Queue ----

    pub fn enqueue_sync(&self, method: &str, path: &str, body_json: Option<String>) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO sync_queue (method, path, body_json, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![method, path, body_json, now_utc_iso()],
        )?;
        Ok(())
    }

    pub fn list_sync_queue(&self) -> rusqlite::Result<Vec<SyncQueueItem>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, method, path, body_json, created_at FROM sync_queue ORDER BY id ASC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(SyncQueueItem {
                id: r.get(0)?,
                method: r.get(1)?,
                path: r.get(2)?,
                body_json: r.get(3)?,
                created_at: r.get(4)?,
            })
        })?;
        rows.collect()
    }

    pub fn pending_sync_count(&self) -> usize {
        let conn = self.conn.lock().unwrap();
        conn.query_row("SELECT COUNT(*) FROM sync_queue", [], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as usize
    }

    pub fn remove_sync_item(&self, id: i64) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM sync_queue WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn clear_all_user_data(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            "
            DELETE FROM water_logs;
            DELETE FROM pod_logs;
            DELETE FROM pods;
            DELETE FROM daily_notes;
            DELETE FROM pod_inventory;
            DELETE FROM sync_queue;
            DELETE FROM kv WHERE key IN ('auth_session', 'preferences');
            ",
        )?;
        drop(conn);
        self.ensure_active_pod()?;
        Ok(())
    }

    // ---- Instant Local-First Writes ----

    pub fn ensure_active_pod(&self) -> rusqlite::Result<PodRecord> {
        let conn = self.conn.lock().unwrap();
        let existing: Option<PodRecord> = conn
            .query_row(
                "SELECT id, name, started_at, ended_at, is_active, rating, note FROM pods WHERE is_active = 1 LIMIT 1",
                [],
                |r| {
                    Ok(PodRecord {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        started_at: r.get(2)?,
                        ended_at: r.get(3)?,
                        is_active: r.get::<_, i32>(4)? != 0,
                        rating: r.get(5)?,
                        note: r.get(6)?,
                    })
                },
            )
            .optional()?;

        if let Some(pod) = existing {
            return Ok(pod);
        }

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pods", [], |r| r.get(0))
            .unwrap_or(0);
        let pod = PodRecord {
            id: Uuid::new_v4().to_string(),
            name: format!("Pod Air Up #{}", count + 1),
            started_at: now_utc_iso(),
            ended_at: None,
            is_active: true,
            rating: None,
            note: None,
        };
        conn.execute(
            "INSERT INTO pods (id, name, started_at, ended_at, is_active, rating, note) VALUES (?1, ?2, ?3, NULL, 1, NULL, NULL)",
            params![pod.id, pod.name, pod.started_at],
        )?;
        Ok(pod)
    }

    pub fn add_water_local(
        &self,
        amount_ml: i32,
        note: Option<String>,
        date_key: &str,
        link_to_pod: bool,
    ) -> rusqlite::Result<WaterLog> {
        let active_pod = self.ensure_active_pod()?;
        let id = Uuid::new_v4().to_string();
        let logged_at = iso_for_date_at_current_rome_time(date_key);
        let local_date = iso_to_rome_date_key(&logged_at);
        let clean_note = note
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO water_logs (id, amount_ml, logged_at, local_date, note, client_request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, amount_ml, logged_at, local_date, clean_note, id],
        )?;

        if link_to_pod {
            let pod_log_id = Uuid::new_v4().to_string();
            conn.execute(
                "INSERT INTO pod_logs (id, pod_id, pod_name, amount_ml, logged_at, local_date, note, client_request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    pod_log_id,
                    active_pod.id,
                    active_pod.name,
                    amount_ml,
                    logged_at,
                    local_date,
                    clean_note,
                    pod_log_id
                ],
            )?;
        }

        Ok(WaterLog {
            id: id.clone(),
            amount_ml,
            logged_at,
            local_date,
            note: clean_note,
            client_request_id: Some(id),
        })
    }

    pub fn delete_water_local(&self, id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM water_logs WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn add_pod_log_local(
        &self,
        amount_ml: i32,
        note: Option<String>,
        date_key: &str,
    ) -> rusqlite::Result<PodLog> {
        let active_pod = self.ensure_active_pod()?;
        let id = Uuid::new_v4().to_string();
        let logged_at = iso_for_date_at_current_rome_time(date_key);
        let local_date = iso_to_rome_date_key(&logged_at);
        let clean_note = note
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO pod_logs (id, pod_id, pod_name, amount_ml, logged_at, local_date, note, client_request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                active_pod.id,
                active_pod.name,
                amount_ml,
                logged_at,
                local_date,
                clean_note,
                id
            ],
        )?;

        Ok(PodLog {
            id: id.clone(),
            pod_id: active_pod.id,
            pod_name: Some(active_pod.name),
            amount_ml,
            logged_at,
            local_date,
            note: clean_note,
            client_request_id: Some(id),
        })
    }

    pub fn delete_pod_log_local(&self, id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM pod_logs WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn save_daily_note_local(&self, date_key: &str, note: &str) -> rusqlite::Result<()> {
        let trimmed = note.trim();
        let conn = self.conn.lock().unwrap();
        if trimmed.is_empty() {
            conn.execute(
                "DELETE FROM daily_notes WHERE local_date = ?1",
                params![date_key],
            )?;
        } else {
            conn.execute(
                "INSERT INTO daily_notes (local_date, note) VALUES (?1, ?2) ON CONFLICT(local_date) DO UPDATE SET note = excluded.note",
                params![date_key, trimmed],
            )?;
        }
        Ok(())
    }

    pub fn change_pod_local(
        &self,
        new_name: Option<String>,
        prev_rating: Option<i32>,
        prev_note: Option<String>,
    ) -> rusqlite::Result<PodRecord> {
        let now = now_utc_iso();
        let clean_note = prev_note
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE pods SET is_active = 0, ended_at = ?1, rating = COALESCE(?2, rating), note = COALESCE(?3, note) WHERE is_active = 1",
            params![now, prev_rating, clean_note],
        )?;

        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM pods", [], |r| r.get(0))
            .unwrap_or(0);
        let resolved_name = new_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| format!("Pod Air Up #{}", count + 1));

        let pod = PodRecord {
            id: Uuid::new_v4().to_string(),
            name: resolved_name,
            started_at: now,
            ended_at: None,
            is_active: true,
            rating: None,
            note: None,
        };
        conn.execute(
            "INSERT INTO pods (id, name, started_at, ended_at, is_active, rating, note) VALUES (?1, ?2, ?3, NULL, 1, NULL, NULL)",
            params![pod.id, pod.name, pod.started_at],
        )?;
        Ok(pod)
    }

    pub fn reopen_pod_local(&self, pod_id: &str) -> rusqlite::Result<()> {
        let now = now_utc_iso();
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE pods SET is_active = 0, ended_at = ?1 WHERE is_active = 1 AND id != ?2",
            params![now, pod_id],
        )?;
        conn.execute(
            "UPDATE pods SET is_active = 1, ended_at = NULL WHERE id = ?1",
            params![pod_id],
        )?;
        Ok(())
    }

    pub fn delete_pod_local(&self, pod_id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM pod_logs WHERE pod_id = ?1", params![pod_id])?;
        conn.execute(
            "DELETE FROM pods WHERE id = ?1 AND is_active = 0",
            params![pod_id],
        )?;
        Ok(())
    }

    pub fn upsert_inventory_local(&self, flavor_name: &str, quantity: i32) -> rusqlite::Result<PodInventoryItem> {
        let clean = flavor_name.trim().to_string();
        let conn = self.conn.lock().unwrap();
        let existing_id: Option<String> = conn
            .query_row(
                "SELECT id FROM pod_inventory WHERE lower(flavor_name) = lower(?1) LIMIT 1",
                params![clean],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(id) = existing_id {
            conn.execute(
                "UPDATE pod_inventory SET flavor_name = ?1, quantity = ?2 WHERE id = ?3",
                params![clean, quantity, id],
            )?;
            return Ok(PodInventoryItem {
                id,
                flavor_name: clean,
                quantity,
            });
        }
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO pod_inventory (id, flavor_name, quantity) VALUES (?1, ?2, ?3)",
            params![id, clean, quantity],
        )?;
        Ok(PodInventoryItem {
            id,
            flavor_name: clean,
            quantity,
        })
    }

    pub fn delete_inventory_local(&self, id: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM pod_inventory WHERE id = ?1", params![id])?;
        Ok(())
    }

    // ---- Replace local cache from remote cloud payloads ----

    pub fn apply_remote_today_state(&self, state: &TodayState) -> rusqlite::Result<()> {
        let _ = self.set_preferences(&state.preferences);
        let conn = self.conn.lock().unwrap();

        conn.execute(
            "DELETE FROM water_logs WHERE local_date = ?1",
            params![state.local_date],
        )?;
        for w in &state.water_logs {
            conn.execute(
                "INSERT OR REPLACE INTO water_logs (id, amount_ml, logged_at, local_date, note, client_request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![w.id, w.amount_ml, w.logged_at, w.local_date, w.note, w.client_request_id],
            )?;
        }

        conn.execute(
            "DELETE FROM pod_logs WHERE local_date = ?1",
            params![state.local_date],
        )?;
        for p in &state.pod_logs {
            conn.execute(
                "INSERT OR REPLACE INTO pod_logs (id, pod_id, pod_name, amount_ml, logged_at, local_date, note, client_request_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![p.id, p.pod_id, p.pod_name, p.amount_ml, p.logged_at, p.local_date, p.note, p.client_request_id],
            )?;
        }

        if let Some(note) = &state.daily_note {
            if !note.trim().is_empty() {
                conn.execute(
                    "INSERT INTO daily_notes (local_date, note) VALUES (?1, ?2) ON CONFLICT(local_date) DO UPDATE SET note = excluded.note",
                    params![state.local_date, note],
                )?;
            }
        } else {
            conn.execute(
                "DELETE FROM daily_notes WHERE local_date = ?1",
                params![state.local_date],
            )?;
        }

        if let Some(ap) = &state.active_pod {
            conn.execute("UPDATE pods SET is_active = 0 WHERE id != ?1", params![ap.id])?;
            conn.execute(
                "INSERT OR REPLACE INTO pods (id, name, started_at, ended_at, is_active, rating, note) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)",
                params![ap.id, ap.name, ap.started_at, ap.ended_at, ap.rating, ap.note],
            )?;
        }
        Ok(())
    }

    pub fn apply_remote_pods(&self, payload: &PodsPayload) -> rusqlite::Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM pods", [])?;
        for p in &payload.pods {
            conn.execute(
                "INSERT INTO pods (id, name, started_at, ended_at, is_active, rating, note) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    p.id,
                    p.name,
                    p.started_at,
                    p.ended_at,
                    if p.is_active { 1 } else { 0 },
                    p.rating,
                    p.note
                ],
            )?;
        }
        conn.execute("DELETE FROM pod_inventory", [])?;
        for item in &payload.inventory {
            conn.execute(
                "INSERT INTO pod_inventory (id, flavor_name, quantity) VALUES (?1, ?2, ?3)",
                params![item.id, item.flavor_name, item.quantity],
            )?;
        }
        Ok(())
    }

    // ---- Fast Local Read Builders (0 ms UI refresh) ----

    pub fn build_today_state(&self, date_key: &str) -> rusqlite::Result<TodayState> {
        let prefs = self.get_preferences();
        let active = self.ensure_active_pod()?;
        let today = today_rome_key();

        let conn = self.conn.lock().unwrap();
        let mut w_stmt = conn.prepare(
            "SELECT id, amount_ml, logged_at, local_date, note, client_request_id FROM water_logs WHERE local_date = ?1 ORDER BY logged_at DESC",
        )?;
        let water_logs: Vec<WaterLog> = w_stmt
            .query_map(params![date_key], |r| {
                Ok(WaterLog {
                    id: r.get(0)?,
                    amount_ml: r.get(1)?,
                    logged_at: r.get(2)?,
                    local_date: r.get(3)?,
                    note: r.get(4)?,
                    client_request_id: r.get(5)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;

        let mut p_stmt = conn.prepare(
            "SELECT id, pod_id, pod_name, amount_ml, logged_at, local_date, note, client_request_id FROM pod_logs WHERE local_date = ?1 ORDER BY logged_at DESC",
        )?;
        let pod_logs: Vec<PodLog> = p_stmt
            .query_map(params![date_key], |r| {
                Ok(PodLog {
                    id: r.get(0)?,
                    pod_id: r.get(1)?,
                    pod_name: r.get(2)?,
                    amount_ml: r.get(3)?,
                    logged_at: r.get(4)?,
                    local_date: r.get(5)?,
                    note: r.get(6)?,
                    client_request_id: r.get(7)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;

        let daily_note: Option<String> = conn
            .query_row(
                "SELECT note FROM daily_notes WHERE local_date = ?1",
                params![date_key],
                |r| r.get(0),
            )
            .optional()?;

        let (active_total, active_count): (i32, i32) = conn
            .query_row(
                "SELECT COALESCE(SUM(amount_ml), 0), COUNT(*) FROM pod_logs WHERE pod_id = ?1",
                params![active.id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or((0, 0));

        // Last 3 days pod average
        let d0 = today.clone();
        let d1 = shift_date_key(&today, -1);
        let d2 = shift_date_key(&today, -2);
        let mut avg_stmt = conn.prepare(
            "SELECT local_date, COALESCE(SUM(amount_ml), 0) FROM pod_logs WHERE local_date IN (?1, ?2, ?3) GROUP BY local_date",
        )?;
        let avg_rows: Vec<i32> = avg_stmt
            .query_map(params![d0, d1, d2], |r| r.get(1))?
            .collect::<rusqlite::Result<_>>()?;
        let last_3_avg = if avg_rows.is_empty() {
            0
        } else {
            avg_rows.iter().sum::<i32>() / (avg_rows.len() as i32)
        };

        let est_days_left = if last_3_avg > 0 {
            let remaining = (prefs.pod_target_ml - active_total).max(0);
            if remaining == 0 {
                Some(0.0)
            } else {
                Some(((remaining as f64 / last_3_avg as f64) * 10.0).round() / 10.0)
            }
        } else {
            None
        };

        // Streak & 7-day goal hits
        let mut totals_stmt = conn.prepare(
            "SELECT local_date, COALESCE(SUM(amount_ml), 0) FROM water_logs GROUP BY local_date",
        )?;
        let mut water_by_date: HashMap<String, i32> = HashMap::new();
        for row in totals_stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i32>(1)?)))? {
            let (k, v) = row?;
            water_by_date.insert(k, v);
        }

        let mut streak = 0;
        let mut cursor = today.clone();
        if *water_by_date.get(&cursor).unwrap_or(&0) < prefs.daily_goal_ml {
            cursor = shift_date_key(&cursor, -1);
        }
        while *water_by_date.get(&cursor).unwrap_or(&0) >= prefs.daily_goal_ml {
            streak += 1;
            cursor = shift_date_key(&cursor, -1);
        }

        let mut hits_7 = 0;
        for i in 0..7 {
            let k = shift_date_key(&today, -i);
            if *water_by_date.get(&k).unwrap_or(&0) >= prefs.daily_goal_ml {
                hits_7 += 1;
            }
        }

        let mut brief_stmt = conn.prepare("SELECT id, name, is_active FROM pods ORDER BY is_active DESC, started_at DESC")?;
        let all_pods_brief: Vec<PodBrief> = brief_stmt
            .query_map([], |r| {
                Ok(PodBrief {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    is_active: r.get::<_, i32>(2)? != 0,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;

        let water_total_ml = water_logs.iter().map(|w| w.amount_ml).sum();
        let pod_today_ml = pod_logs.iter().map(|p| p.amount_ml).sum();
        let duration_hours = hours_between_iso(&active.started_at, active.ended_at.as_deref());

        Ok(TodayState {
            local_date: date_key.to_string(),
            water_total_ml,
            pod_today_ml,
            daily_note,
            active_pod: Some(PodSummary {
                id: active.id,
                name: active.name,
                started_at: active.started_at,
                ended_at: active.ended_at,
                is_active: true,
                rating: active.rating,
                note: active.note,
                total_ml: active_total,
                logs_count: active_count,
                duration_hours,
                estimated_days_left: est_days_left,
            }),
            water_logs,
            pod_logs,
            streak_days: streak,
            recent_7_days_goal_hits: hits_7,
            last_3_days_pod_avg_ml: last_3_avg,
            preferences: prefs,
            all_pods_brief,
        })
    }

    pub fn build_pods_payload(&self) -> rusqlite::Result<PodsPayload> {
        let prefs = self.get_preferences();
        let _ = self.ensure_active_pod()?;
        let today = today_rome_key();

        let conn = self.conn.lock().unwrap();
        let mut pod_stmt = conn.prepare(
            "SELECT id, name, started_at, ended_at, is_active, rating, note FROM pods ORDER BY is_active DESC, started_at DESC",
        )?;
        let pods_raw: Vec<PodRecord> = pod_stmt
            .query_map([], |r| {
                Ok(PodRecord {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    started_at: r.get(2)?,
                    ended_at: r.get(3)?,
                    is_active: r.get::<_, i32>(4)? != 0,
                    rating: r.get(5)?,
                    note: r.get(6)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;

        let mut sums_stmt = conn.prepare(
            "SELECT pod_id, COALESCE(SUM(amount_ml), 0), COUNT(*) FROM pod_logs GROUP BY pod_id",
        )?;
        let mut sums: HashMap<String, (i32, i32)> = HashMap::new();
        for row in sums_stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, (r.get::<_, i32>(1)?, r.get::<_, i32>(2)?)))
        })? {
            let (pid, val) = row?;
            sums.insert(pid, val);
        }

        let d0 = today.clone();
        let d1 = shift_date_key(&today, -1);
        let d2 = shift_date_key(&today, -2);
        let mut avg_stmt = conn.prepare(
            "SELECT COALESCE(SUM(amount_ml), 0) FROM pod_logs WHERE local_date IN (?1, ?2, ?3) GROUP BY local_date",
        )?;
        let avg_rows: Vec<i32> = avg_stmt
            .query_map(params![d0, d1, d2], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let last_3_avg = if avg_rows.is_empty() {
            0
        } else {
            avg_rows.iter().sum::<i32>() / (avg_rows.len() as i32)
        };

        let mut summaries = Vec::with_capacity(pods_raw.len());
        for p in pods_raw {
            let (total_ml, logs_count) = *sums.get(&p.id).unwrap_or(&(0, 0));
            let duration_hours = hours_between_iso(&p.started_at, p.ended_at.as_deref());
            let estimated_days_left = if p.is_active && last_3_avg > 0 {
                let rem = (prefs.pod_target_ml - total_ml).max(0);
                if rem == 0 {
                    Some(0.0)
                } else {
                    Some(((rem as f64 / last_3_avg as f64) * 10.0).round() / 10.0)
                }
            } else {
                None
            };
            summaries.push(PodSummary {
                id: p.id,
                name: p.name,
                started_at: p.started_at,
                ended_at: p.ended_at,
                is_active: p.is_active,
                rating: p.rating,
                note: p.note,
                total_ml,
                logs_count,
                duration_hours,
                estimated_days_left,
            });
        }

        // Flavor stats
        let mut stats_map: HashMap<String, (String, i32, i32, f64, i32, i32)> = HashMap::new();
        for p in &summaries {
            if p.total_ml <= 0 && p.is_active {
                continue;
            }
            let key = p.name.trim().to_lowercase();
            let entry = stats_map
                .entry(key)
                .or_insert_with(|| (p.name.trim().to_string(), 0, 0, 0.0, 0, 0));
            entry.1 += 1;
            entry.2 += p.total_ml;
            entry.3 += p.duration_hours;
            if let Some(r) = p.rating {
                if (1..=5).contains(&r) {
                    entry.4 += r;
                    entry.5 += 1;
                }
            }
        }
        let mut flavor_stats: Vec<FlavorStats> = stats_map
            .into_values()
            .map(|(name, count, total_ml, total_h, r_sum, r_cnt)| FlavorStats {
                flavor_name: name,
                pods_count: count,
                avg_ml: total_ml / count.max(1),
                avg_days: ((total_h / count.max(1) as f64 / 24.0) * 10.0).round() / 10.0,
                avg_rating: if r_cnt > 0 {
                    Some(((r_sum as f64 / r_cnt as f64) * 10.0).round() / 10.0)
                } else {
                    None
                },
            })
            .collect();
        flavor_stats.sort_by(|a, b| b.avg_ml.cmp(&a.avg_ml));

        let mut inv_stmt = conn.prepare(
            "SELECT id, flavor_name, quantity FROM pod_inventory ORDER BY lower(flavor_name) ASC",
        )?;
        let inventory: Vec<PodInventoryItem> = inv_stmt
            .query_map([], |r| {
                Ok(PodInventoryItem {
                    id: r.get(0)?,
                    flavor_name: r.get(1)?,
                    quantity: r.get(2)?,
                })
            })?
            .collect::<rusqlite::Result<_>>()?;

        Ok(PodsPayload {
            pods: summaries,
            flavor_stats,
            inventory,
            pod_target_ml: prefs.pod_target_ml,
            last_3_days_pod_avg_ml: last_3_avg,
        })
    }

    pub fn build_history_payload(&self, search_query: &str) -> rusqlite::Result<HistoryPayload> {
        let prefs = self.get_preferences();
        let today = today_rome_key();
        let conn = self.conn.lock().unwrap();

        let mut map: HashMap<String, DaySummary> = HashMap::new();
        let mut w_stmt = conn.prepare(
            "SELECT local_date, COALESCE(SUM(amount_ml), 0), COUNT(*) FROM water_logs GROUP BY local_date",
        )?;
        for row in w_stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i32>(1)?,
                r.get::<_, i32>(2)?,
            ))
        })? {
            let (d, ml, cnt) = row?;
            let e = map.entry(d.clone()).or_insert_with(|| DaySummary {
                local_date: d,
                water_ml: 0,
                water_count: 0,
                pod_ml: 0,
                pod_count: 0,
                daily_note: None,
            });
            e.water_ml = ml;
            e.water_count = cnt;
        }

        let mut p_stmt = conn.prepare(
            "SELECT local_date, COALESCE(SUM(amount_ml), 0), COUNT(*) FROM pod_logs GROUP BY local_date",
        )?;
        for row in p_stmt.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i32>(1)?,
                r.get::<_, i32>(2)?,
            ))
        })? {
            let (d, ml, cnt) = row?;
            let e = map.entry(d.clone()).or_insert_with(|| DaySummary {
                local_date: d,
                water_ml: 0,
                water_count: 0,
                pod_ml: 0,
                pod_count: 0,
                daily_note: None,
            });
            e.pod_ml = ml;
            e.pod_count = cnt;
        }

        let mut n_stmt = conn.prepare("SELECT local_date, note FROM daily_notes")?;
        for row in n_stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))? {
            let (d, note) = row?;
            let e = map.entry(d.clone()).or_insert_with(|| DaySummary {
                local_date: d,
                water_ml: 0,
                water_count: 0,
                pod_ml: 0,
                pod_count: 0,
                daily_note: None,
            });
            e.daily_note = Some(note);
        }

        let mut days: Vec<DaySummary> = map.values().cloned().collect();
        days.sort_by(|a, b| b.local_date.cmp(&a.local_date));

        // 7 recent days oldest -> newest
        let mut recent_7_days = Vec::with_capacity(7);
        for i in (0..7).rev() {
            let k = shift_date_key(&today, -i);
            recent_7_days.push(
                map.get(&k).cloned().unwrap_or_else(|| DaySummary {
                    local_date: k,
                    water_ml: 0,
                    water_count: 0,
                    pod_ml: 0,
                    pod_count: 0,
                    daily_note: None,
                }),
            );
        }

        let year_prefix = &today[..4.min(today.len())];
        let month_prefix = &today[..7.min(today.len())];

        let mut year_water = 0;
        let mut year_pod = 0;
        let mut best_day: Option<BestDay> = None;
        let mut cur_month_water = 0;
        let mut cur_month_active = 0;

        for d in &days {
            if d.local_date.starts_with(year_prefix) {
                year_water += d.water_ml;
                year_pod += d.pod_ml;
            }
            if d.water_ml > 0
                && best_day
                    .as_ref()
                    .map(|b| d.water_ml > b.water_ml)
                    .unwrap_or(true)
            {
                best_day = Some(BestDay {
                    local_date: d.local_date.clone(),
                    water_ml: d.water_ml,
                });
            }
            if d.local_date.starts_with(month_prefix) {
                cur_month_water += d.water_ml;
                if d.water_ml > 0 {
                    cur_month_active += 1;
                }
            }
        }

        let mut streak = 0;
        let mut cursor = today.clone();
        if map.get(&cursor).map(|d| d.water_ml).unwrap_or(0) < prefs.daily_goal_ml {
            cursor = shift_date_key(&cursor, -1);
        }
        while map.get(&cursor).map(|d| d.water_ml).unwrap_or(0) >= prefs.daily_goal_ml {
            streak += 1;
            cursor = shift_date_key(&cursor, -1);
        }

        let mut notes_matches = Vec::new();
        let q = search_query.trim().to_lowercase();
        if !q.is_empty() {
            let pattern = format!("%{q}%");
            let mut m1 = conn.prepare(
                "SELECT local_date, note FROM daily_notes WHERE lower(note) LIKE ?1 ORDER BY local_date DESC LIMIT 20",
            )?;
            for row in m1.query_map(params![pattern], |r| {
                Ok(NoteMatch {
                    kind: "day".to_string(),
                    local_date: r.get(0)?,
                    amount_ml: None,
                    note: r.get(1)?,
                    pod_name: None,
                })
            })? {
                notes_matches.push(row?);
            }
            let mut m2 = conn.prepare(
                "SELECT local_date, amount_ml, note FROM water_logs WHERE note IS NOT NULL AND lower(note) LIKE ?1 ORDER BY local_date DESC LIMIT 20",
            )?;
            for row in m2.query_map(params![pattern], |r| {
                Ok(NoteMatch {
                    kind: "water".to_string(),
                    local_date: r.get(0)?,
                    amount_ml: Some(r.get(1)?),
                    note: r.get(2)?,
                    pod_name: None,
                })
            })? {
                notes_matches.push(row?);
            }
        }

        Ok(HistoryPayload {
            days,
            notes_matches,
            year_water_ml: year_water,
            year_pod_ml: year_pod,
            best_day,
            current_month_water_ml: cur_month_water,
            current_month_avg_ml: if cur_month_active > 0 {
                cur_month_water / cur_month_active
            } else {
                0
            },
            prev_month_water_ml: 0,
            prev_month_avg_ml: 0,
            streak_days: streak,
            recent_7_days,
            last_3_days_pod_avg_ml: 0,
            daily_goal_ml: prefs.daily_goal_ml,
        })
    }

    pub fn flavor_suggestions(&self) -> Vec<String> {
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        let conn = self.conn.lock().unwrap();
        if let Ok(mut stmt) = conn.prepare("SELECT name FROM pods ORDER BY started_at DESC LIMIT 30") {
            if let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) {
                for name in rows.flatten() {
                    let t = name.trim().to_string();
                    if !t.is_empty() && !t.starts_with("Pod Air Up #") && seen.insert(t.to_lowercase()) {
                        out.push(t);
                    }
                }
            }
        }
        out
    }
}
