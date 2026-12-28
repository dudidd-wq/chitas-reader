// Pro voice (plan pro-tts v13): analyzer, checks, governor, sentinel, sha256, phonikud core, cloud core, flags, SW COI.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { CUT_KINDS, SRC, niqqudLevel, mergeNiqqud, materVariants, projectMatres, vocLexLookup, isNegation, isDivine, isNasmach, boundaryOK, approvedPrefix, chooseCut, completePunct, scriptPass, analyze, splitChunk, estSec, stripNiqqud, phonikudInput, alignPhonikud, needsPhonikud, carryPrimary, isLocked, skel } from '../site/js/analyzer.js';
import { runtimeCheck, isCrash, crashState, sentinelOpen, sentinelWrite, SENTINEL_KEY, CRASH_KEY, Governor, isLowMem, isIOS } from '../site/js/pro-checks.js';
import { divineGuard, SAFE_NAME, ipaGuard, gereshGuard, safeNegationNiqqud } from '../site/js/pro-guard.js';
import { Sha256 } from '../site/js/pro-sha256.js';
import { encodePhonikud, decodePhonikud, chunkForPhonikud, NIKUD_CLASSES, CHUNK_TOKENS } from '../site/js/phonikud-core.js';
import { encodeIPA } from '../site/js/blue-core.js';
import { textToIPA } from '../site/js/g2p.js';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { ssml, regionOK, azureHost, allowed, parseWav, azureSynth, prepareAzureRequest, AZURE_VOICES, addUsage, MONTHLY_CAP, MAX_REQUEST_CHARS } from '../site/js/cloud-core.js';
import { handleCloudMessage, reserveCloudUsage } from '../site/js/cloud-worker.js';
import { capPieces, CloudSpeaker } from '../site/js/cloud.js';
import { PiperSpeaker } from '../site/js/piper.js';
import { createVoice } from '../site/js/piper-core.js';
import { sanitizeFlags, refreshFlags, handleUnlock, proVisible, safeMode, savedFlags, coiStartup, clearCoiMarker, proPhonikudPrepass, setProPhonikudPrepass, isChromium, UNLOCK_HASH, DEFAULT_FLAGS } from '../site/js/flags.js';
import { PRO_PACK, VOCLEX, PHONIKUD_MODEL } from '../site/js/pro-files.js';
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const { proSettingsHtml, bindProSettings } = await import('../site/js/pro-ui.js');
const { mimeOf, ProSpeaker, swapPlan, runPhonikud, runSelfTest, selfTestValid, proReady, workerCrashes, SERIAL_SWAP, PREPASS_MAX_CHARS, getBlue, terminateBlue, blueAlive, repointPiece } = await import('../site/js/pro-voice.js');

