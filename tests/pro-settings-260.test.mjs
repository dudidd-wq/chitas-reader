import test from 'node:test';
import assert from 'node:assert/strict';
import { CHROME, launch, pageWith, serve } from './helpers.mjs';

const lesson = '#/r/chumash/2026-11-02';
const browserTest = { skip: !CHROME && 'no Chrome', timeout: 45000 };

function instrument({ mobile = false, selfTestDelay = 0 } = {}) {
  localStorage.setItem('flags-v1', JSON.stringify({ pro: 'beta' }));
  if (mobile) Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) Chrome/140.0 Mobile Safari/537.36' });
  window.requests = [];
  window.outputs = [];
  window.heldReplies = [];
  const active = new Set(), pendingAhead = [];
  const start = (source, path) => {
    // 1.0.261: a chunk scheduled ahead on the audio clock is joined gaplessly to the one before it. It begins when that
    // chunk ends, so it is logged as a start when the previous output ends (as the sequential player did).
    if (source.__ahead && active.size) { pendingAhead.push({ source, path }); return; }
    outputs.push({ event: 'start', path, overlap: active.size, request: window.pcmRequest || source.__request || null, rate: source.playbackRate, detune: source.detune?.value });
    active.add(source);
  };
  const stop = (source, path, event = 'stop') => {
    if (active.delete(source)) outputs.push({ event, path });
    const k = pendingAhead.findIndex(x => x.source === source);
    if (k >= 0) pendingAhead.splice(k, 1);
    if (event === 'end' && !active.size && pendingAhead.length) { const n = pendingAhead.shift(); start(n.source, n.path); }
  };
  window.endOutput = () => {
    const [source] = active;
    const ended = source.onended;
    stop(source, mobile ? 'audio' : 'buffer', 'end');
    ended?.();
    return ended;
  };
  window.Audio = class {
    playbackRate = 1;
    play() { start(this, this.src?.startsWith('blob:') ? 'audio' : 'regular'); return Promise.resolve(); }
    pause() { stop(this, this.src?.startsWith('blob:') ? 'audio' : 'regular'); }
    setAttribute() {}
    removeAttribute() { this.src = ''; }
    load() {}
  };
  window.AudioContext = class {
    state = 'running';
    createBuffer(channels, length) { return { copyToChannel() {}, getChannelData: () => new Float32Array(length) }; }
    createBufferSource() {
      return {
        playbackRate: { value: 1 }, detune: { value: 0 }, connect() {},
        start() { start(this, 'buffer'); }, stop() { stop(this, 'buffer'); },
      };
    }
  };
  window.Worker = class {
    postMessage(m) {
      if (m.type === 'init') {
        requests.push({ init: m.threads });
        setTimeout(() => this.onmessage?.({ data: { type: 'ready', threads: m.threads, coi: crossOriginIsolated, ms: 5 } }), selfTestDelay);
      } else if (m.type === 'synth') {
        requests.push(m);
        const reply = () => {
          const audio = new Float32Array(44100);
          this.onmessage?.({ data: { type: 'audio', id: m.id, audio, sampleRate: 44100, ipa: 'ʃalom', ms: 5, request: m } });
        };
        if (m.speed === 1.5) heldReplies.push(reply);
        else setTimeout(reply, 10);
      }
    }
    terminate() { this.onmessage = null; }
  };
}

async function seedPack(p, passing = true) {
  await p.evaluate(async passing => {
    const { PRO_PACK, VOCLEX, PHONIKUD_VOCAB } = await import('./js/pro-files.js');
    const { VOICE_FILES } = await import('./js/voice-files.js');
    const cache = await caches.open('voice-pro-v1');
    for (const { url } of [...Object.values(PRO_PACK), VOCLEX, PHONIKUD_VOCAB, ...['ort', 'wasm', 'stress'].map(k => VOICE_FILES[k])]) {
      await cache.put(url, new Response('{}'));
    }
    if (passing) localStorage.setItem('pro-selftest', JSON.stringify({ ok: true, coi: crossOriginIsolated, threads: 1, rtf: 0.2 }));
  }, passing);
}

async function installPcmProbe(p) {
  await p.evaluate(async () => {
    const { ProSpeaker } = await import('./js/pro-voice.js');
    const play = ProSpeaker.prototype.playPcm;
    ProSpeaker.prototype.playPcm = function (m, pad, token) {
      window.pcmRequest = m.request;
      try { play.call(this, m, pad, token); }
      finally { window.pcmRequest = null; }
    };
  });
}

const openTts = p => p.locator('#b-tts').dispatchEvent('contextmenu');
const choose = (p, name, value) => p.locator(`label:has(> input[name=${name}][value=${value}])`).click();
const nextStart = (p, n) => p.waitForFunction(n => outputs.filter(e => e.event === 'start').length >= n, n);
const starts = p => p.evaluate(() => outputs.filter(e => e.event === 'start'));

