import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
const STUBS = {
  'shin-vav-lex.js': 'export const SHIN_VAV_LEX = {};',
  'unvocal-lex.js': 'export const applyUnvocalLex = w => w;',
  'tts-prep.js': "export const HASHEM = 'הַשֵּׁם'; export const hasWrittenName = () => false; export const rewriteWrittenNames = t => t; export function* pauseChunks(t){ yield { c: String(t), gap: 0.38 }; }",
  'divine-tts.js': 'export const prepareSpeechForTTS = h => String(h);',
  'tts-live-hl.js': 'export function* followPauseChunks(xs){ yield* xs; }',
  'voice-pitch.js': 'export const webPitch = () => 1; export const clampPitch = p => p;',
  'piper.js': "import { Speaker } from './tts.js'; export class PiperSpeaker extends Speaker {} export const floatToWavBlob = () => null; export const synthWithPiper = async () => { throw Object.assign(new Error('stub'), { code: 'no-piper' }); }; export const timbreFor = () => null; export const voiceStatus = async () => ({});",
  'pro-files.js': "export const PRO_PACK = {}; export const VOCLEX = { size: 0, url: 'x' }; export const PHONIKUD_VOCAB = { size: 0, url: 'x' }; export const PHONIKUD_MODEL = { size: 0, url: 'x' };",
  'voice-files.js': "export const VOICE_FILES = { ort: { size: 0, url: 'x' }, wasm: { size: 0, url: 'x' }, stress: { size: 0, url: 'voice/stress-he.json' } };",
  'pro-sha256.js': 'export class Sha256 {}',
  'blue-core.js': 'export const SR = 44100; export const seedOf = () => 1; export const createBlue = async () => ({});',
};
registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); }
    catch (e) {
      const name = spec.split('/').pop();
      if (e.code === 'ERR_MODULE_NOT_FOUND' && Object.hasOwn(STUBS, name) && ctx.parentURL?.includes('/site/js/'))
        return { url: new URL('./' + name, ctx.parentURL).href + '?stub', shortCircuit: true };
      throw e;
    }
  },
  load(url, ctx, next) {
    if (url.endsWith('?stub')) return { format: 'module', source: STUBS[new URL(url).pathname.split('/').pop()], shortCircuit: true };
    return next(url, ctx);
  },
});

const [g, a, t, guard] = await Promise.all(['g2p', 'analyzer', 'tts', 'pro-guard']
  .map(name => import(new URL('../site/js/' + name + '.js', import.meta.url))));
const D = JSON.parse(readFileSync(new URL('../site/voice/stress-he.json', import.meta.url), 'utf8'));
const ipa = (s, opt) => g.textToIPA(s, { data: D, ...opt });
const ch = (s, opt) => ipa(s, { havara: 'chabad', ...opt });

const originalExports = [
  [g, {
    object: ["ACCENTS", "FULLV", "HAVAROT", "LETTER_NAME", "NONSTRESS"],
    string: ["DAGESH", "HATAF_QAMATZ", "HATAMA", "HIRIQ", "HOLAM", "NACH", "PATAH", "QAMATZ", "QAMATZ_KATAN", "QUBUTS", "SEGOL", "SHVA", "SIN", "TSERE", "VSHVA"],
    function: ["accentStressMap", "accentWords", "fixShinVav", "ipaToIds", "letters", "markQamatzKatan", "markShvaNa", "milelStress", "normalize", "nuclei", "phonemizeLetters", "predictStress", "shinVavKey", "stressFromAccents", "stressKey", "textToIPA", "wordToIPA"],
  }],
  [a, {
    string: ["CONT_MARK"],
    object: ["CUT_KINDS", "SRC"],
    number: ["SEC_PER_PH"],
    function: ["alignPhonikud", "analyze", "approvedPrefix", "boundaryOK", "carryPrimary", "chooseCut", "clusters", "completePunct", "estSec", "isDivine", "isLocked", "isNasmach", "isNegation", "materVariants", "mergeNiqqud", "needsPhonikud", "niqqudLevel", "phonikudInput", "pointEinAffirmations", "projectMatres", "scriptPass", "skel", "splitChunk", "stripNiqqud", "vocLexLookup", "wins"],
  }],
  [t, {
    number: ["MIN_MS_PER_CHAR"],
    function: ["Speaker", "allHebrewVoices", "hebrewVoices", "isNetworkVoice", "onVoices", "pickVoice", "sectionHeadingFor", "ttsSupported", "waitForVoices"],
  }],
];
describe('exports-preserved', () => {
  for (const [mod, types] of originalExports) for (const [type, names] of Object.entries(types)) {
    for (const name of names) it(name, () => assert.equal(typeof mod[name], type));
  }
});

