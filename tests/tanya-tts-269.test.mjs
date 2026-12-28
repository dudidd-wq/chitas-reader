// 1.0.269: Tanya (and Gemara / Torah Or / Likkutei Torah / Onkelos) read-aloud fixes.
//  - the speech-only silent-shva mark '|' is no longer announced as "תו לא מוכר" (דהיינו → "דהי תו לא מוכר ינו")
//  - invisible joiners (U+200D) inside Gemara words and the Steinsaltz gloss '=' are not announced either
//  - doubled yod (יְי) without dagesh inside a word is a quiescent mater (אוֹרַיְיתָא, עִנְיְינֵי, קַיְימָא),
//    while a word-initial יְי keeps its vocal shva (יְיַבֵּם)
//  - editorial notes (הגהה / נוסח אחר / בכתב יד / אפשר צריך להיות) are not read; unpointed headings are pointed
//  - abbreviations: לְד׳ סִטְרִין = לארבע, יו״ד = the letter yod (עשרה before מאמרות), וּ״בָרוּךְ, folio "[דף קכח]"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { prepareSpeechForTTS } from '../site/js/divine-tts.js';
import { analyze, scriptPass } from '../site/js/analyzer.js';
import { textToIPA } from '../site/js/g2p.js';
import { niqqudForTTS } from '../site/js/niqqud.js';

import { fileURLToPath } from 'node:url';
const D = new URL('../site/data/', import.meta.url);
const stress = JSON.parse(fs.readFileSync(new URL('../site/voice/stress-he.json', import.meta.url)));
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
const N = s => s.normalize('NFC');
const bare = s => s.replace(/[\u0591-\u05C7\u05AB]/g, '');
const prep = s => prepareSpeechForTTS(s, { stress: true, primaryStress: true, guardNames: true });
const ana = s => analyze(prep(s), { lex }).text;
const ipa = (s, havara = 'israeli') => { const a = ana(s); return textToIPA(a.replace(/\u05AB/g, ''), { data: stress, accents: { primary: a }, havara }); };
const say = (f, i) => JSON.parse(fs.readFileSync(new URL(f, D), 'utf8')).say[i];
const unknown = s => /תו לא מוכר/.test(bare(s));

test('1.0.269: דהיינו – the silent-shva mark is not announced, IPA dehˈajnu', () => {
  const p = say('tanya/LA/9.json', 4);
  assert.ok(p.includes('|'), 'LA 9 para 5 carries the compiled silent-shva mark');
  assert.ok(!unknown(ana(p)), ana(p));
  const t = ipa(p);
  assert.match(t, /dehˈajnu/);
  assert.doesNotMatch(t, /moχˈeʁ/);
  assert.equal(scriptPass('דְּהַ֫יְ|ינוּ').text.includes('מוכר'), false);
  assert.ok(scriptPass('דְּהַ֫יְ|ינוּ').text.includes('|'), 'the mark stays for the G2P');
  assert.equal(scriptPass('א ¤ ב').notes.some(n => n.kind === 'unknown'), true, 'other unknown symbols are still announced');
});

test('1.0.269: ומנהיגתו in the Israeli Pro Voice path (LA 9 para 5, SY 6 para 6)', () => {
  assert.match(ipa(say('tanya/LA/9.json', 4)), /ʔumanhiɡatˈo/);
  assert.match(ipa(say('tanya/SY/6.json', 5)), /ʔumanhiɡatˈo kiʁtsonˈa/);
  assert.equal(ipa('וּמַנְהִיגָתוֹ'), 'ʔumanhiɡatˈo');
});

test('1.0.269: doubled yod without dagesh is quiescent inside a word, vocal at the word start', () => {
  for (const [w, want] of [['דְּ"אוֹרַיְיתָא', 'deʔoʁajtˈa'], ['וְקַיְּימָא', 'vekajmˈa'], ['בְּעִנְיְינֵי', 'beʔinjnˈej'],
    ['לְגַרְמַיְיהוּ', 'leɡaʁmˈajhu'], ['תְּחוֹתַיְיהוּ', 'teχotˈajhu'], ['שֶׁהָיְיתָה', 'ʃehˈajta'], ['בַּבָּרַיְיתָא', 'babaʁajtˈa']])
    assert.equal(ipa(w), want, w);
  for (const [w, want] of [['יְיַבֵּם', 'jejabˈem'], ['יְיַשֵּׁר', 'jejaʃˈeʁ'], ['יְימַנֶּה', 'jemanˈe'], ['יְיַבְּמוּ', 'jjabemu'.replace('jjabemu', 'jjabemu')]])
    if (w !== 'יְיַבְּמוּ') assert.equal(ipa(w), want, w);
  assert.match(ipa('יְיַבְּמוּ'), /^jejˈ?abem/, 'word-initial יְי keeps the vocal shva');
  assert.match(ipa('לְקַיְּים'), /kˈ?ajˈ?em/, 'piel with dagesh keeps its vocal shva');
});

