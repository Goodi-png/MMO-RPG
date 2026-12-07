export type HeroClass = 'warden' | 'arcanist' | 'ranger';

export interface HeroClassConfig {
  id: HeroClass;
  label: string;
  maxHp: number;
  moveSpeed: number;
  baseDamage: number;
  attackCooldown: number;
  attackReach: number;
  combatMode: 'melee' | 'magic' | 'bow';
  projectileSpeed: number;
  projectileColor: number;
}

const HERO_CLASS_CONFIGS: Record<HeroClass, HeroClassConfig> = {
  warden: {
    id: 'warden',
    label: 'Вартовий',
    maxHp: 120,
    moveSpeed: 8.6,
    baseDamage: 28,
    attackCooldown: 0.42,
    attackReach: 3.8,
    combatMode: 'melee',
    projectileSpeed: 0,
    projectileColor: 0xf59e0b,
  },
  arcanist: {
    id: 'arcanist',
    label: 'Арканіст',
    maxHp: 95,
    moveSpeed: 8.8,
    baseDamage: 23,
    attackCooldown: 0.44,
    attackReach: 15.5,
    combatMode: 'magic',
    projectileSpeed: 21,
    projectileColor: 0x38bdf8,
  },
  ranger: {
    id: 'ranger',
    label: 'Слідопит',
    maxHp: 100,
    moveSpeed: 10.0,
    baseDamage: 21,
    attackCooldown: 0.34,
    attackReach: 17.5,
    combatMode: 'bow',
    projectileSpeed: 26,
    projectileColor: 0x34d399,
  },
};

export function getHeroClassConfig(heroClass: HeroClass): HeroClassConfig {
  return HERO_CLASS_CONFIGS[heroClass] ?? HERO_CLASS_CONFIGS.warden;
}

export type BiomeId = 'citadel' | 'caverns' | 'forge';

export interface BiomeConfig {
  id: BiomeId;
  name: string;
  subtitle: string;
  skyHex: number;
  fogHex: number;
  hemiSkyHex: number;
  hemiGroundHex: number;
  keyLightHex: number;
  rimLightHex: number;
  portalHex: number;
  terrainTintHex: number;
  courtyardTintHex: number;
  hasBoss: boolean;
  bossName?: string;
}

const BIOME_CONFIGS: Record<BiomeId, BiomeConfig> = {
  citadel: {
    id: 'citadel',
    name: 'Сонячна Цитадель',
    subtitle: 'Початкова арена · Вартові, Духи та Бастіони',
    skyHex: 0x131b2b,
    fogHex: 0x131b2b,
    hemiSkyHex: 0x7ca2e0,
    hemiGroundHex: 0x2a2118,
    keyLightHex: 0xffdfba,
    rimLightHex: 0x38bdf8,
    portalHex: 0x38bdf8,
    terrainTintHex: 0xffffff,
    courtyardTintHex: 0xffffff,
    hasBoss: false,
  },
  caverns: {
    id: 'caverns',
    name: 'Кришталеві Печери',
    subtitle: 'Біолюмінесцентний розлом · Підсилені Ефірні Духи',
    skyHex: 0x061826,
    fogHex: 0x061826,
    hemiSkyHex: 0x22d3ee,
    hemiGroundHex: 0x0f293a,
    keyLightHex: 0x99f6e4,
    rimLightHex: 0x2dd4bf,
    portalHex: 0x2dd4bf,
    terrainTintHex: 0x5eead4,
    courtyardTintHex: 0xa5f3fc,
    hasBoss: false,
  },
  forge: {
    id: 'forge',
    name: 'Обсидіанова Кузня',
    subtitle: 'Вулканічний хребет · Бос: Обсидіановий Титан',
    skyHex: 0x1c0b0e,
    fogHex: 0x1c0b0e,
    hemiSkyHex: 0xfb923c,
    hemiGroundHex: 0x29110d,
    keyLightHex: 0xfdba74,
    rimLightHex: 0xef4444,
    portalHex: 0xf97316,
    terrainTintHex: 0x7f1d1d,
    courtyardTintHex: 0x9ca3af,
    hasBoss: true,
    bossName: 'Обсидіановий Титан',
  },
};