// Pre-edit capture on the partial bundle, in Israeli and Chabad order.
const baseline = [
  ["בְּרֵאשִׁית בָּרָא.","beʁeʃˈit baʁˈa.","beʁˈejʃis bˈoʁo."],
  ["וַיֹּאמֶר מֹשֶׁה אֶל הָעָם.","vajˈomeʁ moʃˈe ʔˈel haʔˈam.","vajˈojmeʁ mˈojʃe ˈel hˈoom."],
  ["וְהָאָרֶץ הָיְתָה תֹהוּ וָבֹהוּ.","vehaʔˈaʁets hajtˈa tˈohu vavˈohu.","vehoˈoʁets hˈojso sˈojhu vovˈojhu."],
  ["אוֹר וָחֹשֶׁךְ.","ʔˈoʁ vaχˈoʃeχ.","ˈojʁ voχˈojʃeχ."],
  ["וַיְהִי עֶרֶב וַיְהִי בֹקֶר.","vajhˈi ʔˈeʁev vajhˈi vˈokeʁ.","vajhˈi ˈeʁev vajhˈi vˈojkeʁ."],
  ["כָּל־הָאָרֶץ:","kˈol haʔˈaʁets.","kˈol hoˈoʁets."],
  ["מֶלֶךְ סֵפֶר נֶפֶשׁ קֹדֶשׁ.","mˈeleχ sˈefeʁ nˈefeʃ kˈodeʃ.","mˈeleχ sˈejfeʁ nˈefeʃ kˈojdeʃ."],
  ["דֶּרֶךְ וְשֶׁמֶן.","dˈeʁeχ veʃˈemen.","dˈeʁeχ veʃˈemen."],
  ["רוּחַ שָׁמַיִם וָאָרֶץ.","ʁˈuaχ ʃamˈajim vaʔˈaʁets.","ʁˈuaχ ʃomˈajim voˈoʁets."],
  ["אַרְצָה שָׁמַרְתָּ וְשָׁמַרְתָּ.","ʔˈaʁtsa ʃamˈaʁta veʃamaʁtˈa.","ˈaʁtso ʃomˈaʁto veʃomˈaʁto."],
  ["הוֹוֶה צִוִּיתִי מִצְוֺת.","hovˈe tsivˈiti mitsvˈot.","hˈojve tsivˈisi mˈitsvojs."],
  ["הָיָה הוֹוֶה וְיִהְיֶה.","hajˈa hovˈe vejihjˈe.","hˈojo hˈojve vejˈihje."],
  ["מִשּׁוּם מִכָּל.","miʃˈum mikˈol.","mˈiʃum mˈikol."],
  ["תּוֹרָה צִוָּה לָנוּ מֹשֶׁה.","toʁˈa tsivˈa lˈanu moʃˈe.","tˈojʁo tsˈivo lˈonu mˈojʃe."],
  ["שְׁמַע יִשְׂרָאֵל.","ʃemˈa jisʁaʔˈel.","ʃemˈa jisʁˈoejl."],
  ["יְהִי רָצוֹן.","jehˈi ʁatsˈon.","jehˈi ʁˈotsojn."],
  ["מוֹדֶה אֲנִי לְפָנֶיךָ.","modˈe ʔanˈi lefanˈeχa.","mˈojde anˈi lefonˈeχo."],
  ["עוֹשֶׂה שָׁלוֹם בִּמְרוֹמָיו.","ʔosˈe ʃalˈom bimʁomˈav.","ˈojse ʃˈolojm bimʁˈojmov."],
  ["טוֹב לְהֹדוֹת.","tˈov lehodˈot.","tˈojv lehˈojdojs."],
  ["עַל כֵּן נְקַוֶּה.","ʔˈal kˈen nekavˈe.","ˈal kˈejn nekˈave."],
  ["אָבִינוּ מַלְכֵּנוּ.","ʔavˈinu malkˈenu.","ovˈinu malkˈejnu."],
  ["שַׁבָּת שָׁלוֹם!","ʃabˈat ʃalˈom!","ʃˈabos ʃˈolojm!"],
  ["אֵין סוֹף בָּרוּךְ הוּא.","ʔˈejn sˈof baʁˈuχ hˈu.","ˈejn sˈojf bˈoʁuχ hˈu."],
  ["נֶפֶשׁ הַבְּהֵמִית.","nˈefeʃ habehemˈit.","nˈefeʃ habehˈejmis."],
  ["לִלְמֹד וּלְלַמֵּד.","lilmˈod ʔulelamˈed.","lˈilmojd ʔulelˈamejd."],
  ["חָכְמָה בִּינָה וָדַעַת.","χoχmˈa bˈina vadˈaʔat.","χˈoχmo bˈino vodˈaas."],
  ["מִצְוַת עֲשֵׂה.","mitsvˈat ʔasˈe.","mˈitsvas asˈej."],
  ["בֵּית דִּין.","bˈet dˈin.","bˈejs dˈin."],
  ["הַיּוֹם יוֹם רִאשׁוֹן.","hajˈom jˈom ʁiʃˈon.","hajˈojm jˈojm ʁˈiʃojn."],
  ["מַה טֹּבוּ אֹהָלֶיךָ.","mˈa tˈovu ʔohalˈeχa.","mˈa tˈojvu ojholˈeχo."],
  ["לָמָּה אַתָּה שׁוֹאֵל?","lˈama ʔatˈa ʃoʔˈel?","lˈomo ˈato ʃˈojejl?"],
  ["וּלְרוּחַ לְמַעַן.","ʔuleʁˈuaχ lemˈaʔan.","ʔuleʁˈuaχ lemˈaan."],
  ["דְּבֵיהּ וְלֵיהּ.","devˈej velˈej.","devˈej velˈej."],
  ["וַיָּשָׁב וַתָּשָׁב.","vajaʃˈav vataʃˈav.","vajˈoʃov vatˈoʃov."],
  ["הַכֹּל שֶׁזֶּה שֶׁלֹּא.","hakˈol ʃezˈe ʃelˈo.","hˈakojl ʃˈeze ʃˈeloj."],
  ["מִצְווֹת הַיּוֹם.","mitsvot hajˈom.","mˈitsvojs hajˈojm."],
  ["(רש\"י)","ʁˈeʃ ʃˈin jˈud","ʁˈejʃ ʃˈin jˈud"],
  ["כֵּן... לָמָּה?","kˈen... lˈama?","kˈejn... lˈomo?"],
  ["אָמַר: שָׁלוֹם.","ʔamˈaʁ. ʃalˈom.","ˈomaʁ. ʃˈolojm."],
];
const intended = new Map([
  ["וַיָּשָׁב וַתָּשָׁב.", ["vajˈaʃov vatˈaʃov.","vajˈoʃov vatˈoʃov."]], // A-1 lex and qamatz katan
  ["הַכֹּל שֶׁזֶּה שֶׁלֹּא.", ["hakˈol ʃezˈe ʃelˈo.","hakˈojl ʃezˈe ʃelˈoj."]], // A-2 article and relative prefixes
  ["מִצְווֹת הַיּוֹם.", ["mitsvˈot hajˈom.","mˈitsvojs hajˈojm."]], // A-3 vav merger
  ["(רש\"י)", [",ʁaʃˈi,",",ʁaʃˈi,"]], // A-6 and B-5 abbreviation in parentheses
  ["כֵּן... לָמָּה?", ["kˈen, lˈama?","kˈejn, lˈomo?"]], // B-5 medial ellipsis
  ["אָמַר: שָׁלוֹם.", ["ʔamˈaʁ, ʃalˈom.","ˈomaʁ, ʃˈolojm."]], // B-5 medial colon
]);
describe('baseline-regression', () => {
  for (const [s, ...old] of baseline) it(s, () => {
    assert.deepEqual([ipa(s), ch(s)], intended.get(s) ?? old);
  });
});