const root = fileURLToPath(new URL('..', import.meta.url));
const hasVoicePack = fs.existsSync(path.join(root, 'site/voice/pro/voclex.json'));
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
test('K14 completePunct: question mark for real interrogative, separate K14 list (דהיינו/וכו\'/ע"ש, not כי/היינו/וזהו/כמבואר)', () => {
  assert.match(completePunct('מדוע לא נשרף הסנה'), /\?$/);
  assert.equal(completePunct('מדוע לא נשרף הסנה? כי ה׳ בתוכו'), 'מדוע לא נשרף הסנה? כי ה׳ בתוכו');   // never a second '?'
  assert.doesNotMatch(completePunct('מה שכתוב בתורה הוא אמת'), /\?/);
  assert.doesNotMatch(completePunct('מה טובו אהליך יעקב'), /\?/);
  assert.doesNotMatch(completePunct('מי נח הם רבים מאד'), /\?/);
  // pointed / cantillated text and trailing colon never gain '?'
  assert.doesNotMatch(completePunct('מַדּוּעַ לֹא נִשְׂרַף הַסְּנֶה'), /\?/);
  assert.equal(completePunct('הָאִם יֵשׁ בָּזֶה חִדּוּשׁ׃'), 'הָאִם יֵשׁ בָּזֶה חִדּוּשׁ׃');
  assert.equal(completePunct('מדוע אמר:'), 'מדוע אמר:');
  assert.equal(completePunct('מדוע אמר "שלום"'), 'מדוע אמר "שלום?"');
  // K14 comma list vs phrase-cut list
  assert.equal(completePunct('הלך האיש לביתו כי רעב היה'), 'הלך האיש לביתו כי רעב היה');
  assert.equal(completePunct('והטעם היינו משום שזהו העיקר כמבואר שם'), 'והטעם היינו משום שזהו העיקר כמבואר שם');
  assert.match(completePunct('הלך האיש לביתו דהיינו למקום מגוריו'), /לביתו, דהיינו/);
  assert.match(completePunct('למדנו עניין זה היום וכו\''), /היום, וכו'/);
  assert.match(completePunct('למדנו עניין זה היום ע"ש'), /היום, ע"ש/);
  // cantillated text is untouched by K14
  const taam = 'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים דהיינו בהתחלה';
  assert.equal(completePunct(taam), taam);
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
  assert.deepEqual(splitChunk('פרק א', { heading: true }), [{ text: 'פרק א', final: true, kind: CUT_KINDS.HEADING, brk: 6, cue: '', endPunct: 'heading' }]);
});
test('voc-lex shipped: precision on the 3000-passage holdout is high and the hit rate useful (§4.1.3 gate)', { skip: !hasVoicePack && 'site/voice not in copy' }, () => {
  const lex = JSON.parse(fs.readFileSync(path.join(root, 'site/voice/pro/voclex.json'), 'utf8'));
  const hold = JSON.parse(fs.readFileSync(path.join(root, 'tools/pro-tts/voclex-holdout.json'), 'utf8'));
  let hits = 0, ok = 0, n = 0;
  for (const p of (hold.passages || hold).slice(0, 3000)) {
    const words = String(p.text || p).split(/\s+/).filter(w => /[\u05D0-\u05EA]/.test(w)).map(w => w.replace(/[^\u05D0-\u05EA\u0591-\u05C7]/g, ''));
    const r = vocLexLookup(words.map(stripNiqqud), lex);
    r.forEach((h, i) => { n++; if (h) { hits++; if (stripNiqqud(h.niq.replace(/[\u0591-\u05AF\u05BD]/g, '')) && h.niq.replace(/[\u0591-\u05AF\u05BD]/g, '') === words[i].replace(/[\u0591-\u05AF\u05BD]/g, '')) ok++; } });
  }
  assert.ok(n > 10000, 'holdout size ' + n);
  const prec = ok / hits, rate = hits / n;
  fs.writeFileSync(path.join(os.tmpdir(), 'pro-voclex-eval.json'), JSON.stringify({ n, hits, ok, precision: prec, hitRate: rate }));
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
test('pack manifest: every file has a versioned url, size and sha256; nocfg / adam / emma are not shipped', { skip: !hasVoicePack && 'site/voice not in copy' }, () => {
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
test('R11 Azure marks every Hebrew word, guarding Names, vowel contrasts and occurrence-specific stress', () => {
  const text = 'יְהֹוָה אַל אֶל אִין אֵין צַד';
  const body = ssml(text);
  const phonemes = [...body.matchAll(/<phoneme alphabet="ipa" ph="([^"]+)">([^<]+)<\/phoneme>/g)]
    .map(m => [m[2], m[1]]);
  assert.deepEqual(phonemes, [
    [SAFE_NAME, 'haˈʃem'], ['אַל', 'ˈʔal'], ['אֶל', 'ˈʔel'], ['אִין', 'ˈʔin'], ['אֵין', 'ˈʔejn'], ['צַד', 'ˈt͡sad'],
  ]);
  const stress = ssml('קוּמִי קוּמִי', { accents: { primary: 'קוּ֫מִי קוּמִ֫י' } });
  assert.match(stress, /ph="ˈkumi">קוּמִי<\/phoneme> <phoneme alphabet="ipa" ph="kuˈmi">קוּמִי/);
  assert.doesNotMatch(stress, /\u05AB/);
  assert.doesNotMatch(body.replace(/\p{M}/gu, ''), /יהוה/);
  assert.match(ssml('היה'), />היה<\/prosody>/); // preserve an ordinary word when G2P has no vowel
});
test('cloud host allowlist: only <region>.tts.speech.microsoft.com', () => {
  assert.ok(regionOK('westeurope')); assert.ok(!regionOK('evil.com/x')); assert.ok(!regionOK(''));
  assert.throws(() => azureHost('a.b')); assert.ok(allowed(azureHost('eastus')));
  assert.ok(!allowed('https://eastus.tts.speech.microsoft.com.evil.com/'));
});
const wav = n => { const b = Buffer.alloc(44 + 2 * n); b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * n, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * n, 40); for (let i = 0; i < n; i++) b.writeInt16LE(i % 2 ? 16384 : -16384, 44 + 2 * i); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
test('R11 B1: punctuation, spelling and prefix sweeps at the Piper phonemizer and mocked Azure request', async t => {
  const config = JSON.parse(fs.readFileSync(new URL('../site/voice/he_IL-ilspeech-male-medium.onnx.json', import.meta.url)));
  let inferences = 0, requests = 0;
  const piper = await createVoice({
    env: { wasm: {} }, Tensor: class {},
    InferenceSession: { create: async () => ({
      inputNames: [], outputNames: ['output'],
      async run() { inferences++; return { output: { data: Float32Array.of(0.5) } }; },
    }) },
  }, { config });
  const punctuation = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i))
    .filter(ch => !/[A-Za-z0-9]/.test(ch));
  punctuation.push(...'־׀׃׆׳״‐‑–—…‘’“”«»‹›', ' ', '\n', '\r\n', '\t', '\u00A0', '\u200B', '\u200C', '\u200D', '\u200F', '\u2060', '\uFEFF', '\u0596');
  const geresh = ["'", '’', '‘', '׳', '`', '´', 'ʹ', '′'], gershayim = ['"', '״', '”', '“'];
  const spellings = ['יהוה', 'יְהֹוָה', 'יֱהֹוִה', 'יַהְוֶה', 'יְהֹ֖וָה', 'יה\u200Dוה', 'י\u200Fְיָ',
    'יְ\u00A0יָ', 'יהו״ה', 'יְהֹוָ’ה', 'ידוד', 'יְדֹוָד', 'יקוק', 'יי', 'ייי', 'יְיָ', 'יְ֖יָ',
    ...geresh.flatMap(q => ['ה' + q, 'ד' + q]), ...gershayim.map(q => 'י' + q + 'י')];
  const prefixes = ['', 'וְ', 'בְּ', 'לַ', 'מִ', 'שֶׁ', 'כְּ', 'הַ', 'ו', 'ב', 'ל', 'מ', 'ש', 'כ', 'ה'];
  const rawName = /יהוה/;
  const stripMarks = s => s.replace(/[\p{M}\p{Cf}]/gu, '');
  const reading = /aʃ(?:ˈ)?em/;
  const pcm = wav(1);
  let cases = 0;
  for (const name of spellings) for (const prefix of prefixes) for (const mark of punctuation) {
    if (/^ה/.test(prefix) && /^ייי?$/.test(name)) continue; // the unpointed article + yods is ambiguous
    const left = mark === '\u0596' ? 'שָׁם ' : 'שָׁם';
    for (const text of [`${left}${mark}${prefix}${name} טוֹב`, `שָׁם ${prefix}${name}${mark} טוֹב`]) {
      const context = JSON.stringify(text);
      const guarded = divineGuard(text);
      assert.equal(guarded.guarded, 1, context);
      assert.ok(stripMarks(guarded.text).includes(stripMarks(prefix + SAFE_NAME)), context);
      assert.doesNotMatch(stripMarks(guarded.text), rawName, context);
      const audio = await piper.synth(text, { guardNames: true, accents: { primary: text } });
      assert.match(audio.ipa, reading, context);
      assert.doesNotMatch(audio.ipa, rawName, context);
      assert.equal(ipaGuard(audio.ipa), false, context);
      await azureSynth({ text, key: 'K', region: 'eastus' }, async (_url, init) => {
        requests++;
        assert.ok(init.body.includes(SAFE_NAME), context);
        assert.doesNotMatch(stripMarks(init.body), rawName, context);
        return { ok: true, arrayBuffer: async () => pcm };
      });
      cases++;
    }
  }
  assert.equal(inferences, cases);
  assert.equal(requests, inferences);

  // Cross every ordered prefix (including repetitions) with all unambiguous spellings and quote variants.
  // Batch independent sentences below the actual Azure request limit to exercise both boundaries economically.
  let layer = [''], allPrefixes = [''];
  for (let n = 1; n <= 4; n++) {
    layer = layer.flatMap(p => [...'ובלכמהש'].map(letter => p + letter));
    allPrefixes.push(...layer);
  }
  const boundaryPairs = [['שָׁם:', ', טוֹב.'], ['[', '].'], ['אֶת־', '.'], ['שָׁם/', '!']];
  let batch = [], wanted = [];
  async function checkBatch() {
    const text = batch.join(' '), expected = wanted.join(' ');
    const audio = await piper.synth(text, { guardNames: true, accents: { primary: text } });
    assert.equal(audio.ipa, textToIPA(expected), text);
    assert.equal(ipaGuard(audio.ipa), false);
    assert.ok([...audio.ipa.matchAll(/aʃ(?:ˈ)?em/g)].length >= batch.length, text);
    await azureSynth({ text, key: 'K', region: 'eastus' }, async (_url, init) => {
      assert.ok(init.body.replace(/<[^>]+>/g, '').includes(expected), text);
      assert.doesNotMatch(stripMarks(init.body), rawName, text);
      return { ok: true, arrayBuffer: async () => pcm };
    });
    batch = []; wanted = [];
  }
  for (const prefix of allPrefixes) for (const name of spellings) for (const [left, right] of boundaryPairs) {
    if (/ה|וו/.test(prefix) && /^ייי?$/.test(name)) continue;
    const text = left + prefix + name + right;
    const guarded = divineGuard(text);
    assert.equal(guarded.guarded, 1, text);
    assert.ok(stripMarks(guarded.text).includes(prefix + stripMarks(SAFE_NAME)), text);
    assert.doesNotMatch(stripMarks(guarded.text), rawName, text);
    batch.push(text); wanted.push(guarded.text); cases++;
    if (batch.length === 12) await checkBatch();
  }
  if (batch.length) await checkBatch();

  for (const q of [...geresh, ...gershayim]) {
    const text = 'שֵׁם:וּדְ' + q + 'לַי\u200Fְהֹוָה';
    assert.equal(divineGuard(text).text, 'שֵׁם:וּדְלַ' + SAFE_NAME);
    assert.equal(prepareSpeechForTTS(text, { guardNames: true }), 'שֵׁם:וּדְלַ' + SAFE_NAME);
  }
  assert.equal(divineGuard('י\u034Fְהֹוָ\uFE0Fה').text, SAFE_NAME);
  for (const Speaker of [ProSpeaker, CloudSpeaker]) {
    const speaker = new Speaker({});
    speaker.load([{ parts: ['שם/וּדְלַיהוָה טוֹב. ה’ הוּא הָאֱלֹקִים. היי, מה שלומך?'] }], { rate: 1, proVoice: 'daniel' });
    const queued = speaker.queue.map(q => q.text).join(' ');
    assert.match(queued, /שם\/וּדְלַהַשֵּׁם/);
    assert.match(queued, /הַשֵּׁם הוּא/);
    assert.match(queued, /היי,/);
    assert.doesNotMatch(stripMarks(queued), rawName);
  }
  const calledBeforeRejections = inferences;
  const residual = 'וובכשיהוה';
  assert.doesNotMatch(stripMarks(prepareSpeechForTTS(residual, { guardNames: true })), rawName);
  await assert.rejects(piper.synth(residual, { guardNames: true }), { code: 'divine-text' });
  await assert.rejects(azureSynth({ text: residual, key: 'K', region: 'eastus' }, async () => {
    assert.fail('a residual Name must not result in a POST');
  }), { code: 'divine-text' });
  await assert.rejects(piper.synth('וְב׳', { guardNames: true }), { code: 'geresh-bare' });
  await assert.rejects(piper.synth('', { guardNames: true, ipa: 'jehovˈa' }), { code: 'divine-ipa' });
  await assert.rejects(piper.synth('', { guardNames: true, ipa: 'ʃˈem.ʔudelajhovˈa tˈov' }), { code: 'divine-ipa' });
  assert.equal(inferences, calledBeforeRejections, 'rejected text and IPA must not reach inference');
  t.diagnostic(`${cases} written Name cases per synthesis path`);
});

test('R11 B1: ordinary greetings, words and names keep their reading', () => {
  const ordinary = ('היי הי היה והיי ההיי וההיי הייי הֲיִי יַיִן בְּכְיִי וויי הויה יהודי יהודה יהודית יהוידע יהונתן יהושע '
    + 'ידידות והיה יהיה יחיה ויהי יהיו היות היינו הינך הנה היתה היו הווי הוויה יוהרה יויו יהב '
    + 'יהלי הודיה הודו הודוּ הודי הוי הלויה הלווייה יְהוּדָה יִהְיֶה דִּיהֲוֶה וִיהוּדָה').split(' ');
  for (const word of ordinary) {
    assert.equal(divineGuard(word).text, word, word);
    assert.equal(divineGuard(`שם:[${word}]`).guarded, 0, word);
    assert.doesNotMatch(prepareSpeechForTTS(word, { guardNames: true }), /הַשֵּׁם/, word);
    assert.ok(ssml(word).includes(word), word);
  }
});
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
  const site = JSON.parse(fs.readFileSync(root + 'site/flags.json', 'utf8')); assert.equal(site.pro, 'beta'); assert.equal(site.prepared, 'off');   // 16.12.2026 owner: beta = section visible in settings, engine off by default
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
  const caches = { has: async k => k === 'pro-state' && store.size > 0, open: async () => ({ match: async k => store.has(k) ? new Response(store.get(k)) : undefined, put: async (k, r) => store.set(k, await r.text()), delete: async k => store.delete(k) }) };
  const mk = new Function('caches', 'fetch', 'self', 'Response', 'Headers', body + '\nreturn { respond, addCOI, coiState, reset: () => { coiDevice = null; coiFlag = null; coiFlagAt = 0; } };');
  const api = mk(caches, async () => new Response(JSON.stringify(flag)), { registration: { scope: 'https://x/' } }, Response, Headers);
  const run = async dest => { let out; api.respond({ request: { destination: dest }, waitUntil() {}, respondWith: p => { out = p; } }, Promise.resolve(new Response('ok', { headers: { 'content-type': 'text/html' } }))); return out; };
  assert.equal((await run('document')).headers.get('Cross-Origin-Embedder-Policy'), null);
  store.set('coi-device', '1'); api.reset();
  const r = await run('document'); assert.equal(r.headers.get('Cross-Origin-Embedder-Policy'), 'credentialless'); assert.equal(r.headers.get('Cross-Origin-Opener-Policy'), 'same-origin');
  assert.equal((await run('worker')).headers.get('Cross-Origin-Embedder-Policy'), 'credentialless');
  assert.equal((await run('image')).headers.get('Cross-Origin-Embedder-Policy'), null);
  flag = { coi: 'off' }; api.reset(); await run('document'); // triggers background refresh of coi-flag -> 'off'
  await new Promise(r => setTimeout(r, 10));
  assert.equal((await run('document')).headers.get('Cross-Origin-Embedder-Policy'), null);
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


// ---------------- P2 / H1 / H5 / H7 / H8 / M3 / M6 / B3 / B5 / C1-C5 / pre-pass behavioural tests ----------------
test('divineGuard & ipaGuard: Tetragrammaton any pointing, ה׳/יי/יְיָ with prefixes, no false positives on יהודה/יהיה', () => {
  for (const w of ['יהוה', 'יְהֹוָה', 'יֱהֹוִה', 'בַּיהוָה', 'וַיהֹוָה']) {
    const g = divineGuard('אמר ' + w + ' שלום');
    assert.equal(g.guarded, 1, w); assert.match(g.text, /הַשֵּׁם/); assert.doesNotMatch(g.text, /יהו/);
  }
  for (const w of ["ה'", 'ה׳', 'בַּה׳', 'לַה׳', 'יי', 'ייי', 'יְיָ', 'וַיי', 'לַיְיָ']) {
    const g = divineGuard('שמע ' + w + ' אחד');
    assert.equal(g.guarded, 1, w); assert.match(g.text, /הַשֵּׁם/);
  }
  for (const safe of ['יהודה', 'יְהוּדָה', 'יהיה', 'יִהְיֶה', 'היום', 'היה']) {
    const g = divineGuard('בא ' + safe + ' לכאן');
    assert.equal(g.guarded, 0, safe); assert.ok(g.text.includes(safe), safe);
  }
  assert.ok(ipaGuard('ʃema jehova ʔeχad'));
  assert.ok(ipaGuard('jəhova'));
  assert.ok(ipaGuard('jahve'));
  assert.ok(!ipaGuard('jehuda jehije haʃem'));
});

test('P2 runtime guards: gereshGuard, safeNegationNiqqud, encodeIPA dropped', () => {
  assert.equal(gereshGuard([{ word: "ג'וּרְג'", ipa: 'dʒuʁdʒ', src: 'lex' }]).ok, true);
  assert.equal(gereshGuard([{ word: "ד'", ipa: 'dalet', src: 'spell' }]).ok, true);
  assert.equal(gereshGuard([{ word: "וְד'", ipa: 'ved', src: 'rules' }]).ok, false);
  assert.equal(gereshGuard([{ word: "ג'", ipa: 'dʒ', src: 'rules' }]).ok, false);
  // unpointed לא/לו/אל rejected when Phonikud predicts invalid vowel; lexicon or safe rule allowed
  assert.equal(safeNegationNiqqud('לא', 'לֵא', 'phonikud').niq, 'לֹא');
  assert.equal(safeNegationNiqqud('לו', 'לָו', 'phonikud').niq, 'לוֹ');
  assert.equal(safeNegationNiqqud('אל', 'אֵל', 'phonikud').niq, 'אֶל');
  assert.equal(safeNegationNiqqud('אל', 'אַל', 'voclex').niq, 'אַל');
  const a = analyze('לא אל', { phonikud: new Map([[0, 'לֵא'], [1, 'אֵל']]) });
  assert.equal(a.words[0].niq, 'לֹא'); assert.equal(a.words[1].niq, 'אֶל');
  // encodeIPA separates folded symbols from genuinely dropped unknown IPA chars
  const c2i = Object.fromEntries([...'<>/he vab.,'].map((c, i) => [c, i]));
  const r = encodeIPA('wab ᴥ', c2i);
  assert.deepEqual(r.dropped, ['ᴥ']);
  assert.ok(r.unknown.includes('w') && r.unknown.includes('ᴥ'));
});

test('negations: הלא/הלוא/בלתי/מבלי/לבל/איננו/ליתא with prefixes; שָׁאַל/הָאֵל excluded; no PHRASE_OPEN/RAMP/LONG_CLAUSE cut after them', () => {
  for (const w of ['הלא', 'הלוא', 'והלא', 'בלתי', 'שבלתי', 'לבלתי', 'מבלי', 'ומבלי', 'לבל', 'ולבל', 'איננו', 'ואיננו', 'ליתא', 'דליתא', 'וְאַל']) {
    assert.ok(isNegation(w), w);
    const words = ['דָּבָר', w, 'שֶׁיָּבוֹא', 'וְיֹאמַר', 'לָהֶם'];
    const c1 = chooseCut(words, 1, 1, CUT_KINDS.PHRASE_OPEN);
    const c2 = chooseCut(words, 1, 1, CUT_KINDS.RAMP);
    const c3 = chooseCut(words, 1, 1, CUT_KINDS.LONG_CLAUSE);
    assert.equal(c1, null, 'PHRASE_OPEN cut after ' + w);
    assert.equal(c2, null, 'RAMP cut after ' + w);
    assert.equal(c3, null, 'LONG_CLAUSE cut after ' + w);
  }
  assert.ok(!isNegation('שָׁאַל'));
  assert.ok(!isNegation('הָאֵל'));
});

test('scriptPass keeps curly quotes, brackets, slash, ellipsis and en-dash as punctuation', () => {
  const s = '“שמע” ‘א’ [רש"י] א/ב … – —';
  const r = scriptPass(s);
  assert.equal(r.notes.length, 0);
  assert.doesNotMatch(r.text, /תו לא מוכר/);
  assert.ok(r.text.includes('“שמע”') && r.text.includes('[רש"י]') && r.text.includes('א/ב') && r.text.includes('...'));
});

test('alignPhonikud with dash, digit and URL; mergeNiqqud keepPh keeps U+05AB/U+05BD; LOCKED immutable & excluded from needsPhonikud; carryPrimary', () => {
  const src = 'ראה – 42 https://x.org שלום עולם';
  const ana = analyze(src);
  const phText = 'רְאֵה – 42 קִישׁוּר שָׁלוֹם עוֹלָם';
  const map = alignPhonikud(ana.words, phText);
  assert.equal(map.get(0), 'רְאֵה');
  assert.equal(map.get(ana.words.length - 2), 'שָׁלוֹם');
  assert.equal(map.get(ana.words.length - 1), 'עוֹלָם');

  // mergeNiqqud keepPh
  const kept = mergeNiqqud('שלום', 'שָׁ\u05ABלוֹם\u05BD', { keepPh: true });
  assert.ok(kept.word.includes('\u05AB') && kept.word.includes('\u05BD'));
  const dropped = mergeNiqqud('שלום', 'שָׁ\u05ABלוֹם\u05BD', { keepPh: false });
  assert.ok(!dropped.word.includes('\u05AB') && !dropped.word.includes('\u05BD'));

  // LOCKED Divine-Name substitutes
  assert.ok(isLocked('השם'));
  assert.equal(needsPhonikud('השם'), false);
  const locked = analyze('השם אלקינו', { lex: { uni: { השם: 'הַשָּׁם' } }, phonikud: new Map([[0, 'הַשָּׁם'], [1, 'אֱלָקֵינוּ']]) });
  assert.equal(locked.words[0].src, SRC.EDIT); assert.equal(locked.words[0].niq, 'הַשֵּׁם');
  assert.equal(locked.words[1].src, SRC.EDIT); assert.equal(locked.words[1].niq, 'אֱלֹקֵינוּ');

  // carryPrimary across cuts & K14 punctuation
  const pri = carryPrimary('א\u05ABב ב\u05ABג', 'אב בג,');
  assert.equal(pri, 'א\u05ABב ב\u05ABג,');
});

test('isDivine compounds never split; isNasmach prefixed forms; splitChunk sentence-end final:true & 18-word K14 cut', () => {
  for (const pair of [["ה'", 'צבאות'], ['אל', 'שדי'], ['אלקי', 'ישראל'], ["ה'", 'אֱלֹהֵינוּ']]) {
    assert.equal(boundaryOK(pair, 0), false, pair.join(' '));
  }
  assert.ok(isDivine('אֱלֹהֵינוּ'));
  for (const w of ['בְּבֵית', 'לְכָל', 'וּמִכָּל', 'וְתוֹרַת']) assert.ok(isNasmach(w), w);
  assert.ok(!isNasmach('בְּשֵׁם')); // על/אל/עד/את/עם/שם with prefix are not automatically nasmach

  // sentence-end cut inside splitChunk sets final:true
  const s = 'וַיֹּאמֶר אֱלֹהִים יְהִי אוֹר. וַיַּרְא אֱלֹהִים אֶת הָאוֹר כִּי טוֹב, וַיַּבְדֵּל אֱלֹהִים בֵּין הָאוֹר וּבֵין הַחֹשֶׁךְ.';
  const ps = splitChunk(s, { opening: 0 });
  const sentPiece = ps.find(p => p.text.endsWith('אוֹר.'));
  assert.ok(sentPiece, 'sentence-end piece exists');
  assert.equal(sentPiece.final, true);

  // >18 words even when duration <= 12 s triggers K14 cut
  const short20 = Array.from({ length: 20 }, (_, i) => i === 9 ? 'בֹּא,' : 'בֹּא').join(' ');
  const k14 = splitChunk(short20, { opening: Infinity, rate: 1 });
  assert.ok(k14.length >= 2);
  assert.equal(k14[0].kind, CUT_KINDS.K14);
});

test('Governor starvation step-down after 3 chunks and never below minimum; isCrash rules', () => {
  const g = new Governor([4, 6]);
  for (let i = 0; i < 10; i++) g.observe(0.3, 10);
  assert.equal(g.decide({ paragraph: true, buffered: 20 }), 'up');
  assert.equal(g.steps, 6);
  // before 3 chunks (after reset): starvation does not step down
  g.reset();
  g.observe(0.4, 2); g.observe(0.4, 2);
  assert.equal(g.decide({ buffered: 1, next: 6 }), 'hold');
  // after 3 chunks at high steps (re-raise first to test starvation down)
  for (let i = 0; i < 10; i++) g.observe(0.3, 10);
  g.decide({ paragraph: true, buffered: 20 });
  assert.equal(g.steps, 6);
  // observe 3 fast chunks while buffer is starving (< 6s)
  g.observe(0.4, 2);
  assert.equal(g.decide({ buffered: 1, next: 6 }), 'down');
  assert.equal(g.steps, 4);
  assert.equal(g.decide({ buffered: 1, next: 6 }), 'warn');
  assert.equal(g.decide({ buffered: 1, next: 6 }), 'hold');

  assert.equal(isCrash({ stage: 'blue-load', visible: false }), true);
  assert.equal(isCrash({ stage: 'phonikud-load', visible: false }), true);
  assert.equal(isCrash({ stage: 'swap-load', visible: false }), true);
  assert.equal(isCrash({ stage: 'synth', visible: true }), true);
  assert.equal(isCrash({ stage: 'synth', visible: false }), false);
  assert.equal(isCrash({ stage: 'idle', visible: true }), false);
});

async function withGlobals(overrides, fn) {
  const prev = {};
  for (const [k, v] of Object.entries(overrides)) {
    prev[k] = Object.getOwnPropertyDescriptor(globalThis, k);
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value: v });
  }
  try { return await fn(); } finally {
    for (const [k, d] of Object.entries(prev)) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  }
}

test('ProSpeaker lifecycle: no duplicate chunk playback, repointPiece, applyPhonikud, bufferedSec, play waits on swap, crash handling, watchdog, selfTestValid, pre-pass order', async () => {
  // repointPiece only changes Phonikud words (leaves voc-lex / rules / source / edit words untouched)
  const ana = analyze('שלום עולם', { lex: { uni: { שלום: 'שָׁלוֹם' } }, phonikud: new Map([[1, 'עוֹלָם']]) });
  assert.equal(ana.words[0].src, SRC.VOCLEX); assert.equal(ana.words[1].src, SRC.PHONIKUD);
  const rp = repointPiece('שָׁלוֹם עולם', ana.words, 0);
  assert.equal(rp.text, 'שָׁלוֹם עוֹלָם'); assert.equal(rp.next, 2);
  const ana2 = analyze('שלום עולם', { phonikud: new Map([[0, 'שָׁלוֹם']]) }); // word 1 is RULES
  const rp2 = repointPiece('שלום עולם', ana2.words, 0);
  assert.equal(rp2.text, 'שָׁלוֹם עולם'); // word 1 stayed untouched because src !== 'phonikud'

  // selfTestValid checks coi, threads, pack
  assert.equal(selfTestValid({ ok: true, coi: true, threads: 4, pack: 'v3.0.1-q1' }, { coi: true, threads: 4 }), true);
  assert.equal(selfTestValid({ ok: true, coi: true, threads: 4, pack: 'v3.0.1-q1' }, { coi: false, threads: 1 }), false);
  assert.equal(selfTestValid({ ok: true, coi: true, threads: 4, pack: 'v3.0.1-q1' }, { coi: true, threads: 2 }), false);
  assert.equal(selfTestValid({ ok: true, coi: true, threads: 2, pack: 'old-pack' }, { coi: true, threads: 4 }), false);

  const ls = mem();
  const created = [];
  const audioTone = (n = 4410) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 5) * 0.2);
  let lastSrc = null;
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.destination = {}; }
    resume() { return Promise.resolve(); }
    createBuffer(ch, len, sr) { return { len, sr, ch, copyToChannel() {}, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() {
      const s = { buffer: null, onended: null, connect() {}, start() { lastSrc = s; }, stop() {} };
      return s;
    }
  }
  class FakeWorker {
    constructor(url) {
      this.url = String(url); this.onmessage = null; this.onerror = null;
      created.push(this.url);
    }
    postMessage(m) {
      queueMicrotask(() => {
        if (this.terminated) return;
        if (m.type === 'init') {
          if (this.url.includes('phonikud-worker') && globalThis.__hangPhonikud) return;
          this.onmessage?.({ data: { type: 'ready', ms: 10, threads: m.threads || 1, coi: false } });
        } else if (m.type === 'run') {
          this.onmessage?.({ data: { type: 'result', id: m.id, out: m.sentences.map(s => s.replace('שלום', 'שָׁלוֹם').replace('עולם', 'עוֹלָם')), ms: 15 } });
        } else if (m.type === 'synth') {
          if (globalThis.__crashBlue) { this.onerror?.({ message: 'oom' }); return; }
          const a = audioTone(4410);
          this.onmessage?.({ data: { type: 'audio', id: m.id, audio: a, sampleRate: 44100, ipa: 'ʃalom', ms: 5, suspect: false, unknown: [] } });
        }
      });
    }
    terminate() { this.terminated = true; }
  }

  await withGlobals({ localStorage: ls, Worker: FakeWorker, AudioContext: FakeAudioContext }, async () => {
    // 1. runPhonikud watchdog rejects 'phonikud-timeout' and releases phLock
    globalThis.__hangPhonikud = true;
    await assert.rejects(runPhonikud(['שלום'], { timeoutMs: 30 }), e => e.code === 'phonikud-timeout');
    globalThis.__hangPhonikud = false;

    // 2. Pre-pass mode order: Phonikud runs & terminates BEFORE BlueV3 loads; progress emitted; piece 0 updated
    created.length = 0; terminateBlue('released');
    const notices = [], playedTexts = [];
    globalThis.__proLog = [];
    const s = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
    s.onNotice = msg => notices.push(msg);
    s.load([{ parts: ['שלום עולם'] }, { parts: ['דבר טוב'] }], { rate: 1, proVoice: 'daniel', phonikud: true, phonikudPrepass: true, settleMs: 0 });
    assert.equal(SERIAL_SWAP, false);
    assert.equal(s.queue[0].ph, 'todo');
    s.play();
    await new Promise(r => setTimeout(r, 40));
    assert.equal(created[0].includes('phonikud-worker'), true, 'Phonikud loads first');
    assert.equal(created[1].includes('blue-worker'), true, 'BlueV3 loads after Phonikud');
    assert.ok(notices.some(n => n.includes('לא בזמן אמת')), 'progress notice with label');
    assert.match(s.queue[0].text, /שָׁלוֹם/);
    assert.match(s.queue[0].text, /עוֹלָם/);

    // 3. Duplicate playback guard: firing onended twice or re-entering speakCurrent must not voice chunk 0 twice
    playedTexts.push(...globalThis.__proLog.map(x => x.i));
    assert.deepEqual(playedTexts, [0]);
    const prevSrc = lastSrc;
    await s.speakCurrent(); // re-entrant call at same i=0 while played=0 -> advances to 1 instead of re-voicing 0
    await new Promise(r => setTimeout(r, 20));
    prevSrc?.onended?.(); // stale onended for old token -> ignored
    await new Promise(r => setTimeout(r, 20));
    const indices = globalThis.__proLog.map(x => x.i);
    assert.equal(new Set(indices).size, indices.length, 'no duplicate chunk index voiced: ' + JSON.stringify(indices));

    // 4. bufferedSec ignores stale keys (@rate/@steps/@voiceId)
    s.audio.clear();
    s.audio.set('5@1@daniel@israeli@4', Object.assign(Promise.resolve({}), { done: true, sec: 3 }));
    s.audio.set('6@1@daniel@israeli@6', Object.assign(Promise.resolve({}), { done: true, sec: 9 })); // stale steps
    s.audio.set('7@1.2@daniel@israeli@4', Object.assign(Promise.resolve({}), { done: true, sec: 9 })); // stale rate
    assert.equal(s.bufferedSec(0), 3);

    // 4b. without phonikudPrepass opt-in (SERIAL_SWAP === false): BlueV3 loads immediately without Phonikud
    s.stop(true); created.length = 0; terminateBlue('released');
    const sNoPre = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
    sNoPre.load([{ parts: ['שלום עולם'] }], { rate: 1, proVoice: 'daniel', phonikud: true, phonikudPrepass: false });
    assert.equal(sNoPre.queue[0].ph, 'none');
    sNoPre.play();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(created.length, 1);
    assert.equal(created[0].includes('blue-worker'), true);
    sNoPre.stop(true);

    // 4c. suspectChunk: split halves when no Piper installed, and throws suspect if halves also fail
    const splitRes = await sNoPre.suspectChunk(
      { text: 'אחד שניים שלושה ארבעה' },
      { suspect: 'too-short' },
      async t => ({ audio: audioTone(2000), sampleRate: 44100, ipa: t, ms: 5, suspect: false })
    );
    assert.equal(splitRes.split, true);
    await assert.rejects(
      sNoPre.suspectChunk({ text: 'אחד שניים שלושה ארבעה' }, { suspect: 'too-short' }, async () => ({ audio: audioTone(100), sampleRate: 44100, ipa: 'x', ms: 5, suspect: 'too-short' })),
      e => e.code === 'suspect'
    );

    // 5. applyPhonikud leaves started pieces untouched and updates unstarted pieces of same entry
    s.stop(true);
    s.load([{ parts: ['שלום עולם. בוקר טוב.'] }], { rate: 1, proVoice: 'daniel', phonikud: true, serialSwap: true });
    s.queue = [
      { ...s.queue[0], text: 'שלום', entry: 0, w0: 0, ph: 'todo' },
      { ...s.queue[0], text: 'עולם', entry: 0, w0: 1, ph: 'todo' },
    ];
    s.i = 0;
    const ch = s.applyPhonikud(0, 'שָׁלוֹם עוֹלָם', k => k === 0);
    assert.equal(ch, 1);
    assert.equal(s.queue[0].text, 'שלום'); // started piece untouched
    assert.match(s.queue[1].text, /עוֹלָם/); // unstarted piece updated

    // 6. play() waits for an active swap before loading BlueV3
    let relSwap;
    s.swapping = new Promise(r => { relSwap = r; });
    terminateBlue('released');
    const blueBefore = created.filter(u => u.includes('blue-worker')).length;
    s.play();
    await new Promise(r => setTimeout(r, 15));
    assert.equal(created.filter(u => u.includes('blue-worker')).length, blueBefore, 'BlueV3 waits on active swap');
    relSwap(); s.swapping = null;
    await new Promise(r => setTimeout(r, 30));
    assert.equal(created.filter(u => u.includes('blue-worker')).length, blueBefore + 1);
    s.stop(true);

    // 7. crash code 'crashed' is not retried; 2nd crash disables proReady with 'crashes'
    const errors = [];
    const s2 = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError: c => errors.push(c) });
    s2.load([{ parts: ['שלום'] }], { rate: 1, proVoice: 'daniel', phonikud: false });
    const fakeCaches = {
      open: async () => ({ match: async () => new Response('{}'), keys: async () => [], delete: async () => {} }),
      has: async () => false,
    };
    await withGlobals({ caches: fakeCaches }, async () => {
      workerCrashes.n = 0;
      globalThis.__crashBlue = true;
      s2.play();
      await new Promise(r => setTimeout(r, 30));
      assert.equal(errors[0], 'pro-crashed');
      assert.equal(workerCrashes.n, 1); // not retried!
      // trigger second worker crash via another playback attempt
      s2.load([{ parts: ['שלום'] }], { rate: 1, proVoice: 'daniel', phonikud: false });
      s2.play();
      await new Promise(r => setTimeout(r, 30));
      assert.equal(workerCrashes.n, 2);
      const rdy = await proReady();
      assert.deepEqual(rdy, { ok: false, reason: 'crashes' });
    });
    globalThis.__crashBlue = false; workerCrashes.n = 0;
    delete globalThis.__proLog;
  });
});

