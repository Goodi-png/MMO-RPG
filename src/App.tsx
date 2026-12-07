import { useCallback, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { GameHud, type ActivePanel } from './components/GameHud';
import { GeniePortalModal } from './components/GeniePortalModal';
import { LoreSearchModal } from './components/LoreSearchModal';
import { ModelStudioModal } from './components/ModelStudioModal';
import { ProfileModal } from './components/ProfileModal';
import { StatusModal } from './components/StatusModal';
import { TelegramBotModal, type PublicAppConfig } from './components/TelegramBotModal';
import { TitleOverlay } from './components/TitleOverlay';
import type { LoreEntry } from './data/loreCatalog';
import { rpgAudio } from './game/audio';
import {
  RpgWorldCanvas,
  type GamePhase,
  type HudSnapshot,
  type InputBridge,
} from './game/RpgWorldCanvas';
import { applyXpGain, computeRunScore, type BiomeId, type HeroClass } from './game/rules';
import { MmoWebSocketClient, type MmoChatMessage } from './lib/mmoClient';
import {
  auth,
  checkGmailRedirectResult,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGmail,
  testFirestoreConnection,
} from './lib/firebase';
import { initTelegramWebApp, type TelegramEnvironmentState } from './lib/telegram';

const INITIAL_HUD: HudSnapshot = {
  heroClass: 'warden',
  biome: 'citadel',
  hp: 120,
  maxHp: 120,
  stamina: 100,
  maxStamina: 100,
  shards: 0,
  targetShards: 12,
  enemiesDefeated: 0,
  elapsedSec: 0,
  nearPortal: false,
  dashReady: true,
  attackCdRatio: 0,
  dashCdRatio: 0,
  skillCdRatio: 0,
  isBlocking: false,
  combo: 0,
  actionBadge: 'none',
  outcome: 'none',
  enemyBars: [],
  floatingTexts: [],
  remoteLabels: [],
  radar: {
    px: 0,
    pz: 10,
    facing: 0,
    enemies: [],
    shards: [],
    peers: [],
  },
};

const LOCAL_PROGRESS_KEY = 'etheria-local-progress-v1';

interface LocalProgress {
  heroName?: string;
  heroClass?: HeroClass;
  level?: number;
  xp?: number;
  totalShards?: number;
  totalEnemies?: number;
  bestScore?: number;
}

function readLocalProgress(): LocalProgress {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_PROGRESS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as LocalProgress;
  } catch {
    return {};
  }
}