describe('A-1', () => {
  it('finds the four re-ordered lexicon entries', () => {
    for (const [w, k] of [['וַיָּשָׁב', 1], ['וַתָּשָׁב', 1], ['שָׁרְשׁוֹהִי', 1], ['וְשָׂכְלְתָנוּ', 0]]) {
      assert.deepEqual(g.predictStress(w, D), [k, 'lex']);
    }
  });
  it('resolves all qk letter positions after shva annotation', () => {
    assert.equal(Object.keys(D.qk).length, 662);
    for (const [word, positions] of Object.entries(D.qk)) {
      const L = g.markShvaNa(g.letters(word));
      assert.equal(g.qamatzKey(L), g.qamatzKey(word));
      g.markQamatzKatan(L, D);
      for (const i of positions) assert.ok(L[i].diac.includes(g.QAMATZ_KATAN), word);
    }
    assert.deepEqual(g.normConflicts(D), []);
  });
  it('normalization is idempotent and each data object is scanned once', () => {
    let scans = 0;
    const d = {};
    for (const name of ['exc', 'excForce', 'suf', 'lex', 'qk']) {
      const key = name === 'qk' ? g.qamatzKey : g.stressKey;
      const keys = Object.keys(D[name]).map(key);
      assert.deepEqual(keys.map(key), keys);
      d[name] = new Proxy(D[name], { ownKeys(o) { scans++; return Reflect.ownKeys(o); } });
    }
    for (let i = 0; i < 2; i++) {
      assert.deepEqual(g.normConflicts(d), []);
      assert.deepEqual(g.predictStress('וַתָּשָׁב', d), [1, 'lex']);
      assert.equal(scans, 5);
    }
  });
  it('keeps canonical hits on collisions, including array values and forced readings', () => {
    const raw = 'שָׁמַר', key = g.stressKey(raw);
    const d = { lex: { [raw]: 1, [key]: 0 }, qk: { [key]: [0], [raw]: [0] }, excForce: { [raw]: 1 } };
    assert.deepEqual(g.predictStress(key, { lex: d.lex }), [0, 'lex']);
    assert.deepEqual(g.normConflicts(d), [{ name: 'lex', key, original: raw, kept: 0, value: 1 }]);
    const trace = [];
    ipa(key, { data: d, trace });
    assert.equal(trace[0].src, 'excForce');
    assert.equal(trace[0].k, 1);
  });
  it('checks the fixed pre-edit 2,000 spelling sample (raw keys, including mark-order variants)', () => {
    const sample=[...new Set(['וַיָּשָׁב','וַתָּשָׁב','שָׁרְשׁוֹהִי','וְשָׂכְלְתָנוּ',...Object.keys(D.lex),...Object.keys(D.exc),...Object.keys(D.qk)])].slice(0,2000);
    const old = [
      '0001101010111001001111000101000011100111100111010111111000000110101001111111110110001111110000100110',
      '0000011101100111010100001111100001010001000010000000101111011211111011111111111110111100111101111111',
      '0001011111111011110010010011001111101010101111101110010111101010000000100002101000001000000100110100',
      '1111011101111100111110101100111111011000011000110001010011111000111000111111121200001111011111100111',
      '0111101011111101111110000311101111130111011001010111111100013100011111101100100010011001111001110101',
      '1101011001101111011003111110011110001111102110010111120111031101011011111111221011111111111111011110',
      '2110111001010110110001001000001010001111101101110010010110001010001100001101011101000101000110101001',
      '0110110101011101101010001110000111011110100000001011011110000111110010011001001111000110000000000010',
      '1110110001100000111101100011101101001101111011101000001011000010011000000111011100113111001111011000',
      '1111100011011010011101011010100010001010001101111101010011010011001010100001000111110010110011101011',
      '1001111110110110111101011001101101110101110000110000101110010111111111111111111001210010001110011010',
      '1111111000011011111110111111111111111121111111111112111111111111111111111111111111111111111111111111',
      '1111111111111111111111111111111111111212111111121121111111111111111111111111111111111111001100000000',
      '0111111111111100111111101100000000010000101000011000000000000011010111100000000000000000011111111111',
      '1111111111111111111111111111111111111111111111111111111111111111111000010000000010000000000000010011',
      '1010001110010000000000000100110101000000111000010010011000000110000000000000101000000000000000001000',
      '0100000000110000101010000000110001000000000000000000000001000000100000000000000000000000000001000000',
      '0000010000000000000011000000000000000000000000000110000001001101000010001000101110011010100011001010',
      '0000000100000100010010011000000001100100001100000000000000011000001110000000000001000000010001010000',
      '0000010010010000000000000000000001000101000010011110100000000000000000000000000000000000000000000000',
    ].join('');
    assert.equal(sample.length, 2000);
    assert.equal(old.length, sample.length);
    const changes = sample.filter((w, i) => g.predictStress(w, D)[0] !== Number(old[i]));
    assert.deepEqual(changes, ["וַיָּשָׁב","וַתָּשָׁב","שָׁרְשׁוֹהִי","וְשָׂכְלְתָנוּ","וַיָּשָׁב","וַתָּשָׁב","שָׁרְשׁוֹהִי","וְשָׂכְלְתָנוּ","יַחֲשָׁב"]);
  });
});