test('sw.js coiState never awaits fetch in request path and addCOI failure returns original response', async () => {
  const sw = fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8');
  const body = sw.slice(sw.indexOf('const COI_DEST'), sw.indexOf("self.addEventListener('message', e => { if (e.data && e.data.type === 'coi-device')"));
  const store = new Map([['coi-device', '1']]);
  const caches = {
    has: async () => true,
    open: async () => ({ match: async k => store.has(k) ? new Response(store.get(k)) : undefined, put: async (k, r) => store.set(k, await r.text()), delete: async k => store.delete(k) }),
  };
  const hangingFetch = () => new Promise(() => {}); // never resolves
  const mk = new Function('caches', 'fetch', 'self', 'Response', 'Headers', body + '\nreturn { respond, addCOI, coiState };');
  const api = mk(caches, hangingFetch, { registration: { scope: 'https://x/' } }, Response, Headers);
  let out;
  api.respond({ request: { destination: 'document' }, waitUntil() {}, respondWith: p => { out = p; } }, Promise.resolve(new Response('ok')));
  const rsp = await Promise.race([out, new Promise((_, rej) => setTimeout(() => rej(new Error('blocked on fetch')), 100))]);
  assert.equal(rsp.headers.get('Cross-Origin-Embedder-Policy'), 'credentialless');
  // addCOI error fails open with original response
  const BadResponse = function () { throw new Error('boom'); };
  const api2 = mk(caches, hangingFetch, { registration: { scope: 'https://x/' } }, BadResponse, Headers);
  const orig = new Response('orig');
  let out2;
  api2.respond({ request: { destination: 'document' }, waitUntil() {}, respondWith: p => { out2 = p; } }, Promise.resolve(orig));
  assert.equal(await out2, orig);
});

