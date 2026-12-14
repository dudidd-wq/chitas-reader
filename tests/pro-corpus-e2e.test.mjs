// Corpus safety verification (B2/B3/gereshGuard across all lesson types + siddur) and browser E2E checks (Playwright).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { textToIPA } from '../site/js/g2p.js';
import { divineGuard, ipaGuard, gereshGuard } from '../site/js/pro-guard.js';
import { serve, launch, CHROME, pageWith } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DATA_DIR = path.join(ROOT, 'site/data');
const STRESS_PATH = path.join(ROOT, 'site/voice/stress-he.json');
const hasData = fs.existsSync(DATA_DIR) && fs.existsSync(STRESS_PATH);

function walkJson(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkJson(p, out);
    else if (e.name.endsWith('.json') && !/index\.json$|manifest\.json$|sources\.json$|glossary\.json$/.test(e.name)) out.push(p);
  }
  return out;
}

function collectStrings(obj, out = []) {
  if (typeof obj === 'string') out.push(obj);
  else if (Array.isArray(obj)) obj.forEach(x => collectStrings(x, out));
  else if (obj && typeof obj === 'object') Object.values(obj).forEach(x => collectStrings(x, out));
  return out;
}

test('corpus (B2/B3/G1): 0 ipaGuard hits, 0 gereshGuard hits, 0 false-positive divineGuard hits across all lesson types & siddur', { skip: !hasData && 'site/data not present', timeout: 600000 }, t => {
  const stress = JSON.parse(fs.readFileSync(STRESS_PATH, 'utf8'));
  const dirs = ['hayomyom', 'mitzvot', 'mitzvot-voc', 'nach', 'nachv', 'notes', 'onkelos', 'rambam', 'ravyomi', 'sbiur', 'siddur', 'tanya', 'tehillim', 'tolt', 'torah'];
  const gemaraSample = ['gemara/bavli', 'gemara/yer', 'gemara/mishna', 'gemara/bsay']
    .flatMap(sub => {
      const full = path.join(DATA_DIR, sub);
      return fs.existsSync(full) ? walkJson(full).slice(0, 15) : [];
    });

  let checked = 0, ipaHits = [], gereshHits = [], unexpectedDg = [];
  const ZERO_DG_DIRS = new Set(['hayomyom', 'mitzvot', 'mitzvot-voc', 'nach', 'nachv', 'notes', 'onkelos', 'ravyomi', 'tehillim', 'tolt']);
  const seenTokens = new Map();

  const scanFile = (f, unit) => {
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const raw of collectStrings(j)) {
      if (!/[\u05D0-\u05EA]/.test(raw)) continue;
      checked++;
      const prep = prepareSpeechForTTS(raw, { stress: true, divineName: 'hashem', unit });
      const dg = divineGuard(prep);
      if (dg.guarded > 0) {
        if (ZERO_DG_DIRS.has(unit)) unexpectedDg.push({ f: path.relative(DATA_DIR, f), prep: prep.slice(0, 120) });
        // Any remaining hit in torah/tanya/rambam/sbiur/siddur/gemara must be an actual un-substituted Name token
        else for (const match of dg.matches) {
          const body = match.body.replace(/[\u0591-\u05C7]/g, '');
          if (!/^(?:יהוה|ייי?|ה['׳])$/.test(body)) unexpectedDg.push({ f, match });
        }
      }
      // Collect every unique token matching yod+b/h/v or geresh/quote for fast 100%-coverage G2P + guard verification
      const toks = dg.text.match(/[\u05D0-\u05EA\u0591-\u05C7'"|]*['׳][\u05D0-\u05EA\u0591-\u05C7'"|]*|[\u05D0-\u05EA\u0591-\u05C7'"|]*י[\u0591-\u05C7]*[בהו][\u05D0-\u05EA\u0591-\u05C7'"|]*/g);
      if (toks) {
        const rel = path.relative(DATA_DIR, f);
        for (const tok of toks) if (!seenTokens.has(tok)) seenTokens.set(tok, rel);
      }
    }
  };

  for (const d of dirs) {
    const full = path.join(DATA_DIR, d);
    if (!fs.existsSync(full)) continue;
    for (const f of walkJson(full)) scanFile(f, d);
  }
  for (const f of gemaraSample) scanFile(f, 'gemara');

  // Exact residual tts-prep fused-prefix tokens (neither masked by broad patterns nor false positives on closing quotes like בְּלִבִּי'")
  const KNOWN_GERESH_RESIDUAL = new Set(["בֵּיתחי'", "גִּימֶל|בחי'", "הֵאוי'", 'שֶׁ"הוֹי\'', "בְּי'", "שֶׁבְּי'", "אָלֶףוע'"]);
  for (const [tok, rel] of seenTokens) {
    const trace = [];
    const ipa = textToIPA(tok, { data: stress, trace });
    if (ipaGuard(ipa)) ipaHits.push({ f: rel, tok, ipa });
    const ipaChabad = textToIPA(tok, { data: stress, havara: 'chabad' });
    if (ipaGuard(ipaChabad)) ipaHits.push({ f: rel, tok, ipa: ipaChabad, havara: 'chabad' });
    const gg = gereshGuard(trace);
    if (!gg.ok && KNOWN_GERESH_RESIDUAL.has(gg.word)) t.diagnostic('guarded residual: ' + JSON.stringify({ tok, rel }));
    if (!gg.ok && !KNOWN_GERESH_RESIDUAL.has(gg.word.replace(/[\u0591-\u05AF\u05BD|]/g, '')) && !KNOWN_GERESH_RESIDUAL.has(gg.word)) {
      gereshHits.push({ f: rel, tok, gg });
    }
  }

  assert.ok(checked > 100000, 'checked strings: ' + checked);
  assert.deepEqual(ipaHits, [], 'unexpected ipaGuard hits');
  assert.deepEqual(gereshHits, [], 'unexpected gereshGuard hits');
  assert.deepEqual(unexpectedDg, [], 'unexpected divineGuard false positives');
});

const skipBrowser = (!CHROME || !hasData) && 'Chrome or site/data unavailable';

test('browser E2E (m4/B1/B2/B3): real app Chumash flow with blue-worker + pro-guard + g2p, t3/t6 Name guards, and paste-and-read UI', { skip: skipBrowser, timeout: 180000 }, async () => {
  const srv = await serve();
  const browser = await launch();
  try {
    const p = await pageWith(browser, srv.url, {
      prefs: { ttsEngine: 'pro', ttsRate: 1.0 },
      init: () => {
        window.__ttsPauseScale = 0;
        window.__proLog = [];
        localStorage.setItem('pro-unlocked', '1');
        localStorage.setItem('pro-selftest', JSON.stringify({
          ts: Date.now(), coi: false, pack: 'v3.0.1-q1', bitness: 64, threads: 1, rtf: 0.25, secPerPh: 0.07, steps: 4, ok: true,
          tried: [{ threads: 1, coi: false, loadMs: 5, rtfShort: 0.25, rtfLong: 0.25, secPerPh: 0.07 }],
        }));
      },
    });

    // Stub blue-core.js ONLY for ONNX session execution while keeping real encodeIPA, blue-worker.js, pro-guard.js and g2p.js!
    await p.route('**/js/blue-core.js', async route => {
      const orig = fs.readFileSync(path.join(ROOT, 'site/js/blue-core.js'), 'utf8');
      const stubbed = orig.replace(
        /export async function createBlue\([\s\S]*?\n\}/,
        `export async function createBlue(_ort, { vocab }) {
          const c2i = vocab.char_to_id;
          return {
            async synth(ipa, o = {}) {
              const { unknown, dropped, phonemes } = encodeIPA(ipa, c2i, o.lang || 'he', { final: o.final !== false, cont: o.cont || '' });
              const n = Math.max(4410, Math.round((phonemes || 10) * 0.075 * SR));
              const audio = Float32Array.from({ length: n }, (_, i) => Math.sin(i / 8) * 0.2);
              return { audio, sampleRate: SR, duration: n / SR, phonemes, unknown, dropped };
            },
            async release() {},
          };
        }`
      );
      await route.fulfill({ status: 200, contentType: 'text/javascript', body: stubbed });
    });

    // Stub ORT import + voice-pro-v1 JSON fetches so worker init succeeds offline without 90 MB ONNX files
    await p.route('**/voice/ort/ort.wasm.bundle.min.mjs*', route =>
      route.fulfill({ status: 200, contentType: 'text/javascript', body: 'export const env = { wasm: {} }; export default { env };' })
    );

    // Seed Cache Storage ('voice-pro-v1') on origin before app reads it
    await p.goto(srv.url + '#/about');
    await p.evaluate(async () => {
      const { PRO_PACK, VOCLEX, PHONIKUD_VOCAB } = await import('./js/pro-files.js');
      const { VOICE_FILES } = await import('./js/voice-files.js');
      const c = await caches.open('voice-pro-v1');
      const base = document.baseURI;
      const put = async (rel, body, ct = 'application/json') => c.put(new URL(rel, base).href, new Response(body, { headers: { 'Content-Type': ct } }));
      for (const k of ['ort', 'wasm']) await put(VOICE_FILES[k].url, k === 'ort' ? 'export const env={wasm:{}};' : new Uint8Array([0]), k === 'ort' ? 'text/javascript' : 'application/wasm');
      await put(VOICE_FILES.stress.url, '{}');
      const chars = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ .,!?0123456789<>/ˈʔʁʃʒχɡ'];
      const vocab = { char_to_id: Object.fromEntries(chars.map((ch, i) => [ch, i])) };
      for (const [name, f] of Object.entries(PRO_PACK)) {
        if (name === 'vocab.json') await put(f.url, JSON.stringify(vocab));
        else if (name.startsWith('voices/')) await put(f.url, JSON.stringify({ style_dp: { data: [], dims: [1] }, style_ttl: { data: [], dims: [1] } }));
        else await put(f.url, new Uint8Array([1]), 'application/octet-stream');
      }
      await put(VOCLEX.url, JSON.stringify({ version: 1, uni: {}, bi: {}, tri: {} }));
      await put(PHONIKUD_VOCAB.url, JSON.stringify({ vocab: {} }));
    });

    // 1. Real Chumash lesson playback via ProSpeaker + real blue-worker.js + pro-guard.js
    await p.goto(srv.url + '#/r/chumash/2026-11-02');
    await p.waitForSelector('#rc .seg');
    await p.keyboard.press('p');
    await p.waitForFunction(() => (window.__proLog?.length || 0) >= 5, null, { timeout: 20000 });
    await p.evaluate(() => document.querySelector('#t-stop')?.click());

    const log = await p.evaluate(() => window.__proLog);
    assert.ok(log.length >= 5);
    // m4 invariants: unique queue index i, no consecutive identical si+text, guarded===0
    const idxSet = new Set(log.map(x => x.i));
    assert.equal(idxSet.size, log.length, 'duplicate queue index voiced: ' + JSON.stringify(log.map(x => x.i)));
    for (let k = 1; k < log.length; k++) {
      assert.ok(!(log[k].si === log[k - 1].si && log[k].text === log[k - 1].text), 'duplicate consecutive segment text');
    }
    assert.ok(log.every(x => x.guarded === 0), 'unexpected guarded hits on prepared Chumash');

    // 2. Direct real blue-worker check for t3/t6 Divine-Name guards & B2 negative words
    const guardE2E = await p.evaluate(async () => {
      const { ProSpeaker } = await import('./js/pro-voice.js');
      const w = new Worker('./js/blue-worker.js', { type: 'module' });
      const call = msg => new Promise((res, rej) => {
        const id = msg.id || Math.random();
        const h = ({ data }) => {
          if (data.type === 'ready' && msg.type === 'init') { w.removeEventListener('message', h); res(data); }
          else if (data.id === id) { w.removeEventListener('message', h); data.type === 'error' ? rej(data) : res(data); }
        };
        w.addEventListener('message', h);
        w.postMessage({ ...msg, id });
      });
      await call({ type: 'init', threads: 1 });
      const t3 = await call({ type: 'synth', text: 'שְׁמַע:יְהֹוָה, אֶת־יְהֹוָה', voice: 'daniel', steps: 4 });
      const t6 = await call({ type: 'synth', text: "בָּרוּךְ [ה']", voice: 'daniel', steps: 4 });
      const b2 = await call({ type: 'synth', text: 'יְבָרֶכְךָ מַלְכוּת יָוָן', voice: 'daniel', steps: 4 });
      const lesson = await fetch('./data/tanya/IK/29.json').then(r => r.json());
      const say = lesson.say.find(s => s.includes('וְ״ד׳'));
      if (!say) throw new Error('Missing the fused numeral in Tanya IK 29');
      const speaker = new ProSpeaker({});
      speaker.load([{ parts: [say], primaryParts: [true] }], { unit: 'tanya', proVoice: 'daniel', rate: 1 });
      const numeral = speaker.queue.find(q => /וארבע מאות עלמין/.test(q.text.replace(/\p{M}/gu, '')));
      if (!numeral) throw new Error('Tanya IK 29 queued without the expanded numeral');
      const tanya = await call({ type: 'synth', text: numeral.text, accents: numeral.acc, voice: 'daniel', steps: 4 });
      w.terminate();
      return { t3, t6, b2, tanya };
    });
    assert.equal(guardE2E.t3.guarded, 2);
    assert.match(guardE2E.t3.ipa, /haʃˈem/);
    assert.doesNotMatch(guardE2E.t3.ipa, /jehov/);
    assert.equal(guardE2E.t6.guarded, 1);
    assert.match(guardE2E.t6.ipa, /haʃˈem/);
    assert.equal(guardE2E.b2.guarded, 0);
    assert.match(guardE2E.tanya.ipa, /ʔaʁbˈa meʔˈot/);
    assert.equal(guardE2E.tanya.guarded, 0);

    // 3. Paste edits, file replacement and late vocalisation through the real dialog and playback queue.
    const pasteResult = await p.evaluate(async () => {
      const { openAnalyze } = await import('./js/pro-ui.js');
      const { ProSpeaker } = await import('./js/pro-voice.js');
      const origLoad = ProSpeaker.prototype.load, origStart = ProSpeaker.prototype.startAt;
      const origPrompt = window.prompt, NativeWorker = window.Worker;
      const queues = [];
      ProSpeaker.prototype.load = function (segs, opts, meta) {
        origLoad.call(this, segs, opts, meta);
        queues.push(this.queue.map(q => q.text));
      };
      ProSpeaker.prototype.startAt = function () {};
      let finishPhonikud;
      window.Worker = class extends NativeWorker {
        constructor(url, options) {
          if (!String(url).endsWith('/phonikud-worker.js')) { super(url, options); return; }
          return {
            postMessage(m) {
              if (m.type === 'init') queueMicrotask(() => this.onmessage({ data: { type: 'ready', ms: 0 } }));
              else finishPhonikud = (pointed = 'אַל תִּירָא') => this.onmessage({ data: { type: 'result', id: m.id, out: [pointed], ms: 0 } });
            },
            terminate() {},
          };
        }
      };
      try {
        await openAnalyze({ prefs: { ttsRate: 1, ttsHavara: 'israeli', ttsDivineOral: 'hashem' }, toast() {} });
        const $ = s => document.querySelector(s);
        const input = $('#pa-in');
        const replace = text => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
        const replaceAsTyped = text => {
          let trusted = false;
          input.addEventListener('input', e => { trusted = e.isTrusted; }, { once: true });
          input.focus();
          input.select();
          document.execCommand('insertText', false, text);
          return trusted;
        };
        const word = k => $(`#pa-out [data-k="${k}"]`);
        const edit = (k, value) => { window.prompt = () => value; word(k).click(); };
        const waitFor = async fn => {
          for (let t = 0; t < 80; t++) {
            if (fn()) return;
            await new Promise(r => setTimeout(r, 25));
          }
          throw new Error('Paste test timed out');
        };
        const read = async () => {
          const count = queues.length;
          $('#pa-read').click();
          await waitFor(() => queues.length > count);
          return queues.at(-1);
        };

        replace('ברוך השם שעזרני. אמר משה לעם. שמע דוד קול.');
        $('#pa-go').click();
        edit(1, 'הַשָּׁם');
        edit(4, 'מֹשֶׁה');
        edit(7, 'דָּוִד');
        const edited = await read();

        replace('אֶל מֹשֶׁה');
        $('#pa-go').click();
        edit(0, 'אֶל');
        replace('אַל תִּירָא');
        $('#pa-go').click();
        const afterAnalyze = await read();
        edit(0, 'אֶל');
        const beforeIdentical = word(0).textContent;
        const trustedIdenticalInput = replaceAsTyped('אַל תִּירָא');
        $('#pa-go').click();
        const afterIdentical = word(0).textContent;
        const identicalRead = await read();

        replace('משה');
        $('#pa-go').click();
        const beforePhonikud = word(0).textContent;
        finishPhonikud = null;
        $('#pa-ph').click();
        await waitFor(() => finishPhonikud);
        finishPhonikud('מָשָׁה');
        await waitFor(() => $('#pa-st').textContent.includes('Phonikud:'));
        const withPhonikud = word(0).textContent;
        replaceAsTyped('משה');
        $('#pa-go').click();
        const afterResetPhonikud = word(0).textContent;
        // A programmatic replacement may have no input event. Read must still look at the textarea.
        input.value = 'אֵל שַׁדַּי';
        const directRead = await read();

        replace('אֶל מֹשֶׁה');
        $('#pa-go').click();
        edit(0, 'אֶל');
        const transfer = new DataTransfer();
        transfer.items.add(new File(['אַל תִּירָא'], 'replacement.txt', { type: 'text/plain' }));
        $('#pa-file').files = transfer.files;
        $('#pa-file').dispatchEvent(new Event('change', { bubbles: true }));
        await waitFor(() => input.value === 'אַל תִּירָא');
        const fileRead = await read();

        replace('אל תירא');
        finishPhonikud = null;
        $('#pa-ph').click();
        await waitFor(() => finishPhonikud);
        input.value = 'אל משה';
        finishPhonikud();
        // Worker resolution schedules promise reactions before the next task.
        await new Promise(r => setTimeout(r, 0));
        const lateStatus = $('#pa-st').textContent;
        const lateRead = await read();

        replace('שם:[יְהֹוָה]');
        const nameRead = await read();
        replace('היי, מה שלומך?');
        const greetingRead = await read();
        return { edited, afterAnalyze, beforeIdentical, trustedIdenticalInput, afterIdentical, identicalRead,
          beforePhonikud, withPhonikud, afterResetPhonikud, directRead, fileRead, lateStatus, lateRead, nameRead, greetingRead };
      } finally {
        ProSpeaker.prototype.load = origLoad;
        ProSpeaker.prototype.startAt = origStart;
        window.prompt = origPrompt;
        window.Worker = NativeWorker;
        document.querySelector('dialog.pro-analyze')?.close();
      }
    });
    const { edited, afterAnalyze, beforeIdentical, trustedIdenticalInput, afterIdentical, identicalRead,
      beforePhonikud, withPhonikud, afterResetPhonikud, directRead, fileRead, lateRead, lateStatus, nameRead, greetingRead } = pasteResult;
    assert.ok(edited.length >= 3);
    assert.match(edited[0], /הַשֵּׁם/);
    assert.doesNotMatch(edited[0], /הַשָּׁם/);
    assert.doesNotMatch(edited[1], /הַשֵּׁם/);
    assert.match(edited[1], /מֹשֶׁה/);
    assert.match(edited[2], /דָּוִד/);
    assert.doesNotMatch(edited[2], /מֹשֶׁה|הַשֵּׁם/);
    assert.equal(beforeIdentical, 'אֶל');
    assert.equal(trustedIdenticalInput, true);
    assert.equal(afterIdentical, 'אַל');
    for (const queue of [afterAnalyze, identicalRead, fileRead]) assert.match(queue.join(' '), /^אַל תִּירָא/);
    assert.match(withPhonikud, /מָשָׁה/);
    assert.notEqual(withPhonikud, beforePhonikud);
    assert.equal(afterResetPhonikud, beforePhonikud);
    assert.match(directRead.join(' '), /^קֵל שַׁדַּי/);
    assert.match(lateRead.join(' '), /^אֶל /);
    assert.doesNotMatch(lateStatus, /Phonikud/);
    assert.match(nameRead.join(' '), /הַשֵּׁם/);
    assert.doesNotMatch(nameRead.join(' ').replace(/\p{M}/gu, ''), /יהוה/);
    assert.match(greetingRead.join(' '), /^היי,/);
    assert.doesNotMatch(greetingRead.join(' '), /הַשֵּׁם/);

    assert.deepEqual(p.errors, []);
    await p.context().close();
  } finally {
    await browser.close();
    srv.close();
  }
});
