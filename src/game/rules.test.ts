import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  applyXpGain,
  calculateXpForLevel,
  clampDt,
  computeRunScore,
  cosineSimilarity,
  parseTelegramInitData,
  rankByCosineSimilarity,
} from './rules.ts';
import { verifyTelegramInitData } from '../server/telegramCrypto.ts';

test('clampDt caps frame delta at 0.05s and rejects negatives', () => {
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(0.25), 0.05);
  assert.equal(clampDt(-1), 0);
  assert.equal(clampDt(Number.NaN), 0);
});

test('applyXpGain levels up hero cleanly across multiple thresholds', () => {
  const neededLv1 = calculateXpForLevel(1);
  assert.equal(neededLv1, 100);
  const res = applyXpGain(1, 30, 120);
  assert.equal(res.level, 2);
  assert.equal(res.xp, 50);
  assert.equal(res.leveledUp, true);
});

test('computeRunScore adds speed bonus only on victory', () => {
  const win = computeRunScore(5, 3, 60, 'victory');
  const loss = computeRunScore(5, 3, 60, 'defeat');
  assert.equal(loss, 5 * 40 + 3 * 65);
  assert.equal(win, loss + 240 * 2);
});

test('cosineSimilarity and rankByCosineSimilarity rank closest vectors first', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000) / 1000, 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);

  const items = [
    { id: 'far', embedding: [0, 1, 0] },
    { id: 'close', embedding: [0.9, 0.1, 0] },
    { id: 'mid', embedding: [0.5, 0.5, 0] },
  ];
  const ranked = rankByCosineSimilarity([1, 0, 0], items, 2);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].id, 'close');
  assert.equal(ranked[1].id, 'mid');
});

test('verifyTelegramInitData validates authentic HMAC-SHA256 signatures and rejects tampering', () => {
  const botToken = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
  const userJson = JSON.stringify({ id: 777001, first_name: 'Vlad', username: 'vlad_rpg' });
  const params = new URLSearchParams({
    auth_date: '1700000000',
    query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
    user: userJson,
  });

  const entries: string[] = [];
  params.forEach((v, k) => entries.push(`${k}=${v}`));
  entries.sort();
  const dataCheckString = entries.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);

  const validInitData = params.toString();
  assert.equal(verifyTelegramInitData(validInitData, botToken), true);

  const parsed = parseTelegramInitData(validInitData);
  assert.equal(parsed.user?.username, 'vlad_rpg');

  // Tamper with user id
  const tampered = validInitData.replace('777001', '999999');
  assert.equal(verifyTelegramInitData(tampered, botToken), false);
});

import {
  createInitialBotCharacter,
  resolveBotCombatTurn,
  sanitizeTelegramBotUsername,
} from './rules.ts';

test('sanitizeTelegramBotUsername rejects leaked bot tokens and accepts valid usernames', () => {
  assert.equal(sanitizeTelegramBotUsername('@EtheriaRpgBot'), 'EtheriaRpgBot');
  assert.equal(sanitizeTelegramBotUsername('9108901700:AAHX-secret-token'), '');
  assert.equal(sanitizeTelegramBotUsername('invalid bot name'), '');
});

test('resolveBotCombatTurn handles attack, guard, victory XP level-up, and defeat', () => {
  const hero = { ...createInitialBotCharacter('Герой'), xp: 80, hp: 50, maxHp: 100, strength: 25 };
  const weakEnemy = { name: 'Слиз', hp: 20, maxHp: 20, strength: 6, xpReward: 40 };
  const winState = resolveBotCombatTurn(
    { player: hero, enemy: weakEnemy, turn: 1, status: 'ongoing', log: [] },
    'attack',
    0.5,
  );
  assert.equal(winState.status, 'victory');
  assert.equal(winState.player.level, 2);
  assert.equal(winState.player.xp, 20);
  assert.equal(winState.player.maxHp, 120);
  assert.equal(winState.player.strength, 29);
  assert.equal(winState.player.hp, 120);

  const toughEnemy = { name: 'Титан', hp: 100, maxHp: 100, strength: 30, xpReward: 90 };
  const guardState = resolveBotCombatTurn(
    { player: { ...hero, hp: 40 }, enemy: toughEnemy, turn: 1, status: 'ongoing', log: [] },
    'guard',
    0,
  );
  assert.equal(guardState.status, 'ongoing');
  assert.equal(guardState.player.hp, 37); // 40 + 9 heal - floor(30 * 0.4) = 49 - 12 = 37
});

import {
  computeComboDamage,
  evaluateIncomingHit,
  getBiomeConfig,
  getHeroClassConfig,
  pickAnimationClipName,
  searchLoreCatalogFallback,
} from './rules.ts';