test('flags.js storage-throwing getters, handleUnlock strip, coiStartup cleanup, prepass pref', async () => {
  const throwStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  await withGlobals({ localStorage: throwStorage, sessionStorage: throwStorage }, () => {
    assert.deepEqual(savedFlags(), DEFAULT_FLAGS);
    assert.equal(safeMode('https://x/?safe=1'), false);
    assert.equal(proVisible({ pro: 'hidden' }), false);
    assert.equal(proPhonikudPrepass(), false);
  });

  // handleUnlock strips ?pro-unlock from address bar via replaceState
  let replacedUrl = null;
  await handleUnlock('https://x/app/?a=1&pro-unlock=bad#h', mem(), { state: null, replaceState(_s, _t, u) { replacedUrl = u; } });
  assert.equal(replacedUrl, '/app/?a=1#h');

  // coiStartup clears on ?no-coi=1, ?safe=1, and controlled+!isolated (but NOT when coi==='off')
  const stateCache = new Map();
  const fakeCaches = {
    has: async k => k === 'pro-state' && stateCache.size > 0,
    open: async () => ({
      match: async k => stateCache.has(k) ? new Response(stateCache.get(k)) : undefined,
      put: async (k, r) => stateCache.set(k, await r.text()),
      delete: async k => stateCache.delete(k),
    }),
  };
  await withGlobals({ caches: fakeCaches, navigator: {} }, async () => {
    stateCache.set('coi-device', '1');
    assert.equal(await coiStartup({ href: 'https://x/?no-coi=1', isolated: true, controlled: true }), 'cleared');
    assert.equal(stateCache.has('coi-device'), false);

    stateCache.set('coi-device', '1');
    assert.equal(await coiStartup({ href: 'https://x/?safe=1', isolated: true, controlled: true }), 'cleared');
    assert.equal(stateCache.has('coi-device'), false);

    stateCache.set('coi-device', '1');
    assert.equal(await coiStartup({ href: 'https://x/', isolated: false, controlled: true, flags: { coi: 'off' } }), 'marked');
    assert.equal(stateCache.has('coi-device'), true);

    assert.equal(await coiStartup({ href: 'https://x/', isolated: false, controlled: true, flags: { coi: 'on' } }), 'not-isolated');
    assert.equal(stateCache.has('coi-device'), false);
  });

  const ls = mem();
  assert.equal(proPhonikudPrepass(ls), false);
  setProPhonikudPrepass(true, ls); assert.equal(proPhonikudPrepass(ls), true);
  setProPhonikudPrepass(false, ls); assert.equal(proPhonikudPrepass(ls), false);
});

