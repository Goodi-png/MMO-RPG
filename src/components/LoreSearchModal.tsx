import { useState } from 'react';
import { BookOpen, Compass, ImagePlus, Loader2, Search, X } from 'lucide-react';
import { LORE_CATALOG, type LoreEntry } from '../data/loreCatalog';
import { searchLoreCatalogFallback } from '../game/rules';

interface RankedLoreResult extends LoreEntry {
  similarity?: number;
}

interface LoreSearchModalProps {
  isSignedIn: boolean;
  onLaunchInGenie: (worldPrompt: string) => void;
  onSaveToJournal: (entry: LoreEntry) => Promise<void>;
  onClose: () => void;
}

export function LoreSearchModal({
  isSignedIn,
  onLaunchInGenie,
  onSaveToJournal,
  onClose,
}: LoreSearchModalProps) {
  const [query, setQuery] = useState('');
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMimeType, setImageMimeType] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);
  const [results, setResults] = useState<RankedLoreResult[]>(LORE_CATALOG.slice(0, 5));
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [savedId, setSavedId] = useState<string | null>(null);

  const handleImagePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrorMsg('Підтримуються лише PNG, JPEG або WebP зображення.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx !== -1) {
        setImageBase64(result.slice(commaIdx + 1));
        setImageMimeType(file.type);
        setImageName(file.name);
        setErrorMsg('');
      }
    };
    reader.readAsDataURL(file);
  };

  const runSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() && !imageBase64) return;
    setLoading(true);
    setErrorMsg('');
    setNoticeMsg('');
    try {
      const res = await fetch('/api/lore/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim() || undefined,
          imageBase64: imageBase64 || undefined,
          imageMimeType: imageMimeType || undefined,
        }),
      });
      const data = (await res.json()) as {
        results?: RankedLoreResult[];
        notice?: string;
        error?: string;
      };
      if (!res.ok || !data.results) {
        if (query.trim() && !imageBase64) {
          setResults(searchLoreCatalogFallback(query.trim(), LORE_CATALOG, 6));
          setNoticeMsg('Пошук виконано за локальним кодексом (безкоштовний офлайн-режим).');
          return;
        }
        throw new Error(data.error || 'Помилка семантичного пошуку.');
      }
      setResults(data.results);
      if (data.notice) setNoticeMsg(data.notice);
    } catch (err) {
      if (query.trim() && !imageBase64) {
        setResults(searchLoreCatalogFallback(query.trim(), LORE_CATALOG, 6));
        setNoticeMsg('Пошук виконано за локальним кодексом (офлайн-режим).');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Помилка пошуку.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async (item: LoreEntry) => {
    try {
      await onSaveToJournal(item);
      setSavedId(item.id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не вдалося зберегти у щоденник.');
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-amber-500/35 bg-[#101624] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold text-amber-100">
              Кодекс Світу та Пошук Квестів
            </h2>
          </div>
          <button
            type="button"
            aria-label="Закрити пошук лору"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={runSemanticSearch} className="border-b border-slate-800 p-4 space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <label htmlFor="lore-search-input" className="sr-only">
                Пошук квестів, реліквій та біомів
              </label>
              <input
                id="lore-search-input"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Опишіть квест, ворога або біом (напр. печера з кристалами або лава)..."
                className="min-h-[44px] w-full rounded-lg border border-slate-700 bg-[#0b0f17] px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
              />
            </div>

            <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500">
              <ImagePlus className="h-4 w-4 text-sky-400" />
              <span className="truncate max-w-[110px]">
                {imageName ? imageName : 'Зображення'}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleImagePick}
                className="sr-only"
              />
            </label>

            <button
              type="submit"
              disabled={loading || (!query.trim() && !imageBase64)}
              className="flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              <span>Знайти</span>
            </button>
          </div>

          {errorMsg && (
            <p className="text-xs text-rose-300">{errorMsg}</p>
          )}
          {noticeMsg && !errorMsg && (
            <p className="text-xs text-amber-300">{noticeMsg}</p>
          )}
        </form>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {results.map((item) => (
            <div
              key={item.id}
              className="rounded-lg border border-slate-800 bg-[#0c111d] p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-amber-100">{item.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {item.biome} · {item.difficulty} · +{item.rewardShards} ефіру
                  </p>
                </div>
                {typeof item.similarity === 'number' && (
                  <span className="font-mono-num text-xs font-semibold text-sky-300">
                    Збіг {Math.round(item.similarity * 100)}%
                  </span>
                )}
              </div>

              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                {item.summary}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onLaunchInGenie(item.worldPrompt)}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Відкрити в Genie 4</span>
                </button>

                {isSignedIn && (
                  <button
                    type="button"
                    onClick={() => void handleSave(item)}
                    className="min-h-[38px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-amber-400/50"
                  >
                    {savedId === item.id ? 'Додано в щоденник' : 'Додати в щоденник'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