describe('A-2', () => {
  it('keeps article and relative prefixes unstressed', () => {
    const words = 'הַכֹּל שֶׁהוּא שֶׁזֶּה שֶׁלֹּא שֶׁכֵּן';
    assert.equal(ch(words), 'hakˈojl ʃehˈu ʃezˈe ʃelˈoj ʃekˈejn');
    assert.equal(ipa(words), 'hakˈol ʃehˈu ʃezˈe ʃelˈo ʃekˈen');
    assert.equal(ch('הָיָה מִשּׁוּם מִכָּל'), 'hˈojo mˈiʃum mˈikol');
  });
  it('liturgical register and explicit primary protection are opt-in', () => {
    const words = 'תּוֹרָה שָׁלוֹם שַׁבָּת';
    assert.equal(ch(words), 'tˈojʁo ʃˈolojm ʃˈabos');
    assert.equal(ch(words, { register: 'liturgical' }), 'tojʁˈo ʃolˈojm ʃabˈos');
    for (const register of ['biblical', 'prose']) assert.equal(ch(words, { register }), ch(words));
    assert.equal(ipa(words, { register: 'liturgical' }), ipa(words));
    const accents = { primary: 'תּוֹרָ֫ה' };
    assert.equal(ch('תּוֹרָה', { accents }), 'tˈojʁo');
    assert.equal(ch('תּוֹרָה', { accents, milelKeepsPrimary: true }), 'tojʁˈo');
  });
});

describe('A-3', () => {
  it('carries one stress across vav and shin mergers', () => {
    for (const word of ['מִצְווֹת', 'מִצְוֺת']) {
      assert.equal(g.wordToIPA(word, 0, D), 'mitsvˈot');
      assert.equal(g.wordToIPA(word, 0, D, { havara: 'chabad' }), 'mitsvˈojs');
    }
    for (const w of ['ו֫וֹ', 'ווֹ֫', 'ו֫וֹ֫']) assert.equal(g.phonemizeLetters(g.letters(w)), 'vˈo');
    for (const w of ['שַׂ֫ש', 'שַׂש֫', 'שַׂ֫ש֫']) assert.equal(g.phonemizeLetters(g.letters(w)), 'sˈa');
    assert.equal(ipa('הוֹוֶה צִוִּיתִי וּ רוּחַ'), 'hovˈe tsivˈiti ʔˈu ʁˈuaχ');
  });
});

describe('A-4', () => {
  it('retains maqaf information only for optional deaccenting', () => {
    const words = 'כָּל־הָאָרֶץ';
    assert.equal(ipa(words), 'kˈol haʔˈaʁets');
    assert.equal(ipa(words, { deaccent: false }), ipa(words));
    assert.equal(ipa(words, { deaccent: true }), 'kol haʔˈaʁets');
    assert.equal(ipa('וְעַל אֶת עִם אֶל שֶׁל כָּל, לֹא־תַעֲשֶׂה', { deaccent: true }).split(' ').slice(0, 7).join(' '),
      'veʔal ʔet ʔim ʔel ʃel kˈol, lˈo');
    for (const word of ['הַשֵּׁם', 'אֱלֹקִים', 'השם', 'אֵל', 'לֹא', 'שֶׁלֹּא', "ה'"]) {
      assert.equal(ipa(word + '־שָׁלוֹם', { deaccent: true }), ipa(word + '־שָׁלוֹם'), word);
    }
  });
});

const rabbinic = [
  'תִּקְּנוּ נִכְנְסוּ נָהֲגוּ',
  'מַשֶּׂגֶת מִתְפַּשֶּׁטֶת מְקַיֶּמֶת קוֹדֶמֶת נוֹהֶגֶת קַיֶּמֶת וְקַיֶּמֶת הַמְּקַיֶּמֶת הַקּוֹדֶמֶת הַנּוֹהֶגֶת הַמִּתְפַּשֶּׁטֶת הַמַּשֶּׂגֶת מְסֻיֶּמֶת מְסַיֶּמֶת מִסְתַּיֶּמֶת מִתְקַיֶּמֶת מְרַחֶמֶת נִרְשֶׁמֶת נֶעֱלֶמֶת מְרַמֶּזֶת שׁוֹפֶטֶת עֵסֶק הָעֵסֶק רֶמֶז תֹּקֶף בְּתֹקֶף תּוֹקֶף הֵיכָן מֵהֵיכָן לָמָה אֵלּוּ כַּמָּה אֲפִלּוּ אֲפִילּוּ וַאֲפִילּוּ כְּאִלּוּ כְּאִילּוּ אִלּוּ וְאִלּוּ וְהִגִּיעָנוּ כָּתַבְתָּ תַּנְיָא דַּוְקָא דַּיְקָא',
];
const gold = [
  'וְשָׂכְלְתָנוּ הַכֹּל שֶׁהוּא שֶׁזֶּה שֶׁלֹּא שֶׁכֵּן הוֹוֶה מִצְווֹת מִצְוֺת וּ מִשּׁוּם מִכָּל תּוֹרָה שָׁלוֹם שַׁבָּת מֹשֶׁה הָיָה הֵם הוּא כָּל אוֹר יוֹם שְׁמַע יִשְׂרָאֵל בְּרֵאשִׁית בָּרָא יְהִי רָצוֹן אֲנִי עוֹשֶׂה יָדוֹ עוֹלָם עֲבוֹדָה צַדִּיקִים בֵּינוֹנִים רְשָׁעִים לִקּוּטֵי אֲמָרִים תּוֹרַת אַהֲבַת מַמָּשׁ חֲסִידוּת מִצְוַת עֲשֵׂה וְשָׁמַרְתָּ דְּבֵיהּ וְלֵיהּ' + ' ' + rabbinic[0],
  'וַיָּשָׁב וַתָּשָׁב שָׁרְשׁוֹהִי מֶלֶךְ סֵפֶר נֶפֶשׁ קֹדֶשׁ דֶּרֶךְ שֶׁמֶן אֶרֶץ הָאָרֶץ עֶרֶב בֹּקֶר מַיִם שָׁמַיִם עֵינַיִם יָדַיִם רַגְלַיִם שְׁנַיִם שְׁתַּיִם פַּעַם פַּעֲמַיִם רוּחַ וּלְרוּחַ כֹּחַ שָׂמֵחַ פָּתוּחַ מִזְבֵּחַ לְמַעַן אַרְצָה הַבַּיְתָה מִצְרַיְמָה שָׁמַרְתָּ אָמַרְתָּ צִוִּיתִי וַיֹּאמֶר וַיֵּלֶךְ לָמָּה תֹהוּ וָבֹהוּ חֶסֶד דַּעַת פֶּרֶק שֵׂכֶל חֵלֶק חֹדֶשׁ' + ' ' + rabbinic[1],
];
const chabadGold = [
  'הַכֹּל שֶׁהוּא שֶׁזֶּה שֶׁלֹּא שֶׁכֵּן אוֹר הוּא אֲנִי הֵם כָּל יוֹם שְׁמַע יְהִי וּ דְּבֵיהּ וְלֵיהּ',
  'מֶלֶךְ סֵפֶר נֶפֶשׁ קֹדֶשׁ אֶרֶץ רוּחַ תּוֹרָה שָׁלוֹם שַׁבָּת מֹשֶׁה הָיָה הוֹוֶה מִצְווֹת מִצְוֺת מִשּׁוּם מִכָּל הַבַּיְתָה שָׁמַיִם רָצוֹן עוֹלָם יִשְׂרָאֵל תּוֹרַת חֲסִידוּת הָאָרֶץ וַיֹּאמֶר צִוִּיתִי שָׁמַרְתָּ אַרְצָה',
];

