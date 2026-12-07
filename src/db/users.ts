import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { questRuns, rpgCharacters, users } from './schema.ts';

export async function getOrCreateUser(
  uid: string,
  email: string,
  telegramId?: string | null,
  telegramUsername?: string | null,
) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        telegramId: telegramId ?? null,
        telegramUsername: telegramUsername ?? null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(telegramId ? { telegramId } : {}),
          ...(telegramUsername ? { telegramUsername } : {}),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed (getOrCreateUser):', error);
    throw new Error('Failed to synchronize player account.', { cause: error });
  }
}

export async function getPlayerProfileByUid(uid: string) {
  try {
    const userRows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (userRows.length === 0) return null;
    const user = userRows[0];

    const charRows = await db
      .select()
      .from(rpgCharacters)
      .where(eq(rpgCharacters.userId, user.id))
      .limit(1);

    const recentRuns = await db
      .select()
      .from(questRuns)
      .where(eq(questRuns.userId, user.id))
      .orderBy(desc(questRuns.completedAt))
      .limit(10);

    return {
      user: {
        id: user.id,
        uid: user.uid,
        telegramUsername: user.telegramUsername,
      },
      character: charRows[0] ?? null,
      recentRuns,
    };
  } catch (error) {
    console.error('Database query failed (getPlayerProfileByUid):', error);
    throw new Error('Failed to load RPG profile.', { cause: error });
  }
}

export interface UpsertCharacterInput {
  uid: string;
  email: string;
  heroName: string;
  heroClass: string;
  level: number;
  xp: number;
  shards: number;
  enemiesDefeated: number;
  hp: number;
  maxHp: number;
  bestScore: number;
  telegramId?: string | null;
  telegramUsername?: string | null;
}

export async function upsertCharacter(input: UpsertCharacterInput) {
  try {
    const user = await getOrCreateUser(
      input.uid,
      input.email,
      input.telegramId,
      input.telegramUsername,
    );

    const existing = await db
      .select()
      .from(rpgCharacters)
      .where(eq(rpgCharacters.userId, user.id))
      .limit(1);

    const nextBestScore = existing[0]
      ? Math.max(existing[0].bestScore, input.bestScore)
      : input.bestScore;

    const saved = await db
      .insert(rpgCharacters)
      .values({
        userId: user.id,
        heroName: input.heroName,
        heroClass: input.heroClass,
        level: input.level,
        xp: input.xp,
        shards: input.shards,
        enemiesDefeated: input.enemiesDefeated,
        hp: input.hp,
        maxHp: input.maxHp,
        bestScore: nextBestScore,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: rpgCharacters.userId,
        set: {
          heroName: input.heroName,
          heroClass: input.heroClass,
          level: input.level,
          xp: input.xp,
          shards: input.shards,
          enemiesDefeated: input.enemiesDefeated,
          hp: input.hp,
          maxHp: input.maxHp,
          bestScore: nextBestScore,
          updatedAt: new Date(),
        },
      })
      .returning();

    return saved[0];
  } catch (error) {
    console.error('Database query failed (upsertCharacter):', error);
    throw new Error('Failed to save character progress.', { cause: error });
  }
}

export interface RecordQuestRunInput {
  uid: string;
  email: string;
  questId: string;
  questTitle: string;
  shardsEarned: number;
  enemiesDefeated: number;
  durationSec: number;
  outcome: 'victory' | 'defeat';
}

export async function recordQuestRun(input: RecordQuestRunInput) {
  try {
    const user = await getOrCreateUser(input.uid, input.email);
    const inserted = await db
      .insert(questRuns)
      .values({
        userId: user.id,
        questId: input.questId,
        questTitle: input.questTitle,
        shardsEarned: input.shardsEarned,
        enemiesDefeated: input.enemiesDefeated,
        durationSec: input.durationSec,
        outcome: input.outcome,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database query failed (recordQuestRun):', error);
    throw new Error('Failed to record quest run.', { cause: error });
  }
}

export async function getTopLeaderboard(limitCount = 10) {
  try {
    const rows = await db
      .select({
        heroName: rpgCharacters.heroName,
        heroClass: rpgCharacters.heroClass,
        level: rpgCharacters.level,
        shards: rpgCharacters.shards,
        bestScore: rpgCharacters.bestScore,
        enemiesDefeated: rpgCharacters.enemiesDefeated,
        telegramUsername: users.telegramUsername,
      })
      .from(rpgCharacters)
      .innerJoin(users, eq(rpgCharacters.userId, users.id))
      .orderBy(desc(rpgCharacters.bestScore))
      .limit(limitCount);

    return rows;
  } catch (error) {
    console.error('Database query failed (getTopLeaderboard):', error);
    throw new Error('Failed to load leaderboard.', { cause: error });
  }
}
