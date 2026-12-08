import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyze, vocLexLookup, stripNiqqud } from '../../site/js/analyzer.js';
import { prepareSpeechForTTS } from '../../site/js/divine-tts.js';
const old = await import('data:text/javascript;base64,' + Buffer.from(execFileSync('git', ['show', '547065f9:site/js/pro-guard.js'])).toString('base64'));
const lex = JSON.parse(fs.readFileSync('site/voice/pro/voclex.json'));
const files = []; function walk(d) { for (const e of fs.readdirSync(d, {withFileTypes:true})) { const p = path.join(d,e.name); if(e.isDirectory()) walk(p); else if(p.endsWith('.json')) files.push(p); } } for (const d of ['tanya','hayomyom','rambam','sbiur','mitzvot','notes','ravyomi','tolt']) walk('site/data/' + d);
function strings(v, out=[]) { if(typeof v === 'string') out.push(v); else if(v && typeof v === 'object') Object.values(v).forEach(x=>strings(x,out)); return out; }
const started = Date.now(), counts = {files:0, strings:0, decisions:0, before:{}, after:{}, changed:0, changes:[], };
for(const f of files) {
 if(Date.now()-started > 180000) { counts.timeboxed = true; break; }
 counts.files++;
 for(const raw of strings(JSON.parse(fs.readFileSync(f)))) {
  if(!/(?:^|[^א-ת])אל(?:[^א-ת]|$)/.test(raw)) continue;
  const prep=prepareSpeechForTTS(raw,{divineName:'hashem',unit:f.split(path.sep)[2]});
  const a=analyze(prep,{lex}), hits=vocLexLookup(a.words.map(w=>stripNiqqud(w.orig)),lex); counts.strings++;
  a.words.forEach((w,k)=> { if(w.orig!=='אל') return; const h=hits[k]; const b=old.safeNegationNiqqud(w.orig,h?.niq||w.orig,h?'voclex':'rules',{next:a.words[k+1]?.orig,lex:h?.niq}).niq;
   counts.decisions++; counts.before[b]=(counts.before[b]||0)+1; counts.after[w.niq]=(counts.after[w.niq]||0)+1;
   if(b!==w.niq) {counts.changed++; if(counts.changes.length<100)counts.changes.push({f,context:a.words.slice(Math.max(0,k-2),k+3).map(x=>x.orig).join(' '),before:b,after:w.niq});}
  });
 }
}
counts.ms=Date.now()-started;fs.writeFileSync('../r4-negation-final.json',JSON.stringify(counts,null,2));console.log(JSON.stringify({...counts,changes:undefined}));
