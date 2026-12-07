import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { LORE_CATALOG } from './src/data/loreCatalog.ts';
import {
  getOrCreateUser,
  getPlayerProfileByUid,
  getTopLeaderboard,
  recordQuestRun,
  upsertCharacter,
} from './src/db/users.ts';
import {
  calculateXpForLevel,
  createInitialBotCharacter,
  parseTelegramInitData,
  resolveBotCombatTurn,
  sanitizeTelegramBotUsername,
  searchLoreCatalogFallback,
  spawnBotEnemy,
  type BotCharacterStats,
  type BotCombatState,
} from './src/game/rules.ts';
import { verifyTelegramInitData } from './src/server/telegramCrypto.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { attachMmoWebSocketServer } from './src/server/mmoHub.ts';
import {
  createGenieSession,
  formatGeminiApiError,
  searchLoreWithEmbeddings,
} from './src/server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function resolvePublicAppUrl(req?: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'https';
    const host = (req.headers['x-forwarded-host'] as string) || req.get('host');
    if (host) return `${proto}://${host}`;
  }
  return `http://localhost:${PORT}`;
}

async function callTelegramBotApi(method: string, payload: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
  }
  const resp = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const json = (await resp.json()) as { ok: boolean; description?: string; result?: unknown };
  if (!resp.ok || !json.ok) {
    throw new Error(json.description || `Telegram API error (${resp.status})`);
  }
  return json.result;
}

let cachedBotUsername = sanitizeTelegramBotUsername(process.env.TELEGRAM_BOT_USERNAME);
let webhookRegisteredWithSecret = false;

const botCharacters = new Map<number, BotCharacterStats>();
const botCombats = new Map<number, BotCombatState>();

function getWebhookSecret(token: string): string {
  return crypto.createHmac('sha256', token).update('etheria-webhook-v1').digest('hex').slice(0, 32);
}

async function resolveBotUsername(): Promise<string> {
  if (cachedBotUsername) return cachedBotUsername;
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return '';
  try {
    const me = (await callTelegramBotApi('getMe', {})) as { username?: string };
    const clean = sanitizeTelegramBotUsername(me?.username);
    if (clean) cachedBotUsername = clean;
  } catch {
    // Ignore transient Telegram lookup errors
  }
  return cachedBotUsername;
}

async function syncTelegramBotConfiguration(appUrl: string): Promise<{ webhookUrl: string; botUsername: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    throw new Error('TELEGRAM_BOT_TOKEN is not configured.');
  }
  const webhookUrl = `${appUrl}/api/telegram/webhook`;
  const secretToken = getWebhookSecret(token);

  const botUsername = await resolveBotUsername();
  await callTelegramBotApi('setWebhook', {
    url: webhookUrl,
    secret_token: secretToken,
    allowed_updates: ['message', 'callback_query'],
  });
  webhookRegisteredWithSecret = true;

  await callTelegramBotApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Грати RPG',
      web_app: { url: appUrl },
    },
  });

  await callTelegramBotApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Відкрити 3D RPG Світ Етерії' },
      { command: 'battle', description: 'Швидкий покроковий бій у чаті' },
      { command: 'stats', description: 'Характеристики героя та рівень' },
      { command: 'help', description: 'Список команд бота' },
    ],
  });

  return { webhookUrl, botUsername };
}

function formatBotCombatText(state: BotCombatState): string {
  const neededXp = calculateXpForLevel(state.player.level);
  const lines = [
    `⚔️ <b>Бій у Цитаделі — Хід ${state.turn}</b>`,
    ``,
    `🛡 <b>${state.player.name}</b> (Рів. ${state.player.level})`,
    `❤️ HP: ${state.player.hp}/${state.player.maxHp} · 💪 Сила: ${state.player.strength} · ✨ XP: ${state.player.xp}/${neededXp}`,
    ``,
    `👾 <b>${state.enemy.name}</b>`,
    `🩸 HP: ${state.enemy.hp}/${state.enemy.maxHp} · ⚡ Сила: ${state.enemy.strength}`,
  ];
  if (state.log.length > 0) {
    lines.push('', ...state.log);
  }
  return lines.join('\n');
}

