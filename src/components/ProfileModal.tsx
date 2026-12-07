import { useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  doc,
  updateDoc,
} from 'firebase/firestore';
import { Award, CheckCircle2, LogIn, LogOut, Save, Trophy, User, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { HeroClass } from '../game/rules';

const CLASS_LABELS: Record<HeroClass, string> = {
  warden: 'Вартовий',
  arcanist: 'Арканіст',
  ranger: 'Слідопит',
};

export interface JournalDoc {
  id: string;
  questId: string;
  title: string;
  biome: string;
  notes?: string;
  status: 'active' | 'completed';
}

export interface LeaderboardRow {
  heroName: string;
  heroClass: string;
  level: number;
  shards: number;
  bestScore: number;
  enemiesDefeated: number;
  telegramUsername: string | null;
}

interface ProfileModalProps {
  user: FirebaseUser | null;
  authReady: boolean;
  heroName: string;
  heroClass: HeroClass;
  level: number;
  xp: number;
  shards: number;
  bestScore: number;
  enemiesDefeated: number;
  onUpdateHeroName: (name: string) => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onClose: () => void;
}

export function ProfileModal({
  user,
  authReady,
  heroName,
  heroClass,
  level,
  xp,
  shards,
  bestScore,
  enemiesDefeated,
  onUpdateHeroName,
  onSignIn,
  onSignOut,
  onSyncNow,
  onClose,
}: ProfileModalProps) {
  const [journal, setJournal] = useState<JournalDoc[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([]);
  const [leaderboardError, setLeaderboardError] = useState(false);
  const [leaderboardLocalMode, setLeaderboardLocalMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    setLeaderboardError(false);
    fetch('/api/rpg/leaderboard')
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<{ leaders?: LeaderboardRow[]; localMode?: boolean }>;
      })
      .then((data) => {
        setLeaderboardLocalMode(Boolean(data.localMode));
        if (Array.isArray(data.leaders)) {
          setLeaderboard(data.leaders);
        }
      })
      .catch(() => {
        setLeaderboardError(true);
      });
  }, [bestScore]);

  useEffect(() => {
    const uid = user?.uid;
    if (!authReady || !uid) {
      setJournal([]);
      return;
    }
    const path = `players/${uid}/journal`;
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(20),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: JournalDoc[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            questId: String(data.questId || ''),
            title: String(data.title || ''),
            biome: String(data.biome || ''),
            notes: typeof data.notes === 'string' ? data.notes : undefined,
            status: data.status === 'completed' ? 'completed' : 'active',
          };
        });
        setJournal(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsub;
  }, [authReady, user?.uid]);

  const handleSaveCloud = async () => {
    setSaving(true);
    setStatusMsg('');
    try {
      await onSyncNow();
      setStatusMsg('Прогрес збережено у Cloud SQL та Firestore.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Помилка збереження.');
    } finally {
      setSaving(false);
    }
  };

  const handleCompleteJournal = async (entryId: string) => {
    if (!user) return;
    const path = `players/${user.uid}/journal/${entryId}`;
    try {
      await updateDoc(doc(db, 'players', user.uid, 'journal', entryId), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/75 p-3 sm:p-6">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-amber-500/35 bg-[#101624] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <User className="h-5 w-5 text-amber-400" />
            <h2 className="font-display text-xl font-bold text-amber-100">
              Профіль Героя, Щоденник і Таблиця Лідерів
            </h2>
          </div>
          <button
            type="button"
            aria-label="Закрити профіль"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Auth + Hero Card */}
          <div className="rounded-lg border border-slate-800 bg-[#0c111d] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Gmail Акаунт та Синхронізація
                </p>
                <p className="mt-0.5 text-sm text-slate-200">
                  {user
                    ? `Gmail: ${user.email || user.displayName}`
                    : 'Увійдіть через Gmail, щоб зберігати прогрес між Telegram і браузером.'}
                </p>
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Вийти</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onSignIn()}
                  className="flex min-h-[42px] items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                >
                  <LogIn className="h-4 w-4" />
                  <span>Увійти через Gmail</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-800 bg-[#090d16] p-3">
                <div className="text-[11px] text-slate-400">Рівень · Клас</div>
                <div className="mt-1 font-mono-num text-base font-bold text-amber-300">
                  {level} · {CLASS_LABELS[heroClass]}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090d16] p-3">
                <div className="text-[11px] text-slate-400">Досвід (XP)</div>
                <div className="mt-1 font-mono-num text-base font-bold text-white">{xp}</div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090d16] p-3">
                <div className="text-[11px] text-slate-400">Уламки · Вороги</div>
                <div className="mt-1 font-mono-num text-base font-bold text-sky-300">
                  {shards} · {enemiesDefeated}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#090d16] p-3">
                <div className="text-[11px] text-slate-400">Найкращий рахунок</div>
                <div className="mt-1 font-mono-num text-base font-bold text-emerald-300">
                  {bestScore}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="hero-name-input" className="sr-only">
                Імʼя героя
              </label>
              <input
                id="hero-name-input"
                type="text"
                maxLength={40}
                value={heroName}
                onChange={(e) => onUpdateHeroName(e.target.value)}
                className="min-h-[40px] flex-1 rounded-lg border border-slate-700 bg-[#090d16] px-3 py-1.5 text-sm text-white focus:border-amber-400 focus:outline-none"
                placeholder="Імʼя героя"
              />
              {user && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveCloud()}
                  className="flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>{saving ? 'Збереження...' : 'Зберегти у хмару'}</span>
                </button>
              )}
            </div>
            {statusMsg && <p className="text-xs text-emerald-300">{statusMsg}</p>}
          </div>

          {/* Firestore Quest Journal */}
          {user && (
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  Щоденник Квестів (Firestore)
                </h3>
              </div>
              {journal.length === 0 ? (
                <p className="rounded-lg border border-slate-800 bg-[#0c111d] p-4 text-xs text-slate-400">
                  Щоденник порожній. Знайдіть квест у вкладці «Пошук Лору» та додайте його сюди.
                </p>
              ) : (
                <div className="space-y-2">
                  {journal.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-[#0c111d] px-4 py-2.5"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{entry.title}</div>
                        <div className="text-xs text-slate-400">
                          {entry.biome} · {entry.status === 'completed' ? 'Завершено' : 'Активний'}
                        </div>
                      </div>
                      {entry.status !== 'completed' ? (
                        <button
                          type="button"
                          onClick={() => void handleCompleteJournal(entry.id)}
                          className="min-h-[36px] rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                        >
                          Завершити
                        </button>
                      ) : (
                        <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Cloud SQL Leaderboard */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <h3 className="text-sm font-semibold text-slate-100">
                Зала Слави (Cloud SQL PostgreSQL)
              </h3>
            </div>
            {leaderboardError ? (
              <p className="rounded-lg border border-rose-500/35 bg-rose-950/30 p-4 text-xs text-rose-200">
                Не вдалося завантажити глобальну таблицю лідерів. Ваш локальний рекорд: {bestScore}.
              </p>
            ) : leaderboard.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-[#0c111d] p-4 text-xs text-slate-400">
                {leaderboardLocalMode
                  ? `Локальний режим (без Cloud SQL). Ваш найкращий локальний рахунок: ${bestScore}.`
                  : 'Поки немає збережених рекордів. Завершіть свій перший забіг і збережіть результат!'}
              </p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-slate-800 bg-[#0c111d]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2.5">Герой</th>
                      <th className="px-3.5 py-2.5">Рів.</th>
                      <th className="px-3.5 py-2.5">Уламки</th>
                      <th className="px-3.5 py-2.5 text-right">Рахунок</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {leaderboard.map((row, idx) => (
                      <tr key={`${row.heroName}-${idx}`}>
                        <td className="px-3.5 py-2.5 font-medium text-white">
                          {row.heroName}
                          {row.telegramUsername ? ` (@${row.telegramUsername})` : ''}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono-num text-amber-300">
                          {row.level}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono-num text-sky-300">
                          {row.shards}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-num font-bold text-emerald-300">
                          {row.bestScore}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
