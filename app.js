/* 語塊複習 — static PWA, no build, localStorage, Asia/Taipei dates */
(() => {
  'use strict';

  const STORAGE_KEY = 'srs.v1';
  const SEED_URL = './data/seed.json';
  const INTERVALS = [1, 2, 4, 7, 15, 30];
  const DICT_API = 'https://api.dictionaryapi.dev/api/v2/entries/en/';

  const POS_SPOKEN = {
    noun: '名詞', n: '名詞', 'n.': '名詞', 名詞: '名詞',
    verb: '動詞', v: '動詞', 'v.': '動詞', 動詞: '動詞',
    adjective: '形容詞', adj: '形容詞', 'adj.': '形容詞', 形容詞: '形容詞',
    adverb: '副詞', adv: '副詞', 'adv.': '副詞', 副詞: '副詞',
    phrase: '片語', 片語: '片語',
    sentence: '句子', 句子: '句子',
    grammar: '文法', 文法: '文法',
    conjunction: '連接詞', conj: '連接詞', 'conj.': '連接詞', 連接詞: '連接詞',
    preposition: '介系詞', prep: '介系詞', 'prep.': '介系詞', 介系詞: '介系詞', 介詞: '介詞',
    idiom: '慣用語', 慣用語: '慣用語',
  };

  const ICO_SPEAK =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 10v4h4l5 5V5L8 10H4zm13.5 2a3.5 3.5 0 0 0-2-3.16v6.32A3.5 3.5 0 0 0 17.5 12zM15 5.07v1.54A6.5 6.5 0 0 1 20.5 12 6.5 6.5 0 0 1 15 17.39v1.54A8 8 0 0 0 22 12a8 8 0 0 0-7-6.93z"/></svg>';
  const ICO_PLAY =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
  const ICO_PAUSE =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 5h4v14H6V5zm8 0h4v14h-4V5z"/></svg>';
  const ICO_PREV =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 6h2v12H6V6zm3.5 6 8.5 6V6l-8.5 6z"/></svg>';
  const ICO_NEXT =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16 6h2v12h-2V6zM6 18l8.5-6L6 6v12z"/></svg>';

  function defaultSettings() {
    return {
      pauseSeconds: 4,
      speechRate: 0.9,
      enVoiceURI: '',
      zhVoiceURI: '',
      theme: 'system',
      listenSet: 'due',
      listenTopic: '',
    };
  }

  const state = {
    items: [],
    settings: defaultSettings(),
    ready: false,
    loadError: '',
  };

  const ui = {
    tab: 'review',
    reviewQueue: [],
    reviewIndex: 0,
    revealed: false,
    reviewDone: false,
    sessionCorrect: 0,
    sessionWrong: 0,
    search: '',
    topicFilter: '',
    editingId: null, // null | 'new' | number
    listenSet: 'due',
    listenTopic: '',
    listenIndex: 0,
    listenPlaying: false,
    listenPaused: false,
    listenStep: 0,
    listenTimer: null,
    listenIds: [],
    voiceDiag: '',
  };

  let speakToken = 0;
  let wakeLock = null;
  let lastSpeechError = '';
  const retainedUtterances = [];
  let toastTimer = 0;

  /* ---------- dates (Asia/Taipei calendar) ---------- */
  function todayISO() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  function addDays(iso, n) {
    const [y, m, d] = String(iso).split('-').map(Number);
    const utc = Date.UTC(y, m - 1, d + Number(n));
    const dt = new Date(utc);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  /* ---------- text ---------- */
  function escapeHtml(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function stripMarkup(s) {
    return String(s ?? '').replace(/\[\[|\]\]/g, '');
  }

  function highlightHTML(s) {
    return escapeHtml(s ?? '').replace(/\[\[(.+?)\]\]/g, '<mark class="chunk">$1</mark>');
  }

  function posSpoken(pos) {
    const p = String(pos || '').trim();
    if (!p) return '';
    return POS_SPOKEN[p] || POS_SPOKEN[p.toLowerCase()] || p;
  }

  function sameText(a, b) {
    return stripMarkup(a || '').trim() === stripMarkup(b || '').trim();
  }

  /* If the short field and the example are the same sentence, show only the marked example. */
  function pairFields(shortField, longField) {
    const s = shortField || '';
    const l = longField || '';
    if (!s && !l) return { main: '', extra: '' };
    if (!l || sameText(s, l)) return { main: l || s, extra: '' };
    if (!s) return { main: l, extra: '' };
    return { main: s, extra: l };
  }

  /* ---------- storage ---------- */
  function normalizeItem(raw, fallbackId) {
    const it = raw && typeof raw === 'object' ? raw : {};
    const idNum = Number(it.id);
    return {
      id: Number.isFinite(idNum) && idNum > 0 ? idNum : fallbackId,
      en: String(it.en ?? ''),
      pos: String(it.pos ?? '句子'),
      zh: String(it.zh ?? ''),
      exEn: String(it.exEn ?? it.en ?? ''),
      exZh: String(it.exZh ?? it.zh ?? ''),
      topic: String(it.topic ?? ''),
      stage: Math.max(0, parseInt(it.stage, 10) || 0),
      next_review: it.next_review ? String(it.next_review) : todayISO(),
      mastered: Boolean(it.mastered),
      learned: it.learned ? String(it.learned) : '',
    };
  }

  function nextId(items) {
    const list = items || state.items;
    return list.reduce((m, it) => Math.max(m, Number(it.id) || 0), 0) + 1;
  }

  function save() {
    const payload = {
      version: 1,
      settings: state.settings,
      items: state.items,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  }

  function loadFromStorage() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    try {
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.items) || data.items.length === 0) return false;
      state.settings = { ...defaultSettings(), ...(data.settings || {}) };
      let fid = 1;
      state.items = data.items.map((it) => {
        const n = normalizeItem(it, fid);
        fid = Math.max(fid, n.id) + 1;
        return n;
      });
      ui.listenSet = state.settings.listenSet || 'due';
      ui.listenTopic = state.settings.listenTopic || '';
      return true;
    } catch {
      return false;
    }
  }

  async function loadSeed() {
    const res = await fetch(SEED_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error('無法載入 seed.json（HTTP ' + res.status + '）');
    const data = await res.json();
    const items = Array.isArray(data.items) ? data.items : [];
    if (items.length === 0) throw new Error('seed.json 沒有卡片');
    let fid = 1;
    state.items = items.map((it) => {
      const n = normalizeItem(it, fid);
      fid = Math.max(fid, n.id) + 1;
      return n;
    });
    save();
  }

  /* ---------- SRS ---------- */
  function isDue(item, today) {
    const t = today || todayISO();
    if (item.mastered) return false;
    return !item.next_review || item.next_review <= t;
  }

  function dueItems(today) {
    const t = today || todayISO();
    return state.items
      .filter((it) => isDue(it, t))
      .sort((a, b) => a.stage - b.stage || String(a.next_review).localeCompare(String(b.next_review)) || a.id - b.id);
  }

  function gradeItem(item, correct, today) {
    const t = today || todayISO();
    if (correct) {
      if (item.stage >= INTERVALS.length) {
        item.mastered = true;
      } else {
        item.next_review = addDays(t, INTERVALS[item.stage]);
        item.stage = item.stage + 1;
        if (item.stage >= INTERVALS.length) item.mastered = true;
      }
    } else {
      item.stage = 0;
      item.next_review = addDays(t, 1);
      item.mastered = false;
    }
    return item;
  }

  function findItem(id) {
    return state.items.find((it) => it.id === Number(id));
  }

  /* ---------- speech ---------- */
  function markedChunks(text) {
    const out = [];
    const re = /\[\[([\s\S]+?)\]\]/g;
    let m;
    while ((m = re.exec(String(text || '')))) {
      const piece = m[1].trim();
      if (piece) out.push(piece);
    }
    return out;
  }

  /* Several chunks become one utterance; a period between them is a short pause. */
  function joinWithPause(parts) {
    const clean = parts.map((p) => String(p).trim()).filter(Boolean);
    return clean.map((p, i) => {
      if (i === clean.length - 1) return p;
      return /[.!?…]$/.test(p) ? p : `${p}.`;
    }).join(' ');
  }

  /* Seed cards store the full sentence in en and the chunk only inside [[ ]] in exEn. */
  function chunkSpeechText(card) {
    if (!card) return '';
    const fromExample = markedChunks(card.exEn);
    if (fromExample.length) return joinWithPause(fromExample);
    const fromEn = markedChunks(card.en);
    if (fromEn.length) return joinWithPause(fromEn);
    return stripMarkup(card.en || '').trim();
  }

  function sentenceSpeechText(card) {
    if (!card) return '';
    const src = String(card.exEn || '').trim() ? card.exEn : (card.en || '');
    return stripMarkup(src).trim();
  }

  function getVoicesSafe() {
    try {
      return (window.speechSynthesis && speechSynthesis.getVoices()) || [];
    } catch {
      return [];
    }
  }

  function voiceRank(v) {
    const blob = `${v && v.name ? v.name : ''} ${v && v.voiceURI ? v.voiceURI : ''}`.toLowerCase();
    let score = 0;
    if (blob.includes('premium')) score += 100;
    if (blob.includes('enhanced') || blob.includes('進階')) score += 90;
    if (blob.includes('siri')) score += 80;
    if (/\bava\b/.test(blob)) score += 50;
    if (/\bzoe\b/.test(blob)) score += 45;
    if (/\bevan\b/.test(blob)) score += 40;
    if (blob.includes('samantha')) score += 30;
    return score;
  }

  function sortVoices(list) {
    return list.slice().sort((a, b) => (
      voiceRank(b) - voiceRank(a) || String(a.name || '').localeCompare(String(b.name || ''))
    ));
  }

  function pickVoice(lang) {
    const voices = getVoicesSafe().filter((v) => v && v.voiceURI);
    const zh = String(lang || '').toLowerCase().startsWith('zh');
    const wantURI = zh ? state.settings.zhVoiceURI : state.settings.enVoiceURI;
    if (wantURI) {
      const found = voices.find((v) => v.voiceURI === wantURI);
      if (found) return found;
    }
    const prefs = zh
      ? ['zh-tw', 'zh-hant', 'zh-hk', 'zh']
      : ['en-us', 'en-gb', 'en'];
    const norm = (v) => (v.lang || '').toLowerCase().replace('_', '-');
    let pool = [];
    for (const p of prefs) {
      pool = voices.filter((v) => norm(v).startsWith(p));
      if (pool.length) break;
    }
    if (!pool.length) return null;
    return sortVoices(pool)[0];
  }

  function speechRate() {
    const n = Number(state.settings.speechRate);
    if (!Number.isFinite(n) || n <= 0) return 0.9;
    return Math.min(1.5, Math.max(0.5, n));
  }

  function resumeIfPaused() {
    try {
      if (window.speechSynthesis && speechSynthesis.paused && typeof speechSynthesis.resume === 'function') {
        speechSynthesis.resume();
      }
    } catch { /* ignore */ }
  }

  /* No cancel() here: iOS drops an utterance spoken in the same turn as cancel(). */
  function unlockAudio() {
    resumeIfPaused();
  }

  function retainUtterance(u) {
    retainedUtterances.push(u);
    if (retainedUtterances.length > 30) retainedUtterances.shift();
    const release = () => {
      const i = retainedUtterances.indexOf(u);
      if (i >= 0) retainedUtterances.splice(i, 1);
    };
    return release;
  }

  function speakNow(text, lang) {
    const t = stripMarkup(text || '').trim();
    if (!t || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function') return null;
    resumeIfPaused();
    const u = new SpeechSynthesisUtterance(t);
    u.lang = String(lang || '').toLowerCase().startsWith('zh') ? 'zh-TW' : 'en-US';
    u.rate = speechRate();
    const voice = pickVoice(lang || u.lang);
    if (voice) u.voice = voice;
    const release = retainUtterance(u);
    u.onend = release;
    u.onerror = (ev) => {
      lastSpeechError = (ev && ev.error) ? String(ev.error) : 'error';
      release();
    };
    try {
      speechSynthesis.speak(u);
    } catch (err) {
      lastSpeechError = err && err.message ? err.message : 'speak-threw';
      release();
      return null;
    }
    resumeIfPaused();
    return u;
  }

  function cancelSpeech() {
    speakToken += 1;
    if (ui.listenTimer) {
      clearTimeout(ui.listenTimer);
      ui.listenTimer = null;
    }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch { /* ignore */ }
  }

  function speak(text, lang) {
    const token = speakToken;
    return new Promise((resolve) => {
      const finish = () => resolve(token === speakToken);
      const u = speakNow(text, lang);
      if (!u) {
        finish();
        return;
      }
      const prevEnd = u.onend;
      const prevErr = u.onerror;
      u.onend = (ev) => {
        if (typeof prevEnd === 'function') prevEnd(ev);
        finish();
      };
      u.onerror = (ev) => {
        if (typeof prevErr === 'function') prevErr(ev);
        finish();
      };
    });
  }

  function voiceLabel(v, lang) {
    if (!v) return `（無相符語音，僅 lang=${lang}）`;
    return `${v.name || v.voiceURI || '（未命名）'} / ${v.lang || lang}`;
  }

  function formatVoiceDiag() {
    const synth = window.speechSynthesis;
    const voices = getVoicesSafe();
    const en = pickVoice('en-US');
    const zh = pickVoice('zh-TW');
    return [
      `speechSynthesis: ${synth ? 'yes' : 'no'}`,
      `voices: ${voices.length}`,
      `en: ${voiceLabel(en, 'en-US')}`,
      `zh: ${voiceLabel(zh, 'zh-TW')}`,
      `speaking: ${synth ? String(!!synth.speaking) : 'n/a'}`,
      `paused: ${synth ? String(!!synth.paused) : 'n/a'}`,
      `onerror: ${lastSpeechError || '(none)'}`,
    ].join('\n');
  }

  function refreshVoiceDiag() {
    if (!ui.voiceDiag) return;
    ui.voiceDiag = formatVoiceDiag();
    const el = document.getElementById('voice-diag');
    if (el) el.textContent = ui.voiceDiag;
  }

  /* Both phrases are spoken synchronously inside the tap, before any await. */
  function runVoiceTest() {
    lastSpeechError = '';
    const utterances = [
      speakNow('Hello. This is a voice test.', 'en-US'),
      speakNow('你好，這是語音測試。', 'zh-TW'),
    ];
    for (const u of utterances) {
      if (!u) continue;
      const prev = u.onerror;
      u.onerror = (ev) => {
        if (typeof prev === 'function') prev(ev);
        refreshVoiceDiag();
      };
    }
    ui.voiceDiag = formatVoiceDiag();
    refreshVoiceDiag();
    setTimeout(refreshVoiceDiag, 300);
  }

  function pauseWait(ms) {
    const token = speakToken;
    return new Promise((resolve) => {
      ui.listenTimer = setTimeout(() => {
        ui.listenTimer = null;
        resolve(token === speakToken);
      }, ms);
    });
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch { /* unsupported or denied */ }
  }

  async function releaseWakeLock() {
    try { if (wakeLock) await wakeLock.release(); } catch { /* ignore */ }
    wakeLock = null;
  }

  function listenQueueItems() {
    let items = state.items.slice();
    if (ui.listenSet === 'due') items = dueItems();
    else if (ui.listenSet === 'topic') {
      items = items.filter((it) => it.topic === ui.listenTopic);
    }
    items.sort((a, b) => a.id - b.id);
    return items;
  }

  function currentListenCard() {
    const items = listenQueueItems();
    ui.listenIds = items.map((it) => it.id);
    if (!items.length) return null;
    if (ui.listenIndex >= items.length) ui.listenIndex = items.length - 1;
    if (ui.listenIndex < 0) ui.listenIndex = 0;
    return items[ui.listenIndex];
  }

  function buildListenSteps(card) {
    const pauseSec = Math.min(10, Math.max(3, Number(state.settings.pauseSeconds) || 4));
    const steps = [];
    const chunk = chunkSpeechText(card);
    const sentence = sentenceSpeechText(card);
    if (chunk) steps.push({ key: 'en', label: '英文語塊', lang: 'en-US', text: chunk });
    const pos = posSpoken(card.pos);
    if (pos) steps.push({ key: 'pos', label: '詞性', lang: 'zh-TW', text: pos });
    if (card.zh) steps.push({ key: 'zh', label: '中文意思', lang: 'zh-TW', text: card.zh });
    if (sentence) steps.push({ key: 'exEn', label: '英文例句', lang: 'en-US', text: sentence });
    if (card.exZh) steps.push({ key: 'exZh', label: '中文例句', lang: 'zh-TW', text: card.exZh });
    steps.push({ key: 'pause', label: `暫停 ${pauseSec} 秒`, type: 'pause', ms: pauseSec * 1000 });
    if (sentence) steps.push({ key: 'exEn2', label: '再讀一次英文例句', lang: 'en-US', text: sentence });
    return steps;
  }

  async function runListenLoop() {
    await requestWakeLock();
    while (ui.listenPlaying && !ui.listenPaused) {
      const card = currentListenCard();
      if (!card) {
        stopListen();
        break;
      }
      const steps = buildListenSteps(card);
      if (ui.listenStep >= steps.length) ui.listenStep = 0;
      while (ui.listenStep < steps.length && ui.listenPlaying && !ui.listenPaused) {
        render();
        const step = steps[ui.listenStep];
        let ok = true;
        if (step.type === 'pause') ok = await pauseWait(step.ms);
        else ok = await speak(step.text, step.lang);
        if (!ok || !ui.listenPlaying || ui.listenPaused) {
          await releaseWakeLock();
          return;
        }
        ui.listenStep += 1;
      }
      if (!ui.listenPlaying || ui.listenPaused) {
        await releaseWakeLock();
        return;
      }
      const items = listenQueueItems();
      if (ui.listenIndex >= items.length - 1) {
        ui.listenPlaying = false;
        ui.listenPaused = false;
        ui.listenStep = 0;
        await releaseWakeLock();
        render();
        toast('這一組已經播完了');
        return;
      }
      ui.listenIndex += 1;
      ui.listenStep = 0;
    }
    await releaseWakeLock();
  }

  function startListen() {
    unlockAudio();
    const items = listenQueueItems();
    if (!items.length) {
      toast('這一組沒有卡片');
      return;
    }
    ui.listenPlaying = true;
    ui.listenPaused = false;
    runListenLoop();
    render();
  }

  function pauseListen() {
    ui.listenPaused = true;
    ui.listenPlaying = false;
    cancelSpeech();
    releaseWakeLock();
    render();
  }

  function stopListen() {
    ui.listenPlaying = false;
    ui.listenPaused = false;
    cancelSpeech();
    releaseWakeLock();
  }

  function listenDelta(delta) {
    const playing = ui.listenPlaying;
    cancelSpeech();
    ui.listenPlaying = false;
    const items = listenQueueItems();
    if (!items.length) return;
    ui.listenIndex = Math.min(items.length - 1, Math.max(0, ui.listenIndex + delta));
    ui.listenStep = 0;
    if (playing) {
      ui.listenPlaying = true;
      ui.listenPaused = false;
      runListenLoop();
    }
    render();
  }

  /* ---------- theme / toast / modal ---------- */
  function applyTheme() {
    const t = state.settings.theme || 'system';
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#141210' : '#143e3e');
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  function showModal(html) {
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  }

  function closeModal() {
    document.getElementById('modal-root').innerHTML = '';
  }

  function updateDueBadge() {
    const n = dueItems().length;
    const el = document.getElementById('due-badge');
    if (n > 0) {
      el.hidden = false;
      el.textContent = `今日 ${n} 張到期`;
    } else {
      el.hidden = true;
    }
  }

  /* ---------- render ---------- */
  function render() {
    document.querySelectorAll('.tab').forEach((btn) => {
      const on = btn.getAttribute('data-tab') === ui.tab;
      btn.setAttribute('aria-current', on ? 'page' : 'false');
    });
    updateDueBadge();
    const view = document.getElementById('view');
    if (!state.ready) {
      view.innerHTML = state.loadError
        ? `<div class="empty"><p>載入失敗：${escapeHtml(state.loadError)}</p><p class="muted">請用本機或網站伺服器開啟（不要直接雙擊檔案），並確認 data/seed.json 存在。</p></div>`
        : `<div class="empty">載入中…</div>`;
      return;
    }
    if (ui.tab === 'review') view.innerHTML = renderReview();
    else if (ui.tab === 'listen') view.innerHTML = renderListen();
    else if (ui.tab === 'cards') view.innerHTML = renderCards();
    else view.innerHTML = renderSettings();
  }

  function ensureReviewQueue() {
    if (ui.reviewDone) return;
    if (ui.reviewQueue.length && ui.reviewIndex < ui.reviewQueue.length) {
      // drop ids that vanished
      ui.reviewQueue = ui.reviewQueue.filter((id) => findItem(id));
      if (ui.reviewIndex >= ui.reviewQueue.length) {
        ui.reviewDone = ui.reviewQueue.length > 0 || ui.sessionCorrect + ui.sessionWrong > 0;
        return;
      }
      return;
    }
    const due = dueItems();
    ui.reviewQueue = due.map((it) => it.id);
    ui.reviewIndex = 0;
    ui.revealed = false;
    if (!ui.reviewQueue.length) {
      ui.reviewDone = ui.sessionCorrect + ui.sessionWrong > 0;
    }
  }

  function renderReview() {
    ensureReviewQueue();
    if (ui.reviewDone) {
      const total = ui.sessionCorrect + ui.sessionWrong;
      return `
        <div class="empty">
          <span class="emoji">🎉</span>
          <h2>今天這輪複習完成</h2>
          <p>答對 ${ui.sessionCorrect}　答錯 ${ui.sessionWrong}${total ? '' : ''}</p>
        </div>
        <div class="stats">
          <div class="stat"><b>${ui.sessionCorrect}</b><span>答對</span></div>
          <div class="stat"><b>${ui.sessionWrong}</b><span>答錯</span></div>
          <div class="stat"><b>${dueItems().length}</b><span>仍到期</span></div>
        </div>
        <button type="button" class="btn btn-primary" data-action="review-restart">查看是否還有到期卡片</button>
      `;
    }
    if (!ui.reviewQueue.length) {
      return `
        <div class="empty">
          <span class="emoji">☕</span>
          <h2>今天沒有到期的卡片</h2>
          <p>去「卡片」看看，或用「聆聽」把句子再聽一遍。</p>
        </div>
        <div class="stats">
          <div class="stat"><b>${state.items.length}</b><span>全部卡片</span></div>
          <div class="stat"><b>${state.items.filter((i) => i.mastered).length}</b><span>已精通</span></div>
          <div class="stat"><b>0</b><span>今日到期</span></div>
        </div>
      `;
    }
    const id = ui.reviewQueue[ui.reviewIndex];
    const card = findItem(id);
    if (!card) return `<p>找不到卡片。</p>`;
    const n = ui.reviewQueue.length;
    const i = ui.reviewIndex + 1;
    const pos = escapeHtml(card.pos || '');
    const topic = escapeHtml(card.topic || '');
    let body;
    const zhPair = pairFields(card.zh, card.exZh);
    const enPair = pairFields(card.en, card.exEn);
    if (!ui.revealed) {
      body = `
        <div class="prompt-kicker">請說出對應的英文</div>
        ${zhPair.main ? `<div class="zh-prompt">${highlightHTML(zhPair.main)}</div>` : ''}
        ${zhPair.extra ? `<div class="ex-zh muted">${highlightHTML(zhPair.extra)}</div>` : ''}
        <button type="button" class="btn btn-primary" data-action="reveal" style="margin-top:18px">顯示答案</button>
      `;
    } else {
      body = `
        <div class="spread">
          <div class="prompt-kicker">答案</div>
          <div class="row">
            <button type="button" class="icon-btn speak-lab" data-action="speak-en" data-id="${card.id}" aria-label="朗讀英文語塊" title="朗讀英文語塊">${ICO_SPEAK}<span>語塊</span></button>
            <button type="button" class="icon-btn speak-lab" data-action="speak-ex" data-id="${card.id}" aria-label="朗讀英文例句" title="朗讀英文例句">${ICO_SPEAK}<span>例句</span></button>
          </div>
        </div>
        ${enPair.main ? `<div class="en-main">${highlightHTML(enPair.main)}</div>` : ''}
        ${enPair.extra ? `<div class="ex-en">${highlightHTML(enPair.extra)}</div>` : ''}
        ${zhPair.main ? `<div class="ex-zh muted">${highlightHTML(zhPair.main)}</div>` : ''}
        ${zhPair.extra ? `<div class="ex-zh muted">${highlightHTML(zhPair.extra)}</div>` : ''}
        <div class="btn-row">
          <button type="button" class="btn btn-good" data-action="grade-yes">答對</button>
          <button type="button" class="btn btn-bad" data-action="grade-no">答錯</button>
        </div>
      `;
    }
    return `
      <p class="progress">第 ${i} / ${n} 張　·　今日到期 ${dueItems().length} 張</p>
      <article class="card" data-card-id="${card.id}">
        <div class="meta-line">
          ${pos ? `<span class="chip">${pos}</span>` : ''}
          ${topic ? `<span class="chip">${topic}</span>` : ''}
          <span class="chip">階段 ${card.stage}${card.mastered ? ' · 精通' : ''}</span>
        </div>
        ${body}
      </article>
    `;
  }

  function voiceOptionHTML(kind) {
    const voices = getVoicesSafe();
    const current = kind === 'zh' ? state.settings.zhVoiceURI : state.settings.enVoiceURI;
    const filtered = voices.filter((v) => {
      const l = (v.lang || '').toLowerCase().replace('_', '-');
      return kind === 'zh' ? l.startsWith('zh') : l.startsWith('en');
    });
    const list = sortVoices(filtered.length ? filtered : voices);
    const opts = [`<option value="">自動（建議）</option>`]
      .concat(list.map((v) => {
        const sel = v.voiceURI === current ? ' selected' : '';
        return `<option value="${escapeHtml(v.voiceURI)}"${sel}>${escapeHtml(v.name)}（${escapeHtml(v.lang)}）</option>`;
      }));
    return opts.join('');
  }

  function renderListen() {
    const items = listenQueueItems();
    const card = currentListenCard();
    const topics = uniqueTopics();
    const pause = Number(state.settings.pauseSeconds) || 4;
    const rate = Number(state.settings.speechRate) || 0.9;
    const steps = card ? buildListenSteps(card) : [];
    const stepNow = steps[ui.listenStep];
    const iosNote = `
      <p class="hint-box">
        <strong>iPhone 注意：</strong>側邊的靜音開關會讓網頁語音沒有聲音。若完全沒聲音，請先把靜音開關撥到有聲並調高音量。螢幕鎖定或切換 App 後，系統會停止朗讀。聆聽時請保持螢幕開啟（可把「自動鎖定」調長）。第一次播放請點「播放」按鈕，系統才會允許出聲。
      </p>`;
    const cardHTML = card ? `
      <article class="card ${ui.listenPlaying ? 'speaking-pulse' : ''}">
        <div class="meta-line">
          <span class="chip">${escapeHtml(card.pos || '')}</span>
          ${card.topic ? `<span class="chip">${escapeHtml(card.topic)}</span>` : ''}
          <span class="chip">${ui.listenIndex + 1} / ${items.length}</span>
        </div>
        ${(() => {
          const enPair = pairFields(card.en, card.exEn);
          const zhPair = pairFields(card.zh, card.exZh);
          return `
            ${enPair.main ? `<div class="en-main">${highlightHTML(enPair.main)}</div>` : ''}
            ${enPair.extra ? `<div class="ex-en">${highlightHTML(enPair.extra)}</div>` : ''}
            ${zhPair.main ? `<div class="zh-prompt" style="font-size:1.05rem;margin-top:8px">${highlightHTML(zhPair.main)}</div>` : ''}
            ${zhPair.extra ? `<div class="ex-zh muted">${highlightHTML(zhPair.extra)}</div>` : ''}
          `;
        })()}
        <ol class="step-list">
          ${steps.map((s, i) => `<li class="${i === ui.listenStep ? 'now' : ''}">${i === ui.listenStep && ui.listenPlaying ? '▶ ' : ''}${escapeHtml(s.label)}</li>`).join('')}
        </ol>
      </article>
    ` : `<div class="empty"><span class="emoji">🎧</span><p>這一組沒有卡片。請改選「全部」或另一個主題。</p></div>`;

    return `
      <div class="field">
        <label for="listen-set">播放範圍</label>
        <select id="listen-set" data-field="listenSet">
          <option value="due"${ui.listenSet === 'due' ? ' selected' : ''}>今日到期（${dueItems().length}）</option>
          <option value="all"${ui.listenSet === 'all' ? ' selected' : ''}>全部（${state.items.length}）</option>
          <option value="topic"${ui.listenSet === 'topic' ? ' selected' : ''}>依主題</option>
        </select>
      </div>
      <div class="field" ${ui.listenSet === 'topic' ? '' : 'hidden'}>
        <label for="listen-topic">主題</label>
        <select id="listen-topic" data-field="listenTopic">
          ${topics.map((t) => `<option value="${escapeHtml(t)}"${t === ui.listenTopic ? ' selected' : ''}>${escapeHtml(t)}</option>`).join('') || '<option value="">（沒有主題）</option>'}
        </select>
      </div>
      ${cardHTML}
      <div class="listen-controls">
        <button type="button" class="icon-btn" data-action="listen-prev" aria-label="上一張" ${items.length ? '' : 'disabled'}>${ICO_PREV}</button>
        ${ui.listenPlaying
          ? `<button type="button" class="icon-btn lg playing" data-action="listen-pause" aria-label="暫停">${ICO_PAUSE}</button>`
          : `<button type="button" class="icon-btn lg" data-action="listen-play" aria-label="播放" ${items.length ? '' : 'disabled'}>${ICO_PLAY}</button>`}
        <button type="button" class="icon-btn" data-action="listen-next" aria-label="下一張" ${items.length ? '' : 'disabled'}>${ICO_NEXT}</button>
      </div>
      <div class="field">
        <label>例句後暫停：${pause} 秒</label>
        <input type="range" min="3" max="10" step="1" value="${pause}" data-field="pauseSeconds">
      </div>
      <div class="field">
        <label>語速：${rate.toFixed(2)}×</label>
        <input type="range" min="0.7" max="1.3" step="0.05" value="${rate}" data-field="speechRate">
      </div>
      <div class="field">
        <label for="en-voice">英文語音（en-US）</label>
        <select id="en-voice" data-field="enVoiceURI">${voiceOptionHTML('en')}</select>
      </div>
      <div class="field">
        <label for="zh-voice">中文語音（zh-TW）</label>
        <select id="zh-voice" data-field="zhVoiceURI">${voiceOptionHTML('zh')}</select>
      </div>
      ${iosNote}
    `;
  }

  function uniqueTopics() {
    const set = new Set(state.items.map((it) => it.topic).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }

  function filteredCards() {
    const q = ui.search.trim().toLowerCase();
    const topic = ui.topicFilter;
    return state.items.filter((it) => {
      if (topic && it.topic !== topic) return false;
      if (!q) return true;
      const blob = [it.en, it.zh, it.exEn, it.exZh, it.topic, it.pos].join('\n').toLowerCase();
      return blob.includes(q);
    }).sort((a, b) => a.id - b.id);
  }

  function renderCards() {
    if (ui.editingId !== null) return renderEditor();
    const topics = uniqueTopics();
    const list = filteredCards();
    const today = todayISO();
    return `
      <div class="searchbar">
        <input type="search" placeholder="搜尋英文、中文或主題" value="${escapeHtml(ui.search)}" data-field="search" enterkeyhint="search">
      </div>
      <div class="topics">
        <button type="button" class="chip ${ui.topicFilter === '' ? 'active' : ''}" data-action="filter-topic" data-topic="">全部</button>
        ${topics.map((t) => `<button type="button" class="chip ${ui.topicFilter === t ? 'active' : ''}" data-action="filter-topic" data-topic="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}
      </div>
      <p class="muted">${list.length} 張卡片</p>
      ${list.map((it) => `
        <button type="button" class="card-item" data-action="open-card" data-id="${it.id}">
          <div class="en">${escapeHtml(stripMarkup(it.en))}</div>
          <div class="zh">${escapeHtml(stripMarkup(it.zh))}</div>
          <div class="meta-line">
            ${it.topic ? `<span class="chip">${escapeHtml(it.topic)}</span>` : ''}
            ${it.pos ? `<span class="chip">${escapeHtml(it.pos)}</span>` : ''}
            ${isDue(it, today) ? `<span class="chip due">到期</span>` : ''}
            ${it.mastered ? `<span class="chip mastered">精通</span>` : `<span class="chip">階段 ${it.stage}</span>`}
          </div>
        </button>
      `).join('') || `<div class="empty">沒有符合的卡片</div>`}
      <div class="fab-space"></div>
      <button type="button" class="fab" data-action="new-card" aria-label="新增卡片">+</button>
    `;
  }

  function editorValues() {
    if (ui.editingId === 'new') {
      return {
        id: null,
        en: '',
        pos: '句子',
        zh: '',
        exEn: '',
        exZh: '',
        topic: ui.topicFilter || '',
      };
    }
    return findItem(ui.editingId) || {
      id: ui.editingId, en: '', pos: '句子', zh: '', exEn: '', exZh: '', topic: '',
    };
  }

  function renderEditor() {
    const it = editorValues();
    const isNew = ui.editingId === 'new';
    return `
      <p><button type="button" class="btn btn-ghost" data-action="close-editor" style="width:auto;min-height:44px">← 回到列表</button></p>
      <h2>${isNew ? '新增卡片' : '編輯卡片'}</h2>
      <form id="card-form" data-action="save-card">
        <div class="field">
          <label for="f-en">英文語塊 / 句子（en）</label>
          <textarea id="f-en" name="en" required>${escapeHtml(it.en)}</textarea>
        </div>
        <div class="field">
          <label for="f-pos">詞性（pos）</label>
          <input type="text" id="f-pos" name="pos" list="pos-list" value="${escapeHtml(it.pos || '')}" placeholder="句子 / 片語 / 名詞…">
          <datalist id="pos-list">
            <option value="句子"><option value="片語"><option value="名詞"><option value="動詞">
            <option value="形容詞"><option value="副詞"><option value="連接詞"><option value="文法"><option value="介系詞">
          </datalist>
        </div>
        <div class="field">
          <label for="f-zh">中文意思（zh）</label>
          <textarea id="f-zh" name="zh" required>${escapeHtml(it.zh)}</textarea>
        </div>
        <div class="field">
          <label for="f-exEn">英文例句（exEn）— 用 [[語塊]] 標出要反白的部分</label>
          <textarea id="f-exEn" name="exEn">${escapeHtml(it.exEn)}</textarea>
          <div class="help">例如：Please [[find attached]] the report.</div>
        </div>
        <div class="field">
          <label>例句預覽</label>
          <div class="preview-box" id="ex-preview">${highlightHTML(it.exEn || it.en)}</div>
        </div>
        <div class="field">
          <label for="f-exZh">中文例句（exZh），也可使用 [[語塊]]</label>
          <textarea id="f-exZh" name="exZh">${escapeHtml(it.exZh)}</textarea>
        </div>
        <div class="field">
          <label>中文預覽</label>
          <div class="preview-box" id="zh-preview">${highlightHTML(it.exZh || it.zh)}</div>
        </div>
        <div class="field">
          <label for="f-topic">主題（topic）</label>
          <input type="text" id="f-topic" name="topic" list="topic-list" value="${escapeHtml(it.topic || '')}">
          <datalist id="topic-list">${uniqueTopics().map((t) => `<option value="${escapeHtml(t)}">`).join('')}</datalist>
        </div>
        <button type="submit" class="btn btn-primary">儲存</button>
        <div class="btn-row">
          <button type="button" class="btn" data-action="lookup">查字典（線上）</button>
          ${isNew ? '<span></span>' : `<button type="button" class="btn btn-bad" data-action="confirm-delete">刪除</button>`}
        </div>
      </form>
    `;
  }

  function renderSettings() {
    const t = state.settings.theme || 'system';
    const mastered = state.items.filter((i) => i.mastered).length;
    return `
      <h2>設定與備份</h2>
      <div class="stats">
        <div class="stat"><b>${state.items.length}</b><span>卡片</span></div>
        <div class="stat"><b>${dueItems().length}</b><span>今日到期</span></div>
        <div class="stat"><b>${mastered}</b><span>已精通</span></div>
      </div>
      <div class="field">
        <label for="theme">外觀</label>
        <select id="theme" data-field="theme">
          <option value="system"${t === 'system' ? ' selected' : ''}>跟隨系統</option>
          <option value="light"${t === 'light' ? ' selected' : ''}>淺色</option>
          <option value="dark"${t === 'dark' ? ' selected' : ''}>深色</option>
        </select>
      </div>
      <div class="field">
        <label>例句後暫停：${Number(state.settings.pauseSeconds) || 4} 秒</label>
        <input type="range" min="3" max="10" step="1" value="${Number(state.settings.pauseSeconds) || 4}" data-field="pauseSeconds">
      </div>
      <div class="field">
        <label>語速：${Number(state.settings.speechRate || 0.9).toFixed(2)}×</label>
        <input type="range" min="0.7" max="1.3" step="0.05" value="${Number(state.settings.speechRate) || 0.9}" data-field="speechRate">
      </div>
      <div class="field">
        <label for="en-voice-s">英文語音</label>
        <select id="en-voice-s" data-field="enVoiceURI">${voiceOptionHTML('en')}</select>
      </div>
      <div class="field">
        <label for="zh-voice-s">中文語音</label>
        <select id="zh-voice-s" data-field="zhVoiceURI">${voiceOptionHTML('zh')}</select>
      </div>
      <p class="hint-box">
        <strong>更自然的英文語音：</strong>可在 iPhone 免費下載。到「設定」&gt;「輔助使用」&gt;「說出內容」&gt;「聲音」&gt;「英文」，下載例如 Ava 進階版 / Premium，再回到上面的英文語音選單選它。語速預設約 0.9。
      </p>
      <p class="hint-box">
        <strong>靜音開關：</strong>iPhone 側邊的靜音開關會讓網頁語音沒有聲音。如果完全沒聲音，請先把靜音開關撥到有聲，並把音量調高。
      </p>
      <button type="button" class="btn" data-action="voice-test">語音測試</button>
      <pre id="voice-diag" class="voice-diag">${escapeHtml(ui.voiceDiag || '尚未測試')}</pre>
      <hr class="sep">
      <h3>備份（重裝 App 前請先匯出）</h3>
      <p class="muted">資料存在這台手機的瀏覽器裡。從主畫面刪除圖示、或清除網站資料，卡片就會不見。請定期把 JSON 存到檔案或雲端。</p>
      <div class="stack">
        <button type="button" class="btn btn-primary" data-action="export">匯出 JSON</button>
        <button type="button" class="btn" data-action="import-pick">匯入 JSON</button>
        <button type="button" class="btn" data-action="reload-seed">重新載入原始 37 句</button>
      </div>
      <input id="import-file" type="file" accept="application/json,.json" hidden>
      <hr class="sep">
      <h3>加到 iPhone 主畫面</h3>
      <ol class="muted" style="padding-left:1.2em">
        <li>用 <strong>Safari</strong> 打開這個網站（不要用 Chrome）。</li>
        <li>點分享按鈕，再選「加入主畫面」。</li>
        <li>間隔複習規則：答對後，下次間隔依序為 ${INTERVALS.join('、')} 天；答錯回到第 0 階段，明天再複習。最後一階段答對會標成「精通」。</li>
      </ol>
      <p class="muted">今日日期（台北）：${todayISO()}</p>
    `;
  }

  /* ---------- actions ---------- */
  function setTab(tab) {
    if (ui.tab === 'listen' && tab !== 'listen') stopListen();
    ui.tab = tab;
    if (tab !== 'cards') ui.editingId = null;
    render();
  }

  function reveal() {
    ui.revealed = true;
    render();
  }

  function grade(correct) {
    const id = ui.reviewQueue[ui.reviewIndex];
    const item = findItem(id);
    if (!item) return;
    gradeItem(item, correct);
    save();
    if (correct) ui.sessionCorrect += 1;
    else ui.sessionWrong += 1;
    ui.revealed = false;
    ui.reviewIndex += 1;
    if (ui.reviewIndex >= ui.reviewQueue.length) ui.reviewDone = true;
    render();
  }

  function restartReview() {
    ui.reviewQueue = [];
    ui.reviewIndex = 0;
    ui.revealed = false;
    ui.reviewDone = false;
    ui.sessionCorrect = 0;
    ui.sessionWrong = 0;
    render();
  }

  function readFormCard() {
    const form = document.getElementById('card-form');
    if (!form) return null;
    const fd = new FormData(form);
    return {
      en: String(fd.get('en') || '').trim(),
      pos: String(fd.get('pos') || '').trim() || '句子',
      zh: String(fd.get('zh') || '').trim(),
      exEn: String(fd.get('exEn') || '').trim(),
      exZh: String(fd.get('exZh') || '').trim(),
      topic: String(fd.get('topic') || '').trim(),
    };
  }

  function saveCard(ev) {
    if (ev) ev.preventDefault();
    const data = readFormCard();
    if (!data) return;
    if (!data.en || !data.zh) {
      toast('請至少填英文和中文意思');
      return;
    }
    if (!data.exEn) data.exEn = data.en;
    if (!data.exZh) data.exZh = data.zh;
    if (ui.editingId === 'new') {
      const item = normalizeItem({ ...data, stage: 0, next_review: todayISO(), mastered: false, learned: todayISO() }, nextId());
      state.items.push(item);
      toast('已新增卡片');
    } else {
      const item = findItem(ui.editingId);
      if (!item) return;
      Object.assign(item, data);
      toast('已儲存');
    }
    save();
    ui.editingId = null;
    render();
  }

  function deleteCurrentCard() {
    if (ui.editingId === 'new' || ui.editingId == null) return;
    const id = Number(ui.editingId);
    state.items = state.items.filter((it) => it.id !== id);
    ui.reviewQueue = ui.reviewQueue.filter((x) => x !== id);
    save();
    ui.editingId = null;
    closeModal();
    toast('已刪除');
    render();
  }

  function defaultLookupTerm(item) {
    const m = String(item.exEn || item.en || '').match(/\[\[(.+?)\]\]/);
    if (m) {
      const chunk = m[1].trim();
      if (chunk.split(/\s+/).length <= 3 && chunk.length <= 40) {
        return chunk.replace(/^[^\w]+|[^\w]+$/g, '');
      }
    }
    return stripMarkup(item.en || '').split(/\s+/)[0].replace(/^[^\w]+|[^\w]+$/g, '') || '';
  }

  function openLookup() {
    const data = readFormCard() || editorValues();
    const q = defaultLookupTerm(data);
    showModal(`
      <h2>查字典</h2>
      <p class="muted">使用免費的 Dictionary API（需連網）。不會抓取牛津／劍橋內容。</p>
      <div class="field">
        <label for="dict-q">要查的英文單字</label>
        <input type="text" id="dict-q" value="${escapeHtml(q)}">
      </div>
      <button type="button" class="btn btn-primary" data-action="dict-go">查詢</button>
      <div id="dict-result" style="margin-top:12px"></div>
    `);
  }

  async function runLookup() {
    const input = document.getElementById('dict-q');
    const box = document.getElementById('dict-result');
    if (!input || !box) return;
    const q = input.value.trim();
    if (!q) { toast('請輸入單字'); return; }
    if (navigator.onLine === false) {
      box.innerHTML = '<p class="hint-box">目前離線，無法查字典。</p>';
      return;
    }
    box.innerHTML = '<p class="muted">查詢中…</p>';
    try {
      const res = await fetch(DICT_API + encodeURIComponent(q));
      if (res.status === 404) {
        box.innerHTML = `<p>找不到「${escapeHtml(q)}」。試試單詞，不要用整個片語。</p>`;
        return;
      }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const entry = Array.isArray(data) ? data[0] : null;
      if (!entry) {
        box.innerHTML = '<p>沒有結果。</p>';
        return;
      }
      const phonetic = entry.phonetic || (entry.phonetics || []).map((p) => p.text).filter(Boolean)[0] || '';
      const audio = (entry.phonetics || []).map((p) => p.audio).find((a) => a);
      const meanings = (entry.meanings || []).slice(0, 4).map((m) => {
        const defs = (m.definitions || []).slice(0, 2).map((d) =>
          `<dd>${escapeHtml(d.definition)}${d.example ? `<br><em>${escapeHtml(d.example)}</em>` : ''}</dd>`
        ).join('');
        return `<dt>${escapeHtml(m.partOfSpeech || '')}</dt>${defs}`;
      }).join('');
      box.innerHTML = `
        <p><strong>${escapeHtml(entry.word)}</strong> ${phonetic ? `<span class="muted">${escapeHtml(phonetic)}</span>` : ''}</p>
        ${audio ? `<p><button type="button" class="btn" data-action="play-audio" data-src="${escapeHtml(audio)}" style="width:auto">播放音檔</button></p>` : ''}
        <dl class="dict-block">${meanings}</dl>
      `;
    } catch (err) {
      box.innerHTML = `<p class="hint-box">查詢失敗（可能沒有網路）。${escapeHtml(err && err.message ? err.message : '')}</p>`;
    }
  }

  function exportJSON() {
    const payload = {
      exported_at: new Date().toISOString(),
      timezone: 'Asia/Taipei',
      schedule_days: INTERVALS,
      settings: state.settings,
      items: state.items,
    };
    const json = JSON.stringify(payload, null, 2);
    const name = `srs-backup-${todayISO()}.json`;
    const blob = new Blob([json], { type: 'application/json' });
    const file = new File([blob], name, { type: 'application/json' });

    const shareBtn = (navigator.share && navigator.canShare && navigator.canShare({ files: [file] }))
      ? `<button type="button" class="btn btn-primary" data-action="share-file">分享檔案（建議 iPhone 使用）</button>`
      : '';

    showModal(`
      <h2>匯出備份</h2>
      <p class="muted">檔名：${escapeHtml(name)}　共 ${state.items.length} 張卡片。</p>
      <div class="stack">
        ${shareBtn}
        <button type="button" class="btn" data-action="download-file">下載 JSON</button>
        <button type="button" class="btn" data-action="copy-json">複製 JSON 文字</button>
      </div>
    `);
    ui._exportBlob = blob;
    ui._exportFile = file;
    ui._exportName = name;
    ui._exportJSON = json;
  }

  async function shareExport() {
    try {
      await navigator.share({ files: [ui._exportFile], title: '語塊複習備份' });
      closeModal();
      toast('已打開分享選單');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      toast('分享沒有成功，改用下載或複製');
    }
  }

  function downloadExport() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(ui._exportBlob);
    a.download = ui._exportName || 'srs-backup.json';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1000);
    toast('已開始下載');
  }

  async function copyExport() {
    try {
      await navigator.clipboard.writeText(ui._exportJSON || '');
      toast('已複製到剪貼簿');
    } catch {
      toast('無法複製，請改用下載');
    }
  }

  function pickImport() {
    const input = document.getElementById('import-file');
    if (input) {
      input.value = '';
      input.click();
    }
  }

  function onImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        const items = Array.isArray(data) ? data : (data && data.items);
        if (!Array.isArray(items)) throw new Error('檔案裡沒有 items 陣列');
        ui._importData = data;
        ui._importItems = items;
        showModal(`
          <h2>匯入 JSON</h2>
          <p>讀到 ${items.length} 張卡片。請選擇寫入方式：</p>
          <div class="stack">
            <button type="button" class="btn btn-primary" data-action="import-merge">合併（同編號覆蓋，新的加上）</button>
            <button type="button" class="btn btn-bad" data-action="import-replace">全部取代（現有卡片會被換成這份）</button>
          </div>
        `);
      } catch (err) {
        toast('無法讀取這個檔案');
        showModal(`<h2>匯入失敗</h2><p>${escapeHtml(err.message || String(err))}</p><button type="button" class="btn" data-action="close-modal">關閉</button>`);
      }
    };
    reader.readAsText(file, 'utf-8');
  }

  function applyImport(mode) {
    const incoming = ui._importItems || [];
    const data = ui._importData;
    let fid = nextId();
    const normalized = incoming.map((it) => {
      const n = normalizeItem(it, fid);
      if (!it.id) fid = n.id + 1;
      else fid = Math.max(fid, n.id + 1);
      return n;
    });
    if (mode === 'replace') {
      state.items = normalized;
      if (data && data.settings && typeof data.settings === 'object') {
        state.settings = { ...defaultSettings(), ...data.settings };
        ui.listenSet = state.settings.listenSet || ui.listenSet;
        ui.listenTopic = state.settings.listenTopic || ui.listenTopic;
        applyTheme();
      }
      toast(`已取代，現在有 ${state.items.length} 張卡片`);
    } else {
      const map = new Map(state.items.map((it) => [it.id, it]));
      for (const n of normalized) {
        if (map.has(n.id)) {
          const keepSRS = map.get(n.id);
          // merge: overwrite fields from incoming (including SRS, since it's a backup)
          map.set(n.id, n);
          void keepSRS;
        } else {
          map.set(n.id, n);
        }
      }
      state.items = Array.from(map.values()).sort((a, b) => a.id - b.id);
      toast(`已合併，現在有 ${state.items.length} 張卡片`);
    }
    save();
    ui.reviewQueue = [];
    ui.reviewDone = false;
    ui._importItems = null;
    ui._importData = null;
    closeModal();
    render();
  }

  function confirmReloadSeed() {
    showModal(`
      <h2>重新載入原始 37 句</h2>
      <p>這會再次讀取 App 內建的 seed。請選擇：</p>
      <div class="stack">
        <button type="button" class="btn btn-primary" data-action="seed-merge">合併（保留你新增的卡片，內建 37 句覆蓋同編號）</button>
        <button type="button" class="btn btn-bad" data-action="seed-replace">全部取代成原始 37 句</button>
        <button type="button" class="btn" data-action="close-modal">取消</button>
      </div>
    `);
  }

  async function reloadSeed(mode) {
    try {
      const res = await fetch(SEED_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      ui._importData = data;
      ui._importItems = data.items;
      applyImport(mode);
    } catch (err) {
      toast('無法載入內建資料');
      showModal(`<h2>失敗</h2><p>${escapeHtml(err.message || String(err))}</p><button type="button" class="btn" data-action="close-modal">關閉</button>`);
    }
  }

  function onClick(ev) {
    const tabBtn = ev.target.closest('.tab');
    if (tabBtn) {
      setTab(tabBtn.getAttribute('data-tab'));
      return;
    }
    const modalInner = ev.target.closest('.modal');
    const backdrop = ev.target.closest('.modal-backdrop');
    if (backdrop && !modalInner && ev.target === backdrop) {
      closeModal();
      return;
    }
    const el = ev.target.closest('[data-action]');
    if (!el) return;
    const action = el.getAttribute('data-action');
    if (el.tagName === 'BUTTON') ev.preventDefault();
    switch (action) {
      case 'reveal': reveal(); break;
      case 'grade-yes': grade(true); break;
      case 'grade-no': grade(false); break;
      case 'review-restart': restartReview(); break;
      case 'speak-en': {
        const c = findItem(el.getAttribute('data-id'));
        if (c) { unlockAudio(); speak(chunkSpeechText(c), 'en-US'); }
        break;
      }
      case 'speak-ex': {
        const c = findItem(el.getAttribute('data-id'));
        if (c) { unlockAudio(); speak(sentenceSpeechText(c), 'en-US'); }
        break;
      }
      case 'voice-test':
        unlockAudio();
        runVoiceTest();
        break;
      case 'listen-play': startListen(); break;
      case 'listen-pause': pauseListen(); break;
      case 'listen-next': listenDelta(1); break;
      case 'listen-prev': listenDelta(-1); break;
      case 'filter-topic':
        ui.topicFilter = el.getAttribute('data-topic') || '';
        render();
        break;
      case 'open-card':
        ui.editingId = Number(el.getAttribute('data-id'));
        render();
        break;
      case 'new-card':
        ui.editingId = 'new';
        render();
        break;
      case 'close-editor':
        ui.editingId = null;
        render();
        break;
      case 'save-card': saveCard(ev); break;
      case 'lookup': openLookup(); break;
      case 'dict-go': runLookup(); break;
      case 'play-audio': {
        const src = el.getAttribute('data-src');
        if (src) { try { new Audio(src).play(); } catch { /* ignore */ } }
        break;
      }
      case 'confirm-delete':
        showModal(`
          <h2>刪除這張卡片？</h2>
          <p>刪除後無法復原（除非你有備份）。</p>
          <div class="btn-row">
            <button type="button" class="btn" data-action="close-modal">取消</button>
            <button type="button" class="btn btn-bad" data-action="delete-card">刪除</button>
          </div>`);
        break;
      case 'delete-card': deleteCurrentCard(); break;
      case 'close-modal': closeModal(); break;
      case 'export': exportJSON(); break;
      case 'share-file': shareExport(); break;
      case 'download-file': downloadExport(); break;
      case 'copy-json': copyExport(); break;
      case 'import-pick': pickImport(); break;
      case 'import-merge': applyImport('merge'); break;
      case 'import-replace': applyImport('replace'); break;
      case 'reload-seed': confirmReloadSeed(); break;
      case 'seed-merge': reloadSeed('merge'); break;
      case 'seed-replace': reloadSeed('replace'); break;
      default: break;
    }
  }

  function applyField(name, value) {
    if (name === 'search') {
      ui.search = value;
      render();
      const input = document.querySelector('[data-field="search"]');
      if (input) { input.focus(); const len = input.value.length; input.setSelectionRange(len, len); }
      return;
    }
    if (name === 'listenSet') {
      stopListen();
      ui.listenSet = value;
      ui.listenIndex = 0;
      ui.listenStep = 0;
      state.settings.listenSet = value;
      save();
      render();
      return;
    }
    if (name === 'listenTopic') {
      stopListen();
      ui.listenTopic = value;
      ui.listenIndex = 0;
      ui.listenStep = 0;
      state.settings.listenTopic = value;
      save();
      render();
      return;
    }
    if (name === 'pauseSeconds') {
      state.settings.pauseSeconds = Math.min(10, Math.max(3, Number(value) || 4));
      save();
      render();
      return;
    }
    if (name === 'speechRate') {
      state.settings.speechRate = Number(value) || 0.9;
      save();
      render();
      return;
    }
    if (name === 'enVoiceURI') { state.settings.enVoiceURI = value; save(); return; }
    if (name === 'zhVoiceURI') { state.settings.zhVoiceURI = value; save(); return; }
    if (name === 'theme') {
      state.settings.theme = value;
      applyTheme();
      save();
      render();
    }
  }

  function onChange(ev) {
    const el = ev.target.closest('[data-field]');
    if (!el) return;
    if (el.type === 'range') return; // handled on input with debounce? we render on change
    applyField(el.getAttribute('data-field'), el.value);
  }

  function onInput(ev) {
    const el = ev.target;
    if (el.id === 'f-exEn') {
      const box = document.getElementById('ex-preview');
      if (box) box.innerHTML = highlightHTML(el.value);
      return;
    }
    if (el.id === 'f-exZh') {
      const box = document.getElementById('zh-preview');
      if (box) box.innerHTML = highlightHTML(el.value);
      return;
    }
    if (el.matches('[data-field="search"]')) {
      ui.search = el.value;
      // live filter without stealing focus: only re-render list? simplest is render+restore
      applyField('search', el.value);
      return;
    }
    if (el.matches('[data-field="pauseSeconds"], [data-field="speechRate"]')) {
      applyField(el.getAttribute('data-field'), el.value);
    }
  }

  function onSubmit(ev) {
    const form = ev.target.closest('#card-form');
    if (form) {
      ev.preventDefault();
      saveCard(ev);
    }
  }

  /* ---------- init ---------- */
  async function init() {
    applyTheme();
    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && ui.listenPlaying) requestWakeLock();
    });
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

    const importInput = () => document.getElementById('import-file');
    document.addEventListener('change', (ev) => {
      if (ev.target && ev.target.id === 'import-file') onImportFile(ev.target.files && ev.target.files[0]);
    });
    void importInput;

    if ('speechSynthesis' in window) {
      speechSynthesis.addEventListener('voiceschanged', () => {
        if (ui.voiceDiag) ui.voiceDiag = formatVoiceDiag();
        if (ui.tab === 'listen' || ui.tab === 'settings') render();
      });
      getVoicesSafe();
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    try {
      if (!loadFromStorage()) {
        await loadSeed();
      }
      // re-apply theme from loaded settings
      applyTheme();
      state.ready = true;
    } catch (err) {
      state.ready = false;
      state.loadError = err && err.message ? err.message : String(err);
    }
    render();
  }

  window.__SRS__ = {
    STORAGE_KEY,
    INTERVALS,
    todayISO,
    addDays,
    stripMarkup,
    highlightHTML,
    gradeItem,
    isDue,
    dueItems,
    posSpoken,
    chunkSpeechText,
    sentenceSpeechText,
    pickVoice,
    voiceRank,
    getState: () => state,
    getUI: () => ui,
    save,
    loadFromStorage,
    loadSeed,
    render,
    setTab,
    reveal,
    grade,
    restartReview,
    normalizeItem,
    nextId,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
