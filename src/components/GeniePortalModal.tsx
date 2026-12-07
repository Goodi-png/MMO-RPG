import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Compass, Loader2, Play, Square, X } from 'lucide-react';
import { LORE_CATALOG } from '../data/loreCatalog';
import { getBiomeConfig, type BiomeId } from '../game/rules';
import { startGenieWorld, type GenieMoveKey, type GenieWorldHandle } from '../lib/genieClient';

interface GeniePortalModalProps {
  currentBiome: BiomeId;
  onSelectBiome: (biome: BiomeId) => void;
  initialPrompt?: string;
  onClose: () => void;
}

const BIOME_IDS: BiomeId[] = ['citadel', 'caverns', 'forge'];

const PORTAL_WORLDS = LORE_CATALOG.filter((item) => item.category === 'portal' || item.category === 'biome');

const KEY_MAP: Record<string, GenieMoveKey> = {
  KeyW: 'key_w',
  KeyA: 'key_a',
  KeyS: 'key_s',
  KeyD: 'key_d',
  ArrowUp: 'arrow_up',
  ArrowDown: 'arrow_down',
  ArrowLeft: 'arrow_left',
  ArrowRight: 'arrow_right',
};

export function GeniePortalModal({
  currentBiome,
  onSelectBiome,
  initialPrompt,
  onClose,
}: GeniePortalModalProps) {
  const [prompt, setPrompt] = useState(
    initialPrompt || PORTAL_WORLDS[0].worldPrompt,
  );
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live' | 'quota' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(120);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const handleRef = useRef<GenieWorldHandle | null>(null);
  const heldKeysRef = useRef<Set<GenieMoveKey>>(new Set());

  const stopSession = useCallback(async () => {
    const h = handleRef.current;
    handleRef.current = null;
    heldKeysRef.current.clear();
    if (h) {
      await h.stop();
    }
    setStatus('idle');
  }, []);

  useEffect(() => {
    return () => {
      const h = handleRef.current;
      handleRef.current = null;
      if (h) {
        void h.stop();
      }
    };
  }, []);

  useEffect(() => {
    if (status !== 'live') return;
    setSecondsLeft(120);
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [status]);

  useEffect(() => {
    if (status !== 'live') return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const mapped = KEY_MAP[e.code];
      if (mapped && handleRef.current) {
        e.preventDefault();
        heldKeysRef.current.add(mapped);
        void handleRef.current.sendKey('key_down', mapped);
      } else if (e.code === 'KeyE' && handleRef.current) {
        void handleRef.current.steerWorld('A glowing ancient rune portal opens ahead with golden sparks.');
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = KEY_MAP[e.code];
      if (mapped && handleRef.current && heldKeysRef.current.has(mapped)) {
        heldKeysRef.current.delete(mapped);
        void handleRef.current.sendKey('key_up', mapped);
      }
    };

    const releaseAll = () => {
      if (!handleRef.current) return;
      for (const k of heldKeysRef.current) {
        void handleRef.current.sendKey('key_up', k);
      }
      heldKeysRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', releaseAll);
    };
  }, [status]);

  const launchWorld = async () => {
    if (!videoRef.current || status === 'connecting') return;
    setErrorMsg('');
    setStatus('connecting');
    try {
      const res = await fetch('/api/genie/session', { method: 'POST' });
      const data = (await res.json()) as {
        available?: boolean;
        interactionId?: string;
        authToken?: string;
        error?: string;
        code?: string;
      };
      if (
        res.status === 402 ||
        res.status === 429 ||
        res.status === 403 ||
        data.available === false ||
        data.code === 'QUOTA_DEPLETED' ||
        data.code === 'GEMINI_KEY_ERROR'
      ) {
        setErrorMsg(
          data.error ||
            'Кредити або квоту Gemini API вичерпано. Перевірте ключ або білінг у Settings → Secrets.',
        );
        setStatus('quota');
        return;
      }
      if (!res.ok || !data.interactionId || !data.authToken) {
        throw new Error(data.error || 'Не вдалося створити сесію Genie 4.');
      }

      const handle = await startGenieWorld(
        videoRef.current,
        data.interactionId,
        data.authToken,
        prompt.trim(),
        (err) => {
          setErrorMsg(err);
          setStatus('error');
        },
        () => {
          handleRef.current = null;
          setStatus('idle');
        },
      );
      handleRef.current = handle;
      setStatus('live');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка підключення до Genie 4.');
      setStatus('error');
    }
  };

  const handleClose = async () => {
    await stopSession();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-amber-500/35 bg-[#101624] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Compass className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-xl font-bold text-amber-100">
              Портал Світів · 3D Біоми та Genie 4
            </h2>
          </div>
          <div className="flex items-center gap-3">
            {status === 'live' && (
              <span className="font-mono-num text-xs font-semibold text-sky-300">
                {secondsLeft}s
              </span>
            )}
            <button
              type="button"
              aria-label="Закрити портал Genie 4"
              onClick={() => void handleClose()}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Free Instant 3D Biomes */}
          <div className="rounded-xl border border-emerald-500/30 bg-[#0b101b] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-emerald-200">
                Миттєвий 3D-Портал (Безкоштовно · Локальний рушій)
              </h3>
              <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Без API-ключа
              </span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {BIOME_IDS.map((id) => {
                const cfg = getBiomeConfig(id);
                const active = currentBiome === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      onSelectBiome(id);
                      void handleClose();
                    }}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      active
                        ? 'border-amber-400 bg-amber-500/15'
                        : 'border-slate-700 bg-[#111827] hover:border-sky-400/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-white">{cfg.name}</span>
                      {cfg.hasBoss && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                          БОС
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] leading-snug text-slate-400">
                      {cfg.subtitle}
                    </p>
                    <div className="mt-2 text-[11px] font-semibold text-sky-300">
                      {active ? '✓ Ви тут' : 'Перейти в біом →'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* WebRTC Video Viewport */}
          <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-slate-800 bg-[#080c14]">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              className="h-full w-full object-cover"
            />
            {status !== 'live' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                {status === 'connecting' ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
                    <p className="mt-2 text-sm text-slate-300">
                      Відкриття WebRTC-порталу Genie 4...
                    </p>
                  </>
                ) : status === 'quota' ? (
                  <div className="max-w-md space-y-3">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/15 text-amber-300">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <h3 className="text-sm font-bold text-amber-100">
                      Потрібні кредити Gemini API для Genie 4
                    </h3>
                    <p className="text-xs leading-relaxed text-slate-300">
                      {errorMsg} Поповніть білінг або оновіть ключ у AI Studio (<span className="font-semibold text-white">Settings → Secrets</span>), а поки ви можете продовжити пригоду у 3D Цитаделі.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleClose()}
                      className="min-h-[40px] rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                    >
                      Повернутися в 3D Цитадель
                    </button>
                  </div>
                ) : (
                  <p className="max-w-md text-sm text-slate-300">
                    Оберіть біом або опишіть власний світ нижче, щоб запустити інтерактивну 720p-симуляцію у реальному часі.
                  </p>
                )}
              </div>
            )}
          </div>

          {errorMsg && status === 'error' && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-4 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* World Presets */}
          <div className="flex flex-wrap gap-2">
            {PORTAL_WORLDS.map((w) => (
              <button
                key={w.id}
                type="button"
                disabled={status === 'live' || status === 'connecting'}
                onClick={() => setPrompt(w.worldPrompt)}
                className={`min-h-[36px] rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                  prompt === w.worldPrompt
                    ? 'border-sky-400 bg-sky-500/20 text-sky-100'
                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                }`}
              >
                {w.title}
              </button>
            ))}
          </div>

          {/* Prompt Editor */}
          <div>
            <label htmlFor="genie-world-prompt" className="mb-1.5 block text-xs font-semibold text-slate-300">
              Опис порталу світу
            </label>
            <textarea
              id="genie-world-prompt"
              rows={2}
              value={prompt}
              disabled={status === 'live' || status === 'connecting'}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0b0f17] px-3 py-2 text-sm text-slate-100 focus:border-sky-400 focus:outline-none disabled:opacity-60"
            />
          </div>

          {/* Live Steering & Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {status === 'live' ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onPointerDown={() => void handleRef.current?.sendKey('key_down', 'key_w')}
                  onPointerUp={() => void handleRef.current?.sendKey('key_up', 'key_w')}
                  onPointerLeave={() => void handleRef.current?.sendKey('key_up', 'key_w')}
                  className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Йти вперед (W)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleRef.current?.steerWorld('Glowing golden runes illuminate the path ahead.')
                  }
                  className="min-h-[40px] rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200"
                >
                  Закликати Руни (E)
                </button>
                <button
                  type="button"
                  onClick={() => void stopSession()}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500"
                >
                  <Square className="h-3.5 w-3.5" />
                  <span>Закрити портал</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={status === 'connecting' || !prompt.trim()}
                onClick={() => void launchWorld()}
                className="flex min-h-[44px] items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                <span>Відкрити Портал Genie 4</span>
              </button>
            )}

            <p className="text-xs text-slate-400">
              Керування у порталі: WASD / Стрілки · Макс. сесія 120с
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
