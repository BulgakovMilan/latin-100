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

  const VALID_TABS = new Set(['learn', 'exam', 'practice', 'phonetics']);
  const VALID_THEMES = new Set(['light', 'dark']);
  const VALID_VOICE_MODES = new Set(['auto', 'ru-tr', 'de', 'it']);
  const VALID_PROMPT_MODES = new Set(['both', 'ru', 'analogue']);
  const VALID_TIMERS = new Set([0, 7, 12, 20]);
  const VALID_PRACTICE_MODES = new Set(['cards', 'tiles', 'type']);
  const VALID_CARD_DIRS = new Set(['rula', 'laru']);
  const VALID_RANGES = new Set([
    'all', '1-20', '21-40', '41-60', '61-80', '81-100',
    'unmastered', 'starred'
  ]);

  function createDefaultState() {
    return {
      version: SCHEMA_VERSION,
      status: {},
      starred: {},
      streak: 0,
      laVoiceMode: 'auto',
      showStress: true,
      theme: 'light',
      tab: 'learn',
      range: 'all',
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
      }
    };
  }

  function resolveStorage(explicitStorage) {
    if (explicitStorage) {
      return { storage: explicitStorage, persistent: !explicitStorage.isMemoryFallback };
    }
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return { storage: createMemoryStorage(), persistent: false };
      }
      const probe = '__latin_probe__';
      window.localStorage.setItem(probe, '1');
      window.localStorage.removeItem(probe);
      return { storage: window.localStorage, persistent: true };
    } catch (e) {
      return { storage: createMemoryStorage(), persistent: false };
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

  function sanitizeBoolMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (v === true && /^\d+$/.test(String(k))) {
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

  function sanitizeState(raw) {
    const def = createDefaultState();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;

    const timerCandidate = Number(raw.timerSec);
    return {
      version: SCHEMA_VERSION,
      status: sanitizeStatusMap(raw.status),
      starred: sanitizeBoolMap(raw.starred),
      streak: sanitizeNonNegInt(raw.streak, def.streak),
      laVoiceMode: VALID_VOICE_MODES.has(raw.laVoiceMode) ? raw.laVoiceMode : def.laVoiceMode,
      showStress: typeof raw.showStress === 'boolean' ? raw.showStress : def.showStress,
      theme: VALID_THEMES.has(raw.theme) ? raw.theme : def.theme,
      tab: VALID_TABS.has(raw.tab) ? raw.tab : def.tab,
      range: VALID_RANGES.has(raw.range) ? raw.range : def.range,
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
    const { storage, persistent } = resolveStorage(explicitStorage);
    let migratedFrom = null;
    let recoveredFromCorruption = false;

    try {
      const rawV2 = storage.getItem(STORAGE_KEY);
      if (rawV2 !== null) {
        const parsedV2 = tryParseJson(rawV2);
        if (parsedV2) {
          return {
            state: sanitizeState(parsedV2),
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
          const migrated = sanitizeState(parsedV1);
          migrated.updatedAt = Date.now();
          migratedFrom = LEGACY_STORAGE_KEY;
          try {
            storage.setItem(STORAGE_KEY, JSON.stringify(migrated));
          } catch (e) {
            // Keep running even if storage write fails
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
    const clean = sanitizeState(appState);
    clean.updatedAt = Date.now();
    return clean;
  }

  function saveState(appState, explicitStorage) {
    const { storage, persistent } = resolveStorage(explicitStorage);
    const payload = pickPersistableState(appState);
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(payload));
      return { ok: true, persistent, state: payload };
    } catch (e) {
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
    createDefaultState,
    createMemoryStorage,
    resolveStorage,
    sanitizeState,
    loadState,
    saveState,
    pickPersistableState,
    normalizeLatin,
    matchesSearch,
    resolveDeckIndex
  };
}));
