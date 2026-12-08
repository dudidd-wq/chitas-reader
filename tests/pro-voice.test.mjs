// Pro voice (plan pro-tts v13): analyzer, checks, governor, sentinel, sha256, phonikud core, cloud core, flags, SW COI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { CUT_KINDS, SRC, niqqudLevel, mergeNiqqud, materVariants, projectMatres, vocLexLookup, isNegation, boundaryOK, approvedPrefix, chooseCut, completePunct, scriptPass, analyze, splitChunk, estSec, stripNiqqud } from '../site/js/analyzer.js';
import { runtimeCheck, isCrash, crashState, sentinelOpen, sentinelWrite, SENTINEL_KEY, CRASH_KEY, Governor, isLowMem, isIOS } from '../site/js/pro-checks.js';
import { Sha256 } from '../site/js/pro-sha256.js';
import { encodePhonikud, decodePhonikud, chunkForPhonikud, NIKUD_CLASSES, CHUNK_TOKENS } from '../site/js/phonikud-core.js';
import { ssml, regionOK, azureHost, allowed, parseWav, azureSynth, AZURE_VOICES } from '../site/js/cloud-core.js';
import { sanitizeFlags, refreshFlags, handleUnlock, proVisible, UNLOCK_HASH, DEFAULT_FLAGS } from '../site/js/flags.js';
import { PRO_PACK, VOCLEX, PHONIKUD_MODEL } from '../site/js/pro-files.js';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { mimeOf } = await import('../site/js/pro-voice.js');

const root = new URL('..', import.meta.url).pathname;
const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };

