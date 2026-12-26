import { useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, KeyRound, LogOut, Smartphone, Trash2 } from 'lucide-react';
import type { AuthUser, UserPreferences } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  user: AuthUser;
  preferences: UserPreferences;
  onSavePreferences: (next: Partial<UserPreferences>) => Promise<{ migration_required?: boolean }>;
  onChangePassword: (newPassword: string) => Promise<void>;
  onDeleteAccount: (confirmation: string) => Promise<void>;
  onSignOut: () => void;
}

export function SettingsView({
  user,
  preferences,
  onSavePreferences,
  onChangePassword,
  onDeleteAccount,
  onSignOut,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(preferences.display_name);
  const [dailyGoal, setDailyGoal] = useState(String(preferences.daily_goal_ml));
  const [bottleMl, setBottleMl] = useState(String(preferences.bottle_ml));
  const [podTarget, setPodTarget] = useState(String(preferences.pod_target_ml));
  const [dayStart, setDayStart] = useState(String(preferences.day_start_hour));
  const [dayEnd, setDayEnd] = useState(String(preferences.day_end_hour));
  const [quickRaw, setQuickRaw] = useState(preferences.quick_amounts.join(', '));
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdMsg, setPwdMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(preferences.display_name);
    setDailyGoal(String(preferences.daily_goal_ml));
    setBottleMl(String(preferences.bottle_ml));
    setPodTarget(String(preferences.pod_target_ml));
    setDayStart(String(preferences.day_start_hour));
    setDayEnd(String(preferences.day_end_hour));
    setQuickRaw(preferences.quick_amounts.join(', '));
  }, [preferences]);

  async function handleSavePrefs(e: FormEvent) {
    e.preventDefault();
    setPrefsMsg(null);

    const parsedQuick = quickRaw
      .split(/[,;\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n >= 10 && n <= 5000);

    if (parsedQuick.length < 2) {
      setPrefsMsg({ text: 'Inserisci almeno 2 quantità rapide valide (es. 150, 250, 500, 750).', tone: 'err' });
      return;
    }

    const startH = Math.max(0, Math.min(22, Number(dayStart) || 8));
    const endH = Math.max(startH + 1, Math.min(23, Number(dayEnd) || 23));

    setSavingPrefs(true);
    try {
      const res = await onSavePreferences({
        display_name: displayName.trim(),
        daily_goal_ml: Math.max(250, Math.min(10000, Math.round(Number(dailyGoal) || 2000))),
        bottle_ml: Math.max(100, Math.min(3000, Math.round(Number(bottleMl) || 650))),
        pod_target_ml: Math.max(500, Math.min(20000, Math.round(Number(podTarget) || 5000))),
        day_start_hour: startH,
        day_end_hour: endH,
        quick_amounts: parsedQuick.slice(0, 6),
      });
      setPrefsMsg({
        text: res.migration_required
          ? 'Obiettivo base salvato. Esegui 002_features.sql su Supabase per salvare anche bottoni rapidi e soglia pod.'
          : 'Preferenze salvate.',
        tone: 'ok',
      });
    } catch (err) {
      setPrefsMsg({
        text: err instanceof Error ? err.message : 'Impossibile salvare le preferenze.',
        tone: 'err',
      });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setPwdMsg(null);
    if (newPassword.length < 6) {
      setPwdMsg({ text: 'La nuova password deve avere almeno 6 caratteri.', tone: 'err' });
      return;
    }
    setSavingPwd(true);
    try {
      await onChangePassword(newPassword);
      setNewPassword('');
      setPwdMsg({ text: 'Password aggiornata con successo.', tone: 'ok' });
    } catch (err) {
      setPwdMsg({
        text: err instanceof Error ? err.message : 'Impossibile aggiornare la password.',
        tone: 'err',
      });
    } finally {
      setSavingPwd(false);
    }
  }

  async function handleDeleteSubmit(e: FormEvent) {
    e.preventDefault();
    setDeleteError(null);
    if (deleteConfirm.trim() !== 'ELIMINA') {
      setDeleteError('Scrivi esattamente ELIMINA in maiuscolo per confermare.');
      return;
    }
    setDeleting(true);
    try {
      await onDeleteAccount(deleteConfirm.trim());
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Impossibile eliminare l’account.');
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
          Impostazioni
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Personalizza obiettivi, bottoni rapidi, app sul dispositivo e account.
        </p>
      </div>

      {/* Preferences form */}
      <form
        onSubmit={(e) => void handleSavePrefs(e)}
        className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-7 space-y-5 shadow-sm"
      >
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Obiettivi e bottoni rapidi
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pref-name" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nome visualizzato
            </label>
            <input
              id="pref-name"
              type="text"
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Es. Simone"
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="pref-goal" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Obiettivo giornaliero (ml)
            </label>
            <input
              id="pref-goal"
              type="number"
              min={250}
              max={10000}
              step={50}
              value={dailyGoal}
              onChange={(e) => setDailyGoal(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="pref-bottle" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Capacità borraccia Air Up (ml)
            </label>
            <input
              id="pref-bottle"
              type="number"
              min={100}
              max={3000}
              step={10}
              value={bottleMl}
              onChange={(e) => setBottleMl(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="pref-pod-target" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Soglia stimata per pod (ml)
            </label>
            <input
              id="pref-pod-target"
              type="number"
              min={500}
              max={20000}
              step={250}
              value={podTarget}
              onChange={(e) => setPodTarget(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label htmlFor="pref-start-hour" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Inizio fascia giornata (ora)
            </label>
            <input
              id="pref-start-hour"
              type="number"
              min={0}
              max={22}
              value={dayStart}
              onChange={(e) => setDayStart(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>

          <div>
            <label htmlFor="pref-end-hour" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Fine fascia giornata (ora)
            </label>
            <input
              id="pref-end-hour"
              type="number"
              min={1}
              max={23}
              value={dayEnd}
              onChange={(e) => setDayEnd(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
          </div>
        </div>

        <div>
          <label htmlFor="pref-quick" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            Bottoni rapidi (ml separati da virgola)
          </label>
          <input
            id="pref-quick"
            type="text"
            value={quickRaw}
            onChange={(e) => setQuickRaw(e.target.value)}
            placeholder="150, 250, 500, 750"
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
          />
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            I primi 4 valori vengono mostrati nei pulsanti rapidi di acqua e pod.
          </p>
        </div>

        {prefsMsg && (
          <p
            role="status"
            className={`text-sm flex items-center gap-1.5 ${
              prefsMsg.tone === 'ok' ? 'text-teal-700 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {prefsMsg.tone === 'ok' && <Check className="w-4 h-4 shrink-0" />}
            {prefsMsg.text}
          </p>
        )}

        <div className="pt-1">
          <button
            type="submit"
            disabled={savingPrefs}
            className="min-h-[44px] px-5 rounded-xl bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors disabled:opacity-60"
          >
            {savingPrefs ? 'Salvataggio…' : 'Salva preferenze'}
          </button>
        </div>
      </form>

      {/* Install PWA on device */}
      <section className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-400">
            <Smartphone className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              App sul dispositivo
            </h2>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Installa Quanto bevo? nella schermata Home per aprirla a tutto schermo e usarla anche offline.
            </p>
            <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500">
              Se il pulsante non compare, apri il menu del browser e scegli “Installa app” o “Aggiungi a Home”.
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <PWAInstallButton />
        </div>
      </section>

      {/* Account section */}
      <section className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-7 space-y-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Account
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {user.mode === 'supabase' ? user.email : 'Modalità locale (dati salvati in questo browser)'}
            </p>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 shrink-0"
          >
            <LogOut className="w-4 h-4" />
            <span>Esci</span>
          </button>
        </div>

        {user.mode === 'supabase' && (
          <form
            onSubmit={(e) => void handlePasswordSubmit(e)}
            className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3"
          >
            <label htmlFor="new-pwd-input" className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              <KeyRound className="w-4 h-4 text-slate-400" />
              Cambia password
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="new-pwd-input"
                type="password"
                autoComplete="new-password"
                placeholder="Nuova password (min. 6 caratteri)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button
                type="submit"
                disabled={savingPwd || !newPassword}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
              >
                {savingPwd ? 'Aggiorno…' : 'Aggiorna password'}
              </button>
            </div>
            {pwdMsg && (
              <p
                role="status"
                className={`text-sm ${
                  pwdMsg.tone === 'ok' ? 'text-teal-700 dark:text-teal-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {pwdMsg.text}
              </p>
            )}
          </form>
        )}
      </section>

      {/* Danger zone: delete account with typed ELIMINA confirmation */}
      <section className="rounded-3xl bg-white dark:bg-[#111923] border border-rose-200 dark:border-rose-900/60 p-5 sm:p-7 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-rose-700 dark:text-rose-300">
              Elimina account e dati
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Cancella definitivamente tutte le registrazioni acqua, i pod, le note e il profilo. Per confermare scrivi <strong>ELIMINA</strong>.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleDeleteSubmit(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={deleteConfirm}
            onChange={(e) => {
              setDeleteConfirm(e.target.value);
              if (deleteError) setDeleteError(null);
            }}
            placeholder="Scrivi ELIMINA"
            aria-label="Conferma eliminazione scrivendo ELIMINA"
            className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-rose-200 dark:border-rose-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-rose-500"
          />
          <button
            type="submit"
            disabled={deleting || deleteConfirm.trim() !== 'ELIMINA'}
            className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="w-4 h-4" />
            <span>{deleting ? 'Eliminazione…' : 'Elimina definitivamente'}</span>
          </button>
        </form>
        {deleteError && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {deleteError}
          </p>
        )}
      </section>
    </div>
  );
}