// Original raw-key predictor for the polysyllabic A-5 fixtures.
function previousPrediction(w, maps) {
  const key = g.stressKey(w);
  for (const name of ['excForce','exc','lex']) if (key in maps[name]) return maps[name][key];
  const parts = key.match(/[א-ת][^א-ת]*/g);
  for (let n = Math.min(D.maxn, parts.length); n > 0; n--) {
    const suffix = parts.slice(-n).join('');
    if (suffix in maps.suf) return maps.suf[suffix];
  }
  return 0;
}

describe('A-5', () => {
  it('uses each extra exception only below explicit exceptions', () => {
    const normalized = {};
    for (const name of ['excForce','exc','lex','suf']) {
      normalized[name] = Object.fromEntries(Object.entries(D[name]).map(([w, k]) => [g.stressKey(w), k]));
    }
    assert.ok(rabbinic.join(' ').split(' ').length >= 40);
    for (const [k, forms] of rabbinic.entries()) for (const word of forms.split(' ')) {
      assert.notEqual(previousPrediction(word, D), k, word);
      assert.notEqual(previousPrediction(word, normalized), k, word);
      const trace = [];
      ipa(word, { trace });
      assert.deepEqual([trace[0].k, trace[0].src], [k, 'extraExc'], word);
      assert.equal(trace[0].ipa.split('ˈ')[1].match(/[aeiou]/g).length, k + 1);
    }
    assert.deepEqual(g.predictStress('תַּנְיָא', { exc: { 'תַּנְיָא': 0 } }), [0, 'exc']);
  });
  for (const [havara, labels, minimum] of [['israeli', gold, .97], ['chabad', chabadGold, .95]]) {
    it(havara + ' stress on the emitted vowel', () => {
      const seen = new Set(), misses = [];
      for (const [k, forms] of labels.entries()) for (const word of forms.split(' ')) {
        assert.ok(!seen.has(g.stressKey(word)), word);
        seen.add(g.stressKey(word));
        assert.ok(g.nuclei(word).length, word);
        const actual = ipa(word, { havara });
        assert.equal(actual.split('ˈ').length, 2, word);
        assert.match(actual, /ˈ[aeiou]/, word);
        if (actual.split('ˈ')[1].match(/[aeiou]/g).length !== k + 1) misses.push([word, actual]);
      }
      console.log(havara, seen.size - misses.length, '/', seen.size, 'misses', misses);
      if (havara === 'israeli') assert.ok(seen.size >= 120);
      assert.ok(1 - misses.length / seen.size >= minimum);
    });
  }
});

describe('A-6', () => {
  const keys = ["רש\"י","רמב\"ם","רמב\"ן","ע\"ש","וכו'","ז\"ל","אדמו\"ר","נ\"ע","ע\"ה","כמ\"ש","ד\"ה","חז\"ל","אעפ\"כ","עכ\"פ","רז\"ל","אע\"פ","משא\"כ","כיו\"ב","אח\"כ","ג\"כ","ע\"י","ע\"פ","ע\"כ","ע\"ד","כ\"כ","ב\"ד","יו\"ט","ר\"ח","ת\"ח","שו\"ע"];
  for (const havara of ['israeli', 'chabad']) it(havara + ': one safe trace group per abbreviation', () => {
    for (const key of keys) for (const token of [key, key.replace('"', '״').replace("'", '׳')]) {
      const trace = [];
      const actual = ipa(token, { havara, trace });
      assert.equal(trace.length, 1);
      assert.equal(trace[0].src, 'abbr', token);
      assert.equal(trace[0].ipa, actual);
      assert.equal(guard.ipaGuard(actual, trace), false);
      assert.doesNotThrow(() => guard.assertSafeIPA(actual, trace));
    }
    const trace = [];
    ipa(keys.join(' '), { trace, havara });
    assert.equal(trace.length, keys.length);
  });
  it('recognizes pointed spellings and leaves protected tokens alone', () => {
    assert.equal(ipa('רש"י רַשִׁ״י רמב"ם רמב"ן'), 'ʁaʃˈi ʁaʃˈi ʁambˈam ʁambˈan');
    assert.equal(ch('אדמו"ר'), 'admˈojʁ');
    assert.equal(ipa('כמ"ש אעפ"כ עכ"פ'), 'kmo ʃekatˈuv ʔaf ʔal pi χˈen kol pˈanim');
    assert.equal(ipa("וכו'"), 'veχulˈej');
    const trace = [];
    ipa('ב"ה ה׳ הקב"ה ב"ש השם אלקים', { trace });
    assert.ok(trace.every(x => x.src !== 'abbr'));
  });
});

describe('A-7', () => {
  it('marks prefix shva once', () => {
    for (const [word, i] of [['וּלְרוּחַ', 1], ['לְמַעַן', 0]]) {
      const L = g.markShvaNa(g.markShvaNa(g.letters(word)));
      assert.equal(L[i].all.split(g.VSHVA).length, 2);
    }
    assert.equal(ipa('וּלְרוּחַ לְמַעַן'), 'ʔuleʁˈuaχ lemˈaʔan');
  });
});
describe('A-8', () => {
  it('keeps Aramaic -ej after prefixes', () => {
    for (const word of ['דְּבֵיהּ', 'וְלֵיהּ']) {
      assert.match(ipa(word), /ej$/);
      assert.match(ch(word), /ej$/);
    }
  });
});

