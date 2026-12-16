(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LatinSpeech = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function pickVoice(voices, langPrefix) {
    if (!Array.isArray(voices) || !voices.length) return null;
    const pref = String(langPrefix || '').toLowerCase();
    if (!pref) return null;
    return voices.find(v => v && typeof v.lang === 'string' && v.lang.toLowerCase().startsWith(pref)) || null;
  }

  function prepareRuPhoneticSpeech(trText) {
    return String(trText || '')
      .replace(/\u0301/g, '')
      .replace(/[—–]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function resolveLatinSpeech(plainText, trText, mode, voices) {
    const safeMode = mode || 'ru-tr';
    const ruText = prepareRuPhoneticSpeech(trText);
    const vList = Array.isArray(voices) ? voices : [];

    if (safeMode === 'de') {
      const vDe = pickVoice(vList, 'de');
      if (vList.length > 0 && !vDe) {
        return {
          ok: false,
          reason: 'missing-de-voice',
          message: 'Немецкий голос (DE) не установлен в системе. Переключите на фонетическую медицинскую латынь (RU).'
        };
      }
      return { ok: true, text: String(plainText || ''), lang: 'de-DE', voice: vDe, modeUsed: 'de' };
    }

    if (safeMode === 'it') {
      const vIt = pickVoice(vList, 'it');
      if (vList.length > 0 && !vIt) {
        return {
          ok: false,
          reason: 'missing-it-voice',
          message: 'Итальянский голос (IT) не установлен в системе. Переключите на фонетическую медицинскую латынь (RU).'
        };
      }
      return { ok: true, text: String(plainText || ''), lang: 'it-IT', voice: vIt, modeUsed: 'it' };
    }

    // Default ('ru-tr' or 'auto'): honest medical-Latin Russian phonetic transcription.
    // Never falls back to an English (en-*) voice.
    const vRu = pickVoice(vList, 'ru');
    if (vList.length > 0 && !vRu) {
      return {
        ok: false,
        reason: 'missing-ru-voice',
        message: 'Русский голос (RU) недоступен в браузере — ориентируйтесь на точную транскрипцию [...].'
      };
    }
    return { ok: true, text: ruText, lang: 'ru-RU', voice: vRu, modeUsed: 'ru-tr' };
  }

  function resolveRussianSpeech(ruText, analogueText, voices) {
    const vList = Array.isArray(voices) ? voices : [];
    const vRu = pickVoice(vList, 'ru');
    if (vList.length > 0 && !vRu) {
      return {
        ok: false,
        reason: 'missing-ru-voice',
        message: 'Русский голос (RU) недоступен в браузере.'
      };
    }
    const text = analogueText ? `${ruText}. Аналог: ${analogueText}` : String(ruText || '');
    return { ok: true, text, lang: 'ru-RU', voice: vRu, modeUsed: 'ru' };
  }

  function getVoiceSummary(hasSpeechApi, voices) {
    if (!hasSpeechApi) {
      return 'Браузер не поддерживает Web Speech API — ориентируйтесь на транскрипцию [...].';
    }
    const vList = Array.isArray(voices) ? voices : [];
    const parts = [];
    if (pickVoice(vList, 'ru')) parts.push('RU');
    if (pickVoice(vList, 'de')) parts.push('DE');
    if (pickVoice(vList, 'it')) parts.push('IT');
    if (!parts.length) {
      return 'Системные голоса RU/DE/IT не обнаружены (или подгружаются браузером). Транскрипция [...] доступна всегда.';
    }
    return 'Доступные системные голоса: ' + parts.join(', ') + '. Нативный латинский голос (la) в ОС отсутствует; английские голоса для латыни отключены.';
  }

  function createController(deps) {
    const getApi = deps.getSpeechApi;
    const createUtterance = deps.createUtterance;
    const getVoices = deps.getVoices || function () { return []; };
    const onShowBar = deps.onShowBar || function () {};
    const onHideBar = deps.onHideBar || function () {};
    const onToast = deps.onToast || function () {};

    let sessionToken = 0;
    let lastArgs = null;
    let isPaused = false;

    function stop() {
      sessionToken++;
      isPaused = false;
      const api = getApi();
      if (api) {
        try { api.cancel(); } catch (e) {}
      }
      onHideBar();
    }

    function speakSingle(spec, rate, label) {
      const api = getApi();
      if (!api || typeof createUtterance !== 'function') {
        onToast('Озвучка недоступна — читайте по транскрипции');
        return false;
      }
      if (!spec || !spec.ok) {
        onToast((spec && spec.message) || 'Голос недоступен — используйте транскрипцию');
        onHideBar();
        return false;
      }
      sessionToken++;
      isPaused = false;
      const token = sessionToken;
      lastArgs = { type: 'single', spec, rate, label };
      try {
        api.cancel();
        const u = createUtterance(spec.text);
        u.lang = spec.lang;
        u.rate = rate;
        if (spec.voice) u.voice = spec.voice;
        u.onend = () => { if (sessionToken === token) { isPaused = false; onHideBar(); } };
        u.onerror = () => { if (sessionToken === token) { isPaused = false; onHideBar(); } };
        onShowBar(label || spec.text.slice(0, 42), false);
        api.speak(u);
        return true;
      } catch (e) {
        isPaused = false;
        onHideBar();
        onToast('Не удалось воспроизвести звук');
        return false;
      }
    }

    function speakSequence(specs, rate, titlePrefix) {
      const api = getApi();
      if (!api || typeof createUtterance !== 'function') {
        onToast('Озвучка недоступна в этом браузере');
        return false;
      }
      const valid = Array.isArray(specs) ? specs.filter(Boolean) : [];
      if (!valid.length) return false;
      const firstBad = valid.find(s => !s.ok);
      if (firstBad) {
        onToast(firstBad.message || 'Выбранный голос недоступен');
        onHideBar();
        return false;
      }
      sessionToken++;
      isPaused = false;
      const token = sessionToken;
      lastArgs = { type: 'sequence', specs: valid, rate, titlePrefix };
      try { api.cancel(); } catch (e) {}

      let idx = 0;
      let started = false;
      function next() {
        if (sessionToken !== token || idx >= valid.length) {
          if (sessionToken === token) { isPaused = false; onHideBar(); }
          return true;
        }
        const cur = valid[idx++];
        try {
          const u = createUtterance(cur.text);
          u.lang = cur.lang;
          u.rate = rate;
          if (cur.voice) u.voice = cur.voice;
          u.onend = () => { if (sessionToken === token) next(); };
          u.onerror = () => { if (sessionToken === token) { isPaused = false; onHideBar(); } };
          onShowBar(`${titlePrefix}: строка ${idx}/${valid.length}`, false);
          api.speak(u);
          return true;
        } catch (e) {
          if (sessionToken === token) {
            isPaused = false;
            onHideBar();
            onToast('Не удалось воспроизвести звук');
          }
          return false;
        }
      }
      started = next();
      return started;
    }

    function togglePause() {
      const api = getApi();
      if (!api) return false;
      const currentlyPaused = isPaused || !!api.paused;
      try {
        if (currentlyPaused) {
          api.resume();
          isPaused = false;
          onShowBar(null, false);
          return false;
        }
        api.pause();
        isPaused = true;
        onShowBar(null, true);
        return true;
      } catch (e) {
        onToast('Пауза не поддерживается этим браузером');
        return isPaused;
      }
    }

    function repeatLast() {
      if (!lastArgs) return false;
      if (lastArgs.type === 'sequence') {
        return speakSequence(lastArgs.specs, lastArgs.rate, lastArgs.titlePrefix);
      }
      return speakSingle(lastArgs.spec, lastArgs.rate, lastArgs.label);
    }

    function getSessionToken() {
      return sessionToken;
    }

    function getAvailableVoices() {
      return getVoices();
    }

    return {
      stop,
      speakSingle,
      speakSequence,
      togglePause,
      repeatLast,
      getSessionToken,
      getAvailableVoices
    };
  }

  return {
    pickVoice,
    prepareRuPhoneticSpeech,
    resolveLatinSpeech,
    resolveRussianSpeech,
    getVoiceSummary,
    createController
  };
}));
