(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LatinState = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STORAGE_KEY = 'latin_aphorisms_v2';
  const LEGACY_STORAGE_KEY = 'latin_aphorisms_100_v1';
  const SCHEMA_VERSION = 2;

  const VALID_TABS = new Set(['learn', 'exam', 'practice', 'gaudeamus', 'phonetics']);
  const VALID_SEMESTERS = new Set(['sem1', 'sem2', 'all']);
  const VALID_THEMES = new Set(['light', 'dark']);
  const VALID_VOICE_MODES = new Set(['auto', 'ru-tr', 'de', 'it']);
  const VALID_TTS_RATES = new Set([0.65, 0.9, 1.05]);
  const VALID_PROMPT_MODES = new Set(['both', 'ru', 'analogue']);
  const VALID_TIMERS = new Set([0, 7, 12, 20]);
  const VALID_PRACTICE_MODES = new Set(['cards', 'tiles', 'type']);
  const VALID_CARD_DIRS = new Set(['rula', 'laru']);
  const VALID_GAUD_MODES = new Set(['read', 'hide-ru', 'train-la']);
  const SEM1_BLOCKS = new Set(['1-20', '21-40', '41-60', '61-80', '81-100']);
  const SEM2_BLOCKS = new Set(['101-120', '121-140', '141-160', '161-180', '181-200', '201-215']);
  const VALID_RANGES = new Set([
    'all',
    ...SEM1_BLOCKS,
    ...SEM2_BLOCKS,
    'extra-216', 'unmastered', 'review', 'starred'
  ]);

  function createDefaultState() {
    return {
      version: SCHEMA_VERSION,
      status: {},
      starred: {},
      streak: 0,
      laVoiceMode: 'ru-tr',
      ttsRate: 0.9,
      autoSpeak: false,
      showStress: true,
      theme: 'light',
      tab: 'learn',
      semester: 'all',
      range: 'all',
      includeExtra216: false,
      shuffle: true,
      promptMode: 'both',
      timerSec: 0,
      practiceMode: 'cards',
      cardDir: 'rula',
      learnHideLatin: false,
      learnHideRu: false,
      learnHideDict: false,
      learnSearch: '',
      learnRevealedIds: {},
      scrollY: 0,
      lastLearnId: null,
      examIdx: 0,
      examItemId: null,
      cardIdx: 0,
      cardItemId: null,
      builderIdx: 0,
      builderItemId: null,
      gaudMode: 'read',
      gaudShowStress: true,
      gaudActiveStanza: 0,
      gaudStanzaStatus: {},
      gaudRevealedLines: {},
      updatedAt: null
    };
  }

  function createMemoryStorage() {
    const map = new Map();
    return {
      isMemoryFallback: true,
      getItem(key) {
        return map.has(key) ? map.get(key) : null;
      },
      setItem(key, value) {
        map.set(key, String(value));
      },
      removeItem(key) {
        map.delete(key);
      },
      clear() {
        map.clear();
      }
    };
  }

  // Shared in-memory fallback so saveState() -> loadState() works within a session when localStorage is blocked
  const SHARED_MEMORY_STORAGE = createMemoryStorage();
  let cachedLocalStorageChecked = false;
  let cachedLocalStorageOk = false;

  function resetStorageProbeCache() {
    cachedLocalStorageChecked = false;
    cachedLocalStorageOk = false;
  }

  function resolveStorage(explicitStorage) {
    if (explicitStorage) {
      return { storage: explicitStorage, persistent: !explicitStorage.isMemoryFallback };
    }
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { storage: SHARED_MEMORY_STORAGE, persistent: false };
      }
      if (!cachedLocalStorageChecked) {
        const probe = '__latin_probe__';
        window.localStorage.setItem(probe, '1');
        window.localStorage.removeItem(probe);
        cachedLocalStorageChecked = true;
        cachedLocalStorageOk = true;
      }
      if (cachedLocalStorageOk) {
        return { storage: window.localStorage, persistent: true };
      }
      return { storage: SHARED_MEMORY_STORAGE, persistent: false };
    } catch (e) {
      cachedLocalStorageChecked = true;
      cachedLocalStorageOk = false;
      return { storage: SHARED_MEMORY_STORAGE, persistent: false };
    }
  }

  function sanitizeStatusMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if ((v === 'mastered' || v === 'review') && /^\d+$/.test(String(k))) {
        out[String(k)] = v;
      }
    }
    return out;
  }

  function sanitizeBoolMap(raw, keyPattern = /^\d+$/) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (v === true && keyPattern.test(String(k))) {
        out[String(k)] = true;
      }
    }
    return out;
  }

  function sanitizeNonNegInt(val, fallback) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    const n = Math.floor(val);
    return n >= 0 ? n : fallback;
  }

  function sanitizeOptionalId(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return null;
    const n = Math.floor(val);
    return n > 0 ? n : null;
  }

  function sanitizeState(raw, isV1Migration = false) {
    const def = createDefaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;

    const timerCandidate = Number(raw.timerSec);
    const rateCandidate = Number(raw.ttsRate);
    const stanzaCandidate = Number(raw.gaudActiveStanza);
    const semester = VALID_SEMESTERS.has(raw.semester) ? raw.semester : (isV1Migration ? 'sem1' : def.semester);
    let range = VALID_RANGES.has(raw.range) ? raw.range : def.range;
    // Prevent impossible semester + block combinations (e.g. sem1 + 101-120)
    if (semester === 'sem1' && SEM2_BLOCKS.has(range)) range = 'all';
    if (semester === 'sem2' && SEM1_BLOCKS.has(range)) range = 'all';

    return {
      version: SCHEMA_VERSION,
      status: sanitizeStatusMap(raw.status),
      starred: sanitizeBoolMap(raw.starred),
      streak: sanitizeNonNegInt(raw.streak, def.streak),
      laVoiceMode: VALID_VOICE_MODES.has(raw.laVoiceMode) ? raw.laVoiceMode : def.laVoiceMode,
      ttsRate: VALID_TTS_RATES.has(rateCandidate) ? rateCandidate : def.ttsRate,
      autoSpeak: typeof raw.autoSpeak === 'boolean' ? raw.autoSpeak : def.autoSpeak,
      showStress: typeof raw.showStress === 'boolean' ? raw.showStress : def.showStress,
      theme: VALID_THEMES.has(raw.theme) ? raw.theme : def.theme,
      tab: VALID_TABS.has(raw.tab) ? raw.tab : def.tab,
      semester,
      range,
      includeExtra216: typeof raw.includeExtra216 === 'boolean' ? raw.includeExtra216 : def.includeExtra216,
      shuffle: typeof raw.shuffle === 'boolean' ? raw.shuffle : def.shuffle,
      promptMode: VALID_PROMPT_MODES.has(raw.promptMode) ? raw.promptMode : def.promptMode,
      timerSec: VALID_TIMERS.has(timerCandidate) ? timerCandidate : def.timerSec,
      practiceMode: VALID_PRACTICE_MODES.has(raw.practiceMode) ? raw.practiceMode : def.practiceMode,
      cardDir: VALID_CARD_DIRS.has(raw.cardDir) ? raw.cardDir : def.cardDir,
      learnHideLatin: typeof raw.learnHideLatin === 'boolean' ? raw.learnHideLatin : def.learnHideLatin,
      learnHideRu: typeof raw.learnHideRu === 'boolean' ? raw.learnHideRu : def.learnHideRu,
      learnHideDict: typeof raw.learnHideDict === 'boolean' ? raw.learnHideDict : def.learnHideDict,
      learnSearch: typeof raw.learnSearch === 'string' ? raw.learnSearch.slice(0, 120) : def.learnSearch,
      learnRevealedIds: sanitizeBoolMap(raw.learnRevealedIds),
      scrollY: sanitizeNonNegInt(raw.scrollY, def.scrollY),
      lastLearnId: sanitizeOptionalId(raw.lastLearnId),
      examIdx: sanitizeNonNegInt(raw.examIdx, def.examIdx),
      examItemId: sanitizeOptionalId(raw.examItemId),
      cardIdx: sanitizeNonNegInt(raw.cardIdx, def.cardIdx),
      cardItemId: sanitizeOptionalId(raw.cardItemId),
      builderIdx: sanitizeNonNegInt(raw.builderIdx, def.builderIdx),
      builderItemId: sanitizeOptionalId(raw.builderItemId),
      gaudMode: VALID_GAUD_MODES.has(raw.gaudMode) ? raw.gaudMode : def.gaudMode,
      gaudShowStress: typeof raw.gaudShowStress === 'boolean' ? raw.gaudShowStress : def.gaudShowStress,
      gaudActiveStanza: Number.isInteger(stanzaCandidate) && stanzaCandidate >= 0 && stanzaCandidate <= 7 ? stanzaCandidate : def.gaudActiveStanza,
      gaudStanzaStatus: sanitizeStatusMap(raw.gaudStanzaStatus),
      gaudRevealedLines: sanitizeBoolMap(raw.gaudRevealedLines, /^\d+-\d+$/),
      updatedAt: typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : null
    };
  }

  function tryParseJson(rawStr) {
    if (!rawStr || typeof rawStr !== 'string') return null;
    try {
      const parsed = JSON.parse(rawStr);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  function loadState(explicitStorage) {
    const resolved = resolveStorage(explicitStorage);
    const storage = resolved.storage;
    let persistent = resolved.persistent;
    let migratedFrom = null;
    let recoveredFromCorruption = false;

    try {
      const rawV2 = storage.getItem(STORAGE_KEY);
      if (rawV2 !== null) {
        const parsedV2 = tryParseJson(rawV2);
        if (parsedV2) {
          return {
            state: sanitizeState(parsedV2, false),
            persistent,
            migratedFrom: null,
            recoveredFromCorruption: false
          };
        }
        recoveredFromCorruption = true;
      }

      const rawV1 = storage.getItem(LEGACY_STORAGE_KEY);
      if (rawV1 !== null) {
        const parsedV1 = tryParseJson(rawV1);
        if (parsedV1) {
          const migrated = sanitizeState(parsedV1, true);
          migrated.updatedAt = Date.now();
          migratedFrom = LEGACY_STORAGE_KEY;
          try {
            storage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          } catch (e) {
            persistent = false;
            if (!explicitStorage) {
              cachedLocalStorageChecked = true;
              cachedLocalStorageOk = false;
              SHARED_MEMORY_STORAGE.setItem(STORAGE_KEY, JSON.stringify(migrated));
            }
          }
          return {
            state: migrated,
            persistent,
            migratedFrom,
            recoveredFromCorruption
          };
        }
        recoveredFromCorruption = true;
      }
    } catch (e) {
      return {
        state: createDefaultState(),
        persistent: false,
        migratedFrom: null,
        recoveredFromCorruption: true
      };
    }

    return {
      state: createDefaultState(),
      persistent,
      migratedFrom: null,
      recoveredFromCorruption
    };
  }

  function pickPersistableState(appState) {
    const clean = sanitizeState(appState, false);
    clean.updatedAt = Date.now();
    return clean;
  }

  function saveState(appState, explicitStorage) {
    const { storage, persistent } = resolveStorage(explicitStorage);
    const payload = pickPersistableState(appState);
    const serialized = JSON.stringify(payload);
    try {
      storage.setItem(STORAGE_KEY, serialized);
      return { ok: true, persistent, state: payload };
    } catch (e) {
      if (!explicitStorage) {
        cachedLocalStorageChecked = true;
        cachedLocalStorageOk = false;
        SHARED_MEMORY_STORAGE.setItem(STORAGE_KEY, serialized);
      }
      return { ok: false, persistent: false, error: e && e.name ? e.name : 'StorageError', state: payload };
    }
  }

  function normalizeLatin(str) {
    return String(str || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[.,;:!?–—\-()=«»"']/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function matchesSearch(item, rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return true;
    const qLower = q.toLowerCase();
    const idQuery = qLower.startsWith('#') ? qLower.slice(1).trim() : qLower;
    if (/^\d+$/.test(idQuery) && String(item.id) === idQuery) {
      return true;
    }
    const qNorm = normalizeLatin(q);
    if (qNorm && (normalizeLatin(item.plain).includes(qNorm) || normalizeLatin(item.latin).includes(qNorm))) {
      return true;
    }
    if (item.abbr && item.abbr.toLowerCase().includes(qLower)) return true;
    if (item.ru && item.ru.toLowerCase().includes(qLower)) return true;
    if (item.analogue && item.analogue.toLowerCase().includes(qLower)) return true;
    if (item.tr && item.tr.toLowerCase().includes(qLower)) return true;
    if (Array.isArray(item.dict)) {
      const joined = item.dict.join(' ');
      if (joined.toLowerCase().includes(qLower)) return true;
      if (qNorm && normalizeLatin(joined).includes(qNorm)) return true;
    }
    return false;
  }

  function filterAphorisms(list, opts) {
    const semester = (opts && opts.semester) || 'all';
    const rangeKey = (opts && opts.range) || 'all';
    const statusMap = (opts && opts.status) || {};
    const starredMap = (opts && opts.starred) || {};
    const includeExtra216 = !!(opts && opts.includeExtra216);

    if (rangeKey === 'extra-216') {
      return list.filter(x => x.semester === 'extra' || x.id === 216);
    }

    let base = list.filter(x => {
      if (x.semester === 'extra') return includeExtra216;
      if (semester === 'sem1') return x.semester === 1;
      if (semester === 'sem2') return x.semester === 2;
      return true;
    });

    const blockMatch = /^(\d+)-(\d+)$/.exec(rangeKey);
    if (blockMatch) {
      const a = Number(blockMatch[1]);
      const b = Number(blockMatch[2]);
      return base.filter(x => x.id >= a && x.id <= b);
    }
    if (rangeKey === 'unmastered') return base.filter(x => statusMap[x.id] !== 'mastered');
    if (rangeKey === 'review') return base.filter(x => statusMap[x.id] === 'review');
    if (rangeKey === 'starred') return base.filter(x => !!starredMap[x.id]);
    return base;
  }

  function computeProgressStats(list, statusMap) {
    const s = statusMap || {};
    let sem1Total = 0, sem1Mastered = 0, sem1Review = 0;
    let sem2Total = 0, sem2Mastered = 0, sem2Review = 0;
    let extraMastered = 0;

    for (const it of list) {
      const st = s[it.id];
      if (it.semester === 1) {
        sem1Total++;
        if (st === 'mastered') sem1Mastered++;
        else if (st === 'review') sem1Review++;
      } else if (it.semester === 2) {
        sem2Total++;
        if (st === 'mastered') sem2Mastered++;
        else if (st === 'review') sem2Review++;
      } else if (it.semester === 'extra') {
        if (st === 'mastered') extraMastered++;
      }
    }
    return {
      sem1: { total: sem1Total, mastered: sem1Mastered, review: sem1Review },
      sem2: { total: sem2Total, mastered: sem2Mastered, review: sem2Review },
      requiredTotal: sem1Total + sem2Total,
      requiredMastered: sem1Mastered + sem2Mastered,
      requiredReview: sem1Review + sem2Review,
      extraMastered
    };
  }

  function resolveDeckIndex(deck, savedItemId, savedIdx) {
    if (!Array.isArray(deck) || !deck.length) return 0;
    if (savedItemId !== null && savedItemId !== undefined) {
      const found = deck.findIndex(item => item.id === savedItemId);
      if (found !== -1) return found;
    }
    if (typeof savedIdx === 'number' && savedIdx >= 0 && savedIdx < deck.length) {
      return savedIdx;
    }
    return 0;
  }

  return {
    STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    SCHEMA_VERSION,
    SHARED_MEMORY_STORAGE,
    createDefaultState,
    createMemoryStorage,
    resetStorageProbeCache,
    resolveStorage,
    sanitizeState,
    loadState,
    saveState,
    pickPersistableState,
    normalizeLatin,
    matchesSearch,
    filterAphorisms,
    computeProgressStats,
    resolveDeckIndex
  };
}));