const labels = [
  ['verse', 4, 'סוף פסוק׃', 'סיום׃”', 'דבר׃)'],
  ['question', 4, 'מה קרה?', '“איך היה?”', 'מדוע כך?״', 'מתי יבוא?]'],
  ['exclamation', 4, 'שלום!', 'הקשב!”', 'שמחה גדולה!)'],
  ['period', 4, 'תודה רבה.', '“אמר כך.”', 'סוף הטקסט."]'],
  ['ellipsis', 3, 'הוא חשב…', 'והנה...', 'רק רגע…|המשיך', 'היה...|ועוד'],
  ['semicolon', 3, 'דבר ראשון;', 'דבר שני;”'],
  ['colonQuote', 3, 'אמר:|"כן', 'כתוב:|״כאן', 'שאל:|“מי', 'פתח:|„שם'],
  ['colon', 3, 'לאמר:', 'דיבר:|הבא', 'פתח:|ואמר'],
  ['dash', 2, 'יש —', 'אין–', 'אמר -'],
  ['aside', 2, '(ראה שם)', '[עיין כאן]', 'המשך|(הערה', 'המשך|[מראה'],
  ['comma', 2, 'שלום,', 'כאן,”', 'היום,'],
  ['etnachta', 3, 'סוף תְה֑וֹם', 'מִלָּה֒', 'וַיְמָאֵ֓ן', 'שִׁ֫ירָ֥ה'],
  ['weak', 1, 'תֹ֙הוּ֙', 'וָבֹ֔הוּ', 'וְחֹ֖שֶׁךְ', 'וְהָאָ֗רֶץ', '֠מלה'],
  ['tech', 0, 'ללא סימן', 'פרק ב.|סעיף', 'ערך 3.14', 'מלה-','קָ֫מָה','תְה֑וֹם מלה'],
];
describe('B-1', () => {
  for (const [endPunct, brk, ...cases] of labels) it(endPunct, () => {
    for (const x of cases) {
      const [s, next = ''] = x.split('|');
      assert.deepEqual(a.boundaryOf(s, next), {
        brk, endPunct, cue: brk >= 4 ? '' : ',', final: brk >= 4 || (endPunct === 'ellipsis' && !next),
      }, x);
    }
  });
  it('uses immutable pause units, ordered durations and sentence floors', () => {
    for (const obj of [a.BRK, a.BRK_OF, a.PAUSE_MS]) assert.ok(Object.isFrozen(obj));
    assert.deepEqual(['tech','comma','semicolon','period','paragraph'].map(endPunct => a.pauseMsFor({ endPunct })), [30,150,270,380,650]);
    for (const [endPunct, base] of Object.entries(a.PAUSE_MS)) {
      const b = { endPunct };
      assert.equal(a.pauseMsFor(b, { scale: 0 }), 0);
      assert.ok(a.pauseMsFor(b, { rate: 2 }) < base);
      if (a.BRK_OF[endPunct] >= 4) {
        assert.ok(a.pauseMsFor(b, { rate: 2 }) >= .6 * base);
        assert.equal(a.pauseMsFor(b, { rate: 9 }), .6 * base);
      }
    }
  });
});
const genesis = 'וְהָאָ֗רֶץ הָיְתָ֥ה תֹ֙הוּ֙ וָבֹ֔הוּ וְחֹ֖שֶׁךְ עַל־פְּנֵ֣י תְה֑וֹם';
const kind = a.CUT_KINDS.LONG_CLAUSE;
describe('B-2', () => {
  it('detects every sign in any position', () => {
    for (const [level, codes] of [[4,[0x5c3]], [3,[0x591,0x592,0x593]], [2,[0x594,0x595,0x596]],
      [1,[0x597,0x599,0x59b,0x5ae,0x59c,0x59e,0x5a1,0x5a0]], [-1,[0x5a3,0x5a4,0x5a5,0x5a6,0x5a7,0x5a8,0x5a9,0x5aa]]]) {
      for (const code of codes) {
        const m = String.fromCharCode(code);
        assert.deepEqual(a.accentBreaks([m + 'מלה', 'מ' + m + 'לה', 'מלה' + m]), [level, level, level]);
      }
    }
    assert.deepEqual(a.accentBreaks(['קָ֫מָה', 'קָ֫מָ֥ה', 'בית־']), [0,3,-1]);
    const w = genesis.split(' ');
    assert.deepEqual(a.accentBreaks(w), [1,-1,1,2,2,-1,3]);
    assert.equal(a.boundaryOK(w, 1), false);
    assert.equal(a.boundaryOK([w[2], 'משהו'], 0), true);
    assert.equal(a.boundaryOK(w, 2), false);
    assert.equal(a.chooseCut(['גדול֑', 'קטן֔', 'המשך.'], 0, 1, kind, { target: .5 }).at, 0);
  });
  it('protects prefixed pairs, negations, constructs, maqaf and Divine Names', () => {
    for (const pair of ['תהו ובהו','ברוך הוא','הקדוש ברוך','אין סוף','ברוך שם','כבוד מלכותו','לעולם ועד',
      'עולם הבא','עולם הזה','סטרא אחרא','נפש האלקית','נפש הבהמית','יראת שמים','לא תעשה','מצות עשה',
      'וּכְבוֹד מַלְכוּתוֹ','אינו יכול','תורת משה','בית־ דין',"ה' צְבָאוֹת","(ה' צְבָאוֹת)",'אל שדי','אלקי ישראל']) {
      assert.equal(a.boundaryOK(pair.split(' '), 0), false, pair);
    }
  });
  it('inserts accent commas only on request, at legal boundaries', () => {
    const s = 'ראשון שני שלישי֑ רביעי חמישי ששי שביעי';
    const opt = { accentCommas: true };
    assert.equal(a.completePunct(s), s);
    assert.equal(a.analyze(s, opt).text, s.replace('֑', '֑,'));
    assert.equal(a.completePunct(a.completePunct(s, opt), opt), a.completePunct(s, opt));
    assert.equal(a.completePunct('אחד שני֑ שלישי', opt), 'אחד שני֑ שלישי');
    assert.doesNotMatch(a.completePunct(s.replace('שלישי֑ רביעי', 'אלקי֑ ישראל'), opt), /,/);
  });
});

