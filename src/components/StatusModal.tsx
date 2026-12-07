interface StatusModalProps {
  mode: 'paused' | 'victory' | 'defeat';
  shards: number;
  targetShards: number;
  enemiesDefeated: number;
  durationSec: number;
  score: number;
  bestScore: number;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
}

export function StatusModal({
  mode,
  shards,
  targetShards,
  enemiesDefeated,
  durationSec,
  score,
  bestScore,
  onResume,
  onRestart,
  onTitle,
}: StatusModalProps) {
  const titleText =
    mode === 'paused'
      ? 'Пауза'
      : mode === 'victory'
        ? 'Маяк Етерії Пробуджено'
        : 'Герой Поліг у Бою';

  const subtitleText =
    mode === 'paused'
      ? 'Час у Цитаделі призупинено.'
      : mode === 'victory'
        ? 'Ви зібрали всі уламки ефіру та відкрили шлях крізь портал.'
        : 'Тіньові вартові здолали вас. Спробуйте знову, використовуючи ривок (Space).';

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-xl border border-amber-500/35 bg-[#101624] p-6 shadow-2xl">
        <h2 className="font-display text-3xl font-bold text-amber-100">
          {titleText}
        </h2>
        <p className="mt-1.5 text-sm text-slate-300">{subtitleText}</p>

        <div className="mt-5 grid grid-cols-3 gap-2.5">
          <div className="rounded-lg border border-slate-800 bg-[#0b101b] p-3">
            <div className="text-[11px] text-slate-400">Уламки</div>
            <div className="mt-1 font-mono-num text-lg font-bold text-sky-300">
              {shards}/{targetShards}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0b101b] p-3">
            <div className="text-[11px] text-slate-400">Вороги</div>
            <div className="mt-1 font-mono-num text-lg font-bold text-amber-300">
              {enemiesDefeated}
            </div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#0b101b] p-3">
            <div className="text-[11px] text-slate-400">
              {mode === 'paused' ? 'Час' : 'Рахунок'}
            </div>
            <div className="mt-1 font-mono-num text-lg font-bold text-emerald-300">
              {mode === 'paused' ? `${durationSec}с` : score}
            </div>
          </div>
        </div>

        {mode !== 'paused' && (
          <p className="mt-3 text-xs text-slate-400 font-mono-num">
            Рекорд: <strong className="text-slate-200">{bestScore}</strong> · Час: <strong className="text-slate-200">{durationSec}с</strong>
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-2.5">
          {mode === 'paused' ? (
            <button
              type="button"
              onClick={onResume}
              className="min-h-[44px] flex-1 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              Продовжити
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="min-h-[44px] flex-1 rounded-lg bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              {mode === 'victory' ? 'Грати ще раз' : 'Спробувати знову'}
            </button>
          )}

          {mode === 'paused' && (
            <button
              type="button"
              onClick={onRestart}
              className="min-h-[44px] rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800"
            >
              Заново
            </button>
          )}

          <button
            type="button"
            onClick={onTitle}
            className="min-h-[44px] rounded-lg border border-slate-700 bg-transparent px-4 py-2.5 text-sm font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            На головну
          </button>
        </div>
      </div>
    </div>
  );
}
