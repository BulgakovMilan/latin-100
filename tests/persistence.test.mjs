import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LatinState = require('../js/state.js');

const ROOT = path.resolve(import.meta.dirname, '..');

function makeMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return store.has(k) ? store.get(k) : null;
    },
    setItem(k, v) {
      store.set(k, String(v));
    },
    removeItem(k) {
      store.delete(k);
    },
    dump() {
      return Object.fromEntries(store.entries());
    }
  };
}

test('migrates v1 progress to v2 without losing status or starred items', () => {
  const v1Payload = {
    status: { '1': 'mastered', '15': 'review' },
    starred: { '15': true, '99': true },
    streak: 7,
    laVoiceMode: 'ru-tr',
    showStress: false
  };
  const storage = makeMockStorage({
    [LatinState.LEGACY_STORAGE_KEY]: JSON.stringify(v1Payload)
  });

  const res = LatinState.loadState(storage);
  assert.equal(res.migratedFrom, LatinState.LEGACY_STORAGE_KEY);
  assert.equal(res.persistent, true);
  assert.deepEqual(res.state.status, { '1': 'mastered', '15': 'review' });
  assert.deepEqual(res.state.starred, { '15': true, '99': true });
  assert.equal(res.state.streak, 7);
  assert.equal(res.state.laVoiceMode, 'ru-tr');
  assert.equal(res.state.showStress, false);
  assert.equal(res.state.version, 2);

  // Legacy v1 key stays intact for safe rollback, and v2 key is now written
  assert.ok(storage.getItem(LatinState.LEGACY_STORAGE_KEY));
  assert.ok(storage.getItem(LatinState.STORAGE_KEY));
});

test('persists and restores study hide modes, tab, range, theme, search, and scroll position', () => {
  const storage = makeMockStorage();
  const inputState = {
    ...LatinState.createDefaultState(),
    tab: 'learn',
    range: '41-60',
    theme: 'dark',
    learnHideLatin: true,
    learnHideRu: true,
    learnHideDict: true,
    learnSearch: 'aquila',
    learnRevealedIds: { '15': true },
    scrollY: 1420,
    lastLearnId: 52,
    examIdx: 3,
    examItemId: 44,
    cardIdx: 5,
    cardItemId: 46,
    cardDir: 'laru',
    practiceMode: 'tiles',
    timerSec: 12,
    promptMode: 'analogue',
    shuffle: false
  };

  const saved = LatinState.saveState(inputState, storage);
  assert.equal(saved.ok, true);

  const reloaded = LatinState.loadState(storage);
  assert.equal(reloaded.state.tab, 'learn');
  assert.equal(reloaded.state.range, '41-60');
  assert.equal(reloaded.state.theme, 'dark');
  assert.equal(reloaded.state.learnHideLatin, true);
  assert.equal(reloaded.state.learnHideRu, true);
  assert.equal(reloaded.state.learnHideDict, true);
  assert.equal(reloaded.state.learnSearch, 'aquila');
  assert.deepEqual(reloaded.state.learnRevealedIds, { '15': true });
  assert.equal(reloaded.state.scrollY, 1420);
  assert.equal(reloaded.state.lastLearnId, 52);
  assert.equal(reloaded.state.examItemId, 44);
  assert.equal(reloaded.state.cardItemId, 46);
  assert.equal(reloaded.state.cardDir, 'laru');
  assert.equal(reloaded.state.practiceMode, 'tiles');
  assert.equal(reloaded.state.timerSec, 12);
  assert.equal(reloaded.state.promptMode, 'analogue');
  assert.equal(reloaded.state.shuffle, false);
});

