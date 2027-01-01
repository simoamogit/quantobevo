use std::sync::Arc;
use tokio::sync::mpsc;

use crate::api::CloudApi;
use crate::db::LocalDb;

#[derive(Debug)]
pub enum SyncCommand {
    SignIn { email: String, password: String },
    SignUp { email: String, password: String },
    ResetPassword { email: String },
    FlushAndPull { date_key: String },
    PullHistory { query: String },
}

#[derive(Debug, Clone)]
pub enum SyncEvent {
    AuthOk { email: String },
    AuthError(String),
    AuthNotice(String),
    Synced { pending: usize, message: Option<String> },
    SyncOffline(String),
    HistoryLoaded,
}

pub fn spawn_sync_worker(
    db: Arc<LocalDb>,
    api: CloudApi,
    on_event: impl Fn(SyncEvent) + Send + Sync + 'static,
) -> mpsc::UnboundedSender<SyncCommand> {
    let (tx, mut rx) = mpsc::unbounded_channel::<SyncCommand>();
    let cb = Arc::new(on_event);

    std::thread::Builder::new()
        .name("qb-sync".to_string())
        .spawn(move || {
            let rt = tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
                .expect("Impossibile avviare runtime tokio");

            rt.block_on(async move {
                while let Some(cmd) = rx.recv().await {
                    match cmd {
                        SyncCommand::SignIn { email, password } => {
                            match api.sign_in(&email, &password).await {
                                Ok(session) => {
                                    let _ = db.set_session(Some(&session));
                                    cb(SyncEvent::AuthOk {
                                        email: session.email,
                                    });
                                }
                                Err(err) => cb(SyncEvent::AuthError(err)),
                            }
                        }
                        SyncCommand::SignUp { email, password } => {
                            match api.sign_up(&email, &password).await {
                                Ok(Some(session)) => {
                                    let _ = db.set_session(Some(&session));
                                    cb(SyncEvent::AuthOk {
                                        email: session.email,
                                    });
                                }
                                Ok(None) => cb(SyncEvent::AuthNotice(
                                    "Account creato. Controlla l'email per confermare prima di accedere.".to_string(),
                                )),
                                Err(err) => cb(SyncEvent::AuthError(err)),
                            }
                        }
                        SyncCommand::ResetPassword { email } => {
                            match api.reset_password(&email).await {
                                Ok(()) => cb(SyncEvent::AuthNotice(
                                    "Link di recupero inviato alla tua email.".to_string(),
                                )),
                                Err(err) => cb(SyncEvent::AuthError(err)),
                            }
                        }
                        SyncCommand::FlushAndPull { date_key } => {
                            if !api.is_configured() {
                                continue;
                            }
                            let Some(mut session) = db.get_session() else {
                                continue;
                            };
                            if session.mode != "supabase" {
                                continue;
                            }

                            // Refresh token se vicino alla scadenza
                            let now_unix = jiff::Timestamp::now().as_second();
                            if session.expires_at_unix - now_unix < 120 {
                                if let Some(ref rt_tok) = session.refresh_token {
                                    if let Ok(fresh) = api.refresh_session(rt_tok, &session.email).await {
                                        let _ = db.set_session(Some(&fresh));
                                        session = fresh;
                                    }
                                }
                            }

                            let Some(token) = session.access_token.clone() else {
                                continue;
                            };

                            // 1. Svuota coda azioni offline in ordine FIFO
                            let queue = db.list_sync_queue().unwrap_or_default();
                            let mut pushed = 0usize;
                            for item in queue {
                                match api
                                    .execute_queued(&token, &item.method, &item.path, item.body_json.as_deref())
                                    .await
                                {
                                    Ok(()) => {
                                        let _ = db.remove_sync_item(item.id);
                                        pushed += 1;
                                    }
                                    Err(err) => {
                                        cb(SyncEvent::SyncOffline(format!("Sync rimandata: {err}")));
                                        break;
                                    }
                                }
                            }

                            // 2. Scarica stato fresco solo se coda vuota (evita di sovrascrivere modifiche locali in attesa)
                            if db.pending_sync_count() == 0 {
                                if let Ok(today_state) = api.fetch_today_state(&token, &date_key).await {
                                    let _ = db.apply_remote_today_state(&today_state);
                                }
                                if let Ok(pods_payload) = api.fetch_pods(&token).await {
                                    let _ = db.apply_remote_pods(&pods_payload);
                                }
                            }

                            cb(SyncEvent::Synced {
                                pending: db.pending_sync_count(),
                                message: if pushed > 0 {
                                    Some(format!("{pushed} azioni sincronizzate"))
                                } else {
                                    None
                                },
                            });
                        }
                        SyncCommand::PullHistory { query } => {
                            let Some(session) = db.get_session() else { continue };
                            if session.mode != "supabase" {
                                continue;
                            }
                            if let Some(token) = session.access_token {
                                if api.fetch_history(&token, &query).await.is_ok() {
                                    cb(SyncEvent::HistoryLoaded);
                                }
                            }
                        }
                    }
                }
            });
        })
        .expect("Impossibile creare thread di sincronizzazione");

    tx
}
