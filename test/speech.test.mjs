import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const appSource = readFileSync(join(root, 'app.js'), 'utf8');
const seed = JSON.parse(readFileSync(join(root, 'data/seed.json'), 'utf8'));

function letters(s) {
  return String(s || '').replace(/[^a-z0-9]+/gi, '').toLowerCase();
}

function markedChunks(text) {
  return [...String(text || '').matchAll(/\[\[([\s\S]+?)\]\]/g)]
    .map((m) => m[1].trim())
    .filter(Boolean);
}

async function loadApp({ voices = [], items, settings = {} } = {}) {
  const html = `<!DOCTYPE html><html><head>
    <meta name="theme-color" content="#143e3e">
  </head><body>
    <span id="due-badge" hidden></span>
    <main id="view"></main>
    <button class="tab" data-tab="review"></button>
    <button class="tab" data-tab="listen"></button>
    <button class="tab" data-tab="cards"></button>
    <button class="tab" data-tab="settings"></button>
    <div id="modal-root"></div>
    <div id="toast" hidden></div>
  </body></html>`;
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only' });
  const { window } = dom;
  const flag = { inClick: false };
  const calls = [];
  class SpeechSynthesisUtterance {
    constructor(text) {
      this.text = text;
      this.lang = '';
      this.rate = 1;
      this.voice = null;
      this.onend = null;
      this.onerror = null;
    }
  }
  const synth = {
    speaking: false,
    paused: false,
    getVoices() { return voices; },
    speak(u) {
      calls.push({
        type: 'speak',
        text: u.text,
        lang: u.lang,
        rate: u.rate,
        voice: u.voice,
        inClick: flag.inClick,
        utterance: u,
      });
      this.speaking = true;
    },
    cancel() {
      calls.push({ type: 'cancel', inClick: flag.inClick });
      this.speaking = false;
    },
    resume() {
      calls.push({ type: 'resume', inClick: flag.inClick });
      this.paused = false;
    },
    addEventListener() {},
  };
  window.speechSynthesis = synth;
  window.SpeechSynthesisUtterance = SpeechSynthesisUtterance;
  if (typeof window.matchMedia !== 'function') {
    window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  }
  const cards = items || [sampleCard()];
  window.localStorage.setItem('srs.v1', JSON.stringify({
    version: 1,
    settings: {
      pauseSeconds: 4,
      speechRate: 0.9,
      enVoiceURI: '',
      zhVoiceURI: '',
      theme: 'system',
      listenSet: 'due',
      listenTopic: '',
      ...settings,
    },
    items: cards,
  }));
  window.eval(appSource);
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (!window.__SRS__.getState().ready) {
    throw new Error('app did not finish init: ' + window.document.getElementById('view').textContent);
  }
  return { window, calls, synth, flag, api: window.__SRS__, voices };
}

function sampleCard(overrides = {}) {
  return {
    id: 1,
    en: "Please find attached this week's report.",
    pos: '句子',
    zh: '附件是本週的報告，請查收。',
    exEn: "[[Please find attached]] this week's report.",
    exZh: '[[附件是]]本週的報告，請查收。',
    topic: 'email',
    stage: 0,
    next_review: '2000-01-01',
    mastered: false,
    ...overrides,
  };
}

function click(window, el, flag) {
  flag.inClick = true;
  el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  flag.inClick = false;
}

function during(calls) {
  return calls.filter((c) => c.inClick);
}

