import { useState } from 'react';
import {
  Bot,
  Box,
  Compass,
  Maximize2,
  Menu,
  Minimize2,
  Pause,
  Search,
  Shield,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { HudSnapshot, InputBridge } from '../game/RpgWorldCanvas';
import { toggleAppFullscreen } from '../lib/telegram';
import { GestureOverlay } from './GestureOverlay';

export type ActivePanel = 'none' | 'genie' | 'lore' | 'telegram' | 'profile' | 'models';

interface GameHudProps {
  hud: HudSnapshot;
  heroName: string;
  heroLevel: number;
  userEmail: string | null;
  muted: boolean;
  activePanel: ActivePanel;
  inputBridgeRef: React.MutableRefObject<InputBridge>;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenPanel: (panel: ActivePanel) => void;
}

const BADGE_CONFIG: Record<
  Exclude<HudSnapshot['actionBadge'], 'none'>,
  { label: string; className: string }
> = {
  parry: {
    label: 'ІДЕАЛЬНЕ ПАРІРУВАННЯ!',
    className: 'border-amber-300 bg-amber-500/25 text-amber-200',
  },
  block: {
    label: 'ЩИТ ПОГЛИНУВ УДАР',
    className: 'border-sky-400/70 bg-sky-500/20 text-sky-200',
  },
  nova: {
    label: 'ЕФІРНА НОВА!',
    className: 'border-cyan-300 bg-cyan-500/25 text-cyan-100',
  },
  heal: {
    label: '+24 ЗДОРОВʼЯ',
    className: 'border-emerald-400 bg-emerald-500/25 text-emerald-200',
  },
};

export function GameHud({
  hud,
  heroName,
  heroLevel,
  userEmail,
  muted,
  activePanel,
  inputBridgeRef,
  onToggleMute,
  onTogglePause,
  onOpenPanel,
}: GameHudProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const staminaPct = Math.max(
    0,
    Math.min(100, (hud.stamina / Math.max(1, hud.maxStamina)) * 100),
  );

  const handleSelectMenuPanel = (panel: ActivePanel) => {
    setMenuOpen(false);
    onOpenPanel(activePanel === panel ? 'none' : panel);
  };

  const activeBadge =
    hud.actionBadge !== 'none'
      ? BADGE_CONFIG[hud.actionBadge]
      : hud.isBlocking
        ? {
            label: 'БЛОК ЩИТОМ',
            className: 'border-sky-400/60 bg-sky-500/15 text-sky-200',
          }
        : null;

  return (
    <>
      {/* Fullscreen touch & pointer gesture control layer (no copyable buttons) */}
      <GestureOverlay
        inputBridgeRef={inputBridgeRef}
        active={activePanel === 'none' && hud.outcome === 'none'}
      />

      <div className="fixed inset-0 z-10 pointer-events-none select-none flex flex-col justify-between safe-top safe-bottom">
        {/* Top Perimeter Clusters */}
        <div className="flex items-start justify-between gap-2 px-2.5 pt-2.5 sm:px-5 sm:pt-4">
          {/* Top-Left: Vitality, Stamina & Aether Shards */}
          <div className="flex flex-col items-start gap-1.5 min-w-0">
            <div
              className="pointer-events-auto flex flex-col gap-1.5 rounded-lg border border-amber-500/30 bg-[#0d1320]/90 px-2.5 py-1.5 sm:px-3 sm:py-2 shadow-lg"
              aria-label="Стан героя"
            >
              <div className="flex items-center gap-2 sm:gap-2.5">
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                  className="shrink-0 sm:w-[22px] sm:h-[22px]"
                >
                  <path
                    d="M12 2L4 5.5V11.5C4 16.8 7.4 21.4 12 22.8C16.6 21.4 20 16.8 20 11.5V5.5L12 2Z"
                    fill="#1e293b"
                    stroke={hud.isBlocking ? '#38bdf8' : '#f59e0b'}
                    strokeWidth="1.8"
                  />
                  <path
                    d="M12 6V18M7.5 11H16.5"
                    stroke={hud.isBlocking ? '#bae6fd' : '#fbbf24'}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="min-w-[96px] sm:min-w-[168px]">
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="text-[11px] sm:text-xs font-semibold text-amber-100 truncate max-w-[68px] sm:max-w-[110px]">
                      {heroName}
                    </span>
                    <span className="font-mono-num text-[11px] sm:text-xs font-bold text-amber-300 shrink-0">
                      Рів.{heroLevel}
                    </span>
                  </div>
                  {/* HP Bar */}
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-sm bg-slate-800">
                    <div
                      className="h-full bg-emerald-500 transition-transform duration-150 origin-left"
                      style={{ transform: `scaleX(${hpPct / 100})` }}
                    />
                  </div>
                  {/* Stamina Bar (for Block/Parry, Nova & Dash) */}
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-slate-800/90">
                    <div
                      className="h-full bg-sky-400 transition-transform duration-100 origin-left"
                      style={{ transform: `scaleX(${staminaPct / 100})` }}
                    />
                  </div>
                </div>
                <span className="font-mono-num text-xs sm:text-sm font-bold text-white">
                  {hud.hp}
                </span>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 text-[11px] sm:text-xs text-slate-300">
                <span className="flex items-center gap-1 font-mono-num">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <polygon
                      points="12,2 20,12 12,22 4,12"
                      fill="#0ea5e9"
                      stroke="#bae6fd"
                      strokeWidth="1.8"
                    />
                  </svg>
                  <strong className="text-sky-300">{hud.shards}</strong>/{hud.targetShards}
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="font-mono-num text-slate-300">
                  Вороги: <strong className="text-amber-300">{hud.enemiesDefeated}</strong>
                </span>
                {hud.combo > 1 && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="font-mono-num font-bold text-amber-400">
                      {hud.combo}x
                    </span>
                  </>
                )}
              </div>
            </div>

            {activeBadge && (
              <div
                className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-bold tracking-wide shadow-md ${activeBadge.className}`}
              >
                <Shield className="h-3.5 w-3.5 shrink-0" />
                <span>{activeBadge.label}</span>
              </div>
            )}
          </div>

          {/* Top-Right: Minimal Utility Icons + Single Unified Menu */}
          <div className="relative pointer-events-auto flex flex-col items-end gap-2 shrink-0">
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                type="button"
                tabIndex={-1}
                aria-label={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700 bg-[#0d1320]/90 text-slate-200 hover:border-amber-400/50 hover:text-white"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label={isFullscreen ? 'Згорнути екран' : 'На весь екран'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  void toggleAppFullscreen().then((next) => setIsFullscreen(next));
                }}
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700 bg-[#0d1320]/90 text-slate-200 hover:border-amber-400/50 hover:text-white"
              >
                {isFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Пауза"
                onClick={(e) => {
                  e.currentTarget.blur();
                  setMenuOpen(false);
                  onTogglePause();
                }}
                className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg border border-slate-700 bg-[#0d1320]/90 text-slate-200 hover:border-amber-400/50 hover:text-white"
              >
                <Pause className="h-4 w-4" />
              </button>
              <button
                type="button"
                tabIndex={-1}
                aria-label="Меню світу"
                aria-expanded={menuOpen}
                onClick={(e) => {
                  e.currentTarget.blur();
                  setMenuOpen((v) => !v);
                }}
                className={`flex h-9 sm:h-10 items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 text-xs font-semibold transition-colors ${
                  menuOpen
                    ? 'border-amber-400 bg-amber-500 text-slate-950'
                    : 'border-amber-500/40 bg-[#0d1320]/90 text-amber-100 hover:border-amber-400'
                }`}
              >
                {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                <span className="hidden sm:inline">Меню</span>
              </button>
            </div>

            {menuOpen && (
              <div className="w-56 rounded-xl border border-amber-500/35 bg-[#0d1320]/95 p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={() => handleSelectMenuPanel('profile')}
                  className="flex w-full min-h-[42px] items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-slate-800"
                >
                  <span className="flex items-center gap-2">
                    <User className="h-4 w-4 text-amber-400" />
                    <span>Профіль і Gmail</span>
                  </span>
                  {userEmail && (
                    <span className="max-w-[82px] truncate text-[10px] text-emerald-300">
                      {userEmail}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenuPanel('telegram')}
                  className="flex w-full min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-slate-800"
                >
                  <Bot className="h-4 w-4 text-sky-400" />
                  <span>Telegram Бот</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenuPanel('genie')}
                  className="flex w-full min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-slate-800"
                >
                  <Compass className="h-4 w-4 text-amber-300" />
                  <span>Портал Genie 4</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenuPanel('lore')}
                  className="flex w-full min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-slate-800"
                >
                  <Search className="h-4 w-4 text-emerald-300" />
                  <span>Пошук Лору</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectMenuPanel('models')}
                  className="flex w-full min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-100 hover:bg-slate-800"
                >
                  <Box className="h-4 w-4 text-amber-400" />
                  <span>3D Моделі (.glb)</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Contextual Portal Prompt (only when hero is near Portal Obelisk) */}
        {hud.nearPortal && activePanel === 'none' && (
          <div className="pointer-events-auto mx-auto mb-auto mt-3">
            <button
              type="button"
              onClick={() => onOpenPanel('genie')}
              className="min-h-[44px] rounded-lg border border-sky-400/60 bg-[#0d1524]/95 px-4 py-2 text-xs sm:text-sm font-semibold text-sky-200 shadow-lg hover:bg-sky-950/90"
            >
              Портал Обеліску поруч · Торкніться для Genie 4
            </button>
          </div>
        )}

        {/* Single flat non-interactive gesture hint along bottom safe margin */}
        <div className="pointer-events-none px-4 pb-2 text-center">
          <p className="text-[11px] font-medium tracking-wide text-slate-200/75 md:hidden">
            Ліворуч: джойстик · Праворуч: тап удар · 2×тап Нова · затримати щит · свайп ривок
          </p>
          <p className="hidden md:block text-[11px] font-medium tracking-wide text-slate-200/70">
            WASD Рух · E/Клік Удар · Shift/ПКМ Щит · Q Нова · Space Ривок · Esc Пауза
          </p>
        </div>
      </div>
    </>
  );
}
