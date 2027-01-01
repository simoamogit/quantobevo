mod api;
mod db;
mod models;
mod rome_time;
mod sync;

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::json;
use slint::{ComponentHandle, ModelRc, SharedString, VecModel, Weak};
use tokio::sync::mpsc;

use crate::api::CloudApi;
use crate::db::LocalDb;
use crate::models::{AppConfig, AuthSession, UserPreferences};
use crate::rome_time::{
    format_day_heading, format_duration_it, format_liters, format_ml, format_rome_hhmm,
    format_short_date, shift_date_key, today_rome_key, weekday_short_it,
};
use crate::sync::{spawn_sync_worker, SyncCommand, SyncEvent};

slint::include_modules!();

#[derive(Clone)]
struct ToastController {
    seq: Arc<AtomicU64>,
}

impl ToastController {
    fn new() -> Self {
        Self {
            seq: Arc::new(AtomicU64::new(0)),
        }
    }

    fn show(&self, ui_weak: &Weak<AppWindow>, msg: impl Into<String>) {
        let text = msg.into();
        let id = self.seq.fetch_add(1, Ordering::SeqCst) + 1;
        let weak_now = ui_weak.clone();
        let weak_clear = ui_weak.clone();
        let seq = Arc::clone(&self.seq);

        if let Some(ui) = weak_now.upgrade() {
            ui.set_toast_text(SharedString::from(text));
        }

        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(2400));
            if seq.load(Ordering::SeqCst) == id {
                let _ = slint::invoke_from_event_loop(move || {
                    if let Some(ui) = weak_clear.upgrade() {
                        ui.set_toast_text(SharedString::default());
                    }
                });
            }
        });
    }
}

fn is_cloud_session(db: &LocalDb) -> bool {
    db.get_session()
        .map(|s| s.mode == "supabase")
        .unwrap_or(false)
}

fn enqueue_and_sync(
    db: &LocalDb,
    sync_tx: &mpsc::UnboundedSender<SyncCommand>,
    method: &str,
    path: &str,
    body_json: Option<String>,
    date_key: &str,
) {
    if is_cloud_session(db) {
        let _ = db.enqueue_sync(method, path, body_json);
        let _ = sync_tx.send(SyncCommand::FlushAndPull {
            date_key: date_key.to_string(),
        });
    }
}

fn parse_positive_ml(raw: &str) -> Result<i32, String> {
    let cleaned = raw.trim().replace(',', ".");
    let value = cleaned
        .parse::<f64>()
        .map_err(|_| "Inserisci una quantità valida in ml.".to_string())?;
    let ml = value.round() as i32;
    if ml < 10 || ml > 5000 {
        return Err("La quantità deve essere tra 10 e 5000 ml.".to_string());
    }
    Ok(ml)
}

fn parse_quick_amounts(raw: &str) -> Result<Vec<i32>, String> {
    let mut vals: Vec<i32> = raw
        .split([',', ';', ' '])
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse::<i32>().ok())
        .filter(|n| (10..=3000).contains(n))
        .collect();
    vals.sort_unstable();
    vals.dedup();
    if vals.len() < 4 {
        return Err("Inserisci almeno 4 valori validi separati da virgola (es. 150, 250, 500, 750).".to_string());
    }
    vals.truncate(4);
    Ok(vals)
}

fn refresh_preferences_inputs(ui: &AppWindow, prefs: &UserPreferences) {
    ui.set_pref_goal_text(SharedString::from(prefs.daily_goal_ml.to_string()));
    ui.set_pref_bottle_text(SharedString::from(prefs.bottle_ml.to_string()));
    ui.set_pref_pod_target_text(SharedString::from(prefs.pod_target_ml.to_string()));
    let quick = prefs
        .quick_amounts
        .iter()
        .map(|n| n.to_string())
        .collect::<Vec<_>>()
        .join(", ");
    ui.set_pref_quick_text(SharedString::from(quick));
}