// ---------------- analyzer ----------------
test('niqqudLevel: none / partial / full; a bare final letter or mater does not need a mark', () => {
  assert.equal(niqqudLevel('בראשית'), 'none');
  assert.equal(niqqudLevel('בְּרֵאשִׁית'), 'full');
  assert.equal(niqqudLevel('שָׁלוֹם'), 'full');
  assert.equal(niqqudLevel('בְּראשית'), 'partial');
});
test('mergeNiqqud keeps every source mark, fills only unmarked letters, logs conflicts, refuses misaligned words', () => {
  const m = mergeNiqqud('בְּראשית', 'בְּרֵאשִׁית'); assert.equal(m.word, 'בְּרֵאשִׁית'); assert.equal(m.conflicts.length, 0);
  const c = mergeNiqqud('דָּבָר', 'דִּבֵּר'); assert.equal(c.word, 'דָּבָר'); assert.ok(c.conflicts.length >= 1);
  assert.equal(mergeNiqqud('דבר', 'דְּבָרִים'), null);
});
test('voc-lex: plene variants and matres projection (holam / shuruk / hiriq-yod only)', () => {
  assert.ok(materVariants('יום').some(v => v.key === 'ים'));
  assert.equal(projectMatres('יום', 'יֹם', [1]), 'יוֹם');
  assert.equal(projectMatres('עיר', 'עֵר', [1]), null);
  assert.equal(projectMatres('איש', 'אִשׁ', [1]), 'אִישׁ');
  const lex = { uni: { אשר: 'אֲשֶׁר' }, bi: { 'אשר צוה': 'צִוָּה' }, tri: {} };
  const r = vocLexLookup(['אשר', 'צוה', 'קקק'], lex);
  assert.deepEqual(r[0], { niq: 'אֲשֶׁר', rung: 'uni' }); assert.equal(r[1].rung, 'bi'); assert.equal(r[2], null);
});
test('negation and the boundary rule: no cut after a negation, inside a Divine Name, after maqaf or a construct', () => {
  for (const w of ['לא', 'ולא', 'שלא', 'אין', 'בל', 'פן', 'אינו', 'וכשלא']) assert.ok(isNegation(w), w);
  assert.ok(!isNegation('לאור'));
  assert.equal(boundaryOK(['לא', 'תעשה'], 0), false);
  assert.equal(boundaryOK(['כל־', 'ישראל'], 0), false);
  assert.equal(boundaryOK(['בית', 'המקדש'], 0), false);
  assert.equal(boundaryOK(['ה׳', 'אלהים'], 0), false);
  assert.equal(boundaryOK(['הלך', 'לביתו'], 0), true);
});
test('approvedPrefix by pointing only', () => {
  assert.ok(approvedPrefix('וְהָאָרֶץ')); assert.ok(approvedPrefix('וּבְכָל')); assert.ok(approvedPrefix('שֶׁבָּא')); assert.ok(approvedPrefix('דְּכָל'));
  assert.ok(!approvedPrefix('והארץ')); assert.ok(!approvedPrefix('ורד'));
});
test('chooseCut tiers: punctuation first, then discourse, prefix, free preposition; never an unknown kind', () => {
  const w = 'הלך האיש אל ביתו, ואכל לחם כי רעב היה מאד'.split(' ');
  assert.deepEqual(chooseCut(w, 0, 8, CUT_KINDS.LONG_CLAUSE), { at: 3, tier: 0, kind: 'LONG_CLAUSE' });
  const d = 'הלך האיש אל ביתו ואכל לחם כי רעב היה'.split(' ');
  assert.equal(chooseCut(d, 0, 7, CUT_KINDS.PHRASE_OPEN).tier, 1);
  const p = 'הָלַךְ הָאִישׁ לַשּׂוּק וְקָנָה לֶחֶם טוֹב'.split(' ');
  assert.equal(chooseCut(p, 0, 4, CUT_KINDS.RAMP).at, 2);
  assert.equal(chooseCut(['לא', 'תעשה', 'כן'], 0, 0, CUT_KINDS.RAMP), null);
  assert.throws(() => chooseCut(w, 0, 5, 'NOPE'));
});
test('K14 completePunct: question mark for a real interrogative, comma before a discourse marker; not for מה שכתוב', () => {
  assert.match(completePunct('מדוע לא נשרף הסנה'), /\?$/);
  assert.equal(completePunct('מדוע לא נשרף הסנה? כי ה׳ בתוכו'), 'מדוע לא נשרף הסנה? כי ה׳ בתוכו');   // never a second '?'
  assert.doesNotMatch(completePunct('מה שכתוב בתורה הוא אמת'), /\?/);
  assert.match(completePunct('הלך האיש לביתו כי רעב היה'), /לביתו, כי/);
});
test('scriptPass: URL, Latin, emoji and unknown characters are spoken or reported, never silent', () => {
  const r = scriptPass('ראו https://x.org ו-Hello 🙂 ∑');
  assert.match(r.text, /קישור/); assert.match(r.text, /טקסט באנגלית/); assert.match(r.text, /תו לא מוכר/);
  assert.deepEqual(r.notes.map(n => n.kind).sort(), ['emoji', 'latin', 'unknown', 'url']);
});
test('analyze: source wins over predictions, edits win over everything, estimated words are flagged', () => {
  const lex = { uni: { אשר: 'אֲשֶׁר' }, bi: {}, tri: {} };
  const a = analyze('אשר שָׁלוֹם קקק', { lex });
  assert.deepEqual(a.words.map(w => w.src), [SRC.VOCLEX, SRC.SOURCE, SRC.RULES]);
  assert.deepEqual(a.words.map(w => w.estimated), [true, false, true]);
  const e = analyze('אשר שָׁלוֹם', { lex, edits: new Map([[1, 'שְׁלוֹם']]), phonikud: new Map([[0, 'אָשַׁר']]) });
  assert.equal(e.words[1].src, SRC.EDIT); assert.equal(e.words[0].src, SRC.PHONIKUD);
  assert.match(e.text, /שְׁלוֹם/);
});
test('splitChunk: the opening is cut into short phrases (non-final), later text into <= 12 s clauses; headings whole', () => {
  const long = 'וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם, וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי אוֹר, וַיַּרְא אֱלֹהִים אֶת הָאוֹר כִּי טוֹב.';
  const op = splitChunk(long, { opening: 0 });
  assert.ok(op.length >= 3); assert.equal(op[0].kind, CUT_KINDS.PHRASE_OPEN); assert.equal(op[0].final, false); assert.equal(op.at(-1).final, true);
  assert.ok(estSec(op[0].text) <= 3.2, 'first phrase <= ~3 s');
  assert.equal(op.map(p => p.text).join(' ').replace(/[,]/g, ''), long.replace(/[,]/g, ''));
  const late = splitChunk(long, { opening: 60 });
  assert.ok(late.every(p => estSec(p.text) <= 12.5 || p.whole));
  assert.deepEqual(splitChunk('פרק א', { heading: true }), [{ text: 'פרק א', final: true, kind: CUT_KINDS.HEADING }]);
});
test('voc-lex shipped: precision on the 3000-passage holdout is high and the hit rate useful (§4.1.3 gate)', () => {
  const lex = JSON.parse(fs.readFileSync(root + 'site/voice/pro/voclex.json', 'utf8'));
  const hold = JSON.parse(fs.readFileSync(root + 'tools/pro-tts/voclex-holdout.json', 'utf8'));
  let hits = 0, ok = 0, n = 0;
  for (const p of (hold.passages || hold).slice(0, 3000)) {
    const words = String(p.text || p).split(/\s+/).filter(w => /[\u05D0-\u05EA]/.test(w)).map(w => w.replace(/[^\u05D0-\u05EA\u0591-\u05C7]/g, ''));
    const r = vocLexLookup(words.map(stripNiqqud), lex);
    r.forEach((h, i) => { n++; if (h) { hits++; if (stripNiqqud(h.niq.replace(/[\u0591-\u05AF\u05BD]/g, '')) && h.niq.replace(/[\u0591-\u05AF\u05BD]/g, '') === words[i].replace(/[\u0591-\u05AF\u05BD]/g, '')) ok++; } });
  }
  assert.ok(n > 10000, 'holdout size ' + n);
  const prec = ok / hits, rate = hits / n;
  fs.writeFileSync('/tmp/pro-voclex-eval.json', JSON.stringify({ n, hits, ok, precision: prec, hitRate: rate }));
  assert.ok(prec >= 0.9, 'precision ' + prec.toFixed(3));
  assert.ok(rate >= 0.3, 'hit rate ' + rate.toFixed(3));
});

