use reqwest::{Client, Method};
use serde::Deserialize;
use serde_json::json;
use std::time::Duration;

use crate::models::{AppConfig, AuthSession, HistoryPayload, PodsPayload, TodayState, UserPreferences};

#[derive(Clone)]
pub struct CloudApi {
    client: Client,
    config: AppConfig,
}

#[derive(Debug, Deserialize)]
struct SupabaseAuthResponse {
    access_token: String,
    refresh_token: String,
    expires_in: Option<i64>,
    user: SupabaseUser,
}

#[derive(Debug, Deserialize)]
struct SupabaseUser {
    id: String,
    email: Option<String>,
}

impl CloudApi {
    pub fn new(config: AppConfig) -> Self {
        let client = Client::builder()
            .timeout(Duration::from_secs(20))
            .connect_timeout(Duration::from_secs(8))
            .build()
            .expect("Impossibile creare client HTTP reqwest");
        Self { client, config }
    }

    pub fn is_configured(&self) -> bool {
        self.config.is_cloud_configured()
    }

    pub async fn sign_in(&self, email: &str, password: &str) -> Result<AuthSession, String> {
        let url = format!("{}/auth/v1/token?grant_type=password", self.config.supabase_url);
        let resp = self
            .client
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .json(&json!({ "email": email, "password": password }))
            .send()
            .await
            .map_err(|e| format!("Errore di rete: {e}"))?;

        if !resp.status().is_success() {
            return Err("Email o password non corretti.".to_string());
        }
        let body: SupabaseAuthResponse = resp
            .json()
            .await
            .map_err(|_| "Risposta autenticazione non valida.".to_string())?;
        let now_unix = jiff::Timestamp::now().as_second();
        Ok(AuthSession {
            mode: "supabase".to_string(),
            user_id: body.user.id,
            email: body.user.email.unwrap_or_else(|| email.to_string()),
            access_token: Some(body.access_token),
            refresh_token: Some(body.refresh_token),
            expires_at_unix: now_unix + body.expires_in.unwrap_or(3600),
        })
    }

    pub async fn sign_up(&self, email: &str, password: &str) -> Result<Option<AuthSession>, String> {
        let url = format!("{}/auth/v1/signup", self.config.supabase_url);
        let resp = self
            .client
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .json(&json!({ "email": email, "password": password }))
            .send()
            .await
            .map_err(|e| format!("Errore di rete: {e}"))?;

        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("Registrazione fallita: {text}"));
        }

        let val: serde_json::Value = resp.json().await.map_err(|_| "Risposta non valida.".to_string())?;
        if let (Some(access), Some(refresh), Some(uid)) = (
            val.get("access_token").and_then(|v| v.as_str()),
            val.get("refresh_token").and_then(|v| v.as_str()),
            val.get("user").and_then(|u| u.get("id")).and_then(|v| v.as_str()),
        ) {
            let now_unix = jiff::Timestamp::now().as_second();
            let exp = val.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
            return Ok(Some(AuthSession {
                mode: "supabase".to_string(),
                user_id: uid.to_string(),
                email: email.to_string(),
                access_token: Some(access.to_string()),
                refresh_token: Some(refresh.to_string()),
                expires_at_unix: now_unix + exp,
            }));
        }
        Ok(None)
    }

    pub async fn reset_password(&self, email: &str) -> Result<(), String> {
        let url = format!("{}/auth/v1/recover", self.config.supabase_url);
        let resp = self
            .client
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .json(&json!({ "email": email }))
            .send()
            .await
            .map_err(|e| format!("Errore di rete: {e}"))?;
        if !resp.status().is_success() {
            return Err("Impossibile inviare il link di recupero.".to_string());
        }
        Ok(())
    }

    pub async fn refresh_session(&self, refresh_token: &str, email: &str) -> Result<AuthSession, String> {
        let url = format!("{}/auth/v1/token?grant_type=refresh_token", self.config.supabase_url);
        let resp = self
            .client
            .post(&url)
            .header("apikey", &self.config.supabase_anon_key)
            .json(&json!({ "refresh_token": refresh_token }))
            .send()
            .await
            .map_err(|e| format!("Errore refresh sessione: {e}"))?;

        if !resp.status().is_success() {
            return Err("Sessione scaduta. Effettua nuovamente l'accesso.".to_string());
        }
        let body: SupabaseAuthResponse = resp
            .json()
            .await
            .map_err(|_| "Risposta refresh non valida.".to_string())?;
        let now_unix = jiff::Timestamp::now().as_second();
        Ok(AuthSession {
            mode: "supabase".to_string(),
            user_id: body.user.id,
            email: body.user.email.unwrap_or_else(|| email.to_string()),
            access_token: Some(body.access_token),
            refresh_token: Some(body.refresh_token),
            expires_at_unix: now_unix + body.expires_in.unwrap_or(3600),
        })
    }

    pub async fn execute_queued(
        &self,
        access_token: &str,
        method: &str,
        path: &str,
        body_json: Option<&str>,
    ) -> Result<(), String> {
        let http_method = match method {
            "POST" => Method::POST,
            "PUT" => Method::PUT,
            "PATCH" => Method::PATCH,
            "DELETE" => Method::DELETE,
            _ => Method::GET,
        };
        let url = format!("{}{}", self.config.api_url, path);
        let mut req = self
            .client
            .request(http_method, &url)
            .bearer_auth(access_token);
        if let Some(body) = body_json {
            req = req
                .header("Content-Type", "application/json")
                .body(body.to_string());
        }
        let resp = req.send().await.map_err(|e| format!("Errore sync: {e}"))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("HTTP {status}: {text}"));
        }
        Ok(())
    }

    pub async fn fetch_today_state(
        &self,
        access_token: &str,
        date_key: &str,
    ) -> Result<TodayState, String> {
        let url = format!("{}/api/state?date={}", self.config.api_url, date_key);
        let resp = self
            .client
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Errore caricamento stato: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        resp.json().await.map_err(|e| format!("JSON non valido: {e}"))
    }

    pub async fn fetch_pods(&self, access_token: &str) -> Result<PodsPayload, String> {
        let url = format!("{}/api/pods", self.config.api_url);
        let resp = self
            .client
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Errore caricamento pod: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        resp.json().await.map_err(|e| format!("JSON non valido: {e}"))
    }

    pub async fn fetch_history(
        &self,
        access_token: &str,
        query: &str,
    ) -> Result<HistoryPayload, String> {
        let url = if query.trim().is_empty() {
            format!("{}/api/history", self.config.api_url)
        } else {
            format!("{}/api/history?q={}", self.config.api_url, query.trim())
        };
        let resp = self
            .client
            .get(&url)
            .bearer_auth(access_token)
            .send()
            .await
            .map_err(|e| format!("Errore caricamento storico: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        resp.json().await.map_err(|e| format!("JSON non valido: {e}"))
    }

    pub async fn save_preferences(
        &self,
        access_token: &str,
        prefs: &UserPreferences,
    ) -> Result<(), String> {
        let url = format!("{}/api/preferences", self.config.api_url);
        let resp = self
            .client
            .patch(&url)
            .bearer_auth(access_token)
            .json(prefs)
            .send()
            .await
            .map_err(|e| format!("Errore preferenze: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status()));
        }
        Ok(())
    }
}
