import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  telegramId: text('telegram_id'),
  telegramUsername: text('telegram_username'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const rpgCharacters = pgTable('rpg_characters', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull()
    .unique(),
  heroName: text('hero_name').notNull(),
  heroClass: text('hero_class').notNull(),
  level: integer('level').notNull().default(1),
  xp: integer('xp').notNull().default(0),
  shards: integer('shards').notNull().default(0),
  enemiesDefeated: integer('enemies_defeated').notNull().default(0),
  hp: integer('hp').notNull().default(100),
  maxHp: integer('max_hp').notNull().default(100),
  bestScore: integer('best_score').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const questRuns = pgTable('quest_runs', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  questId: text('quest_id').notNull(),
  questTitle: text('quest_title').notNull(),
  shardsEarned: integer('shards_earned').notNull().default(0),
  enemiesDefeated: integer('enemies_defeated').notNull().default(0),
  durationSec: integer('duration_sec').notNull().default(0),
  outcome: text('outcome').notNull(),
  completedAt: timestamp('completed_at').defaultNow(),
});

export const usersRelations = relations(users, ({ one, many }) => ({
  character: one(rpgCharacters, {
    fields: [users.id],
    references: [rpgCharacters.userId],
  }),
  questRuns: many(questRuns),
}));

export const rpgCharactersRelations = relations(rpgCharacters, ({ one }) => ({
  owner: one(users, {
    fields: [rpgCharacters.userId],
    references: [users.id],
  }),
}));

export const questRunsRelations = relations(questRuns, ({ one }) => ({
  player: one(users, {
    fields: [questRuns.userId],
    references: [users.id],
  }),
}));