test('1.0.269: editorial notes are not read; unpointed headings are pointed', () => {
  const ed = /הגהה(?! מאדמו)|נוסח אחר|בכתב יד(?!ו)|אפשר צריך להיות/;
  const hits = [];
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.json') ? [path.join(d, e.name)] : []);
  for (const f of walk(fileURLToPath(new URL('tanya/', D)))) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    for (const s of d.say || []) if (typeof s === 'string' && ed.test(bare(s))) hits.push([path.relative(fileURLToPath(new URL('tanya/', D)), f), s]);
  }
  assert.ok(hits.length >= 20, 'editorial notes found: ' + hits.length);
  for (const [f, s] of hits) { const a = bare(ana(s)); assert.doesNotMatch(a, /הגהה(?! מאדמו)|נוסח אחר|בכתב יד(?!ו)|אפשר צריך להיות|ליתא/, f + ': ' + a.slice(0, 200)); }
  // lesson wording that shares parentheses with a note is kept
  assert.match(bare(prep(say('tanya/IK/26.json', 32))), /בהם על ידי עסק התורה, שלא/);
  assert.equal(N(prep('אחר ביאתו מפטרבורג')).trim(), N('אַחַר בִּיאָּתוֹ מִפֶּטֶרְבּוּרְג'));
  assert.equal(N(niqqudForTTS('נִתְִהַוּוּ')), N('נִתְהַוּוּ'));
});

test('1.0.269: abbreviations – לְד׳ סִטְרִין, יו״ד, וּ״בָרוּךְ, [דף קכח]', () => {
  const ik1 = bare(prep(say('tanya/IK/1.json', 2)));
  assert.match(ik1, /לארבע סטרין/); assert.doesNotMatch(ik1, /להשם סטרין/);
  assert.equal(bare(prep('בְּאוֹת יוּ״ד')).trim(), 'באות יוד');
  assert.equal(bare(prep('יוּ״ד מַאֲמָרוֹת')).trim(), 'עשרה מאמרות');
  assert.doesNotMatch(ipa('בְּקוֹצוֹ שֶׁל יוּ״ד'), /vˈav dˈalet/);
  assert.match(bare(prep('וּ״בָרוּךְ')), /^ו.{0,2}ברוך/);
  assert.doesNotMatch(bare(prep('וּ״בָרוּךְ')), /וו בית/);
  assert.match(bare(prep('[דף קכח]')), /מאה עשרים ושמונה/);
  assert.equal(bare(prep('בדף זה')).trim(), 'בדף זה');
});

test('1.0.269: Gemara – invisible joiners and the gloss "=" are not announced', () => {
  assert.equal(scriptPass('מצו\u200dת').text, 'מצות');
  assert.ok(!unknown(scriptPass('מכפרים (=מקנחים)').text));
  assert.ok(!unknown(ana(say('gemara/bsay/Horayot/10a.json', 5))));
  assert.ok(!unknown(ana(say('gemara/bsay/Menachot/7b.json', 20))));
});

test('1.0.269: no "תו לא מוכר" in the analyzer output of Tanya, Gemara, Torah Or / Likkutei Torah and Onkelos', () => {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.json') ? [path.join(d, e.name)] : []);
  const strings = (o, key, out) => {
    if (typeof o === 'string') { if (/say/i.test(key)) out.push(o); }
    else if (Array.isArray(o)) o.forEach(x => strings(x, key, out));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) strings(v, typeof v === 'string' ? k : (Array.isArray(v) && v.every(y => typeof y === 'string') ? k : key), out);
    return out;
  };
  for (const corpus of ['tanya', 'gemara', 'tolt', 'onkelos']) {
    const base = fileURLToPath(new URL(corpus + '/', D));
    let n = 0; const bad = [];
    for (const f of walk(base)) {
      let d; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { continue; }
      for (const s of strings(d, '', [])) {
        n++;
        const a = ana(s);
        if (unknown(a)) bad.push(path.relative(base, f) + ': ' + bare(a).slice(Math.max(0, bare(a).search(/תו לא מוכר/) - 40), bare(a).search(/תו לא מוכר/) + 30));
      }
    }
    assert.ok(n > 1000, corpus + ' strings ' + n);
    assert.deepEqual(bad.slice(0, 10), [], corpus + ': ' + bad.length + ' paragraphs announce "תו לא מוכר"');
  }
});