test('cloud caps & guards: capPieces <= 3000, addUsage cap 450000 throws cap, azureSynth refuses >3000 & guards Divine Names', async () => {
  const long = ('שָׁלוֹם עוֹלָם. ').repeat(400);
  const parts = capPieces(long, MAX_REQUEST_CHARS);
  assert.ok(parts.length >= 2 && parts.every(p => p.length <= MAX_REQUEST_CHARS));

  const now = new Date('2026-12-08T00:00:00Z');
  const u1 = addUsage(null, 400000, now);
  assert.equal(u1.chars, 400000);
  assert.throws(() => addUsage(u1, 50001, now), e => e.code === 'cap');
  assert.equal(addUsage(u1, 100, new Date('2027-01-01T00:00:00Z')).chars, 100); // new month resets

  await assert.rejects(azureSynth({ text: 'א'.repeat(3001), key: 'K', region: 'eastus' }, async () => { throw new Error('must not fetch'); }), e => e.code === 'too-long');
  const dense = 'הוּא '.repeat(85).trim();
  await assert.rejects(azureSynth({ text: dense, key: 'K', region: 'eastus' }, async () => assert.fail('oversize SSML must not fetch')), { code: 'too-long' });
  await assert.rejects(azureSynth({ text: 'אין מִיבָּעֵי', key: 'K', region: 'eastus' }, async () => assert.fail('undecided אין must not fetch')), { code: 'ein-unresolved' });
  const speaker = new CloudSpeaker({});
  speaker.load([{ parts: [dense] }], { rate: 1 });
  assert.equal(speaker.queue.map(q => q.text).join(' ').replace(/[.?!]$/g, ''), dense);
  assert.ok(speaker.queue.length > 1 && speaker.queue.every(q => prepareAzureRequest(q.text).chars <= MAX_REQUEST_CHARS));

  let sentBody = '';
  const wav1 = (() => { const b = Buffer.alloc(44 + 4); b.write('RIFF', 0); b.writeUInt32LE(40, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(4, 40); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); })();
  await azureSynth({ text: 'שְׁמַע יְהֹוָה', key: 'K', region: 'eastus' }, async (_u, init) => { sentBody = init.body; return { ok: true, status: 200, arrayBuffer: async () => wav1 }; });
  assert.match(sentBody, /הַשֵּׁם/);
  assert.doesNotMatch(sentBody, /יְהֹוָה/);
});