// ---------------- checks / governor / sentinel ----------------
test('runtimeCheck: too short, too long, internal silence > 1.2 s; normal audio passes', () => {
  const sr = 1000, ipa = 'ʃalom alejxem'.repeat(2); // ~24 phonemes -> ~1.8 s expected
  const tone = n => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 3) * 0.3);
  assert.equal(runtimeCheck(tone(1800), sr, ipa).ok, true);
  assert.equal(runtimeCheck(tone(300), sr, ipa).reason, 'too-short');
  assert.equal(runtimeCheck(tone(9000), sr, ipa).reason, 'too-long');
  const a = tone(4000); a.fill(0, 1000, 2600); assert.equal(runtimeCheck(a, sr, ipa).reason, 'internal-silence');
});
test('crash sentinel: a stale *-load sentinel counts, two in 24 h disable the component; old crashes expire', () => {
  assert.ok(isCrash({ stage: 'blue-load' })); assert.ok(isCrash({ stage: 'swap-load' })); assert.ok(!isCrash({ stage: 'synth', visible: false, hbAgo: 0 }));
  const s = mem(), t0 = 1e12, page = () => ({ getItem: s.getItem, setItem: s.setItem, removeItem: s.removeItem }); // a new page load each time
  sentinelWrite('blue-load', s, t0, true); assert.equal(sentinelOpen(page(), t0 + 1000).proDisabled, false);
  sentinelWrite('phonikud-load', s, t0 + 2000, true); assert.equal(sentinelOpen(page(), t0 + 3000).phonikudDisabled, false);
  // the same page asking again while its own load is running must not count a crash
  const same = page(); sentinelOpen(same, t0 + 3500); sentinelWrite('blue-load', s, t0 + 3600, true); sentinelOpen(same, t0 + 3700); sentinelOpen(same, t0 + 3800);
  assert.equal(JSON.parse(s.getItem(CRASH_KEY)).length, 2); s.removeItem(SENTINEL_KEY);
  sentinelWrite('swap-load', s, t0 + 4000, true); const st = sentinelOpen(page(), t0 + 5000);
  assert.equal(st.proDisabled, true); assert.equal(st.phonikudDisabled, false); assert.equal(s.getItem(SENTINEL_KEY), null);
  assert.equal(crashState(JSON.parse(s.getItem(CRASH_KEY)), t0 + 25 * 3600e3).proDisabled, false);
});
test('Governor: opens at the minimum, steps down above 0.85, up only after 60 calm s at a paragraph, never in serial mode', () => {
  const g = new Governor([8, 4, 6]); assert.equal(g.steps, 4);
  for (let i = 0; i < 10; i++) g.observe(0.3, 10);
  assert.equal(g.decide({ paragraph: false, buffered: 30 }), 'hold');
  assert.equal(g.decide({ paragraph: true, buffered: 30 }), 'up'); assert.equal(g.steps, 6);
  for (let i = 0; i < 10; i++) g.observe(1.2, 5);
  assert.equal(g.decide({ buffered: 2 }), 'down'); assert.equal(g.steps, 4);
  assert.equal(g.decide({ buffered: 2 }), 'warn'); assert.equal(g.decide({ buffered: 2 }), 'hold');
  const s = new Governor([4, 6], { serial: true }); for (let i = 0; i < 10; i++) s.observe(0.2, 10);
  assert.equal(s.decide({ paragraph: true, buffered: 40 }), 'hold');
});
test('device class: iOS and unknown deviceMemory are low-memory (no Phonikud)', () => {
  assert.ok(isIOS({ userAgent: 'iPhone' })); assert.ok(isLowMem({ userAgent: 'Android', deviceMemory: 4 }));
  assert.ok(isLowMem({ userAgent: 'Firefox' })); assert.ok(!isLowMem({ userAgent: 'Android', deviceMemory: 8 }));
});

