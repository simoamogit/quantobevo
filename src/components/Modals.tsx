import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Droplets, Pencil, Plus, Star, Trash2, Wind, X } from 'lucide-react';
import type { DayDetail, PodLog, PodSummary, WaterLog } from '../types';
import {
  formatMl,
  MAX_DAILY_NOTE_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_POD_NAME_LENGTH,
  parseAmountInput,
} from '../utils/validation';
import {
  buildRomeTimestamp,
  formatRomeDayHeading,
  formatRomeShortDate,
  formatRomeTime,
  getRomeTimeHHmm,
} from '../utils/romeDate';

const CONTAINER_PRESETS = [
  { label: 'Bicchiere', ml: 200 },
  { label: 'Bottiglietta', ml: 500 },
  { label: 'Borraccia S', ml: 650 },
  { label: 'Borraccia L', ml: 1000 },
  { label: 'Caraffa', ml: 1500 },
];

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
        <div
          className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mb-4"
          aria-hidden="true"
        />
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

interface StarRatingInputProps {
  value: number | null;
  onChange: (next: number | null) => void;
  label?: string;
}

function StarRatingInput({ value, onChange, label = 'Valutazione (facoltativa)' }: StarRatingInputProps) {
  return (
    <div>
      <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
        {label}
      </span>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((star) => {
          const active = value !== null && star <= value;
          return (
            <button
              key={star}
              type="button"
              onClick={() => onChange(value === star ? null : star)}
              aria-label={`${star} ${star === 1 ? 'stella' : 'stelle'}`}
              aria-pressed={active}
              className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 ${
                active
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                  : 'text-slate-300 dark:text-slate-600 hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Star className="w-5 h-5" fill={active ? 'currentColor' : 'none'} />
            </button>
          );
        })}
        {value !== null && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="ml-2 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline underline-offset-2"
          >
            Rimuovi
          </button>
        )}
      </div>
    </div>
  );
}

interface AmountModalProps {
  mode: 'create' | 'edit';
  kind: 'water' | 'pod';
  dateKey: string;
  initialAmount?: number;
  initialNote?: string | null;
  initialLoggedAt?: string;
  initialPodId?: string;
  podName?: string;
  allPods?: Array<{ id: string; name: string; is_active: boolean }>;
  onClose: () => void;
  onSubmit: (payload: {
    amount_ml: number;
    note: string | null;
    logged_at: string;
    link_to_pod?: boolean;
    pod_id?: string;
  }) => Promise<void>;
}

