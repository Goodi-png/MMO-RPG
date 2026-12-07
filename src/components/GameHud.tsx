import { useState } from 'react';
import {
  Bot,
  Box,
  Compass,
  Maximize2,
  Menu,
  MessageSquare,
  Minimize2,
  Pause,
  Search,
  Send,
  Shield,
  Sparkles,
  Sword,
  User,
  Users,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import type { HudSnapshot, InputBridge } from '../game/RpgWorldCanvas';
import { getBiomeConfig, type HeroClass } from '../game/rules';
import type { MmoChatMessage } from '../lib/mmoClient';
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
  menuOpen?: boolean;
  onlineCount?: number;
  chatMessages?: MmoChatMessage[];
  onSendChat?: (text: string) => void;
  inputBridgeRef: React.MutableRefObject<InputBridge>;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onOpenPanel: (panel: ActivePanel) => void;
  onMenuOpenChange?: (open: boolean) => void;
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

const CLASS_BADGE: Record<HeroClass, { label: string; color: string }> = {
  warden: { label: 'Вартовий', color: 'text-amber-300' },
  arcanist: { label: 'Арканіст', color: 'text-sky-300' },
  ranger: { label: 'Слідопит', color: 'text-emerald-300' },
};

const FLOATING_TEXT_CLASS: Record<HudSnapshot['floatingTexts'][number]['kind'], string> = {
  damage: 'text-rose-300 font-bold text-sm sm:text-base',
  crit: 'text-amber-300 font-extrabold text-base sm:text-lg',
  parry: 'text-yellow-200 font-extrabold text-sm sm:text-base',
  heal: 'text-emerald-300 font-bold text-sm sm:text-base',
  shard: 'text-sky-300 font-bold text-xs sm:text-sm',
};

export function GameHud({
  hud,
  heroName,
  heroLevel,
  userEmail,
  muted,
  activePanel,
  menuOpen: controlledMenuOpen,
  onlineCount = 1,
  chatMessages = [],
  onSendChat,
  inputBridgeRef,
  onToggleMute,
  onTogglePause,
  onOpenPanel,
  onMenuOpenChange,
}: GameHudProps) {
  const [internalMenuOpen, setInternalMenuOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const menuOpen = controlledMenuOpen ?? internalMenuOpen;
  const setMenuOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(menuOpen) : next;
    setInternalMenuOpen(resolved);
    onMenuOpenChange?.(resolved);
  };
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

  const classMeta = CLASS_BADGE[hud.heroClass] || CLASS_BADGE.warden;
  const biomeMeta = getBiomeConfig(hud.biome);

  // Map world coordinates (-40..40) onto 96x96 radar SVG
  const mapRadarX = (wx: number) => 48 + (wx / 40) * 42;
  const mapRadarY = (wz: number) => 48 + (wz / 40) * 42;
  const heroDeg = (-hud.radar.facing * 180) / Math.PI;

  const attackSkillLabel =
    hud.heroClass === 'arcanist'
      ? 'Ефірний заряд'
      : hud.heroClass === 'ranger'
        ? 'Стріла'
        : 'Удар мечем';

  return (
    <>
      {/* Fullscreen touch & pointer gesture control layer */}
      <GestureOverlay
        inputBridgeRef={inputBridgeRef}
        active={activePanel === 'none' && hud.outcome === 'none' && !menuOpen}
      />

      {/* World-Projected Enemy HP Bars & Floating Combat Text */}
      {activePanel === 'none' && hud.outcome === 'none' && (
        <div className="fixed inset-0 z-[8] pointer-events-none select-none overflow-hidden">
          {hud.enemyBars.map((eb) => {
            const pct = Math.max(0, Math.min(100, (eb.hp / Math.max(1, eb.maxHp)) * 100));
            return (
              <div
                key={`eb-${eb.id}`}
                className="absolute -translate-x-1/2 -translate-y-full flex flex-col items-center gap-0.5"
                style={{ left: `${eb.xPct}%`, top: `${eb.yPct}%` }}
              >
                <span className="rounded bg-[#0b0f17]/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-slate-200 whitespace-nowrap">
                  {eb.label} · {eb.hp}
                </span>
                <div className="h-1.5 w-16 overflow-hidden rounded-full border border-slate-700/90 bg-slate-950/90 shadow">
                  <div
                    className="h-full bg-rose-500 transition-transform duration-100 origin-left"
                    style={{ transform: `scaleX(${pct / 100})` }}
                  />
                </div>
              </div>
            );
          })}

          {hud.remoteLabels.map((rp) => (
            <div
              key={`rp-${rp.id}`}
              className="absolute -translate-x-1/2 -translate-y-full flex items-center gap-1 rounded-md border border-emerald-400/50 bg-[#0b1322]/85 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 shadow whitespace-nowrap"
              style={{ left: `${rp.xPct}%`, top: `${rp.yPct}%` }}
            >
              <span>{rp.name}</span>
              <span className="font-mono-num text-amber-300">Рів.{rp.level}</span>
            </div>
          ))}

          {hud.floatingTexts.map((ft) => (
            <div
              key={ft.id}
              className={`absolute -translate-x-1/2 -translate-y-1/2 font-mono-num drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)] whitespace-nowrap ${FLOATING_TEXT_CLASS[ft.kind]}`}
              style={{
                left: `${ft.xPct}%`,
                top: `${ft.yPct}%`,
                opacity: ft.alpha,
              }}
            >
              {ft.text}
            </div>
          ))}
        </div>
      )}

      <div className="fixed inset-0 z-10 pointer-events-none select-none flex flex-col justify-between safe-top safe-bottom">
        {/* Top Perimeter Clusters */}
        <div className="flex items-start justify-between gap-2 px-2.5 pt-2.5 sm:px-5 sm:pt-4">
          {/* Top-Left: Hero Frame (Vitality, Stamina & Aether Shards) */}
          <div className="flex flex-col items-start gap-1.5 min-w-0">
            <div
              className="pointer-events-auto flex flex-col gap-1.5 rounded-xl border border-amber-500/35 bg-[#0d1320]/90 px-2.5 py-2 sm:px-3.5 sm:py-2.5 shadow-xl backdrop-blur-sm"
              aria-label="Стан героя"
            >
              <div className="flex items-center gap-2 sm:gap-2.5">
                <div className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border border-amber-500/40 bg-[#141d31]">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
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
                </div>
                <div className="min-w-[104px] sm:min-w-[176px]">
                  <div className="flex items-baseline justify-between gap-1.5">
                    <span className="text-[11px] sm:text-xs font-semibold text-amber-100 truncate max-w-[74px] sm:max-w-[116px]">
                      {heroName}
                    </span>
                    <span className={`text-[10px] font-semibold ${classMeta.color}`}>
                      {classMeta.label}
                    </span>
                    <span className="font-mono-num text-[11px] sm:text-xs font-bold text-amber-300 shrink-0">
                      Рів.{heroLevel}
                    </span>
                  </div>
                  {/* HP Bar */}
                  <div className="mt-1 h-2 w-full overflow-hidden rounded-sm bg-slate-800">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-transform duration-150 origin-left"
                      style={{ transform: `scaleX(${hpPct / 100})` }}
                    />
                  </div>
                  {/* Stamina Bar */}
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-sm bg-slate-800/90">
                    <div
                      className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-transform duration-100 origin-left"
                      style={{ transform: `scaleX(${staminaPct / 100})` }}
                    />
                  </div>
                </div>
                <div className="text-right font-mono-num leading-tight">
                  <div className="text-xs sm:text-sm font-bold text-white">{hud.hp}</div>
                  <div className="text-[10px] text-sky-300">{hud.stamina}</div>
                </div>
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
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="flex items-center gap-1 font-mono-num text-emerald-300">
                  <Users className="h-3 w-3" />
                  <strong>{onlineCount}</strong>
                </span>
                {hud.combo > 1 && (
                  <>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono-num text-[10px] font-bold text-amber-300">
                      {hud.combo}x КОМБО
                    </span>
                  </>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0b101b]/85 px-2.5 py-0.5 text-[10px] font-medium text-slate-300">
              <Compass className="h-3 w-3 text-sky-400 shrink-0" />
              <span>{biomeMeta.name}</span>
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

          {/* Top-Right: Utility Icons + Menu + Compact Arena Radar */}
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

            {menuOpen ? (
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
            ) : (
              /* Compact Arena Radar (shows Portal, Shards, Enemies, Hero direction) */
              <div
                aria-label="Радар арени"
                className="pointer-events-none hidden sm:flex flex-col items-center rounded-full border border-amber-500/30 bg-[#0b111e]/85 p-1 shadow-lg"
              >
                <svg width="88" height="88" viewBox="0 0 96 96" aria-hidden="true">
                  <circle cx="48" cy="48" r="44" fill="#090e18" stroke="#1e293b" strokeWidth="1.5" />
                  <circle cx="48" cy="48" r="28" fill="none" stroke="#1e293b" strokeDasharray="3 3" strokeWidth="1" />
                  {/* Portal Obelisk beacon at (0, -16) */}
                  <polygon
                    points={`${mapRadarX(0)},${mapRadarY(-16) - 4.5} ${mapRadarX(0) + 4.5},${mapRadarY(-16)} ${mapRadarX(0)},${mapRadarY(-16) + 4.5} ${mapRadarX(0) - 4.5},${mapRadarY(-16)}`}
                    fill="#38bdf8"
                    stroke="#bae6fd"
                    strokeWidth="1"
                  />
                  {/* Remaining Shards */}
                  {hud.radar.shards.map((sh, idx) => (
                    <circle
                      key={`rs-${idx}`}
                      cx={mapRadarX(sh.x)}
                      cy={mapRadarY(sh.z)}
                      r="2.2"
                      fill="#7dd3fc"
                    />
                  ))}
                  {/* Active Enemies */}
                  {hud.radar.enemies.map((en, idx) => (
                    <circle
                      key={`re-${idx}`}
                      cx={mapRadarX(en.x)}
                      cy={mapRadarY(en.z)}
                      r={en.archetype === 'bastion' ? 3.2 : 2.5}
                      fill={en.archetype === 'wisp' ? '#fbbf24' : '#f43f5e'}
                    />
                  ))}
                  {/* Remote MMO Players */}
                  {hud.radar.peers.map((peer, idx) => (
                    <circle
                      key={`rp-dot-${idx}`}
                      cx={mapRadarX(peer.x)}
                      cy={mapRadarY(peer.z)}
                      r="3"
                      fill="#34d399"
                      stroke="#ffffff"
                      strokeWidth="0.7"
                    />
                  ))}
                  {/* Hero directional arrow */}
                  <g transform={`translate(${mapRadarX(hud.radar.px)}, ${mapRadarY(hud.radar.pz)}) rotate(${heroDeg})`}>
                    <polygon points="0,-5 3.6,3.5 0,1.5 -3.6,3.5" fill="#fbbf24" stroke="#ffffff" strokeWidth="0.8" />
                  </g>
                </svg>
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
              Портал Обеліску поруч · [G] або торкніться для Genie 4
            </button>
          </div>
        )}

        {/* Bottom HUD: Desktop RPG Action Bar + Mobile Gesture Hint */}
        <div className="px-4 pb-2.5 flex flex-col items-center gap-1.5">
          {/* Desktop 4-Slot Skill Action Bar */}
          <div className="hidden md:flex items-center gap-2 pointer-events-auto rounded-xl border border-amber-500/30 bg-[#0b111e]/90 px-2.5 py-2 shadow-2xl backdrop-blur-sm">
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                inputBridgeRef.current.triggerAttack = true;
              }}
              className="relative flex h-12 min-w-[92px] items-center gap-2 overflow-hidden rounded-lg border border-amber-400/40 bg-[#131b2d] px-2.5 text-left hover:border-amber-300"
            >
              {hud.attackCdRatio > 0 && (
                <div
                  className="absolute inset-0 bg-black/60 origin-bottom"
                  style={{ transform: `scaleY(${hud.attackCdRatio})` }}
                />
              )}
              <Sword className="relative z-10 h-4 w-4 text-amber-300 shrink-0" />
              <div className="relative z-10 leading-tight">
                <div className="text-[11px] font-semibold text-slate-100">{attackSkillLabel}</div>
                <div className="font-mono-num text-[10px] text-amber-300/90">E / ЛКМ</div>
              </div>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setChatOpen((v) => !v);
              }}
              className={`relative flex h-12 min-w-[78px] items-center gap-1.5 rounded-lg border px-2.5 text-left ${
                chatOpen
                  ? 'border-emerald-400 bg-emerald-500/20'
                  : 'border-slate-700 bg-[#131b2d] hover:border-slate-500'
              }`}
            >
              <MessageSquare className="h-4 w-4 text-emerald-300 shrink-0" />
              <div className="leading-tight">
                <div className="text-[11px] font-semibold text-slate-100">Чат</div>
                <div className="font-mono-num text-[10px] text-emerald-300/90">
                  {chatMessages.length}
                </div>
              </div>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onPointerDown={() => {
                inputBridgeRef.current.isBlocking = true;
              }}
              onPointerUp={() => {
                inputBridgeRef.current.isBlocking = false;
              }}
              onPointerLeave={() => {
                inputBridgeRef.current.isBlocking = false;
              }}
              className={`relative flex h-12 min-w-[88px] items-center gap-2 rounded-lg border px-2.5 text-left ${
                hud.isBlocking
                  ? 'border-sky-300 bg-sky-500/25'
                  : 'border-slate-700 bg-[#131b2d] hover:border-sky-400/50'
              }`}
            >
              <Shield className="h-4 w-4 text-sky-300 shrink-0" />
              <div className="leading-tight">
                <div className="text-[11px] font-semibold text-slate-100">Щит / Парі</div>
                <div className="font-mono-num text-[10px] text-sky-300/90">Shift / ПКМ</div>
              </div>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                inputBridgeRef.current.triggerSkill = true;
              }}
              className={`relative flex h-12 min-w-[96px] items-center gap-2 overflow-hidden rounded-lg border px-2.5 text-left ${
                hud.stamina >= 38 && hud.skillCdRatio === 0
                  ? 'border-cyan-400/50 bg-[#131b2d] hover:border-cyan-300'
                  : 'border-slate-800 bg-[#0d1320] opacity-70'
              }`}
            >
              {hud.skillCdRatio > 0 && (
                <div
                  className="absolute inset-0 bg-black/65 origin-bottom"
                  style={{ transform: `scaleY(${hud.skillCdRatio})` }}
                />
              )}
              <Sparkles className="relative z-10 h-4 w-4 text-cyan-300 shrink-0" />
              <div className="relative z-10 leading-tight">
                <div className="text-[11px] font-semibold text-slate-100">Ефірна Нова</div>
                <div className="font-mono-num text-[10px] text-cyan-300/90">Q · 38 MP</div>
              </div>
            </button>

            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                inputBridgeRef.current.triggerDash = true;
              }}
              className={`relative flex h-12 min-w-[88px] items-center gap-2 overflow-hidden rounded-lg border px-2.5 text-left ${
                hud.stamina >= 20 && hud.dashCdRatio === 0
                  ? 'border-emerald-400/45 bg-[#131b2d] hover:border-emerald-300'
                  : 'border-slate-800 bg-[#0d1320] opacity-70'
              }`}
            >
              {hud.dashCdRatio > 0 && (
                <div
                  className="absolute inset-0 bg-black/65 origin-bottom"
                  style={{ transform: `scaleY(${hud.dashCdRatio})` }}
                />
              )}
              {hud.dashReady ? (
                <Wind className="relative z-10 h-4 w-4 text-emerald-300 shrink-0" />
              ) : (
                <Zap className="relative z-10 h-4 w-4 text-slate-400 shrink-0" />
              )}
              <div className="relative z-10 leading-tight">
                <div className="text-[11px] font-semibold text-slate-100">Ривок</div>
                <div className="font-mono-num text-[10px] text-emerald-300/90">Space · 20</div>
              </div>
            </button>
          </div>

          {chatOpen && onSendChat && (
            <div className="pointer-events-auto mb-1 w-full max-w-sm rounded-xl border border-slate-700/80 bg-[#0b101d]/95 p-2.5 shadow-2xl">
              <div className="max-h-28 space-y-1 overflow-y-auto pr-1 text-xs">
                {chatMessages.length === 0 ? (
                  <p className="text-slate-400">Поки немає повідомлень. Напишіть іншим гравцям!</p>
                ) : (
                  chatMessages.slice(-8).map((m, i) => (
                    <div key={`${m.timestamp}-${i}`} className="leading-snug text-slate-200">
                      <span className="font-semibold text-emerald-300">{m.name}: </span>
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!chatInput.trim()) return;
                  onSendChat(chatInput);
                  setChatInput('');
                }}
                className="mt-2 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={140}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Повідомлення у світ..."
                  className="min-h-[34px] flex-1 rounded-lg border border-slate-700 bg-[#070b14] px-2.5 text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Надіслати повідомлення"
                  className="flex h-[34px] w-[34px] items-center justify-center rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>
          )}

          <p className="pointer-events-none text-[11px] font-medium tracking-wide text-slate-200/75 md:hidden text-center">
            Ліворуч: джойстик · Праворуч: тап удар · 2×тап Нова · затримати щит · свайп ривок
          </p>
          <p className="pointer-events-none hidden md:block text-[11px] font-medium tracking-wide text-slate-200/65 text-center">
            WASD Рух · E/Клік Удар · Shift/ПКМ Щит · Q Нова · Space Ривок · Esc Пауза
          </p>
        </div>
      </div>
    </>
  );
}
