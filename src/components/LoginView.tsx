import { useState, type FormEvent } from 'react';
import { Droplets, Eye, EyeOff, Moon, Sun, Wind } from 'lucide-react';

interface LoginViewProps {
  supabaseConfigured: boolean;
  isLoading: boolean;
  error: string | null;
  notice: string | null;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onClearMessages: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (email: string, password: string, name: string) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onEnterLocalMode: () => void;
}

export function LoginView({
  supabaseConfigured,
  isLoading,
  error,
  notice,
  theme,
  onToggleTheme,
  onClearMessages,
  onEmailSignIn,
  onEmailSignUp,
  onResetPassword,
  onEnterLocalMode,
}: LoginViewProps) {
  const [authMode, setAuthMode] = useState<'signin' | 'signup' | 'reset'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayError = localError || error;

  function switchMode(next: 'signin' | 'signup' | 'reset') {
    setAuthMode(next);
    setLocalError(null);
    onClearMessages();
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);
    onClearMessages();

    if (!supabaseConfigured) return;

    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setLocalError('Inserisci un indirizzo email valido.');
      return;
    }

    if (authMode === 'reset') {
      await onResetPassword(cleanEmail);
      return;
    }

    if (password.length < 6) {
      setLocalError('La password deve contenere almeno 6 caratteri.');
      return;
    }

    if (authMode === 'signin') {
      await onEmailSignIn(cleanEmail, password);
    } else {
      await onEmailSignUp(cleanEmail, password, name.trim());
    }
  }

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

      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-10">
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

          {/* Right email/password auth card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 shadow-sm">
              {authMode !== 'reset' && (
                <div className="flex items-center gap-1 p-1 mb-6 bg-slate-100 dark:bg-slate-800/80 rounded-xl">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className={`flex-1 min-h-[38px] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      authMode === 'signin'
                        ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Accedi
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className={`flex-1 min-h-[38px] text-sm font-semibold rounded-lg transition-colors whitespace-nowrap ${
                      authMode === 'signup'
                        ? 'bg-white dark:bg-[#111923] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    Registrati
                  </button>
                </div>
              )}

              <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-50">
                {authMode === 'signin'
                  ? 'Bentornato'
                  : authMode === 'signup'
                    ? 'Crea il tuo account'
                    : 'Recupera password'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {!supabaseConfigured
                  ? 'Collega Supabase per attivare l’accesso con email e password.'
                  : authMode === 'signin'
                    ? 'Accedi con email e password per ritrovare i tuoi dati.'
                    : authMode === 'signup'
                      ? 'I tuoi dati restano privati e salvati sul cloud Supabase.'
                      : 'Ti invieremo un link per impostare una nuova password.'}
              </p>

              {displayError && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-sm text-rose-800 dark:text-rose-200"
                >
                  {displayError}
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className="mt-4 rounded-xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-900 px-3.5 py-2.5 text-sm text-teal-800 dark:text-teal-200"
                >
                  {notice}
                </div>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4" noValidate>
                {authMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Nome (facoltativo)
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      autoComplete="name"
                      disabled={!supabaseConfigured || isLoading}
                      placeholder="Es. Simone"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:opacity-60"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    disabled={!supabaseConfigured || isLoading}
                    placeholder="nome@esempio.it"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (localError) setLocalError(null);
                    }}
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:opacity-60"
                  />
                </div>

                {authMode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                      >
                        Password
                      </label>
                      {authMode === 'signin' && supabaseConfigured && (
                        <button
                          type="button"
                          onClick={() => switchMode('reset')}
                          className="text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline underline-offset-2"
                        >
                          Password dimenticata?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        id="auth-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                        required
                        disabled={!supabaseConfigured || isLoading}
                        placeholder="Almeno 6 caratteri"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        className="w-full min-h-[46px] pl-3.5 pr-12 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        disabled={!supabaseConfigured}
                        aria-label={showPassword ? 'Nascondi password' : 'Mostra password'}
                        className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 disabled:opacity-40"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!supabaseConfigured || isLoading}
                  className={`w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111923] ${
                    supabaseConfigured
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white'
                      : 'bg-slate-100 dark:bg-slate-800/70 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {isLoading
                    ? authMode === 'signin'
                      ? 'Accesso in corso…'
                      : authMode === 'signup'
                        ? 'Registrazione in corso…'
                        : 'Invio link…'
                    : authMode === 'signin'
                      ? 'Accedi'
                      : authMode === 'signup'
                        ? 'Crea account'
                        : 'Invia link di recupero'}
                </button>

                {authMode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="w-full min-h-[42px] px-4 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Torna all’accesso
                  </button>
                )}
              </form>

              {!supabaseConfigured && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={onEnterLocalMode}
                    className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111923]"
                  >
                    Usa modalità locale
                  </button>
                </div>
              )}

              <p className="mt-5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {supabaseConfigured
                  ? 'Fuso orario giornate: Europe/Rome. Nessun dato viene condiviso con terzi.'
                  : 'In modalità locale i dati restano salvati in questo browser (nessun dato fittizio precaricato). Consulta SETUP.md per collegare Supabase.'}
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
