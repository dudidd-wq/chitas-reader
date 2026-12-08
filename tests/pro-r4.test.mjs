import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../site/js/analyzer.js';
import { safeNegationNiqqud, divineGuard, ipaGuard, gereshGuard } from '../site/js/pro-guard.js';
import { textToIPA } from '../site/js/g2p.js';
const lex = JSON.parse(fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url)));
test('R4 N1: right-context negation beats shipped bi/tri and Phonikud predictions', () => {
  for (const s of ['או אל תעשה', 'ויאמר יוסף אל תיראו', 'ויאמר אלהים אל תירא', 'ויאמר ה אל תירא', 'ויאמר המלך אל תשחיתהו', 'בני ישראל אל תעשו', 'כי אם אל תעשה', 'אל יהי', 'אל תלך', 'אל תחת', 'אל תט']) {
    const a = analyze(s, { lex });
    const k = a.words.findIndex(w => w.orig === 'אל');
    assert.equal(a.words[k].niq, 'אַל', s);
    assert.equal(a.words[k].estimated, true);
    assert.equal(analyze(s, { lex, phonikud: new Map([[k, 'אֶל']]) }).words[k].niq, 'אַל', s);
  }
  for (const next of ['ירמיהו', 'אנשי', 'נתן', 'תוכו', 'תוכם', 'אברם', 'אחותה', 'משה']) {
    assert.equal(analyze('אל ' + next, { lex }).words[0].niq, 'אֶל', next);
  }
  assert.equal(safeNegationNiqqud('אל', 'אֶל', 'voclex', { next: 'תחת' }).niq, 'אַל');
  for (const s of ['אל תט', 'אל תחת']) assert.equal(analyze(s).words[0].niq, 'אַל', s);
  assert.equal(analyze('מן התהו אל עולם התיקון', { lex }).words[2].niq, 'אֶל');
  assert.equal(safeNegationNiqqud('אַל', 'אַל', 'source', { next: 'משה' }).niq, 'אַל');
});
test('R4 N2/N3: pointed-prefix abbreviations fail; closing quotes pass; prefixed Names fail IPA defence', () => {
  for (const word of ["וְד'", "הַד'", "וּב'", "לַד'", "בַּט'", "וְהַב'"]) {
    const trace = []; textToIPA(word, { trace });
    assert.equal(gereshGuard(trace).ok, false, word);
  }
  for (const word of ['"\'כִּי\'', "הֵא'", "מִי'", "לִי'", "בְּלִבִּי'\""]) {
    const trace = []; textToIPA(word, { trace }); assert.equal(gereshGuard(trace).ok, true, word);
  }
  for (const havara of ['israeli', 'chabad']) for (const word of ['יַהְוֶה', 'לַיהוָה', 'וַיהוָה', 'בַּיהוָה']) {
    const trace = []; const ipa = textToIPA(word, { trace, havara });
    assert.equal(ipaGuard(ipa, trace), true, word);
    assert.equal(divineGuard(word).guarded, 1);
  }
});
test('R4 N6: guard reports each actual matched Name, including mixed safe and unsafe tokens', () => {
  const g = divineGuard("יום ה' פרשת וישב. שמע יהוה. ה' טבת. ברוך ה'");
  assert.deepEqual(g.matches.map(m => m.body), ['יהוה', "ה'"]);
  assert.equal(g.guarded, 2);
});
test('R4 N1 holdout: stripped pointed passages never turn אַל into אֶל/אֵל or lose לֹא', t => {
  const hold = JSON.parse(fs.readFileSync(new URL('../tools/pro-tts/voclex-holdout.json', import.meta.url)));
  let neg = 0, no = 0; const failures = [];
  for (const s of hold) {
    const gold = s.split(/\s+/); const a = analyze(s.replace(/[\u0591-\u05C7]/g, ''), { lex });
    gold.forEach((w, i) => {
      if (w === 'אַל' || w === 'לֹא') {
        w === 'אַל' ? neg++ : no++;
        if (a.words[i]?.niq !== w) failures.push({ w, next: gold[i + 1], got: a.words[i]?.niq, s });
      }
    });
  }
  t.diagnostic(`held-out negative tokens: AL=${neg}, LO=${no}`);
  assert.ok(neg > 20 && no > 100, `${neg}/${no}`);
  assert.deepEqual(failures, []);
});
test('R4 N1: all pointed Torah/Nach/Tehillim sentences retain bare AL and LO negations after stripping', t => {
  let al = 0, lo = 0; const errors = [];
  function scan(v, file) {
    if (typeof v !== 'string') { if (v && typeof v === 'object') Object.values(v).forEach(x => scan(x, file)); return; }
    const words = v.replace(/־/g, ' ').replace(/<[^>]*>/g, ' ').replace(/[\u0591-\u05AF\u05BD]/g, '').match(/[א-ת][א-ת\u05B0-\u05C7]*/g) || [];
    if (!words.some(w => w === 'אַל' || w === 'לֹא')) return;
    const a = analyze(words.join(' ').replace(/[\u0591-\u05C7]/g, ''), { lex });
    words.forEach((w, i) => {
      if (w !== 'אַל' && w !== 'לֹא') return;
      w === 'אַל' ? al++ : lo++;
      if (a.words[i]?.niq !== w) errors.push({ file, context: words.slice(Math.max(0,i-2),i+3).join(' '), got: a.words[i]?.niq });
    });
  }
  function walk(dir) { for (const e of fs.readdirSync(dir, {withFileTypes:true})) { const f = new URL(e.name + (e.isDirectory() ? '/' : ''), dir); if(e.isDirectory()) walk(f); else if(e.name.endsWith('.json')) scan(JSON.parse(fs.readFileSync(f)), f.pathname); } }
  for (const d of ['torah','nach','tehillim']) walk(new URL('../site/data/' + d + '/', import.meta.url));
  t.diagnostic(`all pointed corpus negative tokens: AL=${al}, LO=${lo}`);
  assert.ok(al > 100 && lo > 1000);
  assert.deepEqual(errors, []);
});
test('R4 rebuilt lexicon is matched by its download integrity metadata', async () => {
  const { createHash } = await import('node:crypto');
  const { VOCLEX } = await import('../site/js/pro-files.js');
  const bytes = fs.readFileSync(new URL('../site/voice/pro/voclex.json', import.meta.url));
  const hash = createHash('sha256').update(bytes).digest('hex');
  assert.equal(VOCLEX.sha256, hash);
  assert.equal(VOCLEX.size, bytes.length);
  assert.ok(VOCLEX.url.endsWith('?v=' + hash.slice(0, 12)));
});