describe('B-3', () => {
  it('widens through Genesis 1:2 and keeps the paired words', () => {
    const p = a.splitChunk(genesis, { opening: 0, target: 1.5 });
    assert.equal(p.length, 2);
    assert.ok(p[0].text.endsWith('תֹ֙הוּ֙ וָבֹ֔הוּ'));
    assert.deepEqual(p.map(x => x.endPunct), ['weak', 'etnachta']);
    assert.equal(p[1].whole, undefined);
  });
  it('keeps headings, internal sentence marks and continuation metadata', () => {
    assert.deepEqual(a.splitChunk('פרק א', { heading: true }), [
      { text: 'פרק א', final: true, kind: 'HEADING', endPunct: 'heading', brk: 6, cue: '' },
    ]);
    for (const mark of ['.', '!', '?', '׃', ',', ':', ';']) {
      const head = 'הגיע הקיץ הגדול' + mark;
      const p = a.splitChunk(head + ' ובערב יצאו הילדים לטיול ארוך.', { opening: 0, target: 1.5 });
      assert.deepEqual(p[0], { text: head.replace(/[,;:]$/, ''), kind: 'PHRASE_OPEN', ...a.boundaryOf(head, 'ובערב') });
      assert.equal(p.at(-1).brk, 4);
    }
    const q = 'האם ראית את הילד, כשיצאת לדרך, לפני שהגעת לבית, אחרי הגשם הגדול?';
    for (const word of ['האם','אולי']) {
      const p = a.splitChunk(q.replace('האם', word), { opening: 0, target: 1.5 });
      assert.ok(p.length >= 3);
      assert.equal(p.at(-2).cue, word === 'האם' ? '?' : ',');
      assert.ok(p.slice(0,-2).every(x => x.cue === ','));
    }
  });
  it('uses the phoneme clock and a bounded fallback on long unhinted runs', () => {
    const s = Array(80).fill('לימודים').join(' ');
    const fast = a.splitChunk(s), slow = a.splitChunk(s, { secPerPh: .11 });
    assert.ok(fast.length > 1 && slow.length > fast.length);
    assert.ok(slow.every(p => p.brk === 0 && a.estSec(p.text, 1, .11) <= 18));
    assert.equal(slow.map(p => p.text).join(' '), s);
    assert.ok(a.splitChunk(Array(50).fill('לא').join(' '))[0].whole);
  });
  // A bare quote is a tier-0 cut but has no spoken punctuation in BRK_OF.
  // Measure that separate stress case alongside normally punctuated dialogue.
  for (const dialogue of ['punctuated', 'bare']) it('seed 272, 2,000 passages with ' + dialogue + ' quotes', () => {
    let seed = 272;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    const pick = xs => xs[Math.floor(random() * xs.length)];
    const units = ['לא תעשה', 'אֵין סוֹף', 'בֵּית־דִּין', 'תּוֹרַת מֹשֶׁה', "ה' צְבָאוֹת", '“אמר כך היום”', 'הָיְתָ֥ה שמחה', 'תֹ֙הוּ֙ וָבֹ֔הוּ'];
    const stats = { passages: 0, pieces: 0, cuts: 0, tech: 0, forbidden: 0, loss: 0, long: 0, orphan: 0 };
    for (let run = 0; run < 2000; run++) {
      const words = [], blocked = new Set();
      const length = 28 + Math.floor(random() * 35);
      const plainAt = Math.floor(random() * length);
      for (let j = 0; j < length; j++) {
        const unit = j === plainAt ? Array.from({ length: 30 }, () => pick(['הלך','מצא','למד','חשב','שמע','ראה','אמר','כתב'])) : pick(units).split(' ');
        for (let i = 1; i < unit.length && j !== plainAt; i++) blocked.add(words.length + i);
        if (dialogue === 'punctuated' && unit[0].startsWith('“')) {
          if (words.length && !/[,;:.!”]$/.test(words.at(-1))) words[words.length - 1] += ':';
          unit[unit.length - 1] = 'היום!”';
          words.push(...unit);
          continue;
        }
        words.push(...unit);
        if (j === length - 1) words[words.length - 1] += pick(['.', '?', '׃', '', ';']);
        else if (random() < .33) words[words.length - 1] += pick([',', ';', ':', '.']);
      }
      const s = words.join(' '), rate = pick([.9, 1, 1.1]);
      const pieces = a.splitChunk(s, { rate });
      stats.passages++;
      stats.pieces += pieces.length;
      let offset = 0;
      const joined = [];
      for (const [i, p] of pieces.entries()) {
        const duration = a.estSec(p.text, rate);
        offset += p.text.split(' ').length;
        if (duration > 18) stats.long++;
        if (i + 1 < pieces.length) {
          stats.cuts++;
          if (blocked.has(offset) || !a.boundaryOK(words, offset - 1)) stats.forbidden++;
          if (p.brk === 0) stats.tech++;
        } else if (duration < 1.5 && p.brk < 4) stats.orphan++;
        const removed = i + 1 < pieces.length ? words[offset - 1].match(/[,;:]$/)?.[0] || '' : '';
        joined.push(p.text + removed);
      }
      if (joined.join(' ') !== s) stats.loss++;
    }
    console.log('stats', dialogue, JSON.stringify(stats));
    for (const key of ['forbidden','loss','long','orphan']) assert.equal(stats[key], 0, key);
    assert.ok(stats.tech / stats.cuts <= .03);
  });
});

