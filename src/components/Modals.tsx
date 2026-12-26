import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Droplets, Trash2, Wind, X } from 'lucide-react';
import type { DayDetail, PodLog, PodSummary, WaterLog } from '../types';
import { formatMl, MAX_NOTE_LENGTH, MAX_POD_NAME_LENGTH, parseAmountInput } from '../utils/validation';
import { formatRomeDayHeading, formatRomeShortDate, formatRomeTime } from '../utils/romeDate';

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

function ModalShell({ title, onClose, children, maxWidthClass = 'max-w-md' }: ModalShellProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-0 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${maxWidthClass} rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 shadow-xl p-5 sm:p-6 pb-safe animate-qb-fade-up max-h-[88vh] overflow-y-auto`}
      >
        <div className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4" aria-hidden="true" />
        <div className="flex items-center justify-between gap-4 mb-5">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Chiudi finestra"
            className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface AmountModalProps {
  mode: 'create' | 'edit';
  kind: 'water' | 'pod';
  initialAmount?: number;
  initialNote?: string | null;
  podName?: string;
  onClose: () => void;
  onSubmit: (payload: { amount_ml: number; note: string | null }) => Promise<void>;
}

export function AmountModal({
  mode,
  kind,
  initialAmount,
  initialNote,
  podName,
  onClose,
  onSubmit,
}: AmountModalProps) {
  const [amountRaw, setAmountRaw] = useState(initialAmount ? String(initialAmount) : '');
  const [note, setNote] = useState(initialNote ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const isWater = kind === 'water';
  const title =
    mode === 'edit'
      ? isWater
        ? 'Modifica acqua'
        : 'Modifica consumo pod'
      : isWater
        ? 'Aggiungi acqua'
        : 'Aggiungi consumo pod';

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const check = parseAmountInput(amountRaw);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        amount_ml: check.value,
        note: note.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile salvare la registrazione.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {!isWater && podName && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Pod attivo: <span className="font-medium text-slate-900 dark:text-slate-100">{podName}</span>
          </p>
        )}

        <div>
          <label
            htmlFor="amount-ml-input"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Quantità (ml)
          </label>
          <input
            id="amount-ml-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoFocus
            placeholder="Es. 350"
            value={amountRaw}
            onChange={(e) => {
              setAmountRaw(e.target.value);
              if (error) setError(null);
            }}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-base font-mono tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="note-input"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Nota (facoltativa)
          </label>
          <input
            id="note-input"
            type="text"
            maxLength={MAX_NOTE_LENGTH}
            placeholder="Es. Borraccia palestra"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`min-h-[44px] px-5 rounded-xl text-sm font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111923] ${
              isWater
                ? 'bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:hover:bg-sky-400 dark:text-slate-950 focus-visible:ring-sky-500'
                : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 dark:text-slate-950 focus-visible:ring-teal-500'
            } disabled:opacity-60`}
          >
            {saving ? 'Salvataggio…' : mode === 'edit' ? 'Salva modifiche' : 'Aggiungi'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ChangePodModalProps {
  currentPod: PodSummary | null;
  onClose: () => void;
  onConfirm: (newName: string | null) => Promise<void>;
}

export function ChangePodModal({ currentPod, onClose, onConfirm }: ChangePodModalProps) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onConfirm(name.trim() || null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile cambiare il pod.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title="Cambia pod Air Up" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          {currentPod ? (
            <>
              Il pod attuale <span className="font-semibold text-slate-900 dark:text-slate-100">{currentPod.name}</span>{' '}
              ({formatMl(currentPod.total_ml)}) verrà archiviato nello storico e il nuovo contatore ripartirà da{' '}
              <span className="font-mono tabular-nums font-medium">0 ml</span>.
            </>
          ) : (
            'Il nuovo contatore del pod partirà da 0 ml.'
          )}
        </p>

        <div>
          <label
            htmlFor="new-pod-name"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Nome o gusto del nuovo pod (facoltativo)
          </label>
          <input
            id="new-pod-name"
            type="text"
            maxLength={MAX_POD_NAME_LENGTH}
            autoFocus
            placeholder="Es. Limone e menta"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl text-sm font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 transition-colors disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            {saving ? 'Cambio in corso…' : 'Conferma cambio pod'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface RenamePodModalProps {
  pod: PodSummary;
  onClose: () => void;
  onConfirm: (podId: string, newName: string) => Promise<void>;
}

export function RenamePodModal({ pod, onClose, onConfirm }: RenamePodModalProps) {
  const [name, setName] = useState(pod.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Inserisci un nome valido per il pod.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onConfirm(pod.id, trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile rinominare il pod.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title="Rinomina pod" onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="rename-pod-input"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Nome o gusto
          </label>
          <input
            id="rename-pod-input"
            type="text"
            maxLength={MAX_POD_NAME_LENGTH}
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError(null);
            }}
            className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Annulla
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl text-sm font-semibold bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 transition-colors disabled:opacity-60"
          >
            {saving ? 'Salvataggio…' : 'Salva'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ConfirmDeleteModalProps {
  label: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDeleteModal({ label, onClose, onConfirm }: ConfirmDeleteModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setDeleting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile eliminare la registrazione.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ModalShell title="Elimina registrazione" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Vuoi eliminare <span className="font-semibold text-slate-900 dark:text-slate-100">{label}</span>? Questa operazione non può essere annullata.
        </p>
        {error && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}
        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Annulla
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={deleting}
            className="min-h-[44px] px-5 rounded-xl text-sm font-semibold flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white transition-colors disabled:opacity-60"
          >
            <Trash2 className="w-4 h-4" />
            <span>{deleting ? 'Eliminazione…' : 'Elimina'}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

interface DayDetailModalProps {
  detail: DayDetail | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onEditWater?: (log: WaterLog) => void;
  onDeleteWater?: (log: WaterLog) => void;
  onEditPod?: (log: PodLog) => void;
  onDeletePod?: (log: PodLog) => void;
}

export function DayDetailModal({
  detail,
  loading,
  error,
  onClose,
}: DayDetailModalProps) {
  const title = detail
    ? `${formatRomeDayHeading(detail.local_date)} · ${formatRomeShortDate(detail.local_date)}`
    : 'Dettaglio giornata';

  return (
    <ModalShell title={title} onClose={onClose} maxWidthClass="max-w-xl">
      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Caricamento dettagli…
        </div>
      ) : error ? (
        <div role="alert" className="py-6 text-sm text-rose-600 dark:text-rose-400">
          {error}
        </div>
      ) : detail ? (
        <div className="space-y-6">
          {/* Summary strip */}
          <div className="grid grid-cols-2 gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Acqua totale</p>
              <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-sky-700 dark:text-sky-400">
                {formatMl(detail.water_ml)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Consumo pod</p>
              <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-teal-700 dark:text-teal-400">
                {formatMl(detail.pod_ml)}
              </p>
            </div>
          </div>

          {/* Water list */}
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <Droplets className="w-4 h-4 text-sky-700 dark:text-sky-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Acqua ({detail.water_logs.length})
              </h3>
            </div>
            {detail.water_logs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nessuna registrazione acqua in questa giornata.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {detail.water_logs.map((log) => (
                  <li key={log.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-sans tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatMl(log.amount_ml)}
                      </p>
                      {log.note && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{log.note}</p>
                      )}
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {formatRomeTime(log.logged_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pod list */}
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <Wind className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pod Air Up ({detail.pod_logs.length})
              </h3>
            </div>
            {detail.pod_logs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nessun consumo pod in questa giornata.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {detail.pod_logs.map((log) => (
                  <li key={log.id} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-sans tabular-nums font-medium text-slate-900 dark:text-slate-100">
                        {formatMl(log.amount_ml)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {log.pod_name ?? 'Pod Air Up'}
                        {log.note ? ` · ${log.note}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {formatRomeTime(log.logged_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </ModalShell>
  );
}
