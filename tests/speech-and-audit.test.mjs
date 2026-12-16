import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LatinSpeech = require('../js/speech.js');
const APHORISMS = require('../js/aphorisms-data.js');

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

test('Speech controller prevents overlap on rapid clicks and handles sequence stop/pause/repeat', () => {
  const spoken = [];
  let cancelCount = 0;
  let paused = false;
  const fakeApi = {
    get paused() { return paused; },
    cancel() { cancelCount++; paused = false; },
    pause() { paused = true; },
    resume() { paused = false; },
    speak(u) { spoken.push(u); }
  };
  let barVisible = false;
  let lastToast = '';
  const ctrl = LatinSpeech.createController({
    getSpeechApi: () => fakeApi,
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

  // Rapid second click cancels first and stale onend must NOT hide bar
  assert.equal(ctrl.speakSingle(s2, 0.9, '#7'), true);
  assert.equal(cancelCount, 2);
  firstUtterance.onend();
  assert.equal(barVisible, true);

  // Pause and resume
  assert.equal(ctrl.togglePause(), true);
  assert.equal(paused, true);
  assert.equal(ctrl.togglePause(), false);
  assert.equal(paused, false);

  // Sequence playback + stop interrupts remaining lines
  assert.equal(ctrl.speakSequence([s1, s2], 0.9, 'Gaudeamus 1'), true);
  const seqFirst = spoken[spoken.length - 1];
  ctrl.stop();
  assert.equal(barVisible, false);
  const countAfterStop = spoken.length;
  seqFirst.onend();
  assert.equal(spoken.length, countAfterStop);

  // Repeat replays last sequence
  assert.equal(ctrl.repeatLast(), true);
  assert.equal(spoken.length, countAfterStop + 1);
  assert.equal(lastToast, '');
});

test('Speech controller degrades cleanly when speechSynthesis is absent', () => {
  let toast = '';
  const ctrl = LatinSpeech.createController({
    getSpeechApi: () => null,
    createUtterance: () => ({}),
    getVoices: () => [],
    onToast: m => { toast = m; }
  });
  const s = LatinSpeech.resolveLatinSpeech('Per os', 'пер ос', 'ru-tr', []);
  assert.equal(ctrl.speakSingle(s, 0.9, '#156'), false);
  assert.match(toast, /Озвучка недоступна/);
});

test('WCAG 2.1 AA contrast ratios (>= 4.5:1) hold for light and dark palettes', () => {
  // Light theme
  assert.ok(contrastRatio('#1E2430', '#FAF8F5') >= 4.5, 'Light ink on bg');
  assert.ok(contrastRatio('#1E2430', '#FFFFFF') >= 4.5, 'Light ink on surface');
  assert.ok(contrastRatio('#5F6878', '#FAF8F5') >= 4.5, 'Light muted on bg');
  assert.ok(contrastRatio('#5F6878', '#FFFFFF') >= 4.5, 'Light muted on surface');
  assert.ok(contrastRatio('#8B2635', '#FFFFFF') >= 4.5, 'Light accent on surface');
  assert.ok(contrastRatio('#FFFFFF', '#8B2635') >= 4.5, 'White on light accent');

  // Dark theme
  assert.ok(contrastRatio('#ECEEF2', '#12151C') >= 4.5, 'Dark ink on bg');
  assert.ok(contrastRatio('#ECEEF2', '#1A1F29') >= 4.5, 'Dark ink on surface');
  assert.ok(contrastRatio('#A3ACBE', '#12151C') >= 4.5, 'Dark muted on bg');
  assert.ok(contrastRatio('#A3ACBE', '#1A1F29') >= 4.5, 'Dark muted on surface');
  assert.ok(contrastRatio('#F28B99', '#1A1F29') >= 4.5, 'Dark accent text on surface');
  assert.ok(contrastRatio('#FFFFFF', '#B53849') >= 4.5, 'White on dark accent (AA >= 4.5)');
  assert.ok(contrastRatio('#FFFFFF', '#C84B5C') >= 4.5, 'White on dark accent hover (AA >= 4.5)');
});

test('No broken dict line splits remain and no private links/paths/secrets leak in repo', () => {
  for (const it of APHORISMS) {
    for (const d of it.dict) {
      assert.ok(!d.includes('\n'), `Un-split newline in #${it.id} dict: ${d}`);
      assert.ok(/[A-Za-zÀ-ÿĀ-žḀ-ỿ]/.test(d), `Orphaned non-Latin dict bullet in #${it.id}: ${d}`);
    }
  }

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

  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /@media print/);
  assert.match(html, /не является официальным ресурсом МГУ/);
  assert.match(html, /:where\(\.hidden\)/);

  // Verify every relative script src exists (GH Pages safe)
  for (const m of html.matchAll(/<script\s+src="(\.\/[^"]+)"/g)) {
    const target = path.join(ROOT, m[1]);
    assert.ok(fs.existsSync(target), `Broken relative script path: ${m[1]}`);
  }
});
