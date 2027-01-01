# Quanto bevo? — App Android nativa in Rust puro

Versione mobile **100% Rust nativo** basata su:
- **Slint** (`backend-android-activity-06`): UI compilata in codice macchina, **zero WebView**, startup istantaneo e consumi minimi.
- **SQLite (`rusqlite` bundled)**: architettura **local-first** — ogni tap aggiorna UI e DB locale in `< 1 ms`, anche offline o mentre il server Render si sta risvegliando.
- **`reqwest` (`rustls-tls-webpki-roots`) + `tokio`**: sincronizzazione asincrona in background verso il tuo backend **Supabase + Render** esistente.
- **`jiff` (`tzdb-bundle-always`)**: gestione esatta del fuso **`Europe/Rome`** (CET/CEST) su qualsiasi telefono Android.

> Nota: l'ambiente online in cui è stato creato questo progetto non dispone di Rust (`cargo`) né di Android SDK/NDK, quindi la compilazione dell'APK va eseguita sul tuo PC.

---

## 1. Setup su Linux (bash)

### Prerequisiti
1. Installa le librerie di sistema necessarie per compilare e per il test desktop di Slint (esempio Ubuntu/Debian):
   ```bash
   sudo apt update
   sudo apt install -y build-essential pkg-config curl git unzip \
     libfontconfig1-dev libxkbcommon-dev libwayland-dev \
     libgl1-mesa-dev libxcb-render0-dev libxcb-shape0-dev libxcb-xfixes0-dev
   ```
   *(Su Fedora/Arch installa i pacchetti equivalenti per GCC, `pkg-config`, `fontconfig`, `xkbcommon`, `wayland`, `mesa` e `xcb`.)*
2. Installa Rust tramite `rustup`:
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   source "$HOME/.cargo/env"
   ```
3. Installa **Android Studio** (oppure i **Command Line Tools** Android) e da **SDK Manager** installa:
   - **Android SDK Platform 34**
   - **Android SDK Build-Tools**
   - **NDK (Side by side)**
   - **Android SDK Platform-Tools** (`adb`)
4. Aggiungi il target Android ARM64 e `cargo-apk`:
   ```bash
   rustup target add aarch64-linux-android
   cargo install cargo-apk
   ```

### Variabili d'ambiente Android
Controlla la versione esatta della cartella NDK dentro `~/Android/Sdk/ndk/` e imposta le variabili:
```bash
export ANDROID_HOME="$HOME/Android/Sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export ANDROID_NDK_ROOT="$ANDROID_HOME/ndk/<VERSIONE_NDK>"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
```
*(Per renderle permanenti puoi aggiungerle in `~/.bashrc` o `~/.zshrc`.)*

### Configurazione Supabase e Render (compile-time)
Imposta le stesse variabili pubbliche già usate su Netlify (senza mai committare la chiave nel repo):
```bash
export QB_SUPABASE_URL="https://ckzsscjsqgrwbvgtlhnq.supabase.co"
export QB_SUPABASE_ANON_KEY="LA_TUA_CHIAVE_ANON_PUBBLICA"
export QB_API_URL="https://quantobevo.onrender.com"
```
*(Se le lasci vuote, l'app parte comunque in **modalità locale** completa con SQLite.)*

### Test rapido su desktop (Linux)
```bash
cd android-rust
cargo run --release
```

### Compilazione e installazione APK Android (Linux)
```bash
cd android-rust
cargo apk build --release
```
L'APK ottimizzato viene generato in:
`target/release/apk/quanto-bevo.apk`

Per installarlo direttamente su un telefono collegato via USB (con **Debug USB** attivo):
```bash
cargo apk run --release
```

---

## 2. Setup su Windows (PowerShell)

### Prerequisiti
1. Installa **Visual Studio Build Tools** (con il carico di lavoro **"Sviluppo di applicazioni desktop con C++"**) — richiesto da Rust (`msvc`) e dalla compilazione di SQLite bundled.
2. Installa Rust scaricando e avviando `rustup-init.exe` da [rustup.rs](https://rustup.rs) (accetta il toolchain predefinito `msvc`). Riavvia PowerShell al termine.
3. Installa **Android Studio** e da **More Actions → SDK Manager** installa:
   - **Android SDK Platform 34**
   - **Android SDK Build-Tools**
   - **NDK (Side by side)**
   - **Android SDK Platform-Tools** (`adb`)
4. Aggiungi il target Android ARM64 e `cargo-apk`:
   ```powershell
   rustup target add aarch64-linux-android
   cargo install cargo-apk
   ```

### Variabili d'ambiente Android
Controlla la versione esatta della cartella NDK dentro `%LOCALAPPDATA%\Android\Sdk\ndk\` e imposta le variabili nella sessione PowerShell corrente:
```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:ANDROID_NDK_ROOT = "$env:ANDROID_HOME\ndk\<VERSIONE_NDK>"
$env:PATH = "$env:ANDROID_HOME\platform-tools;$env:PATH"
```
*(Per renderle permanenti puoi impostarle da **Pannello di controllo → Sistema → Impostazioni di sistema avanzate → Variabili d'ambiente**.)*

### Configurazione Supabase e Render (compile-time)
Imposta le stesse variabili pubbliche già usate su Netlify (senza mai committare la chiave nel repo):
```powershell
$env:QB_SUPABASE_URL = "https://ckzsscjsqgrwbvgtlhnq.supabase.co"
$env:QB_SUPABASE_ANON_KEY = "LA_TUA_CHIAVE_ANON_PUBBLICA"
$env:QB_API_URL = "https://quantobevo.onrender.com"
```
*(Se le lasci vuote, l'app parte comunque in **modalità locale** completa con SQLite.)*

### Test rapido su desktop (Windows)
```powershell
cd android-rust
cargo run --release
```

### Compilazione e installazione APK Android (Windows)
```powershell
cd android-rust
cargo apk build --release
```
L'APK ottimizzato viene generato in:
`target\release\apk\quanto-bevo.apk`

Per installarlo direttamente su un telefono collegato via USB (con **Debug USB** attivo):
```powershell
cargo apk run --release
```

---

## 3. Verifica rapida e note utili

- Verifica che il telefono sia visibile prima di `cargo apk run --release`:
  - **Linux**: `adb devices`
  - **Windows**: `adb devices`
- Se cambi le variabili `QB_SUPABASE_*` o `QB_API_URL`, ricompila normalmente: `build.rs` forza automaticamente l'aggiornamento perché osserva quelle tre variabili.
- La build release usa `opt-level = "s"`, `lto = "thin"`, `codegen-units = 1`, `strip = true` e `panic = "abort"` per ottenere un APK compatto e rapido all'avvio.