fn refresh_all_ui(ui: &AppWindow, db: &LocalDb, date_key: &str, history_query: &str) {
    let today_key = today_rome_key();
    let is_today = date_key == today_key;
    ui.set_pending_sync(db.pending_sync_count() as i32);

    // 1. Stato giornata (Oggi / data selezionata)
    if let Ok(state) = db.build_today_state(date_key) {
        let prefs = &state.preferences;
        let goal = prefs.daily_goal_ml.max(100);
        let pct = (state.water_total_ml as f32 / goal as f32).clamp(0.0, 1.0);
        let remaining = (goal - state.water_total_ml).max(0);
        let pct_int = ((state.water_total_ml as f64 / goal as f64) * 100.0).round() as i32;

        ui.set_day_heading(SharedString::from(format_day_heading(date_key)));
        let subtitle = if state.streak_days > 0 {
            format!(
                "{} · Serie: {} g · {}/7 giorni",
                format_short_date(date_key),
                state.streak_days,
                state.recent_7_days_goal_hits
            )
        } else {
            format!(
                "{} · {}/7 obiettivi",
                format_short_date(date_key),
                state.recent_7_days_goal_hits
            )
        };
        ui.set_day_subtitle(SharedString::from(subtitle));
        ui.set_is_today(is_today);

        ui.set_water_total_num(SharedString::from(state.water_total_ml.to_string()));
        ui.set_water_liters_text(SharedString::from(format_liters(state.water_total_ml)));
        ui.set_water_goal_pct(pct);
        let goal_meta = if remaining == 0 {
            format!("Obiettivo {goal} ml raggiunto ({pct_int}%)")
        } else {
            format!("{pct_int}% di {goal} ml · Mancano {remaining} ml")
        };
        ui.set_water_goal_meta(SharedString::from(goal_meta));

        ui.set_bottle_ml(prefs.bottle_ml);
        let qa = &prefs.quick_amounts;
        ui.set_q1(*qa.first().unwrap_or(&150));
        ui.set_q2(*qa.get(1).unwrap_or(&250));
        ui.set_q3(*qa.get(2).unwrap_or(&500));
        ui.set_q4(*qa.get(3).unwrap_or(&750));

        if let Some(ref pod) = state.active_pod {
            let pod_target = prefs.pod_target_ml.max(100);
            let pod_pct = (pod.total_ml as f32 / pod_target as f32).clamp(0.0, 1.0);
            let dur = format_duration_it(pod.duration_hours);
            let est = match pod.estimated_days_left {
                Some(d) if d <= 0.0 => " · Soglia raggiunta".to_string(),
                Some(d) => format!(" · ~{} g stimati", format!("{d:.1}").replace('.', ",")),
                None => String::new(),
            };
            ui.set_active_pod_name(SharedString::from(pod.name.clone()));
            ui.set_pod_total_num(SharedString::from(pod.total_ml.to_string()));
            ui.set_pod_target_pct(pod_pct);
            ui.set_pod_meta(SharedString::from(format!(
                "Oggi: {} · {}{}",
                format_ml(state.pod_today_ml),
                dur,
                est
            )));
            ui.set_active_pod_started(SharedString::from(pod.started_at.clone()));
            ui.set_active_pod_duration(SharedString::from(dur));
        }

        ui.set_daily_note_text(SharedString::from(state.daily_note.unwrap_or_default()));

        let w_items: Vec<LogItem> = state
            .water_logs
            .into_iter()
            .map(|w| {
                let hhmm = format_rome_hhmm(&w.logged_at);
                let meta = match w.note {
                    Some(n) if !n.trim().is_empty() => format!("{hhmm} · {n}"),
                    _ => hhmm,
                };
                LogItem {
                    id: SharedString::from(w.id),
                    amount_text: SharedString::from(format_ml(w.amount_ml)),
                    meta: SharedString::from(meta),
                    is_pod: false,
                }
            })
            .collect();
        ui.set_water_logs(ModelRc::new(VecModel::from(w_items)));

        let p_items: Vec<LogItem> = state
            .pod_logs
            .into_iter()
            .map(|p| {
                let hhmm = format_rome_hhmm(&p.logged_at);
                let pod_name = p.pod_name.unwrap_or_else(|| "Pod Air Up".to_string());
                let meta = match p.note {
                    Some(n) if !n.trim().is_empty() => format!("{hhmm} · {pod_name} · {n}"),
                    _ => format!("{hhmm} · {pod_name}"),
                };
                LogItem {
                    id: SharedString::from(p.id),
                    amount_text: SharedString::from(format_ml(p.amount_ml)),
                    meta: SharedString::from(meta),
                    is_pod: true,
                }
            })
            .collect();
        ui.set_pod_logs(ModelRc::new(VecModel::from(p_items)));
    }

    // 2. Storico & andamento ultimi 7 giorni
    if let Ok(hist) = db.build_history_payload(history_query) {
        ui.set_hist_month_avg(SharedString::from(format_ml(hist.current_month_avg_ml)));
        ui.set_hist_year_water(SharedString::from(format_liters(hist.year_water_ml)));
        let best_text = match hist.best_day {
            Some(b) => format!("{} ({})", format_ml(b.water_ml), format_short_date(&b.local_date)),
            None => "—".to_string(),
        };
        ui.set_hist_best_day(SharedString::from(best_text));
        ui.set_hist_streak(SharedString::from(format!("{} g", hist.streak_days)));

        let max_bar = hist
            .recent_7_days
            .iter()
            .map(|d| d.water_ml.max(d.pod_ml))
            .max()
            .unwrap_or(0)
            .max(hist.daily_goal_ml.max(500)) as f32;

        let bars: Vec<DayBar> = hist
            .recent_7_days
            .into_iter()
            .map(|d| DayBar {
                label: SharedString::from(weekday_short_it(&d.local_date)),
                water_pct: (d.water_ml as f32 / max_bar).clamp(0.0, 1.0),
                pod_pct: (d.pod_ml as f32 / max_bar).clamp(0.0, 1.0),
            })
            .collect();
        ui.set_week_bars(ModelRc::new(VecModel::from(bars)));

        let q_lower = history_query.trim().to_lowercase();
        let rows: Vec<HistoryRow> = if !q_lower.is_empty() && !hist.notes_matches.is_empty() {
            hist.notes_matches
                .into_iter()
                .map(|m| {
                    let kind_label = if m.kind == "day" { "Nota giorno" } else { "Nota acqua" };
                    let w_text = m.amount_ml.map(format_ml).unwrap_or_else(|| "Nota".to_string());
                    HistoryRow {
                        date_key: SharedString::from(m.local_date.clone()),
                        heading: SharedString::from(format_day_heading(&m.local_date)),
                        subtitle: SharedString::from(format!("{kind_label} · {}", m.note)),
                        water_text: SharedString::from(w_text),
                        pod_text: SharedString::default(),
                    }
                })
                .collect()
        } else {
            hist.days
                .into_iter()
                .filter(|d| {
                    if q_lower.is_empty() {
                        true
                    } else {
                        d.daily_note
                            .as_ref()
                            .map(|n| n.to_lowercase().contains(&q_lower))
                            .unwrap_or(false)
                            || d.local_date.contains(&q_lower)
                    }
                })
                .take(60)
                .map(|d| {
                    let subtitle = match d.daily_note {
                        Some(n) if !n.trim().is_empty() => {
                            format!("{} reg · {n}", d.water_count + d.pod_count)
                        }
                        _ => format!("{} acqua · {} pod", d.water_count, d.pod_count),
                    };
                    HistoryRow {
                        date_key: SharedString::from(d.local_date.clone()),
                        heading: SharedString::from(format_day_heading(&d.local_date)),
                        subtitle: SharedString::from(subtitle),
                        water_text: SharedString::from(format_ml(d.water_ml)),
                        pod_text: SharedString::from(format!("Pod {}", format_ml(d.pod_ml))),
                    }
                })
                .collect()
        };
        ui.set_history_rows(ModelRc::new(VecModel::from(rows)));
    }

    // 3. Pod, scorte e statistiche per gusto
    if let Ok(pods_payload) = db.build_pods_payload() {
        let inv_rows: Vec<InventoryRow> = pods_payload
            .inventory
            .into_iter()
            .map(|i| InventoryRow {
                id: SharedString::from(i.id),
                flavor: SharedString::from(i.flavor_name),
                qty: i.quantity,
            })
            .collect();
        ui.set_inventory_rows(ModelRc::new(VecModel::from(inv_rows)));

        let flavor_rows: Vec<FlavorRow> = pods_payload
            .flavor_stats
            .into_iter()
            .map(|f| {
                let rating_txt = f
                    .avg_rating
                    .map(|r| format!(" · {:.1}★", r).replace('.', ","))
                    .unwrap_or_default();
                let days_txt = format!("{:.1} g", f.avg_days).replace('.', ",");
                FlavorRow {
                    flavor: SharedString::from(f.flavor_name),
                    meta: SharedString::from(format!("{} pod · {days_txt}{rating_txt}", f.pods_count)),
                    avg_ml_text: SharedString::from(format_ml(f.avg_ml)),
                }
            })
            .collect();
        ui.set_flavor_rows(ModelRc::new(VecModel::from(flavor_rows)));

        let prev_pods: Vec<PodRow> = pods_payload
            .pods
            .into_iter()
            .filter(|p| !p.is_active)
            .map(|p| {
                let start_s = format_short_date(&rome_time::iso_to_rome_date_key(&p.started_at));
                let end_s = p
                    .ended_at
                    .as_deref()
                    .map(|e| format_short_date(&rome_time::iso_to_rome_date_key(e)))
                    .unwrap_or_else(|| "oggi".to_string());
                PodRow {
                    id: SharedString::from(p.id),
                    name: SharedString::from(p.name),
                    dates: SharedString::from(format!("{start_s} – {end_s}")),
                    total_text: SharedString::from(format_ml(p.total_ml)),
                    duration_text: SharedString::from(format_duration_it(p.duration_hours)),
                    rating: p.rating.unwrap_or(0),
                    note: SharedString::from(p.note.unwrap_or_default()),
                }
            })
            .collect();
        ui.set_previous_pods(ModelRc::new(VecModel::from(prev_pods)));
    }
}