for (const mobile of [true, false]) test(`pro settings restart at the sentence boundary on ${mobile ? 'mobile audio' : 'desktop WebAudio'}`, browserTest, async t => {
  const srv = await serve(), b = await launch();
  try {
    const p = await pageWith(b, srv.url, {
      viewport: mobile ? { width: 450, height: 800 } : { width: 1024, height: 800 },
      prefs: { ttsEngine: 'pro', ttsRate: 1, ttsLockscreen: false },
      init: [instrument, { mobile }],
    });
    p.setDefaultTimeout(7000);
    await p.goto(srv.url + '#/about');
    await seedPack(p);
    await installPcmProbe(p);
    // A fixed lesson fixture makes the current continuation and the next sentence observable.
    await p.evaluate(async () => {
      const { ProSpeaker } = await import('./js/pro-voice.js');
      const load = ProSpeaker.prototype.load;
      ProSpeaker.prototype.load = function (segments, opts, meta) {
        load.call(this, segments, opts, meta);
        this.queue = [
          { si: 0, text: 'בְּרֵאשִׁית', frac: 0, gap: 0, final: false, replanned: true },
          { si: 0, text: 'בָּרָא.', frac: 0.3, gap: 0.38, final: true, replanned: true },
          { si: 0, text: 'הָאָרֶץ.', frac: 0.6, gap: 0.38, final: true, replanned: true },
        ];
      };
    });
    await p.goto(srv.url + lesson);
    await p.waitForSelector('#rc .seg');
    await p.keyboard.press('p');
    await nextStart(p, 1);
    await p.evaluate(() => window.lateEnded = endOutput());
    await nextStart(p, 2);
    await p.locator('#t-set').click();
    await p.click('.tts-adv-details > summary:visible');
    // Test the slider's input sequence followed by releasing it.
    await p.locator('input[name=ttsRate]').evaluate(input => {
      for (const value of ['1.1', '1.2']) {
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await nextStart(p, 3);
    let trace = await starts(p);
    t.diagnostic(JSON.stringify(await p.evaluate(() => outputs.map(({ event, path, request }) => [event, path, request?.text, request?.speed]))));
    assert.equal(trace[2].request.text, trace[0].request.text);
    assert.equal(trace[2].request.speed, 1.2);
    assert.equal(trace.length, 3);

    await p.locator('#qv-pitch-in').fill('2');
    await choose(p, 'ttsGender', 'female');
    await p.evaluate(() => lateEnded());
    assert.equal((await starts(p)).length, 3, 'inactive controls and an old ended callback leave playback alone');
    const oldSpeaker = await p.evaluateHandle(() => R.speaker);
    await choose(p, 'ttsHavara', 'chabad');
    await nextStart(p, 4);
    await choose(p, 'proVoice', 'noa');
    await nextStart(p, 5);
    await p.locator('#sh-x').click();
    await p.locator('#t-rate').selectOption('0.8');
    await nextStart(p, 6);
    assert.equal(await oldSpeaker.evaluate(s => s === R.speaker), true);
    await p.evaluate(() => endOutput());
    await nextStart(p, 7);
    trace = await starts(p);
    assert.equal(trace[3].request.havara, 'chabad');
    assert.equal(trace[4].request.voice, 'noa');
    assert.equal(trace[6].request.text, trace[1].request.text);
    assert.deepEqual([trace[6].request.speed, trace[6].request.voice, trace[6].request.havara], [0.8, 'noa', 'chabad']);
    assert.ok(trace.every(e => e.overlap === 0 && (e.rate.value ?? e.rate) === 1 && !e.detune));
    assert.ok(trace.every(e => e.path === (mobile ? 'audio' : 'buffer')));

    await p.locator('#t-rate').selectOption('1.5');
    await p.waitForFunction(() => requests.some(r => r.speed === 1.5));
    await p.locator('#t-rate').selectOption('0.8');
    await nextStart(p, 8);
    await p.evaluate(async () => {
      for (const reply of heldReplies.splice(0)) reply();
      await new Promise(resolve => requestAnimationFrame(resolve));
    });
    trace = await starts(p);
    assert.equal(trace.length, 8);
    assert.equal(trace[7].request.speed, 0.8);
    assert.equal(trace[7].overlap, 0);

    await p.locator('#t-set').click();
    await p.click('.tts-adv-details > summary:visible');
    // Keep the fallback utterance live until the state is observed. The shared 3 ms mock
    // otherwise trips the silent-output detector before the next animation frame.
    await p.evaluate(() => { speechSynthesis.speak = u => u.onstart?.({}); });
    await choose(p, 'proEngine', 'off');
    await p.waitForFunction(() => R.speaker && !R.speaker.isPro);
    assert.equal(await oldSpeaker.evaluate(s => s.state), 'stopped');
    assert.equal(await p.evaluate(() => outputs.at(-1).event), 'stop');
    assert.deepEqual(p.errors, []);
  } finally { await b.close(); srv.close(); }
});

test('pro samples report readiness, use the selected voice and share the playback slot', browserTest, async () => {
  const srv = await serve(), b = await launch();
  try {
    const p = await pageWith(b, srv.url, { prefs: { ttsEngine: 'pro', ttsLockscreen: false }, init: [instrument, { mobile: true }] });
    p.setDefaultTimeout(8000);
    await p.goto(srv.url + lesson);
    await p.waitForSelector('#rc .seg');
    await installPcmProbe(p);
    await openTts(p);
    await p.click('.tts-adv-details > summary:visible');
    const button = p.locator('#pro-sample');
    await p.waitForFunction(() => document.querySelector('#pro-st')?.textContent.includes('אינו מותקן'));
    const box = await button.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44);
    await button.click();
    await p.waitForFunction(() => document.querySelector('#pro-st').textContent.includes('יש להוריד'));
    await seedPack(p, false);
    await button.click();
    await p.waitForFunction(() => document.querySelector('#pro-st').textContent.includes('יש להריץ'));
    await p.evaluate(() => localStorage.setItem('pro-selftest', JSON.stringify({ ok: false, coi: false, reason: 'slow' })));
    await button.click();
    await p.waitForFunction(() => document.querySelector('#pro-st').textContent.includes('לא עבר'));
    await seedPack(p);
    await p.evaluate(() => localStorage.setItem('pro-crashes', JSON.stringify(Array.from({ length: 2 }, () => ({ ts: Date.now(), comp: 'pro' })))));
    await button.click();
    await p.waitForFunction(() => document.querySelector('#pro-st').textContent.includes('הושבת'));
    assert.equal((await starts(p)).length, 0);
    await p.evaluate(() => localStorage.removeItem('pro-crashes'));

    await choose(p, 'proVoice', 'yael');
    await button.click();
    await nextStart(p, 1);
    await p.locator('.qv-prev[data-v=havara-israeli]').click();
    await nextStart(p, 2);
    await choose(p, 'proVoice', 'jonathan');
    await button.click();
    await nextStart(p, 3);
    await p.locator('#sh-play').click();
    await nextStart(p, 4);
    const trace = await starts(p);
    assert.match(trace[0].request.text, /שָׁלוֹם/);
    assert.equal(trace[0].request.voice, 'yael');
    assert.equal(trace[1].path, 'regular');
    assert.equal(trace[2].request.voice, 'jonathan');
    assert.doesNotMatch(trace[3].request.text, /דֻּגְמָה/);
    assert.ok(trace.every(e => e.overlap === 0));
    assert.deepEqual(p.errors, []);
  } finally { await b.close(); srv.close(); }
});

test('the desktop install reload shows progress until its automatic self-test completes', browserTest, async () => {
  const srv = await serve(), b = await launch();
  try {
    const p = await b.newPage();
    await p.addInitScript(instrument, { selfTestDelay: 1800 });
    await p.addInitScript(() => {
      if (!localStorage.getItem('chitas-reader.v1')) {
        localStorage.setItem('chitas-reader.v1', JSON.stringify({ prefs: { il: true, locationChosen: true } }));
      }
    });
    await p.goto(srv.url + lesson);
    await p.waitForFunction(() => !!navigator.serviceWorker.controller);
    await openTts(p);
    await p.click('.tts-adv-details > summary:visible');
    const download = p.locator('#pro-dl');
    await download.waitFor();
    await seedPack(p, false);
    await Promise.all([p.waitForEvent('framenavigated', frame => frame === p.mainFrame()), download.click()]);
    await p.waitForFunction(() => requests.some(r => r.init));
    const status = p.locator('#pro-st');
    // Let any initial Cache Storage refresh settle before checking the live message.
    await p.waitForTimeout(250);
    assert.match(await status.textContent(), /בודק .*תהליכונים/);
    assert.equal(await p.locator('#pro-test').isDisabled(), true);
    assert.equal(await p.evaluate(() => crossOriginIsolated), true);
    await p.waitForFunction(() => document.querySelector('#pro-st')?.textContent.includes('עבר בדיקה'));
    assert.equal(await p.evaluate(() => localStorage.getItem('pro-selftest-after-reload')), null);
    assert.equal(await p.locator('#pro-test').isDisabled(), false);
  } finally { await b.close(); srv.close(); }
});
