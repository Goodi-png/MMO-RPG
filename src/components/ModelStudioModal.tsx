import { useEffect, useState } from 'react';
import { Box, CheckCircle2, RotateCcw, Sword, Upload, X } from 'lucide-react';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  clearCustomGlb,
  getCustomModelSummaries,
  saveCustomGlb,
  type CustomModelSlot,
  type CustomModelSummary,
} from '../lib/modelStorage';

interface ModelStudioModalProps {
  onModelsUpdated: () => void;
  onClose: () => void;
}

const MAX_GLB_BYTES = 24 * 1024 * 1024;

export function ModelStudioModal({ onModelsUpdated, onClose }: ModelStudioModalProps) {
  const [summaries, setSummaries] = useState<Record<CustomModelSlot, CustomModelSummary | null>>({
    hero: null,
    weapon: null,
  });
  const [busySlot, setBusySlot] = useState<CustomModelSlot | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const refreshSummaries = async () => {
    const next = await getCustomModelSummaries();
    setSummaries(next);
  };

  useEffect(() => {
    void refreshSummaries();
  }, []);

  const handleUpload = async (slot: CustomModelSlot, file?: File) => {
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');

    if (!file.name.toLowerCase().endsWith('.glb')) {
      setErrorMsg('Підтримуються лише файли формату .glb (бінарний glTF з текстурами).');
      return;
    }
    if (file.size > MAX_GLB_BYTES) {
      setErrorMsg('Файл занадто великий (макс. 24 МБ для плавної роботи в Telegram і браузері).');
      return;
    }

    setBusySlot(slot);
    try {
      const buffer = await file.arrayBuffer();
      const loader = new GLTFLoader();
      const clips = await new Promise<string[]>((resolve, reject) => {
        loader.parse(
          buffer.slice(0),
          '',
          (gltf) => resolve((gltf.animations || []).map((c) => c.name)),
          (err) => reject(err instanceof Error ? err : new Error('Не вдалося розпізнати .glb файл.')),
        );
      });

      await saveCustomGlb(slot, file.name, buffer, clips);
      await refreshSummaries();
      onModelsUpdated();
      setStatusMsg(
        slot === 'hero'
          ? `3D-героя «${file.name}» активовано (${clips.length} анімацій).`
          : `3D-зброю «${file.name}» закріплено в руці героя.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Помилка завантаження .glb моделі.');
    } finally {
      setBusySlot(null);
    }
  };

  const handleReset = async (slot: CustomModelSlot) => {
    setErrorMsg('');
    await clearCustomGlb(slot);
    await refreshSummaries();
    onModelsUpdated();
    setStatusMsg(
      slot === 'hero'
        ? 'Повернуто стандартну 3D-модель героя.'
        : 'Повернуто стандартну зброю класу.',
    );
  };

  const formatKb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} КБ`;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-amber-500/35 bg-[#101624] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Box className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold text-amber-100">
              3D Моделі та Анімації (.glb)
            </h2>
          </div>
          <button
            type="button"
            aria-label="Закрити 3D моделі"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <p className="text-xs leading-relaxed text-slate-300">
            Завантажуйте власні <span className="font-semibold text-white">.glb</span> моделі героя або зброї, створені безкоштовно у{' '}
            <span className="text-sky-300 font-semibold">Tripo3D</span>,{' '}
            <span className="text-sky-300 font-semibold">Meshy AI</span> чи{' '}
            <span className="text-sky-300 font-semibold">Mixamo</span>. Рушій автоматично підганяє розмір і запускає анімації{' '}
            <span className="font-mono text-amber-200">Idle / Run / Attack / Block</span>.
          </p>

          {errorMsg && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {statusMsg && !errorMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{statusMsg}</span>
            </div>
          )}

          {/* Hero GLB Slot */}
          <div className="rounded-lg border border-slate-800 bg-[#0c111d] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Box className="h-4 w-4 text-amber-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Модель Героя (.glb)</h3>
                  <p className="text-[11px] text-slate-400">
                    {summaries.hero
                      ? `${summaries.hero.fileName} · ${formatKb(summaries.hero.sizeBytes)} · Анімацій: ${summaries.hero.clips.length}`
                      : 'Зараз активна стандартна 3D-модель класу'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{busySlot === 'hero' ? 'Завантаження...' : 'Обрати .glb'}</span>
                  <input
                    type="file"
                    accept=".glb,model/gltf-binary"
                    disabled={busySlot !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUpload('hero', f);
                    }}
                    className="sr-only"
                  />
                </label>
                {summaries.hero && (
                  <button
                    type="button"
                    onClick={() => void handleReset('hero')}
                    className="flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Скинути</span>
                  </button>
                )}
              </div>
            </div>

            {summaries.hero && summaries.hero.clips.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {summaries.hero.clips.slice(0, 8).map((clip) => (
                  <span
                    key={clip}
                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-sky-300"
                  >
                    {clip}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Weapon GLB Slot */}
          <div className="rounded-lg border border-slate-800 bg-[#0c111d] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sword className="h-4 w-4 text-sky-400" />
                <div>
                  <h3 className="text-sm font-semibold text-white">Модель Зброї (.glb)</h3>
                  <p className="text-[11px] text-slate-400">
                    {summaries.weapon
                      ? `${summaries.weapon.fileName} · ${formatKb(summaries.weapon.sizeBytes)}`
                      : 'Зараз активна стандартна зброя (меч / посох / лук)'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-lg border border-sky-400/50 bg-sky-500/15 px-3.5 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25">
                  <Upload className="h-3.5 w-3.5" />
                  <span>{busySlot === 'weapon' ? 'Завантаження...' : 'Обрати .glb'}</span>
                  <input
                    type="file"
                    accept=".glb,model/gltf-binary"
                    disabled={busySlot !== null}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handleUpload('weapon', f);
                    }}
                    className="sr-only"
                  />
                </label>
                {summaries.weapon && (
                  <button
                    type="button"
                    onClick={() => void handleReset('weapon')}
                    className="flex min-h-[38px] items-center gap-1 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Скинути</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Workflow guide */}
          <div className="rounded-lg border border-slate-800/80 bg-[#090d16] p-3.5 text-[11px] leading-relaxed text-slate-400 space-y-1">
            <p className="font-semibold text-slate-200">
              Безкоштовний пайплайн (Варіант 3):
            </p>
            <p>1. Згенеруйте персонажа чи меч на <span className="text-slate-200">tripo3d.ai</span> (200 кредитів/міс) або <span className="text-slate-200">meshy.ai</span> (100 кредитів/міс) → експортуйте <span className="text-slate-200">.glb</span>.</p>
            <p>2. Для анімацій удару, бігу й блоку завантажте персонажа у безкоштовний <span className="text-slate-200">mixamo.com</span> та збережіть як <span className="text-slate-200">.glb</span> (або конвертуйте у Blender).</p>
            <p>3. Примітка: <span className="text-slate-200">Google Stitch AI</span> створює макети інтерфейсу (UI/UX), а не 3D-моделі — для інтерфейсу ви можете кинути скріншот зі Stitch прямо в чат.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