export function AmountModal({
  mode,
  kind,
  dateKey,
  initialAmount,
  initialNote,
  initialLoggedAt,
  initialPodId,
  podName,
  allPods = [],
  onClose,
  onSubmit,
}: AmountModalProps) {
  const defaultTime = initialLoggedAt
    ? getRomeTimeHHmm(initialLoggedAt)
    : getRomeTimeHHmm(new Date().toISOString());

  const [amountRaw, setAmountRaw] = useState(initialAmount ? String(initialAmount) : '');
  const [note, setNote] = useState(initialNote ?? '');
  const [timeHHmm, setTimeHHmm] = useState(defaultTime);
  const [linkToPod, setLinkToPod] = useState(false);
  const [selectedPodId, setSelectedPodId] = useState(initialPodId ?? '');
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

    let loggedAtIso: string;
    try {
      loggedAtIso = buildRomeTimestamp(dateKey, timeHHmm);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Orario non valido.');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSubmit({
        amount_ml: check.value,
        note: note.trim() || null,
        logged_at: loggedAtIso,
        ...(isWater && mode === 'create' ? { link_to_pod: linkToPod } : {}),
        ...(!isWater && selectedPodId ? { pod_id: selectedPodId } : {}),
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
        <p className="text-xs text-slate-500 dark:text-slate-400 -mt-2">
          Giornata: <span className="font-medium text-slate-700 dark:text-slate-200">{formatRomeDayHeading(dateKey)} ({formatRomeShortDate(dateKey)})</span>
          {!isWater && podName && mode === 'create' ? ` · Pod: ${podName}` : ''}
        </p>

        {/* Quick container presets */}
        <div>
          <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            Contenitori rapidi
          </span>
          <div className="flex flex-wrap gap-1.5">
            {CONTAINER_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  setAmountRaw(String(preset.ml));
                  if (error) setError(null);
                }}
                className={`min-h-[36px] px-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  amountRaw === String(preset.ml)
                    ? isWater
                      ? 'bg-sky-50 border-sky-300 text-sky-800 dark:bg-sky-950/60 dark:border-sky-700 dark:text-sky-200'
                      : 'bg-teal-50 border-teal-300 text-teal-800 dark:bg-teal-950/60 dark:border-teal-700 dark:text-teal-200'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 dark:bg-slate-900/50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {preset.label} · {preset.ml} ml
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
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
              className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-base font-sans tabular-nums font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>

          <div>
            <label
              htmlFor="time-hhmm-input"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Orario
            </label>
            <input
              id="time-hhmm-input"
              type="time"
              value={timeHHmm}
              onChange={(e) => {
                setTimeHHmm(e.target.value);
                if (error) setError(null);
              }}
              className="w-full min-h-[46px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 focus:border-sky-500"
            />
          </div>
        </div>

        {error && (
          <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        {/* Move pod log to another pod when editing */}
        {!isWater && mode === 'edit' && allPods.length > 0 && (
          <div>
            <label
              htmlFor="pod-select"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Assegna al pod
            </label>
            <select
              id="pod-select"
              value={selectedPodId}
              onChange={(e) => setSelectedPodId(e.target.value)}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            >
              {allPods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.is_active ? ' (attivo)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Link water to active pod toggle */}
        {isWater && mode === 'create' && (
          <label className="flex items-start gap-3 p-3 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60 cursor-pointer">
            <input
              type="checkbox"
              checked={linkToPod}
              onChange={(e) => setLinkToPod(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-500"
            />
            <span className="text-sm text-slate-800 dark:text-slate-200 leading-snug">
              Collega anche al pod Air Up attivo
              {podName ? (
                <span className="block text-xs text-slate-500 dark:text-slate-400">
                  Aggiunge la stessa quantità a {podName}
                </span>
              ) : null}
            </span>
          </label>
        )}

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
  flavorSuggestions?: string[];
  onClose: () => void;
  onConfirm: (payload: { name: string | null; prev_rating: number | null; prev_note: string | null }) => Promise<void>;
}

export function ChangePodModal({
  currentPod,
  flavorSuggestions = [],
  onClose,
  onConfirm,
}: ChangePodModalProps) {
  const [name, setName] = useState('');
  const [prevRating, setPrevRating] = useState<number | null>(null);
  const [prevNote, setPrevNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uniqueSuggestions = Array.from(
    new Set(flavorSuggestions.map((f) => f.trim()).filter((f) => f.length > 0 && !f.startsWith('Pod Air Up #')))
  ).slice(0, 8);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await onConfirm({
        name: name.trim() || null,
        prev_rating: prevRating,
        prev_note: prevNote.trim() || null,
      });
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
              Il pod attuale{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">{currentPod.name}</span>{' '}
              ({formatMl(currentPod.total_ml)}) verrà archiviato nello storico e il nuovo contatore ripartirà da{' '}
              <span className="font-sans tabular-nums font-medium">0 ml</span>.
            </>
          ) : (
            'Il nuovo contatore del pod partirà da 0 ml.'
          )}
        </p>

        {/* Closing rating & note for the previous pod */}
        {currentPod && (
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 space-y-3">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Chiusura di {currentPod.name}
            </p>
            <StarRatingInput value={prevRating} onChange={setPrevRating} label="Voto al gusto (facoltativo)" />
            <input
              type="text"
              maxLength={240}
              placeholder="Nota finale (es. gusto perso dopo 6 giorni)"
              value={prevNote}
              onChange={(e) => setPrevNote(e.target.value)}
              className="w-full min-h-[42px] px-3.5 rounded-xl bg-white dark:bg-[#111923] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>
        )}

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
            list="pod-flavor-suggestions"
            maxLength={MAX_POD_NAME_LENGTH}
            autoFocus
            placeholder="Es. Limone e menta"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
          />
          {uniqueSuggestions.length > 0 && (
            <>
              <datalist id="pod-flavor-suggestions">
                {uniqueSuggestions.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {uniqueSuggestions.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setName(f)}
                    className="min-h-[32px] px-2.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-teal-50 hover:text-teal-800 dark:bg-slate-800 dark:hover:bg-teal-950/60 text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {f}
                  </button>
                ))}
              </div>
            </>
          )}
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
  onConfirm: (podId: string, payload: { name: string; rating: number | null; note: string | null }) => Promise<void>;
}

export function RenamePodModal({ pod, onClose, onConfirm }: RenamePodModalProps) {
  const [name, setName] = useState(pod.name);
  const [rating, setRating] = useState<number | null>(pod.rating ?? null);
  const [note, setNote] = useState(pod.note ?? '');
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
      await onConfirm(pod.id, {
        name: trimmed,
        rating,
        note: note.trim() || null,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile aggiornare il pod.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <ModalShell title="Dettagli pod" onClose={onClose}>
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
            className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
          />
          {error && (
            <p role="alert" className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">
              {error}
            </p>
          )}
        </div>

        <StarRatingInput value={rating} onChange={setRating} />

        <div>
          <label
            htmlFor="pod-note-input"
            className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Nota sul pod (facoltativa)
          </label>
          <input
            id="pod-note-input"
            type="text"
            maxLength={240}
            placeholder="Es. Molto fresco, riacquistare"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full min-h-[44px] px-4 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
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
  title?: string;
  label: string;
  description?: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDeleteModal({
  title = 'Elimina registrazione',
  label,
  description,
  onClose,
  onConfirm,
}: ConfirmDeleteModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleConfirm() {
    setDeleting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossibile completare l’eliminazione.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ModalShell title={title} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {description ?? (
            <>
              Vuoi eliminare <span className="font-semibold text-slate-900 dark:text-slate-100">{label}</span>? Questa operazione non può essere annullata.
            </>
          )}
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
  onAddWaterForDay: (dateKey: string) => void;
  onAddPodForDay: (dateKey: string) => void;
  onEditWater: (log: WaterLog) => void;
  onDeleteWater: (log: WaterLog) => void;
  onEditPod: (log: PodLog) => void;
  onDeletePod: (log: PodLog) => void;
  onSaveDailyNote: (dateKey: string, note: string) => Promise<void>;
}

export function DayDetailModal({
  detail,
  loading,
  error,
  onClose,
  onAddWaterForDay,
  onAddPodForDay,
  onEditWater,
  onDeleteWater,
  onEditPod,
  onDeletePod,
  onSaveDailyNote,
}: DayDetailModalProps) {
  const [noteDraft, setNoteDraft] = useState(detail?.daily_note ?? '');
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setNoteDraft(detail?.daily_note ?? '');
  }, [detail?.local_date, detail?.daily_note]);

  const title = detail
    ? `${formatRomeDayHeading(detail.local_date)} · ${formatRomeShortDate(detail.local_date)}`
    : 'Dettaglio giornata';

  async function handleSaveNote(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingNote(true);
    try {
      await onSaveDailyNote(detail.local_date, noteDraft);
    } finally {
      setSavingNote(false);
    }
  }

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

          {/* Daily note inline editor */}
          <form onSubmit={(e) => void handleSaveNote(e)} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              maxLength={MAX_DAILY_NOTE_LENGTH}
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Nota della giornata (es. allenamento, molto caldo)"
              aria-label="Nota della giornata"
              className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="submit"
              disabled={savingNote}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold whitespace-nowrap disabled:opacity-60"
            >
              {savingNote ? 'Salvo…' : 'Salva nota'}
            </button>
          </form>

          {/* Water list */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <Droplets className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Acqua ({detail.water_logs.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onAddWaterForDay(detail.local_date)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Aggiungi</span>
              </button>
            </div>
            {detail.water_logs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nessuna registrazione acqua in questa giornata.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {detail.water_logs.map((log) => (
                  <li key={log.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-sans tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatMl(log.amount_ml)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {formatRomeTime(log.logged_at)}
                        {log.note ? ` · ${log.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditWater(log)}
                        aria-label={`Modifica acqua ${formatMl(log.amount_ml)}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWater(log)}
                        aria-label={`Elimina acqua ${formatMl(log.amount_ml)}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pod list */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <Wind className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Pod Air Up ({detail.pod_logs.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onAddPodForDay(detail.local_date)}
                className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Aggiungi</span>
              </button>
            </div>
            {detail.pod_logs.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nessun consumo pod in questa giornata.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {detail.pod_logs.map((log) => (
                  <li key={log.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-sans tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatMl(log.amount_ml)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {formatRomeTime(log.logged_at)}
                        {log.pod_name ? ` · ${log.pod_name}` : ''}
                        {log.note ? ` · ${log.note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onEditPod(log)}
                        aria-label={`Modifica pod ${formatMl(log.amount_ml)}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeletePod(log)}
                        aria-label={`Elimina pod ${formatMl(log.amount_ml)}`}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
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
