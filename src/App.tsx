import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader } from './components/AppHeader';
import { LoginView } from './components/LoginView';
import { TodayView } from './components/TodayView';
import { HistoryView } from './components/HistoryView';
import { PodsView } from './components/PodsView';
import {
  AmountModal,
  ChangePodModal,
  ConfirmDeleteModal,
  DayDetailModal,
  RenamePodModal,
} from './components/Modals';
import { getSupabaseClient, isSupabaseConfigured } from './services/supabase';
import { localTrackerClient, remoteTrackerClient } from './services/dataClient';
import { generateClientId } from './utils/tracker';
import { formatMl } from './utils/validation';
import { toRomeDateKey } from './utils/romeDate';
import type {
  AppTab,
  AuthUser,
  DayDetail,
  DaySummary,
  PodLog,
  PodSummary,
  TodayState,
  WaterLog,
} from './types';

const THEME_STORAGE_KEY = 'quanto_bevo_theme';
const LOCAL_SESSION_KEY = 'quanto_bevo_local_active';

type ActiveModal =
  | { type: 'add-water' }
  | { type: 'add-pod' }
  | { type: 'edit-water'; log: WaterLog }
  | { type: 'edit-pod'; log: PodLog }
  | { type: 'delete-water'; log: WaterLog }
  | { type: 'delete-pod'; log: PodLog }
  | { type: 'change-pod' }
  | { type: 'rename-pod'; pod: PodSummary }
  | { type: 'day-detail'; dateKey: string }
  | null;

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error';
  undoAction?: () => Promise<void>;
}

const LOCAL_USER: AuthUser = {
  id: 'local',
  email: 'Locale',
  name: 'Modalità locale',
  mode: 'local',
};

