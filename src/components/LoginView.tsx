import { Droplets, Moon, Sun, Wind } from 'lucide-react';

interface LoginViewProps {
  supabaseConfigured: boolean;
  isLoading: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onGoogleLogin: () => void;
  onEnterLocalMode: () => void;
}

export function LoginView({
  supabaseConfigured,
  isLoading,
  error,
  theme,
  onToggleTheme,
  onGoogleLogin,
  onEnterLocalMode,
}: LoginViewProps) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <span className="text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          Quanto bevo?
        </span>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
        >
          {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Left editorial intro */}
          <div className="lg:col-span-7 space-y-6">
            <h1 className="text-[clamp(2rem,4vw,3.1rem)] font-bold tracking-tight leading-[1.08] text-slate-900 dark:text-slate-50 [text-wrap:balance]">
              Acqua di ogni giorno e pod Air Up, in un solo sguardo.
            </h1>
            <p className="text-base sm:text-lg leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
              Un tracker personale essenziale per segnare al volo quanto bevi, seguire il consumo del pod in uso e conservare lo storico giorno per giorno.
            </p>

            <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400">
                  <Droplets className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Acqua giornaliera
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Aggiungi quantità rapide con un solo tap o inserisci i ml esatti.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-400">
                  <Wind className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Contatore pod separato
                  </h2>
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                    Tieni traccia di durata e consumo di ogni pod senza perdere lo storico.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right auth card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
              <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                Accedi al tuo diario
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                {supabaseConfigured
                  ? 'I tuoi dati restano privati e sincronizzati su tutti i tuoi dispositivi.'
                  : 'Collega il tuo progetto Supabase per attivare il login con Google e la sincronizzazione cloud.'}
              </p>

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-sm text-rose-800 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              <div className="mt-6 space-y-3">
                <button
                  type="button"
                  onClick={onGoogleLogin}
                  disabled={!supabaseConfigured || isLoading}
                  className={`w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold flex items-center justify-center gap-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111923] ${
                    supabaseConfigured
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1Z"
                      opacity={supabaseConfigured ? '1' : '0.45'}
                    />
                    <path
                      fill="currentColor"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23Z"
                      opacity={supabaseConfigured ? '0.85' : '0.35'}
                    />
                    <path
                      fill="currentColor"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A10.97 10.97 0 0 0 1 12c0 1.77.42 3.45 1.18 4.93l2.85-2.22.81-.62Z"
                      opacity={supabaseConfigured ? '0.7' : '0.25'}
                    />
                    <path
                      fill="currentColor"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
                      opacity={supabaseConfigured ? '0.9' : '0.4'}
                    />
                  </svg>
                  <span>{isLoading ? 'Accesso in corso…' : 'Accedi con Google'}</span>
                </button>

                {!supabaseConfigured && (
                  <button
                    type="button"
                    onClick={onEnterLocalMode}
                    className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111923]"
                  >
                    Usa modalità locale
                  </button>
                )}
              </div>

              <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {supabaseConfigured
                  ? 'Fuso orario giornate: Europe/Rome. Nessun dato viene condiviso con terzi.'
                  : 'In modalità locale i dati restano salvati in questo browser (nessun dato fittizio precaricato). Consulta SETUP.md per attivare Google e Supabase.'}
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
