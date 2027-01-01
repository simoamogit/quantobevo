use jiff::{civil::Date, tz::TimeZone, Timestamp, ToSpan};

pub const ROME_TZ_NAME: &str = "Europe/Rome";

fn rome_tz() -> TimeZone {
    TimeZone::get(ROME_TZ_NAME).expect("IANA timezone Europe/Rome deve essere disponibile")
}

/// Ritorna il timestamp attuale in formato ISO-8601 UTC (`...Z`).
pub fn now_utc_iso() -> String {
    Timestamp::now().to_string()
}

/// Ritorna la data di oggi nel fuso `Europe/Rome` (`YYYY-MM-DD`).
pub fn today_rome_key() -> String {
    Timestamp::now()
        .to_zoned(rome_tz())
        .date()
        .to_string()
}

/// Converte un timestamp ISO UTC nella data `YYYY-MM-DD` in `Europe/Rome`.
pub fn iso_to_rome_date_key(iso: &str) -> String {
    match iso.parse::<Timestamp>() {
        Ok(ts) => ts.to_zoned(rome_tz()).date().to_string(),
        Err(_) => today_rome_key(),
    }
}

/// Formatta l'orario `HH:mm` in `Europe/Rome` da una stringa ISO UTC.
pub fn format_rome_hhmm(iso: &str) -> String {
    match iso.parse::<Timestamp>() {
        Ok(ts) => {
            let t = ts.to_zoned(rome_tz()).time();
            format!("{:02}:{:02}", t.hour(), t.minute())
        }
        Err(_) => "--:--".to_string(),
    }
}

/// Ritorna l'ora corrente in `Europe/Rome` come float (es. `14.5` per le 14:30).
pub fn current_rome_hour_float() -> f64 {
    let t = Timestamp::now().to_zoned(rome_tz()).time();
    f64::from(t.hour()) + f64::from(t.minute()) / 60.0
}

/// Sposta una data `YYYY-MM-DD` di `delta_days` giorni.
pub fn shift_date_key(date_key: &str, delta_days: i32) -> String {
    match date_key.parse::<Date>() {
        Ok(d) => d
            .checked_add(delta_days.days())
            .map(|x| x.to_string())
            .unwrap_or_else(|_| date_key.to_string()),
        Err(_) => today_rome_key(),
    }
}

/// Costruisce un timestamp ISO UTC corrispondente alla data `date_key` e all'orario corrente in `Europe/Rome`.
pub fn iso_for_date_at_current_rome_time(date_key: &str) -> String {
    let today = today_rome_key();
    if date_key == today {
        return now_utc_iso();
    }
    let tz = rome_tz();
    let now_time = Timestamp::now().to_zoned(tz.clone()).time();
    match date_key.parse::<Date>() {
        Ok(d) => d
            .to_datetime(now_time)
            .to_zoned(tz)
            .map(|z| z.timestamp().to_string())
            .unwrap_or_else(|_| now_utc_iso()),
        Err(_) => now_utc_iso(),
    }
}

/// Formatta `YYYY-MM-DD` in etichetta italiana sintetica (`Oggi`, `Ieri`, `26 dic`).
pub fn format_day_heading(date_key: &str) -> String {
    let today = today_rome_key();
    if date_key == today {
        return "Oggi".to_string();
    }
    if date_key == shift_date_key(&today, -1) {
        return "Ieri".to_string();
    }
    format_short_date(date_key)
}

pub fn format_short_date(date_key: &str) -> String {
    const MONTHS: [&str; 12] = [
        "gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic",
    ];
    match date_key.parse::<Date>() {
        Ok(d) => {
            let m = usize::from(d.month().unsigned_abs().saturating_sub(1)).min(11);
            format!("{} {}", d.day(), MONTHS[m])
        }
        Err(_) => date_key.to_string(),
    }
}

pub fn weekday_short_it(date_key: &str) -> String {
    match date_key.parse::<Date>() {
        Ok(d) => match d.weekday().to_monday_zero_offset() {
            0 => "Lun",
            1 => "Mar",
            2 => "Mer",
            3 => "Gio",
            4 => "Ven",
            5 => "Sab",
            _ => "Dom",
        }
        .to_string(),
        Err(_) => String::new(),
    }
}

pub fn format_duration_it(hours: f64) -> String {
    if !hours.is_finite() || hours <= 0.0 {
        return "Appena iniziato".to_string();
    }
    let total_minutes = (hours * 60.0).round() as i64;
    if total_minutes < 60 {
        return if total_minutes <= 1 {
            "1 minuto".to_string()
        } else {
            format!("{total_minutes} minuti")
        };
    }
    let whole_hours = total_minutes / 60;
    if whole_hours < 24 {
        return if whole_hours == 1 {
            "1 ora".to_string()
        } else {
            format!("{whole_hours} ore")
        };
    }
    let days = whole_hours / 24;
    let rem_hours = whole_hours % 24;
    let days_label = if days == 1 {
        "1 giorno".to_string()
    } else {
        format!("{days} giorni")
    };
    if rem_hours == 0 {
        days_label
    } else if rem_hours == 1 {
        format!("{days_label} e 1 ora")
    } else {
        format!("{days_label} e {rem_hours} ore")
    }
}

pub fn hours_between_iso(start_iso: &str, end_iso: Option<&str>) -> f64 {
    let Ok(start) = start_iso.parse::<Timestamp>() else {
        return 0.0;
    };
    let end = match end_iso.and_then(|s| s.parse::<Timestamp>().ok()) {
        Some(ts) => ts,
        None => Timestamp::now(),
    };
    let secs = end.as_second() - start.as_second();
    if secs <= 0 {
        0.0
    } else {
        secs as f64 / 3600.0
    }
}

pub fn format_ml(ml: i32) -> String {
    format!("{ml} ml")
}

pub fn format_liters(ml: i32) -> String {
    let liters = ml as f64 / 1000.0;
    format!("{:.2} L", liters).replace('.', ",")
}
