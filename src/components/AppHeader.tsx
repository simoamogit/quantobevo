import { CalendarDays, Droplets, LogOut, Moon, Settings, Sun, Wind } from 'lucide-react';
import type { AppTab, AuthUser } from '../types';

interface AppHeaderProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  user: AuthUser;
  onSignOut: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string; icon: typeof Droplets }> = [
  { id: 'oggi', label: 'Oggi', icon: Droplets },
  { id: 'storico', label: 'Storico', icon: CalendarDays },
  { id: 'pod', label: 'Pod', icon: Wind },
  { id: 'impostazioni', label: 'Impostazioni', icon: Settings },
];

export function AppHeader({
  activeTab,
  onTabChange,
  theme,
  onToggleTheme,
  user,
  onSignOut,
}: AppHeaderProps) {
  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-[#0F1720]/90 backdrop-blur-md">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-13 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zone 1: Single-line brand title */}
          <button
            type="button"
            onClick={() => onTabChange('oggi')}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-md"
          >
            Quanto bevo?
          </button>

          {/* Zone 2: Desktop primary navigation */}
          <nav
            aria-label="Navigazione principale"
            className="hidden md:flex items-center gap-6"
          >
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onTabChange(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-2 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 rounded-md ${
                    isActive
                      ? 'text-slate-900 dark:text-slate-50'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-sky-600 dark:bg-sky-400 rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme switch + account sign out */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Passa al tema chiaro' : 'Passa al tema scuro'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label={user.mode === 'supabase' ? `Esci da ${user.email}` : 'Torna alla schermata iniziale'}
              title={user.mode === 'supabase' ? user.email : 'Modalità locale'}
              className="min-h-[44px] px-2.5 sm:px-3 flex items-center justify-center gap-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
            >
              <LogOut className="w-[18px] h-[18px]" />
              <span className="hidden sm:inline">{user.mode === 'supabase' ? 'Esci' : 'Account'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile thumb-zone bottom navigation (60px height; header + nav <= 13.5% of 844px) */}
      <nav
        aria-label="Navigazione mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0F1720]/95 backdrop-blur-md pb-safe"
      >
        <div className="grid grid-cols-4 h-14">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 ${
                  isActive
                    ? 'text-sky-700 dark:text-sky-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2.25 : 1.75} />
                <span className="text-[11px] font-medium leading-none">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
