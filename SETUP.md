# Guida di configurazione — Quanto bevo?

Questa guida spiega passo passo come configurare **Supabase**, **Google OAuth**, **Render** (backend API) e **Netlify** (frontend).

---

## 1. Configurazione Supabase (Database + Auth)

1. Crea un nuovo progetto su [supabase.com](https://supabase.com) (consigliata regione **Central EU / Frankfurt** per latenza minima dall'Italia).
2. Vai su **SQL Editor → New query**, incolla l'intero contenuto di `supabase/migrations/001_init.sql` ed esegui la query.
   - Questo crea le tabelle `profiles`, `water_logs`, `pods` e `pod_logs`.
   - Abilita **Row Level Security (RLS)** su tutte le tabelle (ogni utente accede solo ai propri dati).
   - Crea il trigger automatico per il fuso orario `Europe/Rome` e il primo pod alla registrazione.
   - Crea la funzione atomica `change_active_pod` per cambiare pod senza perdere lo storico.
3. Esegui nello stesso modo anche `supabase/migrations/002_features.sql` per attivare le funzioni estese (obiettivi e bottoni rapidi personalizzati, note giornaliere, scorta pod, valutazioni e statistiche per gusto, riapertura pod ed eliminazione account).
4. Annota da **Project Settings → API**:
   - `Project URL` (es. `https://abcdef.supabase.co`)
   - `anon / public key` (non serve e **non** va mai esposta la `service_role` key nel frontend).

### Accesso con Email e Password su Supabase

1. Su Supabase vai su **Authentication → Providers → Email** e verifica che sia abilitato (di default è già attivo).
2. *(Facoltativo, per uso personale veloce)*: se non vuoi dover cliccare sul link di conferma email ad ogni registrazione, puoi disattivare **Confirm email** nelle impostazioni di Email.
3. In Supabase **Authentication → URL Configuration**:
   - **Site URL**: `https://<tuo-sito>.netlify.app`
   - **Redirect URLs**: aggiungi `https://<tuo-sito>.netlify.app/**` e (per sviluppo locale) `http://localhost:3000/**`.

*(Quando vorrai in futuro, potrai riattivare Google OAuth dallo stesso pannello di Supabase senza cambiare database o API.)*

---

## 2. Configurazione Render (Backend Express)

1. Crea un **Web Service** su [render.com](https://render.com) collegando questo repository (oppure importa `render.yaml`).
2. Impostazioni consigliate:
   - **Runtime**: Node
   - **Build Command**: `npm install --include=dev && npm run build`
   - **Start Command**: `node dist/server.js`
   - **Health Check Path**: `/api/health`
3. Variabili d'ambiente su Render (**Environment**):
   - `NODE_ENV` = `production`
   - `SUPABASE_URL` = il tuo `Project URL` di Supabase
   - `SUPABASE_ANON_KEY` = la tua chiave pubblica `anon` di Supabase
   - `ALLOWED_ORIGINS` = `https://<tuo-sito>.netlify.app` (eventualmente separato da virgola se hai più domini)
4. Al termine del deploy annota l'URL pubblico del backend (es. `https://quanto-bevo-api.onrender.com`).

> Nota di sicurezza: il backend verifica il token JWT di Google/Supabase su ogni richiesta `/api/*` e inoltra la richiesta a PostgreSQL usando l'identità dell'utente, così le policy RLS di Supabase sono sempre attive.

---

## 3. Configurazione Netlify (Frontend React/Vite)

1. Crea un nuovo sito su [netlify.com](https://netlify.com) collegando il repository.
   - `netlify.toml` imposta automaticamente `npm run build`, la cartella `dist`, il fallback SPA e gli header di sicurezza.
2. Variabili d'ambiente su Netlify (**Site configuration → Environment variables**):
   - `VITE_SUPABASE_URL` = il tuo `Project URL` di Supabase
   - `VITE_SUPABASE_ANON_KEY` = la tua chiave pubblica `anon` di Supabase
   - `VITE_API_URL` = l'URL pubblico del backend su Render (es. `https://quanto-bevo-api.onrender.com`, **senza** slash finale)
3. Avvia il deploy (o **Trigger deploy → Clear cache and deploy** dopo aver salvato le variabili).

---

## 4. Sviluppo e anteprima locale (App Web)

1. Copia `.env.example` in `.env` e inserisci i valori di Supabase.
   - Lascia `VITE_API_URL=""` quando esegui frontend e backend insieme sullo stesso server Express (`npm run dev`).
   - Se le variabili Supabase non sono ancora configurate, la schermata iniziale offre la **modalità locale** (salvataggio nel browser, nessun dato fittizio precaricato) per provare immediatamente tutte le funzioni dell'app.

### Linux (bash)
```bash
cp .env.example .env
npm install
npm run dev
```
*(Per verificare la build di produzione in locale: `npm run build && npm run start`.)*

### Windows (PowerShell)
```powershell
Copy-Item .env.example .env
npm install
npm run dev
```
*(Per verificare la build di produzione in locale: `npm run build; npm run start`.)*

---

## 5. App Android / Desktop nativa in Rust puro

Per compilare o testare la versione nativa in Rust (`android-rust/`) con istruzioni separate per **Linux** e **Windows**, consulta `android-rust/README.md`.