test('chunk button speaks only [[...]] text; sentence button speaks the full example', async () => {
  const { window, calls, flag } = await loadApp();
  const { chunkSpeechText, sentenceSpeechText } = window.__SRS__;
  const card = sampleCard();
  assert.equal(chunkSpeechText(card), 'Please find attached');
  assert.equal(sentenceSpeechText(card), "Please find attached this week's report.");
  assert.notEqual(chunkSpeechText(card), card.en);
  assert.equal(sentenceSpeechText(card), card.en);

  click(window, window.document.querySelector('[data-action="reveal"]'), flag);
  calls.length = 0;
  click(window, window.document.querySelector('[data-action="speak-en"]'), flag);
  const chunkCalls = during(calls);
  assert.equal(chunkCalls.filter((c) => c.type === 'cancel').length, 0);
  const chunkSpeaks = chunkCalls.filter((c) => c.type === 'speak');
  assert.equal(chunkSpeaks.length, 1);
  assert.equal(chunkSpeaks[0].inClick, true);
  assert.equal(chunkSpeaks[0].text, 'Please find attached');
  assert.equal(chunkSpeaks[0].lang, 'en-US');

  calls.length = 0;
  click(window, window.document.querySelector('[data-action="speak-ex"]'), flag);
  const sentenceCalls = during(calls);
  assert.equal(sentenceCalls.filter((c) => c.type === 'cancel').length, 0);
  const sentenceSpeaks = sentenceCalls.filter((c) => c.type === 'speak');
  assert.equal(sentenceSpeaks.length, 1);
  assert.equal(sentenceSpeaks[0].inClick, true);
  assert.equal(sentenceSpeaks[0].text, "Please find attached this week's report.");
  assert.match(sentenceSpeaks[0].text, /this week's report\./);
});

test('several chunks are one utterance joined with a short pause', async () => {
  const card = sampleCard({
    id: 2,
    en: 'Thank you for your help. / I really appreciate your help.',
    exEn: '[[Thank you for your help]]. / [[I really appreciate your help]].',
  });
  const { window, calls, flag } = await loadApp({ items: [card] });
  assert.equal(
    window.__SRS__.chunkSpeechText(card),
    'Thank you for your help. I really appreciate your help',
  );
  assert.equal(
    window.__SRS__.sentenceSpeechText(card),
    'Thank you for your help. / I really appreciate your help.',
  );
  click(window, window.document.querySelector('[data-action="reveal"]'), flag);
  calls.length = 0;
  click(window, window.document.querySelector('[data-action="speak-en"]'), flag);
  const speaks = during(calls).filter((c) => c.type === 'speak');
  assert.equal(speaks.length, 1);
  assert.equal(speaks[0].text, 'Thank you for your help. I really appreciate your help');
  assert.equal(speaks[0].inClick, true);
});

test('a card with no [[...]] markup falls back to the en field', async () => {
  const card = sampleCard({
    en: 'Hello there.',
    exEn: 'See you tomorrow.',
  });
  const { window } = await loadApp({ items: [card] });
  assert.equal(window.__SRS__.chunkSpeechText(card), 'Hello there.');
  assert.equal(window.__SRS__.sentenceSpeechText(card), 'See you tomorrow.');
});

test('every seed card speaks the marked chunk, not the full sentence stored in en', async () => {
  const { window } = await loadApp();
  const { chunkSpeechText, sentenceSpeechText } = window.__SRS__;
  assert.equal(seed.items.length, 37);
  let properSubset = 0;
  for (const card of seed.items) {
    const chunks = markedChunks(card.exEn);
    assert.ok(chunks.length, `card ${card.id} has a chunk`);
    const chunk = chunkSpeechText(card);
    const sentence = sentenceSpeechText(card);
    assert.equal(sentence, String(card.exEn).replace(/\[\[|\]\]/g, '').trim());
    let rest = chunk;
    for (const piece of chunks) {
      const at = rest.indexOf(piece);
      assert.ok(at >= 0, `card ${card.id} chunk text includes ${piece}`);
      rest = rest.slice(0, at) + rest.slice(at + piece.length);
    }
    assert.equal(rest.replace(/[\s.]+/g, ''), '', `card ${card.id} chunk speech has no extra words`);
    const enPlain = String(card.en).replace(/\[\[|\]\]/g, '').trim();
    if (letters(enPlain) === letters(sentence) && letters(chunks.join(' ')) !== letters(sentence)) {
      properSubset += 1;
      assert.notEqual(letters(chunk), letters(enPlain), `card ${card.id} chunk must not repeat en`);
      assert.notEqual(chunk, sentence, `card ${card.id} chunk and sentence differ`);
    }
  }
  assert.ok(properSubset >= 30);
});

test('voice test speaks English and Chinese synchronously and shows diagnostics', async () => {
  const voices = [
    { name: 'Samantha', lang: 'en-US', voiceURI: 'com.apple.voice.compact.en-US.Samantha' },
    { name: 'Ava (Premium)', lang: 'en-US', voiceURI: 'com.apple.voice.premium.en-US.Ava' },
    { name: 'Meijia', lang: 'zh-TW', voiceURI: 'com.apple.voice.compact.zh-TW.Meijia' },
  ];
  const { window, calls, flag } = await loadApp({ voices });
  click(window, window.document.querySelector('.tab[data-tab="settings"]'), flag);
  const view = window.document.getElementById('view');
  assert.match(view.textContent, /輔助使用/);
  assert.match(view.textContent, /靜音開關/);
  calls.length = 0;
  click(window, window.document.querySelector('[data-action="voice-test"]'), flag);
  const speaks = during(calls).filter((c) => c.type === 'speak');
  assert.equal(during(calls).some((c) => c.type === 'cancel'), false);
  assert.equal(speaks.length, 2);
  assert.equal(speaks[0].text, 'Hello. This is a voice test.');
  assert.equal(speaks[0].lang, 'en-US');
  assert.equal(speaks[0].inClick, true);
  assert.equal(speaks[1].text, '你好，這是語音測試。');
  assert.equal(speaks[1].lang, 'zh-TW');
  assert.equal(speaks[1].inClick, true);
  assert.equal(speaks[0].voice && speaks[0].voice.name, 'Ava (Premium)');
  const diag = window.document.getElementById('voice-diag').textContent;
  assert.match(diag, /speechSynthesis: yes/);
  assert.match(diag, /voices: 3/);
  assert.match(diag, /en: Ava \(Premium\)/);
  assert.match(diag, /zh: Meijia/);
  assert.match(diag, /speaking: true/);
  assert.match(diag, /paused: false/);
  assert.match(diag, /onerror: \(none\)/);
  speaks[0].utterance.onerror({ error: 'not-allowed' });
  assert.match(window.document.getElementById('voice-diag').textContent, /onerror: not-allowed/);
});

test('auto voice prefers Premium, Enhanced, Siri, and known natural names; a saved voiceURI wins', async () => {
  const voices = [
    { name: 'Samantha', lang: 'en-US', voiceURI: 'compact-samantha' },
    { name: 'Samantha (Enhanced)', lang: 'en-US', voiceURI: 'enhanced-samantha' },
    { name: 'Ava (Premium)', lang: 'en-US', voiceURI: 'premium-ava' },
    { name: 'Zoe', lang: 'en-GB', voiceURI: 'zoe-gb' },
    { name: 'Ting-Ting', lang: 'zh-CN', voiceURI: 'ting' },
  ];
  const { window } = await loadApp({ voices });
  const api = window.__SRS__;
  assert.equal(api.pickVoice('en-US').voiceURI, 'premium-ava');
  assert.ok(api.voiceRank(voices[2]) > api.voiceRank(voices[1]));
  assert.ok(api.voiceRank(voices[1]) > api.voiceRank(voices[0]));
  api.getState().settings.enVoiceURI = 'enhanced-samantha';
  assert.equal(api.pickVoice('en-US').voiceURI, 'enhanced-samantha');
  api.getState().settings.enVoiceURI = 'missing-voice';
  assert.equal(api.pickVoice('en-US').voiceURI, 'premium-ava');
  voices.length = 0;
  assert.equal(api.pickVoice('en-US'), null);
});

test('default rate is about 0.9 and out-of-range rates are clamped', async () => {
  const { window, calls, flag } = await loadApp();
  click(window, window.document.querySelector('[data-action="reveal"]'), flag);
  calls.length = 0;
  click(window, window.document.querySelector('[data-action="speak-en"]'), flag);
  assert.equal(during(calls).find((c) => c.type === 'speak').rate, 0.9);
  window.__SRS__.getState().settings.speechRate = 4;
  calls.length = 0;
  click(window, window.document.querySelector('[data-action="speak-en"]'), flag);
  assert.equal(during(calls).find((c) => c.type === 'speak').rate, 1.5);
});