test('pro-ui settings HTML: pre-pass checkbox, threat model note, honest stress & OpenRAIL-M link; SW precaches pro-guard.js', async () => {
  const html = await withGlobals(
    { Worker: function () {}, caches: {}, AudioContext: function () {}, document: { baseURI: 'https://x/' }, navigator: { userAgent: 'Chrome/120', deviceMemory: 8 } },
    () => proSettingsHtml({ ttsEngine: 'web' })
  );
  assert.match(html, /id="pro-ph-prepass"[^>]*>.*שפר ניקוד לפני הקראה \(לא בזמן אמת\)/s);
  assert.match(html, /עד 3,000 תווים/);
  assert.match(html, /XSS/);
  assert.match(html, /OpenRAIL-M/);
  assert.match(html, /הפרדת הומוגרפים לפי הקשר/);
  const sw = fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8');
  assert.match(sw, /'js\/pro-guard\.js'/);
});

// ---------------- Round 3 regression tests ----------------
test('R3 B1: paste-and-read edits & LOCKED substitutes never bleed across sentences; analyze checks edit skeleton and offset', () => {
  const paste = 'ברוך השם שעזרני. אמר משה לעם.';
  const ana1 = analyze(paste);
  assert.equal(ana1.words[1].src, SRC.EDIT);
  assert.equal(ana1.words[1].niq, 'הַשֵּׁם');
  // Simulate user editing word 4 ('משה' -> 'מֹשֶׁה') keyed by (offset, skel), then feeding ana.text to ProSpeaker.load without edits
  const w4 = ana1.words[4];
  const edits = new Map([[`${w4.offset}:${skel(w4.orig)}`, 'מֹשֶׁה']]);
  const ana2 = analyze(paste, { edits });
  assert.equal(ana2.words[4].niq, 'מֹשֶׁה');
  assert.equal(ana2.words[4].src, SRC.EDIT);

  const s = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
  s.load([{ parts: [ana2.text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))], primaryParts: [false] }], { rate: 1, proVoice: 'daniel', phonikud: false, personal: true }, { title: 'paste' });
  const joined = s.queue.map(q => q.text).join(' ');
  assert.match(joined, /בָּ?רוּךְ הַשֵּׁם|ברוך הַשֵּׁם/);
  assert.match(joined, /אמר מֹשֶׁה לעם/);
  assert.doesNotMatch(joined, /אמר הַשֵּׁם לעם/);

  // Direct analyze() with mismatched skeleton edit drops and logs it in conflicts
  const mis = analyze('אמר משה לעם.', { edits: new Map([[1, 'הַשֵּׁם']]) });
  assert.equal(mis.words[1].niq, 'משה');
  assert.ok(mis.conflicts.some(c => c.reason === 'edit-mismatch' && c.k === 1));

  // Offset+skel key does not shift when text changes before the edited word
  const shifted = analyze('נוסף ' + paste, { edits });
  assert.equal(shifted.words[5].niq, 'משה');

  // Numerals expanding to multiple words before an edited word in paste mode do not shift the edit (Gemini m5)
  const pasteNum = 'פרק י"ב. ברוך השם שעזרני. אמר משה לעם.';
  const anaNum0 = analyze(pasteNum);
  const wNum = anaNum0.words.find(w => w.orig === 'משה');
  const anaNum = analyze(pasteNum, { edits: new Map([[`${wNum.offset}:${skel(wNum.orig)}`, 'מֹשֶׁה']]) });
  const sNum = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
  sNum.load([{ parts: [anaNum.text], primaryParts: [false] }], { rate: 1, proVoice: 'daniel', phonikud: false, personal: true }, { title: 'paste-num' });
  const joinedNum = sNum.queue.map(q => q.text).join(' ');
  assert.match(joinedNum, /פרק שְׁתֵּים עֶשְׂרֵה/);
  assert.match(joinedNum, /אמר מֹשֶׁה לעם/);
});

test('R3 B2: ipaGuard catches Tetragrammaton IPA shapes (Israeli + Chabad) and has 0 false positives on common יב/יו/יָוָן words', () => {
  for (const h of ['israeli', 'chabad']) {
    for (const name of ['יְהֹוָה', 'יְהוָה', 'יֱהֹוִה', 'יְהוִה']) {
      const ipa = textToIPA(name, { havara: h });
      assert.equal(ipaGuard(ipa), true, `${h} ${name} -> ${ipa}`);
    }
    for (const ok of ['יְבָרֶכְךָ', 'מַלְכוּת יָוָן', 'יֶבֶשׁ', 'יוֹבָב', 'יוֹבֵל', 'יְבָרֵךְ', 'יְבָרְכוּ', 'יְבָמָה', 'יְבַקֵּשׁ', 'יֵבָנֶה', 'יְהוּדָה', 'יִהְיֶה', 'יְהָבִי']) {
      const ipa = textToIPA(ok, { havara: h });
      assert.equal(ipaGuard(ipa), false, `${h} ${ok} -> ${ipa}`);
    }
  }
  assert.equal(ipaGuard('ʃema jehova ʔeχad'), true);
  assert.equal(ipaGuard('jəhova'), true);
  assert.equal(ipaGuard('jahve'), true);
});

test('R3 B3: divineGuard enforces right boundaries, context exclusions for ה׳, and valid יי prefixes/niqqud', () => {
  for (const safe of ["יום ה' פרשת וישב", "פרק ה'", "ה' טבת", 'ה\'תשפ"ז', "ה' תשפ\"ז", "פרקים ה', ו'", 'וְיַיִן יְשַׂמַּח', 'בַּבָּקָר וּבַצֹּאן וּבַיַּיִן', 'קוֹל בִּכְיִי', 'אַתְּ הֲיִי לְאַלְפֵי רְבָבָה', 'וויי', "הוי\"ה", "יְיֵדָע", "הַ'נשיא'"]) {
    const g = divineGuard(safe);
    assert.equal(g.guarded, 0, safe + ' -> ' + g.text);
    assert.equal(g.text, safe);
  }
  for (const name of ["ה' צבאות", "שמע ה' קולי", "בַּה׳", "לַה׳", 'שֶׁ"ה\' יִמְלֹךְ', "הַלְה' תִּגְמְלוּ", 'מִלַּיהֹוָה', "מצות יי':סליק", 'ב"יְהֹוָה"', 'ו״וה׳ יַגִּיהַּ', `"וּקְרָא בִשְׁמָא דַּה'"`, 'שֶׁ"מֵּה\' יָצָא']) {
    const g = divineGuard(name);
    assert.equal(g.guarded, 1, name);
    assert.match(g.text, /הַשֵּׁם/);
  }
});

test('R10/R11 B1: punctuation keeps verse numbers and the attested non-Name spellings intact', () => {
  for (const text of ["(ירמיהו כָּף גִּימֶל:ה')", "(צפניה בֵּית:ה׳)", "[שמות כ״ד:ה׳]", "(שמואל ב ה׳:כ״ד)",
    "תלמוד ירושלמי עבודה זרה בֵּית:ד׳:י׳", "כְּמוֹ 'מִלְּבַד'.", "עד אשר 'הוי\"ה', שהוא למעלה", 'היי לאלפי רבבה: בראשית כד, ס.']) {
    assert.equal(divineGuard(text).text, text);
  }
  assert.match(prepareSpeechForTTS('ד״ה וירד ה׳ תרמ״ג'), /וירד הַשֵּׁם/);
  assert.equal(divineGuard("(שם:ה')").text, '(שם:' + SAFE_NAME + ')');
  assert.equal(divineGuard("שָׁם'וְה' טוֹב").text, "שָׁם'וְ" + SAFE_NAME + ' טוֹב');
  assert.equal(divineGuard("(בראשית כָּף:יְהֹוָה)").text, '(בראשית כָּף:' + SAFE_NAME + ')');
  assert.equal(divineGuard("יום. ה׳ מָלַךְ").text, 'יום. ' + SAFE_NAME + ' מָלַךְ');
  assert.equal(divineGuard("ה׳! נִיסָן").text, SAFE_NAME + '! נִיסָן');
});