fn run_with_db_path(db_path: PathBuf) -> Result<(), slint::PlatformError> {
    let config = AppConfig::from_env();
    let cloud_configured = config.is_cloud_configured();
    let db = Arc::new(LocalDb::open(&db_path).expect("Impossibile aprire il database SQLite locale"));
    let api = CloudApi::new(config);

    let ui = AppWindow::new()?;
    let ui_weak = ui.as_weak();
    let toast = ToastController::new();

    let selected_date = Arc::new(Mutex::new(today_rome_key()));
    let history_query = Arc::new(Mutex::new(String::new()));

    ui.set_dark_mode(db.get_theme_dark());
    ui.set_cloud_configured(cloud_configured);
    refresh_preferences_inputs(&ui, &db.get_preferences());

    let existing_session = db.get_session();
    if let Some(ref s) = existing_session {
        ui.set_authenticated(true);
        ui.set_user_label(SharedString::from(if s.mode == "supabase" {
            s.email.clone()
        } else {
            "Modalità locale (SQLite sul dispositivo)".to_string()
        }));
    } else {
        ui.set_authenticated(false);
    }

    let sync_tx_slot: Arc<Mutex<Option<mpsc::UnboundedSender<SyncCommand>>>> =
        Arc::new(Mutex::new(None));

    // Worker di sincronizzazione in background (tokio multi-thread dedicato)
    let sync_tx = {
        let ui_ev = ui_weak.clone();
        let db_ev = Arc::clone(&db);
        let date_ev = Arc::clone(&selected_date);
        let query_ev = Arc::clone(&history_query);
        let toast_ev = toast.clone();
        let tx_slot_ev = Arc::clone(&sync_tx_slot);

        spawn_sync_worker(db.clone(), api, move |event| {
            let ui_inner = ui_ev.clone();
            let db_inner = Arc::clone(&db_ev);
            let date_inner = Arc::clone(&date_ev);
            let query_inner = Arc::clone(&query_ev);
            let toast_inner = toast_ev.clone();
            let tx_slot_inner = Arc::clone(&tx_slot_ev);

            let _ = slint::invoke_from_event_loop(move || {
                let Some(ui) = ui_inner.upgrade() else {
                    return;
                };
                match event {
                    SyncEvent::AuthOk { email } => {
                        ui.set_auth_error(SharedString::default());
                        ui.set_auth_notice(SharedString::default());
                        ui.set_login_password_text(SharedString::default());
                        ui.set_user_label(SharedString::from(email));
                        ui.set_authenticated(true);
                        let dk = date_inner.lock().unwrap().clone();
                        let q = query_inner.lock().unwrap().clone();
                        refresh_all_ui(&ui, &db_inner, &dk, &q);
                        if let Some(ref tx) = *tx_slot_inner.lock().unwrap() {
                            let _ = tx.send(SyncCommand::FlushAndPull { date_key: dk });
                        }
                        toast_inner.show(&ui_inner, "Accesso effettuato");
                    }
                    SyncEvent::AuthError(msg) => {
                        ui.set_auth_notice(SharedString::default());
                        ui.set_auth_error(SharedString::from(msg));
                    }
                    SyncEvent::AuthNotice(msg) => {
                        ui.set_auth_error(SharedString::default());
                        ui.set_auth_notice(SharedString::from(msg));
                    }
                    SyncEvent::Synced { pending, message } => {
                        ui.set_pending_sync(pending as i32);
                        let dk = date_inner.lock().unwrap().clone();
                        let q = query_inner.lock().unwrap().clone();
                        refresh_preferences_inputs(&ui, &db_inner.get_preferences());
                        refresh_all_ui(&ui, &db_inner, &dk, &q);
                        if let Some(m) = message {
                            toast_inner.show(&ui_inner, m);
                        }
                    }
                    SyncEvent::SyncOffline(msg) => {
                        ui.set_pending_sync(db_inner.pending_sync_count() as i32);
                        toast_inner.show(&ui_inner, msg);
                    }
                    SyncEvent::HistoryLoaded => {
                        let dk = date_inner.lock().unwrap().clone();
                        let q = query_inner.lock().unwrap().clone();
                        refresh_all_ui(&ui, &db_inner, &dk, &q);
                    }
                }
            });
        })
    };
    *sync_tx_slot.lock().unwrap() = Some(sync_tx.clone());

    // Prima renderizzazione immediata (0 ms da SQLite locale)
    {
        let dk = selected_date.lock().unwrap().clone();
        refresh_all_ui(&ui, &db, &dk, "");
        if existing_session
            .as_ref()
            .map(|s| s.mode == "supabase")
            .unwrap_or(false)
        {
            let _ = sync_tx.send(SyncCommand::FlushAndPull { date_key: dk });
        }
    }

    // --- Callback Theme ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        ui.on_toggle_theme(move || {
            let Some(ui) = ui_weak.upgrade() else { return };
            let next = !ui.get_dark_mode();
            ui.set_dark_mode(next);
            let _ = db.set_theme_dark(next);
        });
    }

    // --- Callback Auth ---
    {
        let ui_weak = ui_weak.clone();
        let tx = sync_tx.clone();
        ui.on_sign_in(move |email, password| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let e = email.trim().to_string();
            let p = password.to_string();
            if e.is_empty() || p.len() < 6 {
                ui.set_auth_error(SharedString::from("Inserisci email valida e password di almeno 6 caratteri."));
                return;
            }
            ui.set_auth_error(SharedString::default());
            ui.set_auth_notice(SharedString::from("Accesso in corso…"));
            let _ = tx.send(SyncCommand::SignIn { email: e, password: p });
        });
    }

    {
        let ui_weak = ui_weak.clone();
        let tx = sync_tx.clone();
        ui.on_sign_up(move |email, password| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let e = email.trim().to_string();
            let p = password.to_string();
            if e.is_empty() || p.len() < 6 {
                ui.set_auth_error(SharedString::from("Inserisci email valida e password di almeno 6 caratteri."));
                return;
            }
            ui.set_auth_error(SharedString::default());
            ui.set_auth_notice(SharedString::from("Creazione account…"));
            let _ = tx.send(SyncCommand::SignUp { email: e, password: p });
        });
    }

    {
        let ui_weak = ui_weak.clone();
        let tx = sync_tx.clone();
        ui.on_reset_password(move |email| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let e = email.trim().to_string();
            if e.is_empty() {
                ui.set_auth_error(SharedString::from("Inserisci prima la tua email."));
                return;
            }
            ui.set_auth_error(SharedString::default());
            ui.set_auth_notice(SharedString::from("Invio link di recupero…"));
            let _ = tx.send(SyncCommand::ResetPassword { email: e });
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let toast = toast.clone();
        ui.on_enter_local_mode(move || {
            let Some(ui) = ui_weak.upgrade() else { return };
            let local = AuthSession {
                mode: "local".to_string(),
                user_id: "local".to_string(),
                email: "locale".to_string(),
                access_token: None,
                refresh_token: None,
                expires_at_unix: i64::MAX,
            };
            let _ = db.set_session(Some(&local));
            ui.set_user_label(SharedString::from("Modalità locale (SQLite sul dispositivo)"));
            ui.set_auth_error(SharedString::default());
            ui.set_auth_notice(SharedString::default());
            ui.set_authenticated(true);
            let dk = date_ref.lock().unwrap().clone();
            let q = query_ref.lock().unwrap().clone();
            refresh_all_ui(&ui, &db, &dk, &q);
            toast.show(&ui_weak, "Modalità locale attiva");
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let toast = toast.clone();
        ui.on_sign_out(move || {
            let Some(ui) = ui_weak.upgrade() else { return };
            let _ = db.set_session(None);
            *date_ref.lock().unwrap() = today_rome_key();
            *query_ref.lock().unwrap() = String::new();
            ui.set_authenticated(false);
            ui.set_active_tab(0);
            ui.set_auth_mode(0);
            toast.show(&ui_weak, "Disconnesso");
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_trigger_sync(move || {
            if !is_cloud_session(&db) {
                toast.show(&ui_weak, "Sei in modalità locale");
                return;
            }
            let dk = date_ref.lock().unwrap().clone();
            let _ = tx.send(SyncCommand::FlushAndPull { date_key: dk });
            toast.show(&ui_weak, "Sincronizzazione avviata…");
        });
    }

    // --- Callback Navigazione data ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        ui.on_shift_date(move |delta| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let today = today_rome_key();
            let next_date = {
                let mut cur = date_ref.lock().unwrap();
                if delta >= 9999 {
                    *cur = today.clone();
                } else {
                    let candidate = shift_date_key(&cur, delta);
                    *cur = if candidate > today { today } else { candidate };
                }
                cur.clone()
            };
            let q = query_ref.lock().unwrap().clone();
            refresh_all_ui(&ui, &db, &next_date, &q);
            if is_cloud_session(&db) {
                let _ = tx.send(SyncCommand::FlushAndPull {
                    date_key: next_date,
                });
            }
        });
    }

    // --- Callback Acqua (rapidi & borraccia) ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_add_water(move |amount_ml, note, link_to_pod| {
            let Some(ui) = ui_weak.upgrade() else { return };
            if amount_ml < 10 || amount_ml > 5000 {
                toast.show(&ui_weak, "Quantità acqua non valida");
                return;
            }
            let dk = date_ref.lock().unwrap().clone();
            let note_opt = if note.trim().is_empty() {
                None
            } else {
                Some(note.to_string())
            };
            if let Ok(log) = db.add_water_local(amount_ml, note_opt, &dk, link_to_pod) {
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "amount_ml": log.amount_ml,
                    "note": log.note,
                    "logged_at": log.logged_at,
                    "client_request_id": log.client_request_id,
                    "link_to_pod": link_to_pod
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "POST", "/api/water", Some(payload), &dk);
                toast.show(
                    &ui_weak,
                    if link_to_pod {
                        format!("+{amount_ml} ml (acqua + pod)")
                    } else {
                        format!("+{amount_ml} ml acqua")
                    },
                );
            }
        });
    }

    // --- Callback Acqua personalizzata (da LineEdit string) ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_add_water_custom(move |amount_raw, note, link_to_pod| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let amount_ml = match parse_positive_ml(&amount_raw) {
                Ok(v) => v,
                Err(err) => {
                    toast.show(&ui_weak, err);
                    return;
                }
            };
            let dk = date_ref.lock().unwrap().clone();
            let note_opt = if note.trim().is_empty() {
                None
            } else {
                Some(note.to_string())
            };
            if let Ok(log) = db.add_water_local(amount_ml, note_opt, &dk, link_to_pod) {
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "amount_ml": log.amount_ml,
                    "note": log.note,
                    "logged_at": log.logged_at,
                    "client_request_id": log.client_request_id,
                    "link_to_pod": link_to_pod
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "POST", "/api/water", Some(payload), &dk);
                toast.show(
                    &ui_weak,
                    if link_to_pod {
                        format!("+{amount_ml} ml (acqua + pod)")
                    } else {
                        format!("+{amount_ml} ml acqua")
                    },
                );
            }
        });
    }

    // --- Callback Pod (rapidi) ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_add_pod(move |amount_ml, note| {
            let Some(ui) = ui_weak.upgrade() else { return };
            if amount_ml < 10 || amount_ml > 5000 {
                toast.show(&ui_weak, "Quantità pod non valida");
                return;
            }
            let dk = date_ref.lock().unwrap().clone();
            let note_opt = if note.trim().is_empty() {
                None
            } else {
                Some(note.to_string())
            };
            if let Ok(log) = db.add_pod_log_local(amount_ml, note_opt, &dk) {
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "amount_ml": log.amount_ml,
                    "note": log.note,
                    "logged_at": log.logged_at,
                    "client_request_id": log.client_request_id,
                    "pod_id": log.pod_id
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "POST", "/api/pod-logs", Some(payload), &dk);
                toast.show(&ui_weak, format!("+{amount_ml} ml sul pod"));
            }
        });
    }

    // --- Callback Pod personalizzato (da LineEdit string) ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_add_pod_custom(move |amount_raw, note| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let amount_ml = match parse_positive_ml(&amount_raw) {
                Ok(v) => v,
                Err(err) => {
                    toast.show(&ui_weak, err);
                    return;
                }
            };
            let dk = date_ref.lock().unwrap().clone();
            let note_opt = if note.trim().is_empty() {
                None
            } else {
                Some(note.to_string())
            };
            if let Ok(log) = db.add_pod_log_local(amount_ml, note_opt, &dk) {
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "amount_ml": log.amount_ml,
                    "note": log.note,
                    "logged_at": log.logged_at,
                    "client_request_id": log.client_request_id,
                    "pod_id": log.pod_id
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "POST", "/api/pod-logs", Some(payload), &dk);
                toast.show(&ui_weak, format!("+{amount_ml} ml sul pod"));
            }
        });
    }

    // --- Callback Eliminazione log ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_delete_water(move |id| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let id_s = id.to_string();
            if db.delete_water_local(&id_s).is_ok() {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                enqueue_and_sync(&db, &tx, "DELETE", &format!("/api/water/{id_s}"), None, &dk);
                toast.show(&ui_weak, "Voce acqua eliminata");
            }
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_delete_pod_log(move |id| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let id_s = id.to_string();
            if db.delete_pod_log_local(&id_s).is_ok() {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                enqueue_and_sync(
                    &db,
                    &tx,
                    "DELETE",
                    &format!("/api/pod-logs/{id_s}"),
                    None,
                    &dk,
                );
                toast.show(&ui_weak, "Voce pod eliminata");
            }
        });
    }

    // --- Callback Nota giornaliera ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_save_daily_note(move |note| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let dk = date_ref.lock().unwrap().clone();
            let note_s = note.to_string();
            if db.save_daily_note_local(&dk, &note_s).is_ok() {
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({ "note": note_s.trim() }).to_string();
                enqueue_and_sync(
                    &db,
                    &tx,
                    "PUT",
                    &format!("/api/daily-notes/{dk}"),
                    Some(payload),
                    &dk,
                );
                toast.show(&ui_weak, "Nota giornaliera salvata");
            }
        });
    }

    // --- Callback Gestione Pod ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_change_pod(move |new_name, prev_rating, prev_note| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let name_opt = if new_name.trim().is_empty() {
                None
            } else {
                Some(new_name.trim().to_string())
            };
            let rating_opt = if (1..=5).contains(&prev_rating) {
                Some(prev_rating)
            } else {
                None
            };
            let note_opt = if prev_note.trim().is_empty() {
                None
            } else {
                Some(prev_note.trim().to_string())
            };
            if let Ok(pod) = db.change_pod_local(name_opt.clone(), rating_opt, note_opt.clone()) {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "name": name_opt,
                    "prev_rating": rating_opt,
                    "prev_note": note_opt
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "POST", "/api/pods/change", Some(payload), &dk);
                toast.show(&ui_weak, format!("Nuovo pod: {}", pod.name));
            }
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_reopen_pod(move |pod_id| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let id_s = pod_id.to_string();
            if db.reopen_pod_local(&id_s).is_ok() {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                enqueue_and_sync(
                    &db,
                    &tx,
                    "POST",
                    &format!("/api/pods/{id_s}/reopen"),
                    None,
                    &dk,
                );
                toast.show(&ui_weak, "Pod riaperto");
            }
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_delete_pod(move |pod_id| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let id_s = pod_id.to_string();
            if db.delete_pod_local(&id_s).is_ok() {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                enqueue_and_sync(&db, &tx, "DELETE", &format!("/api/pods/{id_s}"), None, &dk);
                toast.show(&ui_weak, "Pod eliminato");
            }
        });
    }

    // --- Callback Scorta Pod ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_add_inventory(move |flavor, qty_raw| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let flavor_s = flavor.trim().to_string();
            if flavor_s.is_empty() {
                toast.show(&ui_weak, "Inserisci il gusto del pod");
                return;
            }
            let qty = qty_raw.trim().parse::<i32>().unwrap_or(1).clamp(0, 999);
            if let Ok(item) = db.upsert_inventory_local(&flavor_s, qty) {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "flavor_name": item.flavor_name,
                    "quantity": item.quantity
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "PUT", "/api/inventory", Some(payload), &dk);
                toast.show(&ui_weak, format!("Scorta aggiornata: {}", item.flavor_name));
            }
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        ui.on_update_inventory(move |flavor, qty| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let clamped = qty.clamp(0, 999);
            if let Ok(item) = db.upsert_inventory_local(flavor.as_str(), clamped) {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "flavor_name": item.flavor_name,
                    "quantity": item.quantity
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "PUT", "/api/inventory", Some(payload), &dk);
            }
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_delete_inventory(move |id| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let id_s = id.to_string();
            if db.delete_inventory_local(&id_s).is_ok() {
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                enqueue_and_sync(
                    &db,
                    &tx,
                    "DELETE",
                    &format!("/api/inventory/{id_s}"),
                    None,
                    &dk,
                );
                toast.show(&ui_weak, "Gusto rimosso dalla scorta");
            }
        });
    }

    // --- Callback Storico ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        ui.on_search_history(move |query| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let q = query.to_string();
            *query_ref.lock().unwrap() = q.clone();
            let dk = date_ref.lock().unwrap().clone();
            refresh_all_ui(&ui, &db, &dk, &q);
        });
    }

    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        ui.on_open_history_day(move |date_key| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let dk = date_key.to_string();
            *date_ref.lock().unwrap() = dk.clone();
            ui.set_active_tab(0);
            let q = query_ref.lock().unwrap().clone();
            refresh_all_ui(&ui, &db, &dk, &q);
            if is_cloud_session(&db) {
                let _ = tx.send(SyncCommand::FlushAndPull { date_key: dk });
            }
        });
    }

    // --- Callback Preferenze ---
    {
        let db = Arc::clone(&db);
        let ui_weak = ui_weak.clone();
        let date_ref = Arc::clone(&selected_date);
        let query_ref = Arc::clone(&history_query);
        let tx = sync_tx.clone();
        let toast = toast.clone();
        ui.on_save_preferences(move |goal_raw, bottle_raw, pod_target_raw, quick_raw| {
            let Some(ui) = ui_weak.upgrade() else { return };
            let daily_goal_ml = match goal_raw.trim().parse::<i32>() {
                Ok(v) if (500..=10000).contains(&v) => v,
                _ => {
                    toast.show(&ui_weak, "Obiettivo giornaliero non valido (500-10000 ml)");
                    return;
                }
            };
            let bottle_ml = match bottle_raw.trim().parse::<i32>() {
                Ok(v) if (100..=3000).contains(&v) => v,
                _ => {
                    toast.show(&ui_weak, "Capacità borraccia non valida (100-3000 ml)");
                    return;
                }
            };
            let pod_target_ml = match pod_target_raw.trim().parse::<i32>() {
                Ok(v) if (500..=20000).contains(&v) => v,
                _ => {
                    toast.show(&ui_weak, "Soglia pod non valida (500-20000 ml)");
                    return;
                }
            };
            let quick_amounts = match parse_quick_amounts(&quick_raw) {
                Ok(v) => v,
                Err(msg) => {
                    toast.show(&ui_weak, msg);
                    return;
                }
            };

            let mut prefs = db.get_preferences();
            prefs.daily_goal_ml = daily_goal_ml;
            prefs.bottle_ml = bottle_ml;
            prefs.pod_target_ml = pod_target_ml;
            prefs.quick_amounts = quick_amounts.clone();

            if db.set_preferences(&prefs).is_ok() {
                refresh_preferences_inputs(&ui, &prefs);
                let dk = date_ref.lock().unwrap().clone();
                let q = query_ref.lock().unwrap().clone();
                refresh_all_ui(&ui, &db, &dk, &q);
                let payload = json!({
                    "daily_goal_ml": daily_goal_ml,
                    "bottle_ml": bottle_ml,
                    "pod_target_ml": pod_target_ml,
                    "quick_amounts": quick_amounts
                })
                .to_string();
                enqueue_and_sync(&db, &tx, "PATCH", "/api/preferences", Some(payload), &dk);
                toast.show(&ui_weak, "Preferenze salvate");
            }
        });
    }

    ui.run()
}

pub fn run_desktop() {
    let db_path = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .map(|p| p.join("quanto-bevo").join("quanto_bevo.db"))
        .unwrap_or_else(|| PathBuf::from("quanto_bevo.db"));

    if let Err(err) = run_with_db_path(db_path) {
        eprintln!("Errore avvio Quanto bevo?: {err}");
    }
}

#[cfg(target_os = "android")]
#[no_mangle]
fn android_main(app: slint::android::AndroidApp) {
    let db_path = app
        .internal_data_path()
        .map(|p| p.join("quanto_bevo.db"))
        .unwrap_or_else(|| std::env::temp_dir().join("quanto_bevo.db"));

    if let Err(err) = slint::android::init(app) {
        eprintln!("Errore inizializzazione Android Slint: {err}");
        return;
    }

    if let Err(err) = run_with_db_path(db_path) {
        eprintln!("Errore esecuzione Quanto bevo?: {err}");
    }
}