// ---------------- sha256 / phonikud ----------------
test('streaming Sha256 equals node:crypto across chunk boundaries', () => {
  const buf = crypto.randomBytes(200003), h = new Sha256();
  for (let i = 0; i < buf.length; i += 4099) h.update(buf.subarray(i, i + 4099));
  assert.equal(h.hex(), crypto.createHash('sha256').update(buf).digest('hex'));
  assert.equal(new Sha256().hex(), crypto.createHash('sha256').digest('hex'));
});
test('Phonikud core: char tokens with CLS/SEP, decode places shin dot, nikud, hatama, vocal shva; chunks <= 82 tokens', () => {
  const vocab = { 'ש': 5, 'ל': 6, ' ': 7 };
  const e = encodePhonikud('של x', vocab); assert.deepEqual(e.ids, [1, 5, 6, 7, 0, 2]);
  const T = (k, rows) => ({ dims: [1, rows.length, k], data: Float32Array.from(rows.flat()) });
  const one = (k, j) => Array.from({ length: k }, (_, i) => i === j ? 5 : 0);
  const N = T(NIKUD_CLASSES.length, [one(NIKUD_CLASSES.length, 0), one(NIKUD_CLASSES.length, NIKUD_CLASSES.indexOf('\u05B8')), one(NIKUD_CLASSES.length, 0), one(NIKUD_CLASSES.length, 0), one(NIKUD_CLASSES.length, 0), one(NIKUD_CLASSES.length, 0)]);
  const S = T(2, [[0, 0], [5, 0], [0, 0], [0, 0], [0, 0], [0, 0]]);
  const A = T(3, [[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  assert.equal(decodePhonikud('של x', e.offsets, N, S, A), 'ש\u05C1\u05B8\u05ABל\u05BD x');
  const parts = chunkForPhonikud('אבג דהו, '.repeat(40)); assert.ok(parts.every(p => p.length <= CHUNK_TOKENS - 2)); assert.equal(parts.join(''), 'אבג דהו, '.repeat(40));
});
test('pack manifest: every file has a versioned url, size and sha256; nocfg / adam / emma are not shipped', () => {
  const files = Object.values(PRO_PACK);
  assert.ok(files.length >= 9);
  for (const f of [...files, VOCLEX]) { assert.match(f.url, /\?v=[0-9a-f]{12}$/); assert.ok(f.size > 0); assert.match(f.sha256, /^[0-9a-f]{64}$/); assert.ok(fs.existsSync(root + 'site/' + f.url.split('?')[0]), f.url); }
  assert.ok(!files.some(f => /nocfg|adam|emma/.test(f.url)));
  assert.match(PHONIKUD_MODEL.url, /^https:\/\/huggingface\.co\/Phonikud\/phonikud-onnx\/resolve\/b806189f/); assert.equal(PHONIKUD_MODEL.size, 307844158);
});

// ---------------- cloud (mocked, no network) ----------------
test('cloud SSML escapes the text, picks Avri / Hila, and sets the rate', () => {
  const x = ssml('<a> & "b"', { gender: 'female', rate: 1.2 });
  assert.match(x, /he-IL-HilaNeural/); assert.match(x, /&lt;a&gt; &amp; &quot;b&quot;/); assert.match(x, /rate="\+20%"/);
  assert.match(ssml('x', { rate: 0.8 }), /AvriNeural.*rate="-20%"/s); assert.equal(AZURE_VOICES.male, 'he-IL-AvriNeural');
});
test('cloud host allowlist: only <region>.tts.speech.microsoft.com', () => {
  assert.ok(regionOK('westeurope')); assert.ok(!regionOK('evil.com/x')); assert.ok(!regionOK(''));
  assert.throws(() => azureHost('a.b')); assert.ok(allowed(azureHost('eastus')));
  assert.ok(!allowed('https://eastus.tts.speech.microsoft.com.evil.com/'));
});
const wav = n => { const b = Buffer.alloc(44 + 2 * n); b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * n, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * n, 40); for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? 16384 : -16384, 44 + 2 * i); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
test('azureSynth (mocked fetch): headers, body, WAV parse; personal text refused before any request; errors mapped', async () => {
  const calls = []; const ok = async (url, init) => { calls.push({ url, init }); return { ok: true, status: 200, arrayBuffer: async () => wav(10) }; };
  const r = await azureSynth({ text: 'שָׁלוֹם', gender: 'male', rate: 1, key: 'K', region: 'westeurope' }, ok);
  assert.equal(r.sampleRate, 24000); assert.equal(r.audio.length, 10);
  assert.equal(calls[0].url, 'https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1');
  assert.equal(calls[0].init.headers['X-Microsoft-OutputFormat'], 'riff-24khz-16bit-mono-pcm'); assert.equal(calls[0].init.headers['Ocp-Apim-Subscription-Key'], 'K');
  await assert.rejects(azureSynth({ text: 'x', personal: true, key: 'K', region: 'eastus' }, ok), e => e.code === 'personal'); assert.equal(calls.length, 1);
  await assert.rejects(azureSynth({ text: 'x', key: '', region: 'eastus' }, ok), e => e.code === 'no-key');
  for (const [st, code] of [[401, 'auth'], [429, 'quota'], [500, 'http']]) await assert.rejects(azureSynth({ text: 'x', key: 'K', region: 'eastus' }, async () => ({ ok: false, status: st })), e => e.code === code);
  assert.throws(() => parseWav(new ArrayBuffer(12)));
});
test('the cloud key is never read by the page: only cloud-worker.js touches IndexedDB pro-cloud / the key', () => {
  const page = fs.readFileSync(root + 'site/js/cloud.js', 'utf8') + fs.readFileSync(root + 'site/js/pro-ui.js', 'utf8');
  assert.doesNotMatch(page, /indexedDB|Ocp-Apim/); assert.match(fs.readFileSync(root + 'site/js/cloud-worker.js', 'utf8'), /indexedDB/);
});

// ---------------- flags / unlock / SW ----------------
test('flags: sanitize unknown values, fetch with no-store and fall back to the saved copy offline', async () => {
  assert.deepEqual(sanitizeFlags({ pro: 'x', coi: 'off', cloud: 1 }), { ...DEFAULT_FLAGS, coi: 'off' });
  const s = mem(); let seen;
  const f = await refreshFlags({ store: s, fetchFn: async (u, o) => { seen = o; return { ok: true, json: async () => ({ pro: 'beta', coi: 'off' }) }; } });
  assert.equal(seen.cache, 'no-store'); assert.equal(f.pro, 'beta');
  const g = await refreshFlags({ store: s, fetchFn: async () => { throw new Error('offline'); } }); assert.equal(g.pro, 'beta');
  const site = JSON.parse(fs.readFileSync(root + 'site/flags.json', 'utf8')); assert.equal(site.pro, 'hidden'); assert.equal(site.prepared, 'off');
});
test('hidden unlock: only a code whose SHA-256 matches opens the section; ?safe=1 and pro:off close it', async () => {
  assert.match(UNLOCK_HASH, /^[0-9a-f]{64}$/);
  const s = mem();
  assert.equal(await handleUnlock('https://x/?pro-unlock=wrong', s), false); assert.equal(proVisible({ pro: 'hidden' }, s, false), false);
  const code = fs.existsSync('/workspace/pro-tts/private/pro-unlock-code.txt') ? fs.readFileSync('/workspace/pro-tts/private/pro-unlock-code.txt', 'utf8').trim() : null;
  if (code) { assert.equal(await handleUnlock('https://x/?pro-unlock=' + encodeURIComponent(code), s), true); assert.equal(proVisible({ pro: 'hidden' }, s, false), true); }
  else s.setItem('pro-unlocked', '1');
  assert.equal(proVisible({ pro: 'hidden' }, s, true), false); assert.equal(proVisible({ pro: 'off' }, s, false), false);
  assert.equal(proVisible({ pro: 'beta' }, mem(), false), true);
  assert.doesNotMatch(fs.readFileSync(root + 'site/js/flags.js', 'utf8'), /pro-unlock=[A-Za-z0-9_-]{6,}/);
});
test('service worker: COI headers only for opted-in devices and only while flags.coi != off; voice served from either cache', async () => {
  const sw = fs.readFileSync(root + 'site/sw.js', 'utf8');
  assert.match(sw, /'js\/pro-voice\.js'/); assert.match(sw, /'js\/flags\.js'/); assert.match(sw, /voice-pro-v1/);
  assert.match(sw, /endsWith\('\/flags\.json'\)\) return;/);
  assert.doesNotMatch(sw.slice(sw.indexOf("addEventListener('fetch'")), /e\.respondWith\(/);
  // run the COI helpers against fakes
  const body = sw.slice(sw.indexOf('const COI_DEST'), sw.indexOf("self.addEventListener('message', e => { if (e.data && e.data.type === 'coi-device')"));
  const store = new Map(); let flag = { coi: 'on' };
  const caches = { open: async () => ({ match: async k => store.has(k) ? new Response(store.get(k)) : undefined, put: async (k, r) => store.set(k, await r.text()), delete: async k => store.delete(k) }) };
  const mk = new Function('caches', 'fetch', 'self', 'Response', 'Headers', body + '\nreturn { respond, addCOI, coiState, reset: () => { coiDevice = null; coiFlagAt = 0; } };');
  const api = mk(caches, async () => new Response(JSON.stringify(flag)), { registration: { scope: 'https://x/' } }, Response, Headers);
  const run = async dest => { let out; api.respond({ request: { destination: dest }, respondWith: p => { out = p; } }, Promise.resolve(new Response('ok', { headers: { 'content-type': 'text/html' } }))); return out; };
  assert.equal((await run('document')).headers.get('Cross-Origin-Embedder-Policy'), null);
  store.set('coi-device', '1'); api.reset();
  const r = await run('document'); assert.equal(r.headers.get('Cross-Origin-Embedder-Policy'), 'credentialless'); assert.equal(r.headers.get('Cross-Origin-Opener-Policy'), 'same-origin');
  assert.equal((await run('worker')).headers.get('Cross-Origin-Embedder-Policy'), 'credentialless');
  assert.equal((await run('image')).headers.get('Cross-Origin-Embedder-Policy'), null);
  flag = { coi: 'off' }; api.reset(); assert.equal((await run('document')).headers.get('Cross-Origin-Embedder-Policy'), null);
  assert.equal(api.addCOI({ type: 'opaque', status: 0 }).type, 'opaque');
});
test('app integration: pro code loads with import() only when visible, falls back on pro-/cloud- errors, personal text stays local', () => {
  const app = fs.readFileSync(root + 'site/js/app.js', 'utf8');
  assert.doesNotMatch(app, /^import .*pro-voice\.js/m); assert.doesNotMatch(app, /^import .*cloud\.js/m);
  assert.match(app, /import\('\.\/pro-ui\.js'\)/); assert.match(app, /proVisible\(\)/);
  assert.match(app, /\^\(pro\|cloud\)-/); assert.match(app, /function personalText\(\)/);
  assert.match(app, /personal: personalText\(\)/);
});
test('ProSpeaker.load: analysis + opening plan; segment indices kept; URL spoken as "קישור"; swap plan T = cost + 3', async () => {
  globalThis.localStorage ??= mem();
  const { ProSpeaker, swapPlan } = await import('../site/js/pro-voice.js');
  const s = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
  s.load([{ parts: ['וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ, וְחֹשֶׁךְ עַל פְּנֵי תְהוֹם, וְרוּחַ אֱלֹהִים מְרַחֶפֶת עַל פְּנֵי הַמָּיִם. וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר וַיְהִי אוֹר.'] }, { parts: ['ראו https://x.org עכשיו'] }], { rate: 1, proVoice: 'yael', phonikud: false }, { title: 't' });
  assert.ok(s.isPro); assert.equal(s.voiceId, 'yael');
  assert.equal(s.queue[0].kind, CUT_KINDS.PHRASE_OPEN); assert.equal(s.queue[0].final, false);
  assert.deepEqual([...new Set(s.queue.map(q => q.si))], [0, 1]);
  assert.match(s.queue.at(-1).text, /קישור/);
  const p = swapPlan({ loadMs: 6000, msPer82: 2200, blueLoadMs: 4000, settleMs: 1500 }, 820);
  assert.equal(p.T, p.costSec + 3); assert.equal(p.costSec, (6000 + 11 * 2200 + 1500 + 4000) / 1000);
});
test('pack files are stored with their real MIME type (the ORT bundle is imported as a module from the cache)', () => {
  assert.equal(mimeOf('voice/ort/ort.wasm.bundle.min.mjs?v=1'), 'text/javascript'); assert.equal(mimeOf('a.wasm?v=2'), 'application/wasm');
  assert.equal(mimeOf('voices/noa.json'), 'application/json'); assert.equal(mimeOf('x.onnx'), 'application/octet-stream');
});
