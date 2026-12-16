import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LatinState = require('../js/state.js');
const LatinSpeech = require('../js/speech.js');
const APHORISMS = require('../js/aphorisms-data.js');
const GAUDEAMUS = require('../js/gaudeamus-data.js');

const ROOT = path.resolve(import.meta.dirname, '..');

function hexToLuminance(hex) {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map(i => parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = nums.map(c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(fg, bg) {
  const l1 = hexToLuminance(fg);
  const l2 = hexToLuminance(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

test('LatinSpeech never falls back to English voices and reports missing voices honestly', () => {
  const enOnlyVoices = [{ lang: 'en-US', name: 'Zira' }, { lang: 'en-GB', name: 'George' }];
  const resAuto = LatinSpeech.resolveLatinSpeech('Aquila non captat muscas', 'аквИ́ла нон кА́птат мУ́скас', 'auto', enOnlyVoices);
  assert.equal(resAuto.ok, false);
  assert.equal(resAuto.reason, 'missing-ru-voice');

  const resDe = LatinSpeech.resolveLatinSpeech('Vita brevis', 'вИ́та брЕ́вис', 'de', [{ lang: 'ru-RU', name: 'Irina' }]);
  assert.equal(resDe.ok, false);
  assert.equal(resDe.reason, 'missing-de-voice');

  const ruVoices = [{ lang: 'ru-RU', name: 'Irina' }, { lang: 'en-US', name: 'Zira' }];
  const resRu = LatinSpeech.resolveLatinSpeech('Zona nivalis', 'зО́на нивА́лис', 'ru-tr', ruVoices);
  assert.equal(resRu.ok, true);
  assert.equal(resRu.lang, 'ru-RU');
  assert.equal(resRu.text, 'зона нивалис');
  assert.equal(resRu.voice.name, 'Irina');
});

test('Speech controller prevents overlap, handles sequence errors, Android paused quirk, and missing API', () => {
  const spoken = [];
  let cancelCount = 0;
  let barVisible = false;
  let lastToast = '';
  // Simulate Android Chrome where api.paused always stays false
  const androidFakeApi = {
    get paused() { return false; },
    cancel() { cancelCount++; },
    pause() {},
    resume() {},
    speak(u) { spoken.push(u); }
  };
  const ctrl = LatinSpeech.createController({
    getSpeechApi: () => androidFakeApi,
    createUtterance: text => ({ text, lang: '', rate: 1, voice: null, onend: null, onerror: null }),
    getVoices: () => [{ lang: 'ru-RU', name: 'Irina' }],
    onShowBar: () => { barVisible = true; },
    onHideBar: () => { barVisible = false; },
    onToast: m => { lastToast = m; }
  });

  const s1 = LatinSpeech.resolveLatinSpeech('Ab initio', 'аб инИ́цио', 'ru-tr', [{ lang: 'ru-RU', name: 'Irina' }]);
  const s2 = LatinSpeech.resolveLatinSpeech('Alma mater', 'А́льма мА́тер', 'ru-tr', [{ lang: 'ru-RU', name: 'Irina' }]);

  assert.equal(ctrl.speakSingle(s1, 0.9, '#1'), true);
  assert.equal(barVisible, true);
  const firstUtterance = spoken[0];

  assert.equal(ctrl.speakSingle(s2, 0.9, '#7'), true);
  assert.equal(cancelCount, 2);
  firstUtterance.onend();
  assert.equal(barVisible, true);

  // Internal pause tracking toggles even when api.paused remains false
  assert.equal(ctrl.togglePause(), true);
  assert.equal(ctrl.togglePause(), false);

  // Sequence playback + stop interrupts remaining lines
  assert.equal(ctrl.speakSequence([s1, s2], 0.9, 'Gaudeamus 1'), true);
  const seqFirst = spoken[spoken.length - 1];
  ctrl.stop();
  assert.equal(barVisible, false);
  const countAfterStop = spoken.length;
  seqFirst.onend();
  assert.equal(spoken.length, countAfterStop);

  // Sequence error on line 1 & line 2 is caught cleanly and hides TTS bar
  let failOnCall = 1;
  let seqCalls = 0;
  const failingCtrl = LatinSpeech.createController({
    getSpeechApi: () => ({
      cancel() {},
      speak(u) {
        seqCalls++;
        if (seqCalls === failOnCall) throw new Error('Synth crash');
        spoken.push(u);
      }
    }),
    createUtterance: text => ({ text, lang: '', rate: 1, voice: null, onend: null, onerror: null }),
    getVoices: () => [{ lang: 'ru-RU', name: 'Irina' }],
    onShowBar: () => { barVisible = true; },
    onHideBar: () => { barVisible = false; },
    onToast: m => { lastToast = m; }
  });
  assert.equal(failingCtrl.speakSequence([s1, s2], 0.9, 'Test'), false);
  assert.equal(barVisible, false);
  assert.match(lastToast, /Не удалось воспроизвести звук/);

  // Fail on 2nd line
  seqCalls = 0;
  failOnCall = 2;
  assert.equal(failingCtrl.speakSequence([s1, s2], 0.9, 'Test'), true);
  assert.equal(barVisible, true);
  spoken[spoken.length - 1].onend();
  assert.equal(barVisible, false);

  // Missing API degrades safely
  const noApiCtrl = LatinSpeech.createController({
    getSpeechApi: () => null,
    createUtterance: () => ({}),
    getVoices: () => [],
    onToast: m => { lastToast = m; }
  });
  assert.equal(noApiCtrl.speakSingle(s1, 0.9, '#1'), false);
  assert.match(lastToast, /Озвучка недоступна/);
});

test('Shared memory fallback persists within session, migration write error sets persistent=false, and semester/block sanitize', () => {
  LatinState.SHARED_MEMORY_STORAGE.clear();
  const s = { ...LatinState.createDefaultState(), tab: 'gaudeamus', learnHideLatin: true, scrollY: 450 };
  const saved = LatinState.saveState(s);
  assert.equal(saved.ok, true);
  assert.equal(saved.persistent, false);

  const loaded = LatinState.loadState();
  assert.equal(loaded.persistent, false);
  assert.equal(loaded.state.tab, 'gaudeamus');
  assert.equal(loaded.state.learnHideLatin, true);
  assert.equal(loaded.state.scrollY, 450);

  // Migration write failure reports persistent: false without losing migrated state
  const v1OnlyQuotaStorage = {
    getItem(k) {
      if (k === LatinState.LEGACY_STORAGE_KEY) {
        return JSON.stringify({ status: { '10': 'mastered' }, streak: 4 });
      }
      return null;
    },
    setItem() {
      const e = new Error('QuotaExceededError');
      e.name = 'QuotaExceededError';
      throw e;
    }
  };
  const mig = LatinState.loadState(v1OnlyQuotaStorage);
  assert.equal(mig.migratedFrom, LatinState.LEGACY_STORAGE_KEY);
  assert.equal(mig.persistent, false);
  assert.deepEqual(mig.state.status, { '10': 'mastered' });
  assert.equal(mig.state.streak, 4);

  // Incompatible semester + block range resets cleanly to 'all'
  assert.equal(LatinState.sanitizeState({ semester: 'sem1', range: '101-120' }).range, 'all');
  assert.equal(LatinState.sanitizeState({ semester: 'sem2', range: '1-20' }).range, 'all');
  assert.equal(LatinState.sanitizeState({ semester: 'sem2', range: '101-120' }).range, '101-120');
});

test('WCAG 2.1 AA contrast ratios (>= 4.5:1) hold for light and dark palettes', () => {
  assert.ok(contrastRatio('#1E2430', '#FAF8F5') >= 4.5, 'Light ink on bg');
  assert.ok(contrastRatio('#1E2430', '#FFFFFF') >= 4.5, 'Light ink on surface');
  assert.ok(contrastRatio('#5F6878', '#FAF8F5') >= 4.5, 'Light muted on bg');
  assert.ok(contrastRatio('#5F6878', '#FFFFFF') >= 4.5, 'Light muted on surface');
  assert.ok(contrastRatio('#8B2635', '#FFFFFF') >= 4.5, 'Light accent on surface');
  assert.ok(contrastRatio('#FFFFFF', '#8B2635') >= 4.5, 'White on light accent');

  assert.ok(contrastRatio('#ECEEF2', '#12151C') >= 4.5, 'Dark ink on bg');
  assert.ok(contrastRatio('#ECEEF2', '#1A1F29') >= 4.5, 'Dark ink on surface');
  assert.ok(contrastRatio('#A3ACBE', '#12151C') >= 4.5, 'Dark muted on bg');
  assert.ok(contrastRatio('#A3ACBE', '#1A1F29') >= 4.5, 'Dark muted on surface');
  assert.ok(contrastRatio('#F28B99', '#1A1F29') >= 4.5, 'Dark accent text on surface');
  assert.ok(contrastRatio('#FFFFFF', '#B53849') >= 4.5, 'White on dark accent (AA >= 4.5)');
  assert.ok(contrastRatio('#FFFFFF', '#C84B5C') >= 4.5, 'White on dark accent hover (AA >= 4.5)');
});

test('Offline CSS fallback keeps :where(.hidden) last, PHONETICS_RULES examples are valid, and zero mixed-script/PII leaks exist', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

  // Offline CSS cascade order: :where(.hidden) { ... } rule must come AFTER .flex, .grid, .fixed.inset-0
  const posFlex = html.indexOf(':where(.flex) {');
  const posGrid = html.indexOf(':where(.grid) {');
  const posFixed = html.indexOf(':where(.fixed.inset-0) {');
  const posHidden = html.indexOf(':where(.hidden) {');
  assert.ok(posFlex > 0 && posGrid > 0 && posFixed > 0 && posHidden > 0);
  assert.ok(posHidden > posFlex && posHidden > posGrid && posHidden > posFixed, ':where(.hidden) must be last in offline fallback');
  const fixedRule = html.slice(posFixed, html.indexOf('}', posFixed) + 1);
  assert.ok(!fixedRule.includes('display: flex'), ':where(.fixed.inset-0) must not force display: flex');
  assert.match(html, /:where\(\.w-4\)/);
  assert.match(html, /:where\(\.opacity-0\)/);
  assert.match(html, /:where\(\.pb-28\)/);

  // PHONETICS_RULES factual accuracy checks
  const byId = new Map(APHORISMS.map(x => [x.id, x]));
  for (const id of [1, 48, 179]) {
    assert.ok(byId.get(id).rules.includes('ti + гл. → [ци]'), `Item #${id} must illustrate ti + гл. → [ци]`);
  }
  for (const id of [27, 131, 171]) {
    assert.ok(byId.get(id).rules.includes('s между гл. → [з]'), `Item #${id} must illustrate s между гл. → [з]`);
  }

  // Gaudeamus 3.2 & 4.4 alignment
  assert.equal(GAUDEAMUS[2].lines[1].stressedSlide, 'Bréve finiḗtur;');
  assert.equal(GAUDEAMUS[2].lines[1].tr, 'брЕ́ве финиЕ́тур;');
  assert.equal(GAUDEAMUS[2].lines[1].docxTr, 'брЕ́ви финиЕ́тур.');
  assert.equal(GAUDEAMUS[3].lines[3].stressedSlide, 'Vívant mémbra quaélibet!');
  assert.equal(GAUDEAMUS[3].lines[3].tr, 'вИ́вант мЕ́мбра квЭ́либет!');

  // Zero broken dict splits & zero mixed Cyrillic+Latin words across all data
  const checkNoMixed = (str, ctx) => {
    for (const tok of String(str).match(/[A-Za-zÀ-ÿĀ-žḀ-ỿА-Яа-яЁё]+/g) || []) {
      const hasCyr = /[А-Яа-яЁё]/.test(tok);
      const hasLat = /[A-Za-zÀ-ÿĀ-žḀ-ỿ]/.test(tok);
      assert.ok(!(hasCyr && hasLat), `Mixed-script homoglyph token "${tok}" in ${ctx}`);
    }
  };
  for (const it of APHORISMS) {
    checkNoMixed(it.latin, `#${it.id}.latin`);
    checkNoMixed(it.ru, `#${it.id}.ru`);
    checkNoMixed(it.analogue, `#${it.id}.analogue`);
    for (const d of it.dict) {
      assert.ok(!d.includes('\n'), `Un-split newline in #${it.id} dict: ${d}`);
      assert.ok(/[A-Za-zÀ-ÿĀ-žḀ-ỿ]/.test(d), `Orphaned non-Latin dict bullet in #${it.id}: ${d}`);
      checkNoMixed(d, `#${it.id}.dict`);
    }
  }
  for (const st of GAUDEAMUS) {
    for (const ln of st.lines) {
      checkNoMixed(ln.latin, `G${st.stanza}.${ln.lineNo}.latin`);
      checkNoMixed(ln.docxStressed, `G${st.stanza}.${ln.lineNo}.docxStressed`);
      checkNoMixed(ln.ru, `G${st.stanza}.${ln.lineNo}.ru`);
    }
    for (const sec of Object.values(st.grammar)) {
      for (const row of sec) row.forEach(cell => checkNoMixed(cell, `G${st.stanza}.grammar`));
    }
  }

  // Privacy & relative paths
  const filesToScan = [
    'index.html',
    'js/state.js',
    'js/speech.js',
    'js/aphorisms-data.js',
    'js/gaudeamus-data.js',
    'docs/CORRECTIONS_LEDGER.md'
  ];
  for (const rel of filesToScan) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), `Missing expected file ${rel}`);
    const content = fs.readFileSync(full, 'utf8');
    assert.ok(!/docs\.google\.com|drive\.google\.com/i.test(content), `Private Drive URL leaked in ${rel}`);
    assert.ok(!/C:\\Users\\milan|C:\/Users\/milan/i.test(content), `Local user path leaked in ${rel}`);
    assert.ok(!/milansilaev/i.test(content), `Personal email leaked in ${rel}`);
  }

  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /@media print/);
  assert.match(html, /не является официальным ресурсом МГУ/);
  assert.match(html, /updateExamStarButton/);
  assert.match(html, /stopExamTimer\(\)/);

  // Typography & diacritic rendering guards (no Inter/Newsreader accent drift, no separate #216 extra UI)
  assert.match(html, /family=Noto\+Sans/);
  assert.match(html, /family=Noto\+Serif/);
  assert.ok(!/family=Inter\b|family=Newsreader\b/.test(html), 'Inter/Newsreader must not be loaded (broken combining marks)');
  assert.match(html, /\.stressed-vowel::before/);
  assert.match(html, /replace\(\/\(\[АЕЁИОУЫЭЮЯ\]\)\\u0301\/g,\s*'<span class="stressed-vowel">\$1<\/span>'\)/);
  assert.ok(!/data-range="extra-216"|#216 Доп\./.test(html), 'Separate #216 extra UI must not exist');

  for (const m of html.matchAll(/<script\s+src="(\.\/[^"]+)"/g)) {
    const target = path.join(ROOT, m[1]);
    assert.ok(fs.existsSync(target), `Broken relative script path: ${m[1]}`);
  }
});