test('R3 G1/G2/M2/G3: textToIPA->gereshGuard catches וְד׳, analyze(lex) keeps K14 ?, safeNegationNiqqud preserves voclex אֵל & uses no אל heuristic', () => {
  const tr1 = [];
  textToIPA("וְד'", { trace: tr1 });
  assert.equal(gereshGuard(tr1).ok, false);
  const tr2 = [];
  textToIPA("וְ\"ד'", { trace: tr2 });
  assert.equal(gereshGuard(tr2).ok, false);
  for (const ok of ["ג'וּרְג'", "לַעְשֵׂר'", "'לחיות", "הֵא'", "מ'הָאַט", "תְּרִיבֵהוּ'", "אֵל'", 'בְּלִבִּי\'"']) {
    const tr = [];
    textToIPA(ok, { trace: tr });
    assert.equal(gereshGuard(tr).ok, true, ok);
  }

  // K14 '?' preserved when voclex points an unpointed interrogative sentence
  const lexQ = { uni: { מדוע: 'מַדּוּעַ', לא: 'לֹא', נשרף: 'נִשְׂרַף', הסנה: 'הַסְּנֶה' }, bi: {}, tri: {} };
  const aq = analyze('מדוע לא נשרף הסנה', { lex: lexQ });
  assert.equal(aq.text.endsWith('?'), true, aq.text);
  const aqPointed = analyze('מַדּוּעַ לֹא נִשְׂרַף הַסְּנֶה', { lex: lexQ });
  assert.equal(aqPointed.text.endsWith('?'), false, aqPointed.text);

  // safeNegationNiqqud: voclex אֵל and Phonikud אֶל/אַל preserved; unpointed אל uses no hand heuristic (PRO-TTS-NEGATION.md)
  const lexEl = { uni: { מי: 'מִי' }, bi: { 'מי אל': 'אֵל' }, tri: {} };
  assert.equal(analyze('מי אל', { lex: lexEl }).words[1].niq, 'אֵל');
  assert.equal(analyze('אל תירא', { phonikud: new Map([[0, 'אַל']]) }).words[0].niq, 'אַל');
  assert.equal(analyze('אל תעשה', { phonikud: new Map([[0, 'אֶל']]) }).words[0].niq, 'אֶל');
  assert.equal(analyze('אל משה', { phonikud: new Map([[0, 'אֵל']]) }).words[0].niq, 'אֶל');
  assert.equal(analyze('אל תירא').words[0].niq, 'אֶל');
  assert.equal(analyze('אל משה').words[0].niq, 'אֶל');
});

test('R3 M1/M3/G4/m1/m3: in-session 2-crash cap stops even with Piper, prepass abort+3000-char cap, setVoice serial, runSelfTest busy, suspect halves acc', async () => {
  const ls = mem();
  const created = [];
  const audioTone = (n = 4410) => Float32Array.from({ length: n }, (_, i) => Math.sin(i / 5) * 0.2);
  class FakeAudioContext {
    constructor() { this.state = 'running'; this.destination = {}; }
    resume() { return Promise.resolve(); }
    createBuffer(ch, len, sr) { return { len, sr, ch, copyToChannel() {}, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return { buffer: null, onended: null, connect() {}, start() { setTimeout(() => this.onended?.(), 5); }, stop() {} }; }
  }
  let phSentences = null, phTerminated = 0, blueInits = 0, crashBlueNow = false;
  const sentBodies = [], piperRequests = [];
  class FakeWorker {
    constructor(url) { this.url = String(url); this.onmessage = null; this.onerror = null; created.push(this.url); }
    postMessage(m) {
      queueMicrotask(() => {
        if (this.terminated) return;
        if (this.url.includes('phonikud-worker')) {
          if (m.type === 'init') {
            if (globalThis.__hangPhR3) return;
            this.onmessage?.({ data: { type: 'ready', ms: 5, threads: 2 } });
          } else if (m.type === 'run') {
            phSentences = (phSentences || []).concat(m.sentences);
            this.onmessage?.({ data: { type: 'result', id: m.id, out: m.sentences, ms: 5 } });
          }
        } else if (this.url.includes('piper-worker')) {
          if (m.type === 'init') this.onmessage?.({ data: { type: 'ready', ms: 5 } });
          else if (m.type === 'synth') {
            piperRequests.push(m);
            this.onmessage?.({ data: { type: 'audio', id: m.id, audio: audioTone(4410), sampleRate: 22050, ipa: 'x', ms: 5 } });
          }
        } else {
          if (m.type === 'init') { blueInits++; this.onmessage?.({ data: { type: 'ready', ms: 5, threads: 1, coi: false } }); }
          else if (m.type === 'synth') {
            sentBodies.push(m);
            if (crashBlueNow) { this.onerror?.({ message: 'oom' }); return; }
            this.onmessage?.({ data: { type: 'audio', id: m.id, audio: audioTone(4410), sampleRate: 44100, ipa: 'ʃalom', ms: 5, suspect: false, unknown: [] } });
          }
        }
      });
    }
    terminate() { this.terminated = true; if (this.url.includes('phonikud-worker')) phTerminated++; }
  }
  const fakeCaches = {
    open: async () => ({ match: async () => new Response('{}'), keys: async () => [], delete: async () => {} }),
    has: async () => false,
  };

  await withGlobals({ localStorage: ls, Worker: FakeWorker, AudioContext: FakeAudioContext, caches: fakeCaches, document: { baseURI: 'https://x/' }, __ttsPauseScale: 0 }, async () => {
    const waitUntil = async (fn, ms = 2000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 10)); };
    PiperSpeaker.ac = null;
    // 1. M1: with Piper installed, 1st BlueV3 crash falls back to Piper for chunk 0, 2nd crash stops session with pro-crashed (no 3rd BlueV3 load)
    workerCrashes.n = 0; terminateBlue('released'); blueInits = 0; crashBlueNow = true;
    const errs = [];
    const s = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError: c => errs.push(c) });
    s.load([{ parts: ['שלום עולם.'] }, { parts: ['דבר טוב.'] }, { parts: ['עוד משפט.'] }], { rate: 1, proVoice: 'daniel', phonikud: false });
    // Bypass preparation to exercise the final Piper fallback input, as in the review reproduction.
    s.queue[0].text = 'שם:יְהֹוָה';
    s.queue[0].acc = { primary: 'שם:יְהֹוָה' };
    s.play();
    await waitUntil(() => errs.length >= 1);
    assert.equal(workerCrashes.n, 2);
    assert.equal(blueInits, 2, 'must not spawn a 3rd BlueV3 worker after 2 crashes');
    assert.deepEqual(errs, ['pro-crashed']);
    assert.equal(s.fallbacks, 1);
    assert.equal(piperRequests[0].text, 'שם:' + SAFE_NAME);
    assert.equal(piperRequests[0].accents, null);
    assert.equal(piperRequests[0].guardNames, true);
    s.stop(true); crashBlueNow = false; workerCrashes.n = 0;

    for (const code of ['divine-ipa', 'geresh-bare']) {
      s.load([{ parts: ['שם:יְהֹוָה'] }], { rate: 1, proVoice: 'daniel' });
      s.i = 0;
      s.state = 'playing';
      s.fetchChunk = async () => { throw Object.assign(new Error(code), { code }); };
      await s.speakCurrent();
      assert.equal(errs.at(-1), 'pro-' + code);
      assert.equal(s.state, 'stopped');
      assert.equal(piperRequests.length, 1, 'a pronunciation rejection must not reach Piper');
    }
    delete s.fetchChunk;

    // R4 N4: a previously crashed entry is not confused with a new chunk at its old queue index.
    s.load([{ parts: ['שלום עולם.'] }, { parts: ['דבר טוב.'] }], { rate: 1, proVoice: 'daniel', phonikud: false });
    const crashed = s.queue[0];
    s.crashRetried.add(crashed.entry + ':' + crashed.text);
    s.queue.unshift({ ...s.queue[1] });
    await s.fetchChunk(0);
    await assert.rejects(s.fetchChunk(1), e => e.code === 'crashed');
    s.stop(true);

    // 2. G4: setVoice respects SERIAL_SWAP === false
    s.load([{ parts: ['שלום'] }], { rate: 1, proVoice: 'daniel', phonikud: true });
    s.setVoice('jonathan');
    assert.equal(s.gov.serial, false);

    // 3. m3: suspectChunk halves receive per-half pieceAcc (when Piper is unavailable)
    sentBodies.length = 0;
    const origFb = s.piperFallback;
    s.piperFallback = async () => null;
    const halfRes = await s.suspectChunk(
      { text: 'אחד שניים שלושה ארבעה', acc: { primary: 'אחד\u05AB שניים שלושה\u05AB ארבעה' } },
      { suspect: 'too-short' },
      async (t, acc) => { sentBodies.push({ t, acc }); return { audio: audioTone(2000), sampleRate: 44100, ipa: t, ms: 5, suspect: false }; }
    );
    s.piperFallback = origFb;
    assert.equal(halfRes.split, true);
    assert.equal(sentBodies[0].acc.primary, 'אחד\u05AB שניים');
    assert.equal(sentBodies[1].acc.primary, 'שלושה\u05AB ארבעה');

    // 4. M3: runPhonikud aborts on AbortSignal and ProSpeaker.pause() cancels pre-pass without loading BlueV3
    const ac = new AbortController();
    globalThis.__hangPhR3 = true; phTerminated = 0;
    const pr = runPhonikud(['שלום'], { signal: ac.signal, timeoutMs: 5000 });
    setTimeout(() => ac.abort(), 15);
    await assert.rejects(pr, e => e.code === 'phonikud-aborted');
    assert.ok(phTerminated >= 1);

    created.length = 0; terminateBlue('released');
    const spPre = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
    spPre.load([{ parts: ['שלום עולם'] }], { rate: 1, proVoice: 'daniel', phonikud: true, phonikudPrepass: true, settleMs: 0 });
    spPre.play();
    await waitUntil(() => created.some(u => u.includes('phonikud-worker')));
    spPre.pause();
    await new Promise(r => setTimeout(r, 30));
    assert.equal(created.some(u => u.includes('blue-worker')), false, 'pause during pre-pass must not load BlueV3');
    globalThis.__hangPhR3 = false;

    // 5. M3: pre-pass caps at PREPASS_MAX_CHARS (3000)
    phSentences = []; terminateBlue('released');
    const notices = [];
    const big = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError() {} });
    big.onNotice = m => notices.push(m);
    const seg = 'שלום '.repeat(250); // ~1250 chars per entry -> 4 entries = ~5000 chars
    big.load([{ parts: [seg] }, { parts: [seg] }, { parts: [seg] }, { parts: [seg] }], { rate: 1, proVoice: 'daniel', phonikud: true, phonikudPrepass: true, settleMs: 0 });
    big.play();
    await waitUntil(() => notices.some(n => n.includes('3,000')));
    assert.ok(phSentences.join('').length <= PREPASS_MAX_CHARS);
    assert.ok(notices.some(n => n.includes('3,000')));

    // 6. m1: runSelfTest refused while a speaker is playing
    await assert.rejects(runSelfTest(), e => e.code === 'playing');
    big.stop(true);
    PiperSpeaker.ac = null;
  });
});