describe('B-4', () => {
  it('balances head durations, penalizes orphans and breaks ties towards later cuts', () => {
    const words = ['מילה,','מילה,','מילה,','מילה,','מילה'];
    const secPerPh = 1 / (4 * 1.45);
    const pick = (target, ws = words) => a.chooseCut(ws, 0, 3, kind, { target, secPerPh });
    assert.deepEqual(pick(2), { at: 1, tier: 0, kind });
    assert.equal(pick(2.5).at, 2);
    assert.equal(pick(4).at, 2);
    assert.equal(pick(4, [...words.slice(0, 4), 'מילה.']).at, 3);
    assert.equal(a.chooseCut(['הגיע','כי','רצה'], 0, 0, kind).tier, 1);
    assert.throws(() => a.chooseCut(words, 0, 3, 'unknown'));
  });
  it('recognizes punctuation, closing quotes and opening delimiters', () => {
    for (const p of ',;:.?!׃—–)]"”״') assert.equal(a.chooseCut(['הלך' + p,'הביתה.'], 0, 0, kind).tier, 0);
    for (const p of '(["“') assert.equal(a.chooseCut(['הלך', p + 'הביתה.'], 0, 0, kind).tier, 0);
    assert.equal(a.chooseCut(['“הלך,','וחזר,”','שלום.'], 0, 0, kind), null);
  });
});

describe('B-5', () => {
  it('distinguishes medial from terminal punctuation', () => {
    assert.match(ipa("וַיְדַבֵּר ה' אֶל מֹשֶׁה לֵּאמֹר: דַּבֵּר"), /lemˈoʁ, dabˈeʁ$/);
    for (const mark of [':', '…', '...']) assert.equal(ipa('כֵּן' + mark), 'kˈen.');
    for (const mark of [':', '…', '...', ';', ' –', ' —', ' -']) assert.equal(ipa('כֵּן' + mark + ' לָמָּה?'), 'kˈen, lˈama?');
    assert.equal(ipa('כֵּן׃'), 'kˈen.');
    assert.match(ipa('(בְּרֵאשִׁית א, א)'), /^,beʁeʃˈit.*,$/);
    assert.equal(ipa('[(שָׁלוֹם)],'), ',ʃalˈom,');
  });
  it('preserves geresh and internal gershayim', () => {
    const trace = [];
    assert.equal(ipa("ה'", { trace }), 'hˈe');
    assert.equal(trace[0].raw, "ה'");
    assert.equal(ipa('רש״י'), 'ʁaʃˈi');
    assert.equal(ipa('וכו׳'), ipa("וכו'"));
  });
});

describe('B-6', () => {
  it('limits questions to eligible unpointed openings and puts them inside quotes', () => {
    for (const opener of ['וכי','מאי','אמאי','היאך','בשלמא','מדוע','האם']) {
      for (const mark of ['', '.']) assert.equal(a.completePunct(opener + ' אמר כך' + mark), opener + ' אמר כך?');
      assert.equal(a.completePunct('“' + opener + ' אמר כך.”'), '“' + opener + ' אמר כך?”');
    }
    for (const sentence of ['מַאי אמר כך', 'מאי אמר֣ כך', 'מאי טעמא', 'מה טובו', 'מי נח', 'מה טובו אהליך', 'מי נח כאן']) {
      assert.equal(a.completePunct(sentence), sentence);
    }
    for (const mark of ['׃','…','...',',',';',':','!','?','?”']) {
      const s = 'האם אמר כך' + mark;
      assert.equal(a.completePunct(s), s);
    }
  });
  it('is idempotent across all boundary and baseline fixtures', () => {
    for (const s of [...labels.flatMap(x => x.slice(2).map(y => y.split('|')[0])), ...baseline.map(x => x[0]),
      'האם אמר כך.” מאי עשה הילד.', 'האם הילד ראה אבל לא הבין', 'האם כעת ברור...', genesis]) {
      const once = a.completePunct(s);
      assert.equal(a.completePunct(once), once, s);
      assert.doesNotMatch(once, /(?:\.\.|[,;])\?/);
    }
  });
});

describe('B-7', () => {
  it('starts at the requested occurrence without changing defaults', () => {
    const primary = 'קָ֫מָה ב ג ד קָמָ֫ה';
    assert.equal(a.carryPrimary(primary, 'קָמָה'), 'קָ֫מָה');
    assert.equal(a.carryPrimary(primary, 'קָמָה', { fromWord: 4 }), 'קָמָ֫ה');
  });
});
describe('B-8', () => {
  it('protects locked readings against either supported edit key', () => {
    for (const key of [0, '0:השם']) {
      const r = a.analyze('השם', { edits: new Map([[key,'הַשָּׁם']]) });
      assert.equal(r.text, 'הַשֵּׁם');
      assert.equal(r.words[0].src, a.SRC.EDIT);
    }
    assert.equal(a.analyze('שלום', { edits: new Map([[0,'שָׁלוֹם']]) }).text, 'שָׁלוֹם');
  });
});
describe('B-9', () => {
  it('keeps legacy gap arithmetic and otherwise uses classified pauses', () => {
    assert.equal(t.pauseSeconds({ gap: .38, endPunct: 'question' }, 1.3, .8), .38 * .8 / 1.3);
    assert.equal(t.pauseSeconds({ gap: 0, endPunct: 'colon' }), .225);
    assert.equal(t.pauseSeconds({ endPunct: 'period' }, 2), a.pauseMsFor({ endPunct: 'period' }, { rate: 2 }) / 1000);
    assert.equal(t.pauseSeconds({ gap: .3 }, 1, 0), 0);
    assert.equal(t.pauseSeconds({}), 0);
  });
  it('annotates queue items and advances internal follow slices synchronously', () => {
    const speaker = new t.Speaker({});
    speaker.load([{ parts: ['שלום.'] }, { parts: ['אור!'] }], {});
    assert.ok(speaker.queue.length >= 2);
    for (const [i, q] of speaker.queue.entries()) {
      const b = a.boundaryOf(q.text, speaker.queue[i + 1]?.text);
      assert.equal(q.frac, 0);
      for (const k of ['brk','endPunct','cue']) assert.equal(q[k], b[k]);
    }
    let calls = 0;
    speaker.speakCurrent = () => calls++;
    speaker.advanceFromChunk({ internalFollow: true, gap: 0, endPunct: 'tech' });
    assert.equal(calls, 1);
  });
});
