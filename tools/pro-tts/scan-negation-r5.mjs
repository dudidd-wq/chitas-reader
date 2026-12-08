// Reproducible prose-domain audit. These directories do NOT train voclex/negR.
// Outputs all ambiguous אל decisions for human review; automatic assertions are
// bounded to explicit noun/epithet rules and known unambiguous negation vocabulary.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, isNegation, skel } from '../../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../../site/js/divine-tts.js';
import { textToIPA } from '../../site/js/g2p.js';
const root = fileURLToPath(new URL('../../', import.meta.url));
const lex = JSON.parse(fs.readFileSync(path.join(root,'site/voice/pro/voclex.json')));
const dirs = ['tanya','hayomyom','rambam','sbiur','mitzvot','notes','ravyomi','tolt'];
// These skeletons can be non-negations (prison/full/asked/the deity/etc.).
const ambiguous = new Set(['כלא','מלא','בלאו','כאין','האל','שאל','באל','מאל','לאל','כאל','דאל','כשאל','אינהו','שבל','ובל','דבל','הבל','והבל','הבלי','והבלי','בבל','בבלי','כבל','כבלי','כלית','מלאו','ומלאו','מלוא','ומלוא','ממבלי','וכלא','כלוא','ומלא','שאינהו']);
export function scanLessons() {
  const totals = {files:0, strings:0, words:0, unpointedNegations:0, byWord:{}, alReadings:{}, unpointed:[], vowelless:[], forbidden:[], ambiguous:{}};
  const decisions = [];
  function scan(raw,file,unit) {
    if(typeof raw !== 'string') { if(raw && typeof raw === 'object') Object.values(raw).forEach(v=>scan(v,file,unit)); return; }
    const candidates = raw.replace(/<[^>]*>/g,' ').split(/\s+/);
    if (!candidates.some(w=>isNegation(w))) return;
    const a = analyze(prepareSpeechForTTS(raw,{divineName:'hashem',unit}),{lex});
    totals.strings++; totals.words += a.words.length;
    a.words.forEach((w,k)=> {
      if (/[\u05B0-\u05BC\u05C7]/.test(w.orig)) return;
      if (/[א-ת]["״][א-ת]/.test(w.orig)) return; // abbreviations, not negations
      const sk = skel(w.orig);
      if (!isNegation(w.orig)) return;
      if (ambiguous.has(sk)) { totals.ambiguous[sk]=(totals.ambiguous[sk]||0)+1; return; }
      const row = {file, context:a.words.slice(Math.max(0,k-2),k+4).map(x=>x.orig).join(' '), raw:w.orig, got:w.niq, next:a.words[k+1]?.orig, previous:a.words[k-1]?.orig};
      totals.unpointedNegations++; totals.byWord[sk]=(totals.byWord[sk]||0)+1;
      if (!/[\u05B0-\u05BC\u05C7]/.test(w.niq)) totals.unpointed.push(row);
      if (!/[aeiou]/.test(textToIPA(w.niq))) totals.vowelless.push(row);
      if (sk === 'אל' || sk === 'ואל') {
        totals.alReadings[w.niq]=(totals.alReadings[w.niq]||0)+1;
        decisions.push(row);
        const nx = skel(a.words[k+1]?.orig || '');
        if (/אַל/.test(w.niq) && /^(?:אמת|נקמות|נאמן|נכר|שדי|עליון|חי|אלוק|אור|אחדות|אדמור|תורת|תפיל|תפלת|תלמיד|תשוב|תכלית)/.test(nx)) totals.forbidden.push(row);
      }
    });
  }
  function walk(dir,unit) { for(const e of fs.readdirSync(dir,{withFileTypes:true})) {const f=path.join(dir,e.name); if(e.isDirectory()) walk(f,unit); else if(e.name.endsWith('.json')) {totals.files++; scan(JSON.parse(fs.readFileSync(f)),path.relative(root,f),unit);} } }
  const start=Date.now();
  for(const d of dirs) walk(path.join(root,'site/data',d),d);
  return {totals, decisions, ms:Date.now()-start};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result=scanLessons();
  if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(result,null,2));
  console.log(JSON.stringify({...result,decisions:undefined},null,2));
  if(result.totals.unpointed.length || result.totals.vowelless.length || result.totals.forbidden.length) process.exitCode=1;
}
