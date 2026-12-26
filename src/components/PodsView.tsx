import { useMemo, useState, type FormEvent } from 'react';
import { Minus, Package, Pencil, Plus, RefreshCw, RotateCcw, Search, Star, Trash2, Wind } from 'lucide-react';
import type { FlavorStats, PodInventoryItem, PodSummary } from '../types';
import { formatDurationIt, formatRomeDateTime } from '../utils/romeDate';
import { formatMl, MAX_POD_NAME_LENGTH } from '../utils/validation';

interface PodsViewProps {
  pods: PodSummary[];
  flavorStats: FlavorStats[];
  inventory: PodInventoryItem[];
  podTargetMl: number;
  loading: boolean;
  error: string | null;
  onOpenChangePod: () => void;
  onOpenRenamePod: (pod: PodSummary) => void;
  onReopenPod: (pod: PodSummary) => Promise<void>;
  onDeletePod: (pod: PodSummary) => void;
  onUpsertInventory: (flavor_name: string, quantity: number) => Promise<void>;
  onDeleteInventory: (id: string) => Promise<void>;
  onRetry: () => void;
}

export function PodsView({
  pods,
  flavorStats,
  inventory,
  podTargetMl,
  loading,
  error,
  onOpenChangePod,
  onOpenRenamePod,
  onReopenPod,
  onDeletePod,
  onUpsertInventory,
  onDeleteInventory,
  onRetry,
}: PodsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'consumption' | 'rating'>('recent');
  const [newFlavor, setNewFlavor] = useState('');
  const [newQty, setNewQty] = useState('1');
  const [invBusy, setInvBusy] = useState(false);

  const activePod = pods.find((p) => p.is_active) ?? null;

  const filteredPreviousPods = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = pods
      .filter((p) => !p.is_active)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          (p.note && p.note.toLowerCase().includes(q))
        );
      });

    if (sortBy === 'consumption') {
      return [...list].sort((a, b) => b.total_ml - a.total_ml);
    }
    if (sortBy === 'rating') {
      return [...list].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    }
    return [...list].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  }, [pods, searchQuery, sortBy]);

  const activePct =
    activePod && podTargetMl > 0 ? Math.min(100, Math.round((activePod.total_ml / podTargetMl) * 100)) : 0;

  async function handleAddInventory(e: FormEvent) {
    e.preventDefault();
    const clean = newFlavor.trim();
    const qty = Math.max(0, Math.min(999, Math.round(Number(newQty) || 1)));
    if (!clean) return;
    setInvBusy(true);
    try {
      await onUpsertInventory(clean, qty);
      setNewFlavor('');
      setNewQty('1');
    } finally {
      setInvBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Pod Air Up
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Consumo, resa per gusto, scorta a casa e storico completo dei pod.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenChangePod}
          className="min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Cambia pod</span>
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500 dark:text-slate-400">
          Caricamento pod…
        </div>
      ) : error ? (
        <div className="rounded-2xl bg-white dark:bg-[#111923] border border-rose-200 dark:border-rose-900/60 p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium whitespace-nowrap"
          >
            Riprova
          </button>
        </div>
      ) : (
        <>
          {/* Active pod */}
          {activePod && (
            <section
              aria-labelledby="active-pod-heading"
              className="rounded-3xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-7 shadow-sm"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400">
                    <Wind className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                      In uso adesso
                    </p>
                    <h2
                      id="active-pod-heading"
                      className="text-xl font-semibold text-slate-900 dark:text-slate-50 truncate"
                    >
                      {activePod.name}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenRenamePod(activePod)}
                  aria-label={`Modifica ${activePod.name}`}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <Pencil className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-5 space-y-1.5">
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      activePod.total_ml >= podTargetMl ? 'bg-amber-500' : 'bg-teal-600 dark:bg-teal-400'
                    }`}
                    style={{ width: `${activePct}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-sans tabular-nums">
                  {activePct}% della soglia di {formatMl(podTargetMl)}
                  {activePod.estimated_days_left != null && (
                    <>
                      {' · '}
                      {activePod.estimated_days_left === 0
                        ? 'Soglia raggiunta'
                        : `Stima: ~${activePod.estimated_days_left.toLocaleString('it-IT')} giorni rimasti`}
                    </>
                  )}
                </p>
              </div>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-5 border-t border-slate-100 dark:border-slate-800 pt-5">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Consumo totale
                  </p>
                  <p className="mt-1 text-2xl font-bold font-sans tabular-nums text-slate-900 dark:text-slate-50">
                    {formatMl(activePod.total_ml)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Iniziato il
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {formatRomeDateTime(activePod.started_at)}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Durata finora
                  </p>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {formatDurationIt(activePod.duration_hours)}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Home inventory & Flavor stats side-by-side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Home sealed pods inventory */}
            <section aria-labelledby="inventory-heading" className="space-y-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <h2
                  id="inventory-heading"
                  className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
                >
                  Scorta pod a casa
                </h2>
              </div>
              <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 space-y-4">
                <form onSubmit={(e) => void handleAddInventory(e)} className="flex gap-2">
                  <input
                    type="text"
                    maxLength={MAX_POD_NAME_LENGTH}
                    placeholder="Gusto (es. Pesca)"
                    value={newFlavor}
                    onChange={(e) => setNewFlavor(e.target.value)}
                    aria-label="Nome gusto per la scorta"
                    className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={newQty}
                    onChange={(e) => setNewQty(e.target.value)}
                    aria-label="Quantità pod sigillati"
                    className="w-16 min-h-[42px] px-2 text-center rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm font-sans tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <button
                    type="submit"
                    disabled={invBusy || !newFlavor.trim()}
                    className="min-h-[42px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold disabled:opacity-50 whitespace-nowrap"
                  >
                    Aggiungi
                  </button>
                </form>

                {inventory.length === 0 ? (
                  <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-4">
                    Segna i pod sigillati che hai ancora a casa.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {inventory.map((item) => (
                      <li key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {item.flavor_name}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void onUpsertInventory(item.flavor_name, Math.max(0, item.quantity - 1))}
                            aria-label={`Riduci scorta ${item.flavor_name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="w-8 text-center text-sm font-sans tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => void onUpsertInventory(item.flavor_name, item.quantity + 1)}
                            aria-label={`Aumenta scorta ${item.flavor_name}`}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteInventory(item.id)}
                            aria-label={`Rimuovi ${item.flavor_name} dalla scorta`}
                            className="min-h-[38px] min-w-[38px] ml-1 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            {/* Flavor average stats */}
            <section aria-labelledby="flavor-stats-heading" className="space-y-3">
              <h2
                id="flavor-stats-heading"
                className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Resa media per gusto
              </h2>
              <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
                {flavorStats.length === 0 ? (
                  <p className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                    Qui vedrai la media di ml, giorni e voto per ciascun gusto usato.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {flavorStats.map((stat) => (
                      <li key={stat.flavor_name} className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {stat.flavor_name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {stat.pods_count} {stat.pods_count === 1 ? 'pod' : 'pod'} ·{' '}
                            {stat.avg_days < 0.5 ? '< 1 giorno' : `~${stat.avg_days.toLocaleString('it-IT')} giorni`}
                            {stat.avg_rating !== null ? ` · ${stat.avg_rating.toLocaleString('it-IT')}/5` : ''}
                          </p>
                        </div>
                        <span className="text-sm font-sans tabular-nums font-bold text-teal-700 dark:text-teal-400 shrink-0">
                          {formatMl(stat.avg_ml)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* Previous pods archive with filter & sort */}
          <section aria-labelledby="previous-pods-heading" className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h2
                id="previous-pods-heading"
                className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Pod precedenti ({filteredPreviousPods.length})
              </h2>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-56">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtra per gusto o nota…"
                    aria-label="Filtra pod precedenti"
                    className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'recent' | 'consumption' | 'rating')}
                  aria-label="Ordina pod precedenti"
                  className="min-h-[40px] px-3 rounded-xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-700 text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-500"
                >
                  <option value="recent">Più recenti</option>
                  <option value="consumption">Consumo più alto</option>
                  <option value="rating">Voto più alto</option>
                </select>
              </div>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#111923] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
              {filteredPreviousPods.length === 0 ? (
                <div className="px-5 py-9 text-center text-sm text-slate-500 dark:text-slate-400">
                  {searchQuery.trim()
                    ? 'Nessun pod corrisponde al filtro selezionato.'
                    : 'Quando cambierai pod, quello concluso resterà salvato qui con durata, voto e consumo totale.'}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800/80" data-testid="previous-pods-list">
                  {filteredPreviousPods.map((pod) => (
                    <li
                      key={pod.id}
                      className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {pod.name}
                          </p>
                          {typeof pod.rating === 'number' && pod.rating >= 1 && (
                            <span
                              aria-label={`Valutazione ${pod.rating} su 5`}
                              className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                            >
                              <Star className="w-3.5 h-3.5" fill="currentColor" />
                              {pod.rating}/5
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatRomeDateTime(pod.started_at)} → {pod.ended_at ? formatRomeDateTime(pod.ended_at) : '—'}
                        </p>
                        {pod.note && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                            {pod.note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-left sm:text-right">
                          <p className="text-base sm:text-lg font-bold font-sans tabular-nums text-teal-700 dark:text-teal-400">
                            {formatMl(pod.total_ml)}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDurationIt(pod.duration_hours)}
                            {pod.logs_count > 0 ? ` · ${pod.logs_count} reg.` : ''}
                          </p>
                        </div>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void onReopenPod(pod)}
                            title="Riapri come pod attivo"
                            aria-label={`Riapri ${pod.name}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenRenamePod(pod)}
                            aria-label={`Modifica ${pod.name}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePod(pod)}
                            aria-label={`Elimina ${pod.name}`}
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
