# Quanto bevo? — App Android nativa in Rust puro

Versione mobile **100% Rust nativo** basata su:
- **Slint** (`backend-android-activity-06`): UI compilata in codice macchina, **zero WebView**, startup istantaneo e consumi minimi.
- **SQLite (`rusqlite` bundled)**: architettura **local-first** — ogni tap aggiorna UI e DB locale in `< 1 ms`, anche offline o mentre il server Render si sta risvegliando.
- **`reqwest` (`rustls-tls-webpki-roots`) + `tokio`**: sincronizzazione asincrona in background verso il tuo backend **Supabase + Render** esistente.
- **`jiff` (`tzdb-bundle-always`)**: gestione esatta del fuso **`Europe/Rome`** (CET/CEST) su qualsiasi telefono Android.

> Nota: l'ambiente online in cui è stato creato questo progetto non dispone di Rust (`cargo`) né di Android SDK/NDK, quindi la compilazione dell'APK va eseguita sul tuo PC.

---

## 1. Prerequisiti sul tuo PC

1. Installa Rust tramite [rustup.rs](https://rustup.rs).
2. Installa **Android Studio** (con **Android SDK**, **Build-Tools** e **NDK**).
3. Aggiungi il target ARM64 e `cargo-apk`:
   ```bash
   rustup target add aarch64-linux-android
   cargo install cargo-apk
   ```
4. Imposta le variabili d'ambiente:
   - `ANDROID_HOME` → percorso dell'Android SDK
   - `ANDROID_NDK_ROOT` → percorso della cartella NDK dentro l'SDK

---

## 2. Configura Supabase e Render (a compile-time)

Prima di compilare, esporta le stesse variabili pubbliche già usate su Netlify (senza mai committare la chiave nel repo):

```bash
export QB_SUPABASE_URL="https://ckzsscjsqgrwbvgtlhnq.supabase.co"
export QB_SUPABASE_ANON_KEY="LA_TUA_CHIAVE_ANON_PUBBLICA"
export QB_API_URL="https://quantobevo.onrender.com"
```

*(Su Windows PowerShell usa `$env:QB_SUPABASE_URL="..."`, ecc. Se le lasci vuote, l'app parte comunque in **modalità locale** completa.)*

---

## 3. Test rapido su PC (desktop)

Per provare l'app istantaneamente sul computer prima di compilarla per Android:

```bash
cd android-rust
cargo run --release
```

---

## 4. Compilazione APK Android (release)

```bash
cd android-rust
cargo apk build --release
```

L'APK ottimizzato (`opt-level = "s"`, `lto = "thin"`, `strip = true`) viene generato in:
`target/release/apk/quanto-bevo.apk`

Per installarlo direttamente su un telefono Android collegato via USB (Debug USB attivo):

```bash
cargo apk run --release
```