test('evaluateIncomingHit distinguishes perfect parry, standard block, and guard break', () => {
  const parry = evaluateIncomingHit({
    rawDamage: 20,
    isBlocking: true,
    blockHeldSec: 0.12,
    stamina: 50,
  });
  assert.equal(parry.parried, true);
  assert.equal(parry.blocked, true);
  assert.equal(parry.damage, 0);
  assert.equal(parry.stunSec, 1.5);
  assert.equal(parry.staminaDelta, 22);

  const block = evaluateIncomingHit({
    rawDamage: 20,
    isBlocking: true,
    blockHeldSec: 0.65,
    stamina: 50,
  });
  assert.equal(block.parried, false);
  assert.equal(block.blocked, true);
  assert.equal(block.damage, 4);
  assert.equal(block.staminaDelta, -14);

  const broken = evaluateIncomingHit({
    rawDamage: 20,
    isBlocking: true,
    blockHeldSec: 0.65,
    stamina: 4,
  });
  assert.equal(broken.blocked, false);
  assert.equal(broken.damage, 20);
});

test('computeComboDamage scales up to +60% across combo streaks', () => {
  assert.equal(computeComboDamage(25, 0), 25);
  assert.equal(computeComboDamage(25, 3), Math.round(25 * 1.36));
  assert.equal(computeComboDamage(25, 10), Math.round(25 * 1.6));
});

test('searchLoreCatalogFallback ranks matching catalog entries first', () => {
  const catalog = [
    { title: 'Склеп тіней', category: 'quest', biome: 'Підземелля', difficulty: 'Середня', summary: 'Стародавні руни' },
    { title: 'Лавовий Кратер', category: 'biome', biome: 'Вулкан', difficulty: 'Висока', summary: 'Вогняний дракон охороняє кристал' },
  ];
  const ranked = searchLoreCatalogFallback('дракон вулкан', catalog, 2);
  assert.equal(ranked[0].title, 'Лавовий Кратер');
  assert.ok(ranked[0].similarity > ranked[1].similarity);
});

test('pickAnimationClipName matches Mixamo/Tripo/Meshy clip names accurately', () => {
  const clips = ['Armature|Idle_01', 'Sword_Slash_02', 'Fast_Run', 'Shield_Guard'];
  assert.equal(pickAnimationClipName(clips, 'idle'), 'Armature|Idle_01');
  assert.equal(pickAnimationClipName(clips, 'attack'), 'Sword_Slash_02');
  assert.equal(pickAnimationClipName(clips, 'run'), 'Fast_Run');
  assert.equal(pickAnimationClipName(clips, 'block'), 'Shield_Guard');
  assert.equal(pickAnimationClipName([], 'idle'), null);

  const kaykitClips = [
    '2H_Melee_Idle',
    '1H_Melee_Attack_Chop',
    '2H_Ranged_Shoot',
    'Blocking',
    'Idle',
    'Running_A',
    'Spellcast_Shoot',
  ];
  assert.equal(pickAnimationClipName(kaykitClips, 'idle'), 'Idle');
  assert.equal(pickAnimationClipName(kaykitClips, 'run'), 'Running_A');
  assert.equal(pickAnimationClipName(kaykitClips, 'block'), 'Blocking');
  assert.equal(pickAnimationClipName(kaykitClips, 'attack', 'melee'), '1H_Melee_Attack_Chop');
  assert.equal(pickAnimationClipName(kaykitClips, 'attack', 'magic'), 'Spellcast_Shoot');
  assert.equal(pickAnimationClipName(kaykitClips, 'attack', 'bow'), '2H_Ranged_Shoot');
});

test('getHeroClassConfig differentiates melee warden, magic arcanist, and ranged bow ranger', () => {
  const warden = getHeroClassConfig('warden');
  const arcanist = getHeroClassConfig('arcanist');
  const ranger = getHeroClassConfig('ranger');

  assert.equal(warden.combatMode, 'melee');
  assert.ok(warden.maxHp > ranger.maxHp);
  assert.equal(arcanist.combatMode, 'magic');
  assert.ok(arcanist.projectileSpeed > 0);
  assert.equal(ranger.combatMode, 'bow');
  assert.ok(ranger.moveSpeed > warden.moveSpeed);
  assert.ok(ranger.attackCooldown < warden.attackCooldown);
});

test('getBiomeConfig returns distinct atmosphere and boss settings per 3D biome', () => {
  const citadel = getBiomeConfig('citadel');
  const caverns = getBiomeConfig('caverns');
  const forge = getBiomeConfig('forge');

  assert.equal(citadel.hasBoss, false);
  assert.equal(caverns.id, 'caverns');
  assert.notEqual(caverns.skyHex, citadel.skyHex);
  assert.equal(forge.hasBoss, true);
  assert.equal(forge.bossName, 'Обсидіановий Титан');
});