test('handles corrupted JSON and invalid field values safely', () => {
  const storage = makeMockStorage({
    [LatinState.STORAGE_KEY]: '{broken-json',
    [LatinState.LEGACY_STORAGE_KEY]: 'not-json-either'
  });
  const res = LatinState.loadState(storage);
  assert.equal(res.recoveredFromCorruption, true);
  assert.equal(res.state.tab, 'learn');
  assert.equal(res.state.range, 'all');
  assert.equal(res.state.learnHideLatin, false);

  const sanitized = LatinState.sanitizeState({
    tab: 'hacked',
    range: '999',
    timerSec: 999,
    streak: -5,
    scrollY: 'NaN',
    status: { '1': 'mastered', bad: 'mastered', '2': 'bogus' },
    starred: { '3': true, '4': 'yes' },
    learnHideLatin: 'truthy-string'
  });
  assert.equal(sanitized.tab, 'learn');
  assert.equal(sanitized.range, 'all');
  assert.equal(sanitized.timerSec, 0);
  assert.equal(sanitized.streak, 0);
  assert.equal(sanitized.scrollY, 0);
  assert.deepEqual(sanitized.status, { '1': 'mastered' });
  assert.deepEqual(sanitized.starred, { '3': true });
  assert.equal(sanitized.learnHideLatin, false);
});

test('degrades gracefully when storage throws SecurityError or QuotaExceededError', () => {
  const throwingStorage = {
    getItem() {
      const err = new Error('Access denied');
      err.name = 'SecurityError';
      throw err;
    },
    setItem() {
      const err = new Error('Quota exceeded');
      err.name = 'QuotaExceededError';
      throw err;
    }
  };
  const loaded = LatinState.loadState(throwingStorage);
  assert.equal(loaded.state.tab, 'learn');
  assert.equal(loaded.recoveredFromCorruption, true);

  const saved = LatinState.saveState(loaded.state, throwingStorage);
  assert.equal(saved.ok, false);
  assert.equal(saved.error, 'QuotaExceededError');
});

test('diacritic-insensitive search and ID lookup work accurately', () => {
  const item = {
    id: 15,
    latin: 'Áquĭla non cáptat múscas',
    plain: 'Aquila non captat muscas',
    abbr: '',
    ru: 'Орел не ловит мух',
    analogue: '',
    tr: 'А́квила нон кА́птат мУ́скас',
    dict: ['aquī́la, ae f орел;']
  };
  assert.equal(LatinState.matchesSearch(item, '15'), true);
  assert.equal(LatinState.matchesSearch(item, '#15'), true);
  assert.equal(LatinState.matchesSearch(item, 'aquila'), true);
  assert.equal(LatinState.matchesSearch(item, 'Áquĭla'), true);
  assert.equal(LatinState.matchesSearch(item, 'орел'), true);
  assert.equal(LatinState.matchesSearch(item, 'muscas'), true);
  assert.equal(LatinState.matchesSearch(item, 'ab initio'), false);
});

test('resolveDeckIndex finds saved item id or falls back cleanly', () => {
  const deck = [{ id: 10 }, { id: 25 }, { id: 40 }];
  assert.equal(LatinState.resolveDeckIndex(deck, 25, 0), 1);
  assert.equal(LatinState.resolveDeckIndex(deck, 999, 2), 2);
  assert.equal(LatinState.resolveDeckIndex(deck, 999, 10), 0);
  assert.equal(LatinState.resolveDeckIndex([], 25, 0), 0);
});

test('index.html wires state module, pre-render boot, lifecycle hooks, and preserves 100 baseline items', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<script src="\.\/js\/state\.js"><\/script>/);
  assert.match(html, /latin_aphorisms_v2/);
  assert.match(html, /id="floating-learn-bar"/);
  assert.match(html, /safe-bottom-bar/);
  assert.match(html, /pagehide/);
  assert.match(html, /visibilitychange/);
  assert.match(html, /pageshow/);

  const m = html.match(/const APHORISMS = (\[.*?\]);/s);
  assert.ok(m, 'APHORISMS array present');
  const items = JSON.parse(m[1]);
  assert.equal(items.length, 100);
  assert.deepEqual(items.map(x => x.id), Array.from({ length: 100 }, (_, i) => i + 1));
});
