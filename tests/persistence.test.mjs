import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LatinState = require('../js/state.js');
const APHORISMS = require('../js/aphorisms-data.js');
const GAUDEAMUS = require('../js/gaudeamus-data.js');

const ROOT = path.resolve(import.meta.dirname, '..');

function makeMockStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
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
  assert.equal(res.state.semester, 'sem1');
  assert.deepEqual(res.state.status, { '1': 'mastered', '15': 'review' });
  assert.deepEqual(res.state.starred, { '15': true, '99': true });
  assert.equal(res.state.streak, 7);
  assert.equal(res.state.laVoiceMode, 'ru-tr');
  assert.equal(res.state.showStress, false);
  assert.ok(storage.getItem(LatinState.LEGACY_STORAGE_KEY));
  assert.ok(storage.getItem(LatinState.STORAGE_KEY));
});

test('persists and restores study hide modes, semester, gaudeamus, tts, and scroll position', () => {
  const storage = makeMockStorage();
  const inputState = {
    ...LatinState.createDefaultState(),
    tab: 'gaudeamus',
    semester: 'sem2',
    range: '121-140',
    theme: 'dark',
    learnHideLatin: true,
    learnHideRu: true,
    learnHideDict: true,
    learnSearch: 'zona',
    learnRevealedIds: { '215': true },
    scrollY: 1420,
    lastLearnId: 135,
    gaudMode: 'train-la',
    gaudActiveStanza: 3,
    gaudShowStress: false,
    gaudStanzaStatus: { '1': 'mastered', '3': 'review' },
    gaudRevealedLines: { '3-2': true },
    ttsRate: 0.65,
    autoSpeak: true
  };

  assert.equal(LatinState.saveState(inputState, storage).ok, true);
  const reloaded = LatinState.loadState(storage).state;
  assert.equal(reloaded.tab, 'gaudeamus');
  assert.equal(reloaded.semester, 'sem2');
  assert.equal(reloaded.range, '121-140');
  assert.equal(reloaded.theme, 'dark');
  assert.equal(reloaded.learnHideLatin, true);
  assert.equal(reloaded.learnHideRu, true);
  assert.equal(reloaded.learnHideDict, true);
  assert.equal(reloaded.learnSearch, 'zona');
  assert.deepEqual(reloaded.learnRevealedIds, { '215': true });
  assert.equal(reloaded.scrollY, 1420);
  assert.equal(reloaded.lastLearnId, 135);
  assert.equal(reloaded.gaudMode, 'train-la');
  assert.equal(reloaded.gaudActiveStanza, 3);
  assert.equal(reloaded.gaudShowStress, false);
  assert.deepEqual(reloaded.gaudStanzaStatus, { '1': 'mastered', '3': 'review' });
  assert.deepEqual(reloaded.gaudRevealedLines, { '3-2': true });
  assert.equal(reloaded.ttsRate, 0.65);
  assert.equal(reloaded.autoSpeak, true);
});

test('handles corrupted JSON, invalid values, and throwing storage gracefully', () => {
  const broken = makeMockStorage({
    [LatinState.STORAGE_KEY]: '{broken',
    [LatinState.LEGACY_STORAGE_KEY]: 'bad'
  });
  const res = LatinState.loadState(broken);
  assert.equal(res.recoveredFromCorruption, true);
  assert.equal(res.state.tab, 'learn');

  const throwing = {
    getItem() { const e = new Error('Denied'); e.name = 'SecurityError'; throw e; },
    setItem() { const e = new Error('Full'); e.name = 'QuotaExceededError'; throw e; }
  };
  assert.equal(LatinState.loadState(throwing).recoveredFromCorruption, true);
  assert.equal(LatinState.saveState(LatinState.createDefaultState(), throwing).error, 'QuotaExceededError');
});

test('dataset has unique IDs 1-216 (100 Sem1 + 116 Sem2, no separate extra group)', () => {
  assert.equal(APHORISMS.length, 216);
  const ids = APHORISMS.map(x => x.id);
  assert.equal(new Set(ids).size, 216);
  assert.deepEqual(ids, Array.from({ length: 216 }, (_, i) => i + 1));

  const sem1 = APHORISMS.filter(x => x.semester === 1);
  const sem2 = APHORISMS.filter(x => x.semester === 2);
  const extra = APHORISMS.filter(x => x.semester === 'extra');
  assert.equal(sem1.length, 100);
  assert.equal(sem2.length, 116);
  assert.equal(extra.length, 0);
  assert.equal(APHORISMS[99].plain, 'Lapsus memoriae');
  assert.equal(APHORISMS[100].plain, 'Lapsus naturae');
  assert.equal(APHORISMS[214].plain, 'Zona nivalis');
  assert.equal(APHORISMS[215].plain, 'Zona perusta');
  assert.equal(APHORISMS[215].semester, 2);

  const stats = LatinState.computeProgressStats(APHORISMS, { '1': 'mastered', '101': 'mastered', '216': 'mastered' });
  assert.equal(stats.sem1.total, 100);
  assert.equal(stats.sem1.mastered, 1);
  assert.equal(stats.sem2.total, 116);
  assert.equal(stats.sem2.mastered, 2);
  assert.equal(stats.requiredTotal, 216);
  assert.equal(stats.requiredMastered, 3);
});