function buildCombatReplyMarkup(appUrl: string, ongoing: boolean) {
  const isHttps = appUrl.startsWith('https://');
  const openWorldRow = isHttps ? [{ text: '🌍 Відкрити 3D Світ', web_app: { url: appUrl } }] : [];
  if (ongoing) {
    return {
      inline_keyboard: [
        [
          { text: '⚔️ Атака', callback_data: 'rpg:atk' },
          { text: '🛡️ Захист', callback_data: 'rpg:grd' },
        ],
        ...(openWorldRow.length > 0 ? [openWorldRow] : []),
      ],
    };
  }
  return {
    inline_keyboard: [
      [
        { text: '⚔️ Новий бій', callback_data: 'rpg:new' },
        ...openWorldRow,
      ],
    ],
  };
}

interface TelegramUpdatePayload {
  update_id?: number;
  callback_query?: {
    id: string;
    data?: string;
    from?: { first_name?: string };
    message?: { chat?: { id?: number }; message_id?: number };
  };
  message?: {
    chat?: { id?: number };
    text?: string;
    from?: { first_name?: string };
  };
}

async function handleTelegramUpdate(update: TelegramUpdatePayload, appUrl: string) {
  const cb = update?.callback_query;
  if (cb?.message?.chat?.id && typeof cb.data === 'string') {
    const chatId = Number(cb.message.chat.id);
    const messageId = Number(cb.message.message_id);
    const firstName = String(cb.from?.first_name || 'Мандрівник').slice(0, 32);

    if (cb.data === 'rpg:new') {
      const hero = botCharacters.get(chatId) || createInitialBotCharacter(firstName);
      botCharacters.set(chatId, hero);
      const combat: BotCombatState = {
        player: hero,
        enemy: spawnBotEnemy(hero.level),
        turn: 1,
        status: 'ongoing',
        log: ['⚔️ Новий супротивник перекрив шлях до Порталу!'],
      };
      botCombats.set(chatId, combat);
      await callTelegramBotApi('editMessageText', {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        text: formatBotCombatText(combat),
        reply_markup: buildCombatReplyMarkup(appUrl, true),
      });
    } else if (cb.data === 'rpg:atk' || cb.data === 'rpg:grd') {
      const existing = botCombats.get(chatId);
      if (existing && existing.status === 'ongoing') {
        const next = resolveBotCombatTurn(
          existing,
          cb.data === 'rpg:grd' ? 'guard' : 'attack',
        );
        botCombats.set(chatId, next);
        botCharacters.set(chatId, next.player);
        await callTelegramBotApi('editMessageText', {
          chat_id: chatId,
          message_id: messageId,
          parse_mode: 'HTML',
          text: formatBotCombatText(next),
          reply_markup: buildCombatReplyMarkup(appUrl, next.status === 'ongoing'),
        });
      }
    }
    await callTelegramBotApi('answerCallbackQuery', { callback_query_id: cb.id });
    return;
  }

  const message = update?.message;
  const chatId = Number(message?.chat?.id);
  const text = typeof message?.text === 'string' ? message.text.trim() : '';
  const firstName = String(message?.from?.first_name || 'Мандрівник').slice(0, 32);
  if (!chatId) return;

  const isHttps = appUrl.startsWith('https://');
  if (text.startsWith('/start') || text.startsWith('/play') || text.startsWith('/world')) {
    const keyboard: Array<Array<Record<string, unknown>>> = [];
    if (isHttps) {
      keyboard.push([{ text: '🌍 Відкрити 3D Світ Етерії', web_app: { url: appUrl } }]);
      keyboard.push([
        { text: '🌐 Грати в браузері', url: appUrl },
        { text: '⚔️ Бій у чаті', callback_data: 'rpg:new' },
      ]);
    } else {
      keyboard.push([{ text: '⚔️ Бій у чаті', callback_data: 'rpg:new' }]);
    }

    await callTelegramBotApi('sendMessage', {
      chat_id: chatId,
      text: isHttps
        ? '⚔️ Ласкаво просимо до 3D RPG світу «Етерія»!\nВідкрийте повний 3D-світ прямо у Telegram, запустіть у браузері або спробуйте швидкий покроковий бій у чаті.'
        : `⚔️ Ласкаво просимо до 3D RPG світу «Етерія»!\nБот працює в локальному режимі.\n\n• 3D-гра в браузері: ${appUrl}\n• Або натисніть кнопку нижче для швидкого бою прямо в чаті (команди: /battle, /stats, /help).`,
      reply_markup: { inline_keyboard: keyboard },
    });
  } else if (text.startsWith('/battle')) {
    const hero = botCharacters.get(chatId) || createInitialBotCharacter(firstName);
    botCharacters.set(chatId, hero);
    const combat: BotCombatState = {
      player: hero,
      enemy: spawnBotEnemy(hero.level),
      turn: 1,
      status: 'ongoing',
      log: ['⚔️ Бій розпочато! Оберіть дію:'],
    };
    botCombats.set(chatId, combat);
    await callTelegramBotApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: formatBotCombatText(combat),
      reply_markup: buildCombatReplyMarkup(appUrl, true),
    });
  } else if (text.startsWith('/stats')) {
    const hero = botCharacters.get(chatId) || createInitialBotCharacter(firstName);
    botCharacters.set(chatId, hero);
    const needed = calculateXpForLevel(hero.level);
    await callTelegramBotApi('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text: [
        `🛡 <b>Герой: ${hero.name}</b>`,
        `⭐ Рівень: ${hero.level} (${hero.xp}/${needed} XP)`,
        `❤️ Здоровʼя: ${hero.hp}/${hero.maxHp}`,
        `💪 Сила: ${hero.strength}`,
        `🏆 Перемог у чаті: ${hero.victories}`,
      ].join('\n'),
    });
  } else if (text.startsWith('/help')) {
    await callTelegramBotApi('sendMessage', {
      chat_id: chatId,
      text: 'Команди бота:\n/start — Відкрити 3D RPG Mini App\n/battle — Швидкий покроковий бій у чаті\n/stats — Характеристики та рівень героя\n/play — Швидкий запуск у Цитаделі',
    });
  }
}

