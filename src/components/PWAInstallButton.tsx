import { Download, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors'
            : 'min-h-[44px] px-4 rounded-xl bg-sky-700 hover:bg-sky-800 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>Installa app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors'
              : 'min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-sm font-medium flex items-center gap-2 whitespace-nowrap transition-colors'
          }
        >
          <Download className="w-4 h-4 shrink-0" />
          <span>Aggiungi a Home</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setShowIOSGuide(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Installa su iPhone o iPad"
              className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#111923] border border-slate-200 dark:border-slate-800 p-6 shadow-xl"
            >
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-50">
                  Installa su iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Chiudi finestra"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside">
                <li>Tocca il pulsante <strong>Condividi</strong> nella barra di Safari.</li>
                <li>Scorri e seleziona <strong>Aggiungi alla schermata Home</strong>.</li>
                <li>Conferma con <strong>Aggiungi</strong>.</li>
              </ol>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
