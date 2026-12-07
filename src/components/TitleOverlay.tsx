import { useEffect } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import { LogOut, Mail } from 'lucide-react';
import type { HeroClass } from '../game/rules';

interface TitleOverlayProps {
  heroClass: HeroClass;
  onSelectClass: (cls: HeroClass) => void;
  onStart: () => void;
  telegramUserLabel: string | null;
  user: FirebaseUser | null;
  authLoading: boolean;
  authError: string | null;
  onSignInGmail: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const CLASS_OPTIONS: Array<{
  id: HeroClass;
  label: string;
  role: string;
  stats: string;
  accent: string;
}> = [
  {
    id: 'warden',
    label: 'Вартовий',
    role: 'Меч і щит · Ближній бій',
    stats: '120 HP · Потужний удар',
    accent: 'text-amber-300',
  },
  {
    id: 'arcanist',
    label: 'Арканіст',
    role: 'Посох · Ефірні снаряди',
    stats: '95 HP · Магічні сфери',
    accent: 'text-sky-300',
  },
  {
    id: 'ranger',
    label: 'Слідопит',
    role: 'Лук · Стріли й мобільність',
    stats: '100 HP · Швидкі стріли',
    accent: 'text-emerald-300',
  },
];

export function TitleOverlay({
  heroClass,
  onSelectClass,
  onStart,
  telegramUserLabel,
  user,
  authLoading,
  authError,
  onSignInGmail,
  onSignOut,
}: TitleOverlayProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLButtonElement ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLAnchorElement
      ) {
        return;
      }
      if (e.code === 'Enter' || e.code === 'Space') {
        e.preventDefault();
        onStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStart]);

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none select-none safe-top safe-bottom">
      {/* Subtle top-left gradient scrim for guaranteed 4.5:1 contrast over live 3D sky */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(105deg, rgba(11,15,23,0.88) 0%, rgba(11,15,23,0.56) 44%, rgba(11,15,23,0.12) 100%)',
        }}
      />

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-4 px-5 pt-5 md:px-12 md:pt-9">
        <div className="max-w-lg pointer-events-auto">
          {/* Bespoke inline SVG Title Lockup & Emblem */}
          <div className="flex items-center gap-3.5">
            <svg
              width="52"
              height="52"
              viewBox="0 0 64 64"
              fill="none"
              aria-hidden="true"
              className="shrink-0"
            >
              <polygon
                points="32,4 56,18 56,46 32,60 8,46 8,18"
                fill="#131c2e"
                stroke="#f59e0b"
                strokeWidth="2.5"
              />
              <polygon
                points="32,12 46,32 32,52 18,32"
                fill="#0ea5e9"
                fillOpacity="0.28"
                stroke="#38bdf8"
                strokeWidth="2"
              />
              <circle cx="32" cy="32" r="5" fill="#fbbf24" />
            </svg>
            <div>
              <h1
                className="font-display text-4xl font-bold tracking-wide text-[#f7f2e8] md:text-5xl"
                style={{ textShadow: '0 2px 18px rgba(0,0,0,0.65)' }}
              >
                ЕТЕРІЯ
              </h1>
              <p className="text-xs font-medium tracking-wider text-amber-300/90 uppercase">
                Хроніки Порталу · Telegram &amp; Web 3D RPG
              </p>
            </div>
          </div>

          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-200/90 md:text-base">
            Відкритий 3D-світ Цитаделі з управлінням жестами, блокуванням щитом та збереженням у Gmail.
          </p>

          {/* Class selector */}
          <div className="mt-5">
            <p className="mb-2 text-xs font-semibold tracking-wider text-slate-300 uppercase">
              Оберіть клас героя
            </p>
            <div className="flex flex-wrap gap-2">
              {CLASS_OPTIONS.map((opt) => {
                const active = heroClass === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectClass(opt.id)}
                    className={`min-h-[44px] rounded-lg border px-3.5 py-2 text-left transition-transform duration-150 active:scale-95 ${
                      active
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : 'border-slate-700 bg-[#121927]/90 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <div className="text-sm font-semibold whitespace-nowrap">{opt.label}</div>
                    <div className="text-[11px] text-slate-300 whitespace-nowrap">{opt.role}</div>
                    <div className={`mt-0.5 text-[10px] font-medium whitespace-nowrap ${opt.accent}`}>
                      {opt.stats}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Start CTA + Gmail Account Sign-In */}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-start="true"
              onClick={(e) => {
                e.currentTarget.blur();
                onStart();
              }}
              className="min-h-[48px] rounded-lg bg-amber-500 px-7 py-3 text-base font-bold text-slate-950 shadow-lg transition-transform duration-150 hover:bg-amber-400 active:scale-95 whitespace-nowrap"
            >
              Увійти у світ
            </button>

            {!user && (
              <button
                type="button"
                disabled={authLoading}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void onSignInGmail();
                }}
                className="flex min-h-[48px] items-center gap-2 rounded-lg border border-slate-600 bg-[#121927]/95 px-4 py-3 text-sm font-semibold text-slate-100 shadow-lg transition-colors hover:border-amber-400/70 hover:text-white disabled:opacity-60 whitespace-nowrap"
              >
                <Mail className="h-4 w-4 text-amber-400" />
                <span>{authLoading ? 'Підключення...' : 'Увійти через Gmail'}</span>
              </button>
            )}
          </div>

          {authError && (
            <p className="mt-2.5 max-w-md text-xs text-rose-300">{authError}</p>
          )}
        </div>

        {/* Top-Right Status Badges: Gmail & Telegram */}
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          {user && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-400/40 bg-[#111827]/90 px-3 py-1.5 text-xs text-emerald-100 shadow-lg">
              <Mail className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              <span className="max-w-[180px] truncate">{user.email || user.displayName}</span>
              <button
                type="button"
                aria-label="Вийти з Gmail"
                onClick={() => void onSignOut()}
                className="ml-1 flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {telegramUserLabel && (
            <div className="hidden sm:block rounded-lg border border-sky-400/30 bg-[#111827]/90 px-3.5 py-2 text-xs text-sky-200">
              Telegram: {telegramUserLabel}
            </div>
          )}
        </div>
      </div>

      {/* Single flat control-hint line in bottom safe margin */}
      <div className="relative z-10 px-6 pb-4 text-center md:px-12">
        <p className="text-xs font-medium tracking-wide text-slate-300/85">
          ПК: WASD Рух · E/Клік Удар · Shift/ПКМ Щит · Q Нова · Space Ривок | Сенсор: Жести
        </p>
      </div>
    </div>
  );
}