test('dataset has clean NFC, zero OMML/math/overline artifacts, non-empty translations & valid dict lines', () => {
  for (const it of APHORISMS) {
    assert.ok(it.latin && it.plain && it.ru && it.tr, `Missing required text on #${it.id}`);
    assert.equal(it.latin.normalize('NFC'), it.latin, `Non-NFC latin on #${it.id}`);
    assert.equal(it.plain.normalize('NFC'), it.plain, `Non-NFC plain on #${it.id}`);
    assert.equal(it.ru.normalize('NFC'), it.ru, `Non-NFC ru on #${it.id}`);
    assert.ok(!/[\u0305\u0131\u03CC\u0430-\u044F\u0410-\u042F\u0451]/.test(it.plain), `Suspicious char in plain #${it.id}: ${it.plain}`);
    assert.ok(!/[\u0305\u0131\u03CC\u0430-\u044F\u0410-\u042F\u0451]/.test(it.latin), `Suspicious char in latin #${it.id}: ${it.latin}`);
    assert.ok(!/[\u{1D400}-\u{1D7FF}]/u.test(it.dict.join(' ')), `Math italic glyph left in dict #${it.id}`);
    for (const d of it.dict) {
      assert.ok(d.trim().length > 0, `Empty dict entry on #${it.id}`);
      assert.equal(d.normalize('NFC'), d, `Non-NFC dict on #${it.id}`);
    }
  }
});

test('diacritic-insensitive search and semester filtering work across 1-216', () => {
  const z215 = APHORISMS.find(x => x.id === 215);
  const a116 = APHORISMS.find(x => x.id === 116);
  const i200 = APHORISMS.find(x => x.id === 200);
  assert.equal(LatinState.matchesSearch(z215, 'zona nivalis'), true);
  assert.equal(LatinState.matchesSearch(z215, '#215'), true);
  assert.equal(LatinState.matchesSearch(a116, 'природа'), true);
  assert.equal(LatinState.matchesSearch(i200, 'разрез'), true);

  const sem2Only = LatinState.filterAphorisms(APHORISMS, { semester: 'sem2', range: 'all' });
  assert.equal(sem2Only.length, 116);
  assert.equal(sem2Only.some(x => x.id === 216), true);

  const lastBlock = LatinState.filterAphorisms(APHORISMS, { semester: 'sem2', range: '201-216' });
  assert.equal(lastBlock.length, 16);
  assert.equal(lastBlock[lastBlock.length - 1].id, 216);

  // Backward-compatible sanitization of legacy 201-215 and extra-216 ranges
  assert.equal(LatinState.sanitizeState({ semester: 'sem2', range: '201-215' }).range, '201-216');
  assert.equal(LatinState.sanitizeState({ semester: 'all', range: 'extra-216' }).range, 'all');
});

test('Gaudeamus dataset preserves all 7 stanzas, line counts, variants, and grammar tables', () => {
  assert.equal(GAUDEAMUS.length, 7);
  for (let i = 0; i < 7; i++) {
    const st = GAUDEAMUS[i];
    assert.equal(st.stanza, i + 1);
    assert.equal(st.lines.length, 5);
    for (const ln of st.lines) {
      assert.ok(ln.latin && ln.docxStressed && ln.ru && ln.tr, `Missing Gaudeamus field ${st.stanza}.${ln.lineNo}`);
      assert.equal(ln.latin.normalize('NFC'), ln.latin);
      assert.equal(ln.docxStressed.normalize('NFC'), ln.docxStressed);
    }
    assert.ok(Array.isArray(st.grammar.nouns));
    assert.ok(Array.isArray(st.grammar.adjectives));
    assert.ok(Array.isArray(st.grammar.verbs));
    assert.ok(Array.isArray(st.grammar.other));
  }
  assert.match(GAUDEAMUS[2].variantNote, /Breve.*Br[eé]vi/);
  assert.match(GAUDEAMUS[3].variantNote, /Vivant.*V[ií]vat/);
});

test('index.html loads all modules cleanly and inline scripts have valid JS syntax', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<script src="\.\/js\/state\.js"><\/script>/);
  assert.match(html, /<script src="\.\/js\/aphorisms-data\.js"><\/script>/);
  assert.match(html, /<script src="\.\/js\/gaudeamus-data\.js"><\/script>/);
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 2);
  scripts.forEach((m, i) => new vm.Script(m[1], { filename: `inline-${i}.js` }));
});