function getInitialTheme(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('oggi');
  const [todayState, setTodayState] = useState<TodayState | null>(null);
  const [todayLoading, setTodayLoading] = useState(false);
  const [todayError, setTodayError] = useState<string | null>(null);

  const [historyDays, setHistoryDays] = useState<DaySummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const [pods, setPods] = useState<PodSummary[]>([]);
  const [podsLoading, setPodsLoading] = useState(false);
  const [podsError, setPodsError] = useState<string | null>(null);

  const [dayDetail, setDayDetail] = useState<DayDetail | null>(null);
  const [dayDetailLoading, setDayDetailLoading] = useState(false);
  const [dayDetailError, setDayDetailError] = useState<string | null>(null);

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const client = useMemo(
    () => (user?.mode === 'supabase' ? remoteTrackerClient : localTrackerClient),
    [user?.mode]
  );

  const showToast = useCallback(
    (text: string, tone: 'success' | 'error' = 'success', undoAction?: () => Promise<void>) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), text, tone, undoAction });
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, undoAction ? 4500 : 2800);
    },
    []
  );

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  // Initialize Supabase session or local mode
  useEffect(() => {
    let cancelled = false;
    const supabase = getSupabaseClient();

    if (!supabase) {
      const params = new URLSearchParams(window.location.search);
      const autostart = params.get('autostart') === '1';
      let savedLocal = false;
      try {
        savedLocal = localStorage.getItem(LOCAL_SESSION_KEY) === '1';
      } catch {
        savedLocal = false;
      }
      if (!cancelled) {
        if (autostart || savedLocal) {
          setUser(LOCAL_USER);
        }
        setAuthReady(true);
      }
      return;
    }

    supabase.auth.getSession().then(({ data, error }) => {
      if (cancelled) return;
      if (error) {
        setAuthError('Impossibile verificare la sessione corrente.');
      } else if (data.session?.user) {
        const u = data.session.user;
        setUser({
          id: u.id,
          email: u.email ?? '',
          name:
            (u.user_metadata?.full_name as string | undefined) ||
            (u.user_metadata?.name as string | undefined) ||
            u.email ||
            'Utente',
          avatar_url: (u.user_metadata?.avatar_url as string | undefined) ?? null,
          mode: 'supabase',
        });
      }
      setAuthReady(true);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled) return;
      if (session?.user) {
        const u = session.user;
        setUser({
          id: u.id,
          email: u.email ?? '',
          name:
            (u.user_metadata?.full_name as string | undefined) ||
            (u.user_metadata?.name as string | undefined) ||
            u.email ||
            'Utente',
          avatar_url: (u.user_metadata?.avatar_url as string | undefined) ?? null,
          mode: 'supabase',
        });
      } else {
        setUser(null);
        setTodayState(null);
        setHistoryDays([]);
        setPods([]);
      }
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const loadToday = useCallback(async () => {
    if (!user) return;
    setTodayLoading(true);
    setTodayError(null);
    try {
      const data = await client.getTodayState(toRomeDateKey());
      setTodayState(data);
    } catch (err) {
      setTodayError(err instanceof Error ? err.message : 'Errore nel caricamento dei dati di oggi.');
    } finally {
      setTodayLoading(false);
    }
  }, [client, user]);

  const loadHistory = useCallback(async () => {
    if (!user) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const days = await client.getHistory(90);
      setHistoryDays(days);
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Errore nel caricamento dello storico.');
    } finally {
      setHistoryLoading(false);
    }
  }, [client, user]);

  const loadPods = useCallback(async () => {
    if (!user) return;
    setPodsLoading(true);
    setPodsError(null);
    try {
      const list = await client.getPods();
      setPods(list);
    } catch (err) {
      setPodsError(err instanceof Error ? err.message : 'Errore nel caricamento dei pod.');
    } finally {
      setPodsLoading(false);
    }
  }, [client, user]);

  // Load initial data when signed in or switching tabs
  useEffect(() => {
    if (!user) return;
    if (activeTab === 'oggi') {
      void loadToday();
    } else if (activeTab === 'storico') {
      void loadHistory();
    } else if (activeTab === 'pod') {
      void loadPods();
    }
  }, [user, activeTab, loadToday, loadHistory, loadPods]);

  // Refresh cleanly when Europe/Rome day changes while tab stays open
  useEffect(() => {
    if (!user) return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const currentRomeDate = toRomeDateKey();
        if (todayState && todayState.local_date !== currentRomeDate) {
          void loadToday();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [user, todayState, loadToday]);

  function translateAuthError(message: string): string {
    const lower = message.toLowerCase();
    if (lower.includes('invalid login credentials')) {
      return 'Email o password non corretti.';
    }
    if (lower.includes('email not confirmed')) {
      return 'Conferma prima la tua email tramite il link che ti abbiamo inviato.';
    }
    if (lower.includes('user already registered') || lower.includes('already exists')) {
      return 'Esiste già un account con questa email. Prova ad accedere.';
    }
    if (lower.includes('password should be at least')) {
      return 'La password deve contenere almeno 6 caratteri.';
    }
    if (lower.includes('rate limit') || lower.includes('too many requests')) {
      return 'Troppi tentativi ravvicinati. Attendi qualche minuto e riprova.';
    }
    return message || 'Errore di autenticazione. Riprova.';
  }

  async function handleEmailSignIn(email: string, password: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    } catch (err) {
      setAuthError(
        translateAuthError(err instanceof Error ? err.message : 'Impossibile effettuare l’accesso.')
      );
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleEmailSignUp(email: string, password: string, name: string) {
    const supabase = getSupabaseClient();
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthNotice(null);
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: window.location.origin,
          ...(name ? { data: { full_name: name } } : {}),
        },
      });
      if (error) throw error;
      if (!data.session) {
        setAuthNotice(
          'Account creato. Controlla la tua email per confermare la registrazione prima di accedere.'
        );
      }
    } catch (err) {
      setAuthError(
        translateAuthError(err instanceof Error ? err.message : 'Impossibile completare la registrazione.')
      );
    } finally {
      setAuthLoading(false);
    }
  }

  function handleEnterLocalMode() {
    try {
      localStorage.setItem(LOCAL_SESSION_KEY, '1');
    } catch {
      // ignore
    }
    setActiveTab('oggi');
    setUser(LOCAL_USER);
  }

  async function handleSignOut() {
    const supabase = getSupabaseClient();
    if (user?.mode === 'supabase' && supabase) {
      await supabase.auth.signOut();
    }
    try {
      localStorage.removeItem(LOCAL_SESSION_KEY);
    } catch {
      // ignore
    }
    setUser(null);
    setTodayState(null);
    setHistoryDays([]);
    setPods([]);
    setActiveModal(null);
    setActiveTab('oggi');
  }

  async function handleAddWater(amount_ml: number, note: string | null = null) {
    setBusyAction('add-water');
    try {
      const created = await client.addWater({
        amount_ml,
        note,
        client_request_id: generateClientId(),
      });
      await loadToday();
      showToast(`+${formatMl(amount_ml)} di acqua aggiunti`, 'success', async () => {
        await client.deleteWater(created.id);
        await loadToday();
        showToast('Registrazione annullata');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile aggiungere acqua.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddPodLog(amount_ml: number, note: string | null = null) {
    setBusyAction('add-pod');
    try {
      const created = await client.addPodLog({
        amount_ml,
        note,
        client_request_id: generateClientId(),
      });
      await loadToday();
      showToast(`+${formatMl(amount_ml)} sul pod aggiunti`, 'success', async () => {
        await client.deletePodLog(created.id);
        await loadToday();
        showToast('Registrazione annullata');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile aggiornare il pod.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleChangePod(name: string | null) {
    setBusyAction('change-pod');
    try {
      const next = await client.changePod(name);
      await Promise.all([loadToday(), loadPods()]);
      showToast(`Nuovo pod attivo: ${next.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossibile cambiare il pod.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRenamePod(podId: string, name: string) {
    await client.renamePod(podId, name);
    await Promise.all([loadToday(), loadPods()]);
    showToast('Nome del pod aggiornato');
  }

  async function handleOpenDayDetail(dateKey: string) {
    setActiveModal({ type: 'day-detail', dateKey });
    setDayDetail(null);
    setDayDetailError(null);
    setDayDetailLoading(true);
    try {
      const detail = await client.getDayDetail(dateKey);
      setDayDetail(detail);
    } catch (err) {
      setDayDetailError(err instanceof Error ? err.message : 'Impossibile caricare la giornata.');
    } finally {
      setDayDetailLoading(false);
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FA] dark:bg-[#0B1117] text-sm text-slate-500 dark:text-slate-400">
        Caricamento…
      </div>
    );
  }

  if (!user) {
    return (
      <LoginView
        supabaseConfigured={isSupabaseConfigured}
        isLoading={authLoading}
        error={authError}
        notice={authNotice}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        onClearMessages={() => {
          setAuthError(null);
          setAuthNotice(null);
        }}
        onEmailSignIn={handleEmailSignIn}
        onEmailSignUp={handleEmailSignUp}
        onEnterLocalMode={handleEnterLocalMode}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      <AppHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        user={user}
        onSignOut={() => void handleSignOut()}
      />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-9 pb-24 md:pb-12">
        {activeTab === 'oggi' && (
          <>
            {todayLoading && !todayState ? (
              <div className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                Caricamento dati di oggi…
              </div>
            ) : todayError && !todayState ? (
              <div className="rounded-3xl bg-white dark:bg-[#111923] border border-rose-200 dark:border-rose-900/60 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <p className="text-sm text-rose-700 dark:text-rose-300">{todayError}</p>
                <button
                  type="button"
                  onClick={() => void loadToday()}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium"
                >
                  Riprova
                </button>
              </div>
            ) : todayState ? (
              <TodayView
                state={todayState}
                busyAction={busyAction}
                onQuickAddWater={(amount) => {
                  void handleAddWater(amount).catch(() => {});
                }}
                onQuickAddPod={(amount) => {
                  void handleAddPodLog(amount).catch(() => {});
                }}
                onOpenCustomWater={() => setActiveModal({ type: 'add-water' })}
                onOpenCustomPod={() => setActiveModal({ type: 'add-pod' })}
                onEditWater={(log) => setActiveModal({ type: 'edit-water', log })}
                onDeleteWater={(log) => setActiveModal({ type: 'delete-water', log })}
                onEditPod={(log) => setActiveModal({ type: 'edit-pod', log })}
                onDeletePod={(log) => setActiveModal({ type: 'delete-pod', log })}
                onOpenChangePod={() => setActiveModal({ type: 'change-pod' })}
                onOpenRenamePod={() => {
                  if (todayState.active_pod) {
                    setActiveModal({ type: 'rename-pod', pod: todayState.active_pod });
                  }
                }}
                onNavigateHistory={() => setActiveTab('storico')}
              />
            ) : null}
          </>
        )}

        {activeTab === 'storico' && (
          <HistoryView
            days={historyDays}
            loading={historyLoading}
            error={historyError}
            onSelectDay={(dateKey) => void handleOpenDayDetail(dateKey)}
            onRetry={() => void loadHistory()}
          />
        )}

        {activeTab === 'pod' && (
          <PodsView
            pods={pods}
            loading={podsLoading}
            error={podsError}
            onOpenChangePod={() => setActiveModal({ type: 'change-pod' })}
            onOpenRenamePod={(pod) => setActiveModal({ type: 'rename-pod', pod })}
            onRetry={() => void loadPods()}
          />
        )}
      </main>

      {/* Live feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] animate-qb-fade-up"
        >
          <div
            className={`flex items-center gap-3 px-4 py-2.5 rounded-2xl shadow-lg border text-sm font-medium ${
              toast.tone === 'error'
                ? 'bg-rose-700 text-white border-rose-600'
                : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
            }`}
          >
            <span className="truncate">{toast.text}</span>
            {toast.undoAction && (
              <button
                type="button"
                onClick={() => {
                  const fn = toast.undoAction;
                  setToast(null);
                  if (fn) void fn().catch(() => showToast('Impossibile annullare.', 'error'));
                }}
                className="text-sky-300 dark:text-sky-700 font-semibold underline underline-offset-2 whitespace-nowrap shrink-0"
              >
                Annulla
              </button>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {activeModal?.type === 'add-water' && (
        <AmountModal
          mode="create"
          kind="water"
          onClose={() => setActiveModal(null)}
          onSubmit={async ({ amount_ml, note }) => {
            await handleAddWater(amount_ml, note);
          }}
        />
      )}

      {activeModal?.type === 'add-pod' && (
        <AmountModal
          mode="create"
          kind="pod"
          podName={todayState?.active_pod?.name}
          onClose={() => setActiveModal(null)}
          onSubmit={async ({ amount_ml, note }) => {
            await handleAddPodLog(amount_ml, note);
          }}
        />
      )}

      {activeModal?.type === 'edit-water' && (
        <AmountModal
          mode="edit"
          kind="water"
          initialAmount={activeModal.log.amount_ml}
          initialNote={activeModal.log.note}
          onClose={() => setActiveModal(null)}
          onSubmit={async ({ amount_ml, note }) => {
            await client.updateWater(activeModal.log.id, { amount_ml, note });
            await loadToday();
            showToast('Registrazione acqua aggiornata');
          }}
        />
      )}

      {activeModal?.type === 'edit-pod' && (
        <AmountModal
          mode="edit"
          kind="pod"
          podName={activeModal.log.pod_name}
          initialAmount={activeModal.log.amount_ml}
          initialNote={activeModal.log.note}
          onClose={() => setActiveModal(null)}
          onSubmit={async ({ amount_ml, note }) => {
            await client.updatePodLog(activeModal.log.id, { amount_ml, note });
            await loadToday();
            showToast('Registrazione pod aggiornata');
          }}
        />
      )}

      {activeModal?.type === 'delete-water' && (
        <ConfirmDeleteModal
          label={`${formatMl(activeModal.log.amount_ml)} di acqua`}
          onClose={() => setActiveModal(null)}
          onConfirm={async () => {
            await client.deleteWater(activeModal.log.id);
            await loadToday();
            showToast('Registrazione acqua eliminata');
          }}
        />
      )}

      {activeModal?.type === 'delete-pod' && (
        <ConfirmDeleteModal
          label={`${formatMl(activeModal.log.amount_ml)} sul pod`}
          onClose={() => setActiveModal(null)}
          onConfirm={async () => {
            await client.deletePodLog(activeModal.log.id);
            await loadToday();
            showToast('Registrazione pod eliminata');
          }}
        />
      )}

      {activeModal?.type === 'change-pod' && (
        <ChangePodModal
          currentPod={todayState?.active_pod ?? pods.find((p) => p.is_active) ?? null}
          onClose={() => setActiveModal(null)}
          onConfirm={handleChangePod}
        />
      )}

      {activeModal?.type === 'rename-pod' && (
        <RenamePodModal
          pod={activeModal.pod}
          onClose={() => setActiveModal(null)}
          onConfirm={handleRenamePod}
        />
      )}

      {activeModal?.type === 'day-detail' && (
        <DayDetailModal
          detail={dayDetail}
          loading={dayDetailLoading}
          error={dayDetailError}
          onClose={() => setActiveModal(null)}
        />
      )}
    </div>
  );
}