export default function App() {
  const savedLocal = useRef<LocalProgress | null>(null);
  if (savedLocal.current === null) {
    savedLocal.current = readLocalProgress();
  }

  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [phase, setPhase] = useState<GamePhase>(autostart ? 'playing' : 'title');
  const [heroClass, setHeroClass] = useState<HeroClass>(
    savedLocal.current.heroClass && ['warden', 'arcanist', 'ranger'].includes(savedLocal.current.heroClass)
      ? savedLocal.current.heroClass
      : 'warden',
  );
  const [heroName, setHeroName] = useState(savedLocal.current.heroName || 'Мандрівник');
  const [level, setLevel] = useState(Math.max(1, savedLocal.current.level || 1));
  const [xp, setXp] = useState(Math.max(0, savedLocal.current.xp || 0));
  const [totalShards, setTotalShards] = useState(Math.max(0, savedLocal.current.totalShards || 0));
  const [totalEnemies, setTotalEnemies] = useState(Math.max(0, savedLocal.current.totalEnemies || 0));
  const [bestScore, setBestScore] = useState(Math.max(0, savedLocal.current.bestScore || 0));
  const [runNonce, setRunNonce] = useState(1);
  const [customModelsVersion, setCustomModelsVersion] = useState(0);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [runResult, setRunResult] = useState<{
    outcome: 'victory' | 'defeat';
    shards: number;
    enemiesDefeated: number;
    durationSec: number;
    score: number;
  } | null>(null);

  const [muted, setMuted] = useState(false);
  const [biome, setBiome] = useState<BiomeId>('citadel');
  const [activePanel, setActivePanel] = useState<ActivePanel>('none');
  const [menuOpen, setMenuOpen] = useState(false);
  const [geniePrompt, setGeniePrompt] = useState<string | undefined>(undefined);
  const [onlineCount, setOnlineCount] = useState(1);
  const [chatMessages, setChatMessages] = useState<MmoChatMessage[]>([]);
  const mmoClientRef = useRef<MmoWebSocketClient | null>(null);

  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [tgState, setTgState] = useState<TelegramEnvironmentState>({
    isTelegram: false,
    platform: 'browser',
    initData: '',
    user: null,
    startParam: null,
  });

  const [publicConfig, setPublicConfig] = useState<PublicAppConfig>({
    appUrl: typeof window !== 'undefined' ? window.location.origin : '',
    botConfigured: false,
    botUsername: '',
    webhookUrl: '',
  });

  const inputBridgeRef = useRef<InputBridge>({
    moveX: 0,
    moveY: 0,
    isBlocking: false,
    triggerAttack: false,
    triggerDash: false,
    triggerSkill: false,
    triggerPortal: false,
    dashDirX: 0,
    dashDirY: 0,
  });

  // Persist local progress so free / offline play keeps character progression across refreshes
  useEffect(() => {
    try {
      window.localStorage.setItem(
        LOCAL_PROGRESS_KEY,
        JSON.stringify({
          heroName,
          heroClass,
          level,
          xp,
          totalShards,
          totalEnemies,
          bestScore,
        }),
      );
    } catch {
      // Ignore storage quota or private mode failures
    }
  }, [bestScore, heroClass, heroName, level, totalEnemies, totalShards, xp]);

  // Sync body state attribute for accessibility & verification
  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  // Free WebSocket MMO connection (/ws/mmo)
  useEffect(() => {
    const client = new MmoWebSocketClient(
      () => {
        setOnlineCount(1 + client.peers.size);
      },
      (msg) => {
        setChatMessages((prev) => [...prev.slice(-24), msg]);
      },
    );
    mmoClientRef.current = client;
    client.connect({ name: heroName, heroClass, biome, level });
    return () => {
      client.disconnect();
      mmoClientRef.current = null;
    };
  }, []);

  useEffect(() => {
    mmoClientRef.current?.sendHello({ name: heroName, heroClass, biome, level });
  }, [biome, heroClass, heroName, level]);

  // Initialize Telegram WebApp + public server config + Firestore startup connection check
  useEffect(() => {
    const tg = initTelegramWebApp();
    setTgState(tg);
    if (tg.user?.first_name) {
      setHeroName(tg.user.first_name);
    }

    if (tg.initData) {
      fetch('/api/telegram/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initData: tg.initData }),
      }).catch(() => {});
    }

    fetch('/api/config/public')
      .then((r) => r.json())
      .then((data) => {
        if (data?.appUrl) {
          setPublicConfig({
            appUrl: data.appUrl,
            botConfigured: Boolean(data.botConfigured),
            botUsername: String(data.botUsername || ''),
            webhookUrl: String(data.webhookUrl || ''),
          });
        }
      })
      .catch(() => {});

    void testFirestoreConnection();
    void checkGmailRedirectResult();
  }, []);

  // Auth listener + load saved Cloud SQL & Firestore character
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) return;

      try {
        const token = await nextUser.getIdToken();
        const res = await fetch('/api/rpg/profile', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = (await res.json()) as {
            profile?: {
              character?: {
                heroName: string;
                heroClass: HeroClass;
                level: number;
                xp: number;
                shards: number;
                enemiesDefeated: number;
                bestScore: number;
              } | null;
            } | null;
          };
          const ch = data.profile?.character;
          if (ch) {
            setHeroName(ch.heroName);
            if (['warden', 'arcanist', 'ranger'].includes(ch.heroClass)) {
              setHeroClass(ch.heroClass);
            }
            setLevel(ch.level);
            setXp(ch.xp);
            setTotalShards(ch.shards);
            setTotalEnemies(ch.enemiesDefeated);
            setBestScore(ch.bestScore);
          }
        }
      } catch {
        // Non-fatal if Cloud SQL is warming up
      }
    });
    return unsub;
  }, []);

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const handleSignInGmail = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGmail();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Вікно входу через Gmail було закрито.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Не вдалося увійти через Gmail.',
        );
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const handleSignOutGmail = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const syncCharacterToClouds = useCallback(
    async (overrides?: {
      nextLevel?: number;
      nextXp?: number;
      nextShards?: number;
      nextEnemies?: number;
      nextBestScore?: number;
    }) => {
      const currentUser = auth.currentUser;
      if (!currentUser) return;

      const payload = {
        heroName: heroName.trim() || 'Мандрівник',
        heroClass,
        level: overrides?.nextLevel ?? level,
        xp: overrides?.nextXp ?? xp,
        shards: overrides?.nextShards ?? totalShards,
        enemiesDefeated: overrides?.nextEnemies ?? totalEnemies,
        hp: hud.hp,
        maxHp: hud.maxHp,
        bestScore: overrides?.nextBestScore ?? bestScore,
        telegramId: tgState.user ? String(tgState.user.id) : null,
        telegramUsername: tgState.user?.username || null,
      };

      // 1. Save to Cloud SQL PostgreSQL via Drizzle backend
      const token = await currentUser.getIdToken();
      await fetch('/api/rpg/character', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      // 2. Save to Firestore (strictly separating public profile and private PII)
      const playerRef = doc(db, 'players', currentUser.uid);
      try {
        const snap = await getDoc(playerRef);
        const telegramHandle = tgState.user?.username ? tgState.user.username.slice(0, 64) : undefined;
        if (!snap.exists()) {
          await setDoc(playerRef, {
            uid: currentUser.uid,
            heroName: payload.heroName,
            heroClass: payload.heroClass,
            level: payload.level,
            xp: payload.xp,
            shards: payload.shards,
            enemiesDefeated: payload.enemiesDefeated,
            bestScore: payload.bestScore,
            ...(telegramHandle ? { telegramHandle } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(playerRef, {
            heroName: payload.heroName,
            heroClass: payload.heroClass,
            level: payload.level,
            xp: payload.xp,
            shards: payload.shards,
            enemiesDefeated: payload.enemiesDefeated,
            bestScore: payload.bestScore,
            ...(telegramHandle ? { telegramHandle } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `players/${currentUser.uid}`);
      }

      if (currentUser.email) {
        const privRef = doc(db, 'players', currentUser.uid, 'private', 'info');
        try {
          const privSnap = await getDoc(privRef);
          const tgId = tgState.user ? String(tgState.user.id) : undefined;
          if (!privSnap.exists()) {
            await setDoc(privRef, {
              uid: currentUser.uid,
              email: currentUser.email,
              ...(tgId ? { telegramId: tgId } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(privRef, {
              email: currentUser.email,
              ...(tgId ? { telegramId: tgId } : {}),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, `players/${currentUser.uid}/private/info`);
        }
      }
    },
    [bestScore, heroClass, heroName, hud.hp, hud.maxHp, level, tgState.user, totalEnemies, totalShards, xp],
  );

  const handleStart = useCallback(() => {
    setRunResult(null);
    setActivePanel('none');
    setMenuOpen(false);
    setRunNonce((n) => n + 1);
    setPhase('playing');
  }, []);

  const handleReturnToTitle = useCallback(() => {
    setRunResult(null);
    setActivePanel('none');
    setMenuOpen(false);
    setRunNonce((n) => n + 1);
    setPhase('title');
  }, []);

  const handleTogglePause = useCallback(() => {
    setMenuOpen(false);
    setPhase((prev) => {
      if (prev === 'playing') return 'paused';
      if (prev === 'paused') return 'playing';
      return prev;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      rpgAudio.setMuted(next);
      return next;
    });
  }, []);

  const handleRunEnd = useCallback(
    async (result: {
      outcome: 'victory' | 'defeat';
      shards: number;
      enemiesDefeated: number;
      durationSec: number;
    }) => {
      const score = computeRunScore(
        result.shards,
        result.enemiesDefeated,
        result.durationSec,
        result.outcome,
      );
      const gainedXp = result.shards * 25 + result.enemiesDefeated * 35 + (result.outcome === 'victory' ? 80 : 15);
      const xpUpdate = applyXpGain(level, xp, gainedXp);
      const nextShards = totalShards + result.shards;
      const nextEnemies = totalEnemies + result.enemiesDefeated;
      const nextBest = Math.max(bestScore, score);

      setLevel(xpUpdate.level);
      setXp(xpUpdate.xp);
      setTotalShards(nextShards);
      setTotalEnemies(nextEnemies);
      setBestScore(nextBest);
      setRunResult({ ...result, score });
      setPhase('gameover');

      if (auth.currentUser) {
        try {
          await syncCharacterToClouds({
            nextLevel: xpUpdate.level,
            nextXp: xpUpdate.xp,
            nextShards,
            nextEnemies,
            nextBestScore: nextBest,
          });
          const token = await auth.currentUser.getIdToken();
          await fetch('/api/rpg/runs', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              questId: 'quest_citadel_shards',
              questTitle: 'Світанок Цитаделі Етерії',
              shardsEarned: result.shards,
              enemiesDefeated: result.enemiesDefeated,
              durationSec: result.durationSec,
              outcome: result.outcome,
            }),
          });
        } catch {
          // Non-blocking sync on run completion
        }
      }
    },
    [bestScore, level, syncCharacterToClouds, totalEnemies, totalShards, xp],
  );

  const handleSaveJournalEntry = async (entry: LoreEntry) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Увійдіть через Gmail у головному меню або у вкладці «Профіль».');
    }
    // Ensure parent player doc exists before creating journal entry (Master Gate invariant)
    await syncCharacterToClouds();
    const journalPath = `players/${currentUser.uid}/journal`;
    try {
      await addDoc(collection(db, journalPath), {
        ownerId: currentUser.uid,
        questId: entry.id,
        title: entry.title.slice(0, 100),
        biome: entry.biome.slice(0, 60),
        notes: entry.summary.slice(0, 500),
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, journalPath);
    }
  };

  const telegramLabel = tgState.user
    ? `${tgState.user.first_name}${tgState.user.username ? ` (@${tgState.user.username})` : ''}`
    : null;

  // Pause simulation cleanly while modals or the dropdown menu are open
  const simulationPhase: GamePhase =
    phase === 'playing' && (activePanel !== 'none' || menuOpen) ? 'paused' : phase;

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#0b0f17]">
      <RpgWorldCanvas
        phase={simulationPhase}
        heroClass={heroClass}
        heroName={heroName}
        heroLevel={level}
        biome={biome}
        runNonce={runNonce}
        customModelsVersion={customModelsVersion}
        inputBridgeRef={inputBridgeRef}
        mmoClientRef={mmoClientRef}
        onHudSync={setHud}
        onRunEnd={(res) => void handleRunEnd(res)}
        onOpenPortal={() => setActivePanel('genie')}
        onTogglePause={handleTogglePause}
      />

      {phase === 'title' && (
        <TitleOverlay
          heroClass={heroClass}
          onSelectClass={setHeroClass}
          onStart={handleStart}
          telegramUserLabel={telegramLabel}
          user={user}
          authLoading={authLoading}
          authError={authError}
          onSignInGmail={handleSignInGmail}
          onSignOut={handleSignOutGmail}
        />
      )}

      {phase !== 'title' && (
        <GameHud
          hud={hud}
          heroName={heroName}
          heroLevel={level}
          userEmail={user?.email || null}
          muted={muted}
          activePanel={activePanel}
          menuOpen={menuOpen}
          onlineCount={onlineCount}
          chatMessages={chatMessages}
          onSendChat={(text) => mmoClientRef.current?.sendChat(text)}
          inputBridgeRef={inputBridgeRef}
          onToggleMute={handleToggleMute}
          onTogglePause={handleTogglePause}
          onOpenPanel={setActivePanel}
          onMenuOpenChange={setMenuOpen}
        />
      )}

      {phase === 'paused' && activePanel === 'none' && (
        <StatusModal
          mode="paused"
          shards={hud.shards}
          targetShards={hud.targetShards}
          enemiesDefeated={hud.enemiesDefeated}
          durationSec={hud.elapsedSec}
          score={0}
          bestScore={bestScore}
          onResume={() => setPhase('playing')}
          onRestart={handleStart}
          onTitle={handleReturnToTitle}
        />
      )}

      {phase === 'gameover' && runResult && activePanel === 'none' && (
        <StatusModal
          mode={runResult.outcome}
          shards={runResult.shards}
          targetShards={hud.targetShards}
          enemiesDefeated={runResult.enemiesDefeated}
          durationSec={runResult.durationSec}
          score={runResult.score}
          bestScore={bestScore}
          onResume={() => setPhase('playing')}
          onRestart={handleStart}
          onTitle={handleReturnToTitle}
        />
      )}

      {activePanel === 'genie' && (
        <GeniePortalModal
          currentBiome={biome}
          onSelectBiome={(nextBiome) => setBiome(nextBiome)}
          initialPrompt={geniePrompt}
          onClose={() => setActivePanel('none')}
        />
      )}

      {activePanel === 'lore' && (
        <LoreSearchModal
          isSignedIn={Boolean(user)}
          onLaunchInGenie={(promptText) => {
            setGeniePrompt(promptText);
            setActivePanel('genie');
          }}
          onSaveToJournal={handleSaveJournalEntry}
          onClose={() => setActivePanel('none')}
        />
      )}

      {activePanel === 'telegram' && (
        <TelegramBotModal
          tgState={tgState}
          publicConfig={publicConfig}
          getIdToken={getIdToken}
          onClose={() => setActivePanel('none')}
        />
      )}

      {activePanel === 'models' && (
        <ModelStudioModal
          onModelsUpdated={() => setCustomModelsVersion((v) => v + 1)}
          onClose={() => setActivePanel('none')}
        />
      )}

      {activePanel === 'profile' && (
        <ProfileModal
          user={user}
          authReady={authReady}
          heroName={heroName}
          heroClass={heroClass}
          level={level}
          xp={xp}
          shards={totalShards}
          bestScore={bestScore}
          enemiesDefeated={totalEnemies}
          onUpdateHeroName={setHeroName}
          onSignIn={handleSignInGmail}
          onSignOut={handleSignOutGmail}
          onSyncNow={() => syncCharacterToClouds()}
          onClose={() => setActivePanel('none')}
        />
      )}
    </main>
  );
}
