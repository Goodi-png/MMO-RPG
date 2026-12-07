import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rulesText = fs.readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8');

test('firestore.rules enforces default deny and rules_version 2', () => {
  assert.match(rulesText, /rules_version\s*=\s*'2'/);
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
});

test('firestore.rules enforces Eight Pillars guards across all collections', () => {
  assert.match(rulesText, /function isValidId\(id\)/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /isValidPlayerProfile/);
  assert.match(rulesText, /isValidPlayerPrivateInfo/);
  assert.match(rulesText, /isValidJournalEntry/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly/);
  assert.match(rulesText, /existing\(\)\.status != 'completed'/);
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/players\/\$\(playerId\)\)/);
});

test('firestore.rules blocks blanket list queries without resource.data checks', () => {
  const listMatches = rulesText.match(/allow list:[^;]+;/g) || [];
  assert.equal(listMatches.length, 3);
  for (const rule of listMatches) {
    assert.match(rule, /existing\(\)\./);
  }
});