test('R3 m2/G5/G6/L-b: CloudSpeaker empty audio fails cloud-empty, atomic reserveCloudUsage, isChromium, piper-play-failed mapping, bindProSettings resetCrashes & throwing storage, SW ASSETS exist, NOTICE §11', async () => {
  // CloudSpeaker: empty audio on non-empty text -> cloud-empty (never silent skip)
  const cloudErrs = [];
  class FakeCloudWorker {
    postMessage(m) {
      queueMicrotask(() => {
        if (m.type === 'synth') this.onmessage?.({ data: { type: 'audio', id: m.id, audio: new Float32Array(0), sampleRate: 24000 } });
      });
    }
  }
  const lsCloud = mem();
  lsCloud.setItem('pro-cloud-optin', JSON.stringify({ v: 'v1-2026-12-08' }));
  await withGlobals({ localStorage: lsCloud, Worker: FakeCloudWorker, AudioContext: function () { return { state: 'running', resume: async () => {} }; } }, async () => {
    const cs = new CloudSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError: c => cloudErrs.push(c) });
    cs.load([{ parts: ['שָׁלוֹם'] }], { rate: 1 });
    cs.play();
    for (let k = 0; k < 50 && !cloudErrs.length; k++) await new Promise(r => setTimeout(r, 10));
    assert.deepEqual(cloudErrs, ['cloud-empty']);
    cs.fail('piper-play-failed');
    assert.equal(cloudErrs[1], 'cloud-play-failed');
  });

  // ProSpeaker maps piper-play-failed -> pro-play-failed
  const proErrs = [];
  const ps = new ProSpeaker({ onSegment() {}, onState() {}, onEnd() {}, onError: c => proErrs.push(c) });
  ps.fail('piper-play-failed');
  assert.deepEqual(proErrs, ['pro-play-failed']);

  // cloud-worker atomic reserveCloudUsage: concurrent requests serialize & cap at 450,000
  const idbMap = new Map([['azure', { key: 'K'.repeat(25), region: 'westeurope' }], ['usage', { month: '2026-12', chars: 448000 }]]);
  let inTx = false;
  const fakeGetDb = async () => ({
    transaction() {
      if (inTx) throw new Error('concurrent readwrite overlap');
      inTx = true;
      let timer;
      const t = {
        oncomplete: null, onerror: null, onabort: null,
        abort() { clearTimeout(timer); inTx = false; queueMicrotask(() => t.onabort?.()); },
        objectStore() {
          return {
            get(k) { const rq = { result: undefined, onsuccess: null }; queueMicrotask(() => { rq.result = idbMap.get(k); rq.onsuccess?.(); }); return rq; },
            put(v, k) { idbMap.set(k, v); },
          };
        },
      };
      timer = setTimeout(() => { inTx = false; t.oncomplete?.(); }, 5);
      return t;
    },
  });
  const now = new Date('2026-12-08T00:00:00Z');
  await reserveCloudUsage(1500, fakeGetDb, now);
  assert.equal(idbMap.get('usage').chars, 449500);
  await assert.rejects(reserveCloudUsage(1000, fakeGetDb, now), e => e.code === 'cap');
  assert.equal(idbMap.get('usage').chars, 449500);

  idbMap.set('usage', { month: new Date().toISOString().slice(0, 7), chars: 0 });
  const out = await handleCloudMessage({ type: 'synth', text: 'ה’ אֵין', id: 1 }, {
    getDb: fakeGetDb,
    synthFn: args => azureSynth(args, async (_url, init) => {
      assert.equal(idbMap.get('usage').chars, init.body.length, 'reserve the serialized markup before sending');
      assert.match(init.body, /<phoneme .*הַשֵּׁם<\/phoneme>/);
      return { ok: true, arrayBuffer: async () => wav(2) };
    }),
  });
  assert.equal(out.type, 'audio');

  // isChromium ignores CriOS
  assert.equal(isChromium({ userAgent: 'Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36' }), true);
  assert.equal(isChromium({ userAgent: 'Mozilla/5.0 (iPhone) CriOS/120.0.0.0 Mobile/15E148 Safari/604.1' }), false);

  // bindProSettings AFTER_RELOAD resets crashes & handles throwing storage
  const throwStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  await withGlobals({ localStorage: throwStorage, Worker: function () {}, caches: {}, AudioContext: function () {}, document: { baseURI: 'https://x/' }, navigator: { userAgent: 'Chrome/120' } }, async () => {
    const fakeEl = { isConnected: true, disabled: false, hidden: false, textContent: '', value: 0, addEventListener() {} };
    const fakeRoot = { querySelector: s => ['#pro-st', '#pro-dl', '#pro-del', '#pro-test', '#pro-prog'].includes(s) ? { ...fakeEl } : null, addEventListener() {} };
    await bindProSettings(fakeRoot, { prefs: { ttsEngine: 'web' }, setPref() {}, toast() {} });
  });
  const crashLs = mem();
  crashLs.setItem(CRASH_KEY, JSON.stringify([{ ts: Date.now(), stage: 'blue-load', comp: 'pro' }, { ts: Date.now(), stage: 'blue-load', comp: 'pro' }]));
  crashLs.setItem('pro-selftest-after-reload', '1');
  await withGlobals({ localStorage: crashLs, Worker: function () {}, caches: {}, AudioContext: function () {}, document: { baseURI: 'https://x/' }, navigator: { userAgent: 'Chrome/120' } }, async () => {
    const fakeEl = { isConnected: true, disabled: false, hidden: false, textContent: '', value: 0, addEventListener() {} };
    const fakeRoot = { querySelector: s => ['#pro-st', '#pro-dl', '#pro-del', '#pro-test', '#pro-prog'].includes(s) ? { ...fakeEl } : null, addEventListener() {} };
    await bindProSettings(fakeRoot, { prefs: { ttsEngine: 'web' }, setPref() {}, toast() {} });
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(JSON.parse(crashLs.getItem(CRASH_KEY) || '[]'), []);
  });

  // L-b: every SW ASSETS entry exists on disk
  const sw = fs.readFileSync(path.join(root, 'site/sw.js'), 'utf8');
  const m = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  assert.ok(m);
  const assets = [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  assert.ok(assets.length > 50);
  for (const a of assets) {
    const rel = a === './' ? 'index.html' : a;
    assert.ok(fs.existsSync(path.join(root, 'site', rel)), 'SW ASSETS missing file: ' + a);
  }

  // NOTICE §11 states derived lexicon permission
  const notice = fs.readFileSync(path.join(root, 'site/voice/NOTICE.txt'), 'utf8');
  assert.match(notice, /11\. voclex\.json[\s\S]*permit a derived lexicon/);
});