export function getBiomeConfig(biome: BiomeId): BiomeConfig {
  return BIOME_CONFIGS[biome] ?? BIOME_CONFIGS.citadel;
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt < 0) return 0;
  return Math.min(rawDt, 0.05);
}

export function calculateXpForLevel(level: number): number {
  const safeLevel = Math.max(1, Math.floor(level));
  return 100 + (safeLevel - 1) * 75;
}

export function applyXpGain(
  currentLevel: number,
  currentXp: number,
  gainedXp: number,
): { level: number; xp: number; leveledUp: boolean } {
  let level = Math.max(1, Math.floor(currentLevel));
  let xp = Math.max(0, Math.floor(currentXp)) + Math.max(0, Math.floor(gainedXp));
  let leveledUp = false;

  while (xp >= calculateXpForLevel(level) && level < 999) {
    xp -= calculateXpForLevel(level);
    level += 1;
    leveledUp = true;
  }

  return { level, xp, leveledUp };
}

export function computeRunScore(
  shards: number,
  enemiesDefeated: number,
  durationSec: number,
  outcome: 'victory' | 'defeat',
): number {
  const base = Math.max(0, shards) * 40 + Math.max(0, enemiesDefeated) * 65;
  const speedBonus = outcome === 'victory' ? Math.max(0, 300 - Math.floor(durationSec)) * 2 : 0;
  return base + speedBonus;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export function rankByCosineSimilarity<T extends { embedding: number[] }>(
  queryEmbedding: number[],
  items: T[],
  topK = 5,
): Array<T & { score: number }> {
  return items
    .map((item) => ({
      ...item,
      score: cosineSimilarity(queryEmbedding, item.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export interface TelegramUserSummary {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
}

export function parseTelegramInitData(initData: string): {
  user: TelegramUserSummary | null;
  authDate: number | null;
  hash: string | null;
  params: URLSearchParams;
} {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  const authDateRaw = params.get('auth_date');
  const authDate = authDateRaw ? Number(authDateRaw) : null;
  const userRaw = params.get('user');
  let user: TelegramUserSummary | null = null;
  if (userRaw) {
    try {
      const parsed = JSON.parse(userRaw);
      if (parsed && typeof parsed.id === 'number' && typeof parsed.first_name === 'string') {
        user = parsed;
      }
    } catch {
      user = null;
    }
  }
  return { user, authDate, hash, params };
}

export function sanitizeTelegramBotUsername(raw?: string): string {
  const cleaned = (raw || '').replace(/^@/, '').trim();
  if (!cleaned || cleaned.includes(':')) return '';
  return /^[a-zA-Z0-9_]{3,32}$/.test(cleaned) ? cleaned : '';
}

export interface BotCharacterStats {
  name: string;
  level: number;
  xp: number;
  hp: number;
  maxHp: number;
  strength: number;
  victories: number;
}

export interface BotEnemy {
  name: string;
  hp: number;
  maxHp: number;
  strength: number;
  xpReward: number;
}

export interface BotCombatState {
  player: BotCharacterStats;
  enemy: BotEnemy;
  turn: number;
  status: 'ongoing' | 'victory' | 'defeat';
  log: string[];
}

export function createInitialBotCharacter(name = 'Мандрівник'): BotCharacterStats {
  return {
    name,
    level: 1,
    xp: 0,
    hp: 100,
    maxHp: 100,
    strength: 16,
    victories: 0,
  };
}

export function spawnBotEnemy(playerLevel: number): BotEnemy {
  const lv = Math.max(1, Math.floor(playerLevel));
  const pool = [
    { name: 'Тіньовий Вартовий', hpScale: 42, strScale: 8, xpScale: 45 },
    { name: 'Камʼяний Голем', hpScale: 58, strScale: 10, xpScale: 65 },
    { name: 'Ефірний Дух', hpScale: 36, strScale: 12, xpScale: 55 },
  ];
  const pick = pool[(lv - 1 + Math.floor(Math.random() * pool.length)) % pool.length];
  const maxHp = pick.hpScale + (lv - 1) * 14;
  return {
    name: `${pick.name} (Рів. ${lv})`,
    hp: maxHp,
    maxHp,
    strength: pick.strScale + (lv - 1) * 3,
    xpReward: pick.xpScale + (lv - 1) * 20,
  };
}

export function resolveBotCombatTurn(
  state: BotCombatState,
  action: 'attack' | 'guard',
  rngValue = Math.random(),
): BotCombatState {
  if (state.status !== 'ongoing') return state;

  let player = { ...state.player };
  const enemy = { ...state.enemy };
  const log: string[] = [];
  const roll = Math.max(0, Math.min(0.9999, rngValue));

  const guarding = action === 'guard';
  if (action === 'attack') {
    const bonus = Math.floor(roll * 5);
    const dmg = player.strength + bonus;
    enemy.hp = Math.max(0, enemy.hp - dmg);
    log.push(`⚔️ Ви завдали ${dmg} шкоди ворогу.`);
  } else {
    const heal = Math.min(player.maxHp - player.hp, 8 + Math.floor(player.level * 1.5));
    player.hp += heal;
    log.push(`🛡️ Ви стали у захисну стійку (+${heal} HP).`);
  }

  if (enemy.hp <= 0) {
    const prevLevel = player.level;
    const gained = applyXpGain(player.level, player.xp, enemy.xpReward);
    const levelDelta = gained.level - prevLevel;
    player = {
      ...player,
      level: gained.level,
      xp: gained.xp,
      maxHp: player.maxHp + levelDelta * 20,
      strength: player.strength + levelDelta * 4,
      hp: gained.leveledUp ? player.maxHp + levelDelta * 20 : player.hp,
      victories: player.victories + 1,
    };
    log.push(`🏆 Перемога! Отримано +${enemy.xpReward} XP.`);
    if (gained.leveledUp) {
      log.push(`✨ Новий рівень ${player.level}! HP: ${player.maxHp}, Сила: ${player.strength}.`);
    }
    return { ...state, player, enemy, status: 'victory', log };
  }

  const enemyRawDmg = enemy.strength + Math.floor(roll * 4);
  const enemyDmg = guarding ? Math.max(1, Math.floor(enemyRawDmg * 0.4)) : enemyRawDmg;
  player.hp = Math.max(0, player.hp - enemyDmg);
  log.push(`💥 ${enemy.name} атакує на ${enemyDmg} шкоди.`);

  if (player.hp <= 0) {
    player.hp = player.maxHp; // Respawn recovered at Sanctuary for next fight
    log.push(`🕯️ Ви впали у бою й відновили сили у Цитаделі.`);
    return { ...state, player, enemy, status: 'defeat', log };
  }

  return {
    player,
    enemy,
    turn: state.turn + 1,
    status: 'ongoing',
    log,
  };
}

export interface IncomingHitEvaluation {
  damage: number;
  blocked: boolean;
  parried: boolean;
  staminaDelta: number;
  stunSec: number;
}

export function evaluateIncomingHit(params: {
  rawDamage: number;
  isBlocking: boolean;
  blockHeldSec: number;
  stamina: number;
}): IncomingHitEvaluation {
  const raw = Math.max(0, Math.round(params.rawDamage));
  if (!params.isBlocking) {
    return { damage: raw, blocked: false, parried: false, staminaDelta: 0, stunSec: 0 };
  }

  // Timed parry within first 0.28s of raising shield
  if (params.blockHeldSec <= 0.28 && params.stamina >= 5) {
    return {
      damage: 0,
      blocked: true,
      parried: true,
      staminaDelta: 22,
      stunSec: 1.5,
    };
  }

  // Standard block requires >= 10 stamina, mitigates 80% damage
  if (params.stamina >= 10) {
    return {
      damage: Math.max(1, Math.round(raw * 0.2)),
      blocked: true,
      parried: false,
      staminaDelta: -14,
      stunSec: 0.35,
    };
  }

  // Guard broken if out of stamina
  return { damage: raw, blocked: false, parried: false, staminaDelta: 0, stunSec: 0 };
}

export function computeComboDamage(baseDamage: number, combo: number): number {
  const safeBase = Math.max(1, Math.round(baseDamage));
  const multiplier = 1 + Math.min(5, Math.max(0, Math.floor(combo))) * 0.12;
  return Math.round(safeBase * multiplier);
}

export function searchLoreCatalogFallback<
  T extends {
    title: string;
    category: string;
    biome: string;
    difficulty: string;
    summary: string;
    worldPrompt?: string;
  },
>(query: string, entries: readonly T[], topK = 6): Array<T & { similarity: number }> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return entries.slice(0, topK).map((entry) => ({ ...entry, similarity: 0.5 }));
  }
  const tokens = normalized.split(/[\s,.;:!?()]+/).filter((t) => t.length >= 2);
  const scored = entries.map((entry) => {
    const haystack = `${entry.title} ${entry.category} ${entry.biome} ${entry.difficulty} ${entry.summary} ${entry.worldPrompt ?? ''}`.toLowerCase();
    let score = haystack.includes(normalized) ? 0.55 : 0;
    let hits = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) hits += 1;
    }
    if (tokens.length > 0) {
      score += (hits / tokens.length) * 0.45;
    }
    return {
      ...entry,
      similarity: Number(Math.min(0.99, Math.max(0.05, score)).toFixed(4)),
    };
  });
  scored.sort((a, b) => b.similarity - a.similarity);
  return scored.slice(0, Math.max(1, topK));
}

export type HeroAnimState = 'idle' | 'run' | 'attack' | 'block';

const ANIM_EXACT_PRIORITY: Record<HeroAnimState, string[]> = {
  idle: ['Idle', 'Idle_Combat', 'Unarmed_Idle'],
  run: ['Running_A', 'Running_B', 'Run', 'Walking_A'],
  block: ['Blocking', 'Block'],
  attack: ['1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '2H_Melee_Attack_Chop'],
};

const ANIM_KEYWORDS: Record<HeroAnimState, string[]> = {
  attack: ['attack', 'slash', 'swing', 'strike', 'hit', 'cast', 'shoot', 'punch'],
  block: ['block', 'shield', 'guard', 'defend', 'parry'],
  run: ['run', 'walk', 'sprint', 'jog', 'locomotion', 'move'],
  idle: ['idle', 'stand', 'breath', 'wait'],
};

export function pickAnimationClipName(
  clipNames: readonly string[],
  state: HeroAnimState,
  combatMode?: 'melee' | 'magic' | 'bow',
): string | null {
  if (clipNames.length === 0) return null;

  if (state === 'attack') {
    const modePreferred =
      combatMode === 'magic'
        ? ['Spellcast_Shoot', 'Spellcasting', 'Spellcast_Raise']
        : combatMode === 'bow'
          ? ['2H_Ranged_Shoot', '1H_Ranged_Shoot', '2H_Ranged_Aiming']
          : ANIM_EXACT_PRIORITY.attack;
    for (const exact of modePreferred) {
      const hit = clipNames.find((name) => name === exact);
      if (hit) return hit;
    }
  } else {
    for (const exact of ANIM_EXACT_PRIORITY[state]) {
      const hit = clipNames.find((name) => name === exact);
      if (hit) return hit;
    }
  }

  const keywords = ANIM_KEYWORDS[state];
  for (const kw of keywords) {
    const match = clipNames.find((name) => name.toLowerCase().includes(kw));
    if (match) return match;
  }
  if (state === 'idle') return clipNames[0];
  return null;
}