async function startLocalTelegramPolling(appUrl: string) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;

  try {
    await callTelegramBotApi('deleteWebhook', { drop_pending_updates: false });
    await callTelegramBotApi('setMyCommands', {
      commands: [
        { command: 'start', description: 'Відкрити 3D RPG Світ Етерії' },
        { command: 'battle', description: 'Швидкий покроковий бій у чаті' },
        { command: 'stats', description: 'Характеристики героя та рівень' },
        { command: 'help', description: 'Список команд бота' },
      ],
    });
    const botUsername = await resolveBotUsername();
    console.log(
      `Telegram bot local polling active${botUsername ? ` (@${botUsername})` : ''} (no HTTPS webhook required)`,
    );

    let offset = 0;
    while (true) {
      try {
        const updates = (await callTelegramBotApi('getUpdates', {
          offset,
          timeout: 25,
          allowed_updates: ['message', 'callback_query'],
        })) as TelegramUpdatePayload[];
        if (Array.isArray(updates)) {
          for (const upd of updates) {
            if (typeof upd.update_id === 'number') {
              offset = Math.max(offset, upd.update_id + 1);
            }
            await handleTelegramUpdate(upd, appUrl);
          }
        }
      } catch (err) {
        console.warn('Telegram polling error:', err instanceof Error ? err.message : 'unknown error');
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  } catch (err) {
    console.warn('Telegram local polling skipped:', err instanceof Error ? err.message : 'unknown error');
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '6mb' }));

  const httpServer = http.createServer(app);
  const mmoHub = attachMmoWebSocketServer(httpServer);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'etheria-rpg', onlinePlayers: mmoHub.getOnlineCount() });
  });

  app.get('/api/config/public', async (req, res) => {
    const appUrl = resolvePublicAppUrl(req);
    const botConfigured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
    const botUsername = botConfigured ? await resolveBotUsername() : '';
    res.json({
      appUrl,
      botConfigured,
      botUsername,
      webhookUrl: `${appUrl}/api/telegram/webhook`,
      loreCount: LORE_CATALOG.length,
    });
  });

  app.get('/api/lore/catalog', (_req, res) => {
    res.json({ items: LORE_CATALOG });
  });

  app.post('/api/lore/search', async (req, res) => {
    try {
      const { query, imageBase64, imageMimeType } = req.body ?? {};
      if (query !== undefined && typeof query !== 'string') {
        res.status(400).json({ error: 'Invalid query parameter' });
        return;
      }
      if (imageBase64 !== undefined) {
        if (typeof imageBase64 !== 'string' || imageBase64.length > 5_500_000) {
          res.status(400).json({ error: 'Недійсний або занадто великий файл зображення.' });
          return;
        }
      }
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
      if (imageMimeType !== undefined && !allowedMimes.includes(String(imageMimeType))) {
        res.status(400).json({ error: 'Підтримуються лише PNG, JPEG або WebP зображення.' });
        return;
      }

      const cleanQuery = typeof query === 'string' ? query.slice(0, 400) : undefined;
      try {
        const results = await searchLoreWithEmbeddings({
          query: cleanQuery,
          imageBase64,
          imageMimeType,
        });
        res.json({ results });
      } catch (error) {
        const formatted = formatGeminiApiError(error);
        if (
          (formatted.status === 402 || formatted.status === 403 || formatted.status === 429) &&
          cleanQuery?.trim() &&
          !imageBase64
        ) {
          const fallbackResults = searchLoreCatalogFallback(cleanQuery, LORE_CATALOG, 6);
          res.json({
            results: fallbackResults,
            fallback: true,
            notice:
              formatted.status === 403
                ? 'Пошук виконано за локальним кодексом (безкоштовний офлайн-режим без Gemini API).'
                : 'Пошук виконано за локальним кодексом (кредити Gemini API тимчасово вичерпано).',
          });
          return;
        }
        if (formatted.status >= 500) {
          console.error('Lore search error:', error);
        } else {
          console.warn('Lore search notice:', formatted.status, formatted.message);
        }
        res.status(formatted.status).json({ error: formatted.message });
      }
    } catch (error) {
      console.error('Lore search request error:', error);
      res.status(500).json({ error: 'Помилка обробки запиту пошуку.' });
    }
  });

  app.post('/api/genie/session', async (_req, res) => {
    try {
      const session = await createGenieSession();
      res.json({ available: true, ...session });
    } catch (error) {
      const formatted = formatGeminiApiError(error);
      if (formatted.status >= 500) {
        console.error('Genie session error:', error);
        res.status(formatted.status).json({
          available: false,
          code: 'GEMINI_ERROR',
          error: formatted.message,
        });
        return;
      }
      console.warn('Genie session notice:', formatted.status, formatted.message);
      res.status(200).json({
        available: false,
        code: formatted.status === 402 || formatted.status === 429 ? 'QUOTA_DEPLETED' : 'GEMINI_KEY_ERROR',
        error: formatted.message,
      });
    }
  });

  app.post('/api/telegram/verify', (req, res) => {
    const initData = typeof req.body?.initData === 'string' ? req.body.initData : '';
    const parsed = parseTelegramInitData(initData);
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';

    if (!token) {
      res.json({
        verified: false,
        mode: parsed.user ? 'preview' : 'browser',
        user: parsed.user,
      });
      return;
    }

    const verified = verifyTelegramInitData(initData, token);
    if (!verified) {
      res.status(401).json({ error: 'Invalid Telegram WebApp signature', verified: false });
      return;
    }

    res.json({
      verified: true,
      mode: 'telegram',
      user: parsed.user,
    });
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    try {
      const token = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
      if (!token) {
        res.json({ ok: true });
        return;
      }

      if (webhookRegisteredWithSecret) {
        const expected = getWebhookSecret(token);
        const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
        const a = Buffer.from(expected, 'utf8');
        const b = Buffer.from(provided, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          res.status(401).json({ ok: false });
          return;
        }
      }

      const appUrl = resolvePublicAppUrl(req);
      await handleTelegramUpdate(req.body as TelegramUpdatePayload, appUrl);
      res.json({ ok: true });
    } catch (error) {
      console.error('Telegram webhook error:', error);
      res.status(200).json({ ok: false });
    }
  });

  app.post('/api/telegram/setup-menu', requireAuth, async (req: AuthRequest, res) => {
    try {
      const appUrl = resolvePublicAppUrl(req);
      const { webhookUrl, botUsername } = await syncTelegramBotConfiguration(appUrl);
      res.json({ ok: true, webhookUrl, menuUrl: appUrl, botUsername });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Telegram setup failed.';
      res.status(400).json({ error: message });
    }
  });

  app.get('/api/rpg/leaderboard', async (_req, res) => {
    if (!process.env.SQL_HOST?.trim()) {
      res.json({ leaders: [], localMode: true });
      return;
    }
    try {
      const leaders = await getTopLeaderboard(10);
      res.json({ leaders });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch leaderboard.';
      res.status(500).json({ error: message });
    }
  });

  app.get('/api/rpg/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@player.local`;
      await getOrCreateUser(uid, email);
      const profile = await getPlayerProfileByUid(uid);
      res.json({ profile });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to load profile.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/rpg/character', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@player.local`;
      const body = req.body ?? {};
      const heroName = typeof body.heroName === 'string' ? body.heroName.trim().slice(0, 40) : '';
      const heroClass = typeof body.heroClass === 'string' ? body.heroClass : 'warden';
      if (!heroName) {
        res.status(400).json({ error: 'Hero name is required.' });
        return;
      }
      if (!['warden', 'arcanist', 'ranger'].includes(heroClass)) {
        res.status(400).json({ error: 'Invalid hero class.' });
        return;
      }

      const character = await upsertCharacter({
        uid,
        email,
        heroName,
        heroClass,
        level: Math.max(1, Math.min(999, Math.floor(Number(body.level) || 1))),
        xp: Math.max(0, Math.floor(Number(body.xp) || 0)),
        shards: Math.max(0, Math.floor(Number(body.shards) || 0)),
        enemiesDefeated: Math.max(0, Math.floor(Number(body.enemiesDefeated) || 0)),
        hp: Math.max(0, Math.min(999, Math.floor(Number(body.hp) || 100))),
        maxHp: Math.max(10, Math.min(999, Math.floor(Number(body.maxHp) || 100))),
        bestScore: Math.max(0, Math.floor(Number(body.bestScore) || 0)),
        telegramId: typeof body.telegramId === 'string' ? body.telegramId.slice(0, 64) : null,
        telegramUsername:
          typeof body.telegramUsername === 'string' ? body.telegramUsername.slice(0, 64) : null,
      });

      res.json({ character });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to save character.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/rpg/runs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@player.local`;
      const body = req.body ?? {};
      const questId = typeof body.questId === 'string' ? body.questId.slice(0, 64) : 'quest_citadel_shards';
      const questTitle =
        typeof body.questTitle === 'string' ? body.questTitle.trim().slice(0, 100) : 'Світанок Цитаделі Етерії';
      const outcome = body.outcome === 'victory' ? 'victory' : 'defeat';

      const run = await recordQuestRun({
        uid,
        email,
        questId,
        questTitle,
        shardsEarned: Math.max(0, Math.floor(Number(body.shardsEarned) || 0)),
        enemiesDefeated: Math.max(0, Math.floor(Number(body.enemiesDefeated) || 0)),
        durationSec: Math.max(0, Math.floor(Number(body.durationSec) || 0)),
        outcome,
      });

      res.json({ run });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to record quest run.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Etheria RPG server running on http://0.0.0.0:${PORT} (WebSocket MMO ready at /ws/mmo)`);
    const bootUrl = resolvePublicAppUrl();
    if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
      if (bootUrl.startsWith('https://')) {
        syncTelegramBotConfiguration(bootUrl)
          .then(({ botUsername }) => {
            console.log(
              `Telegram bot synced${botUsername ? ` (@${botUsername})` : ''} for ${bootUrl}`,
            );
          })
          .catch((err) => {
            console.warn(
              'Telegram boot sync skipped:',
              err instanceof Error ? err.message : 'unknown error',
            );
          });
      } else {
        void startLocalTelegramPolling(bootUrl);
      }
    }
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
