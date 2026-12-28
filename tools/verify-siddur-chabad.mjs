// Run after both transformations, from the project root. Requires local Torah and Psalms.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {inject,readings} from './inject-siddur-teamim.mjs';
const report=JSON.parse(execFileSync(process.execPath,['tools/audit-siddur-chabad.mjs','--check']));
const stats=inject(false,true);
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const hash=s=>createHash('sha256').update(s).digest('hex');
const plain=s=>s.replace(/<[^>]*>/g,'');
const sk=s=>plain(s).replace(/[^א-ת]/g,'');
const acc=/[\u0591-\u05af]/g;
const display=[],speech=[],docs={};
let say=0,tables=0,marks=0,accented=0;
const words=s=>plain(s).match(/[א-ת][א-ת\p{M}]*/gu)||[];
const paths=fs.globSync('site/data/siddur/*/*.json').map(x=>x.replaceAll('\\','/')).sort();
assert.equal(paths.length,73);
for(const path of paths){
  const d=read(path),id=path.slice(17,-5);
  docs[id]=d.b;
  speech.push(d.say);
  display.push(d.b.map(b=>['n',''].includes(b[0])?null:b));
  for(const [i,s] of Object.entries(d.say||{})){
    const [t,h]=d.b[i],where=id+'#'+i;
    assert.ok(['p','t'].includes(t),where);
    if(t==='t')tables++;
    const text=t==='t'?h.flat().filter(c=>c[0]==='p').map(c=>c[1]).join(' '):h;
    // The speech builder omits parenthesized section letters, not the words.
    assert.equal(sk(plain(text).replace(/\(([א-י]|יא|יב|יג)\)/g,'')),sk(s),where);
    say++;
  }
  for(const b of d.b)for(const [type,h] of b[0]==='t'?b[1].flat():[b]){
    if(type!=='p')continue;
    for(const word of words(h)){
      const n=word.match(acc)?.length||0;
      marks+=n;if(n)accented++;
    }
  }
}
// Digests taken on the unedited 73 sections, in sorted path order.
assert.equal(hash(JSON.stringify(speech)),'7ad01b1abd142232684e5b6a85dee81f0e4d0a643eaf3996b7a55b70ebb52431');
assert.equal(hash(JSON.stringify(display).replace(acc,'')),'b3d707086f46ef542f40443998dd130a492575db0daba59f9023f55cf5b6dba9');
assert.equal(say,1997);
assert.equal(marks,stats.marks);
assert.equal(accented,stats.accented);
// Independent extraction and letter-position signature, including letters without a mark.
function source(id,start=1,end){
  const path=typeof id==='number'?'tehillim/'+id:'torah/'+id;
  const raw=read('site/data/'+path+'.json').v.slice(start-1,end).join(' ');
  const w=words(raw.replace(/<i class="fn">.*?<\/i>|\{[^}]*\}|\([^)]*\)/gs,''));
  for(let i=w.length-1;i>0;i--)if(sk(w[i-1])==='הללו' && sk(w[i])==='יה')w.splice(i-1,2,w[i-1]+w[i]);
  return w;
}
const signature=w=>w.replace(/[^א-ת\u0591-\u05af]/g,'');
const shema=[source('Deuteronomy/6',4,4),source('Deuteronomy/6',5,9),
  source('Deuteronomy/11',13,21),source('Numbers/15',37,41)];
let full=0,checked=0,verses=0;
for(const [id,indices] of Object.entries(readings)){
  indices.forEach((i,k)=>{
    const target=words(docs[id][i][1]),expected=shema[k];
    const start=target.findIndex((_,j)=>expected.every((w,r)=>target[j+r]&&sk(target[j+r])===sk(w)));
    assert.ok(start>=0,id+'#'+i);
    const part=target.slice(start,start+expected.length);
    assert.deepEqual(part.map(signature),expected.map(signature),id+'#'+i);
    assert.match(part.join(' '),/[\u0591-\u05af]/);
    checked+=part.length;
    verses+=[1,5,9,5][k];
  });
  if(indices.length===4)full++;
}
assert.equal(full,6);
const results={};
const variants=new Set('אלוהי/אלהי עלמים/עולמים זקף/זוקף ירושלם/ירושלים הרפא/הרופא דברו/דבריו צבאו/צבאיו ירדי/יורדי דלתי/דלותי ליהוה/יהוה זרועך/זרעך כוננו/כננו עלהם/עליהם'.split(' '));
function passage(id,i,j,expected,skip=0){
  const t=words(docs[id].slice(i,j+1).filter(x=>x[0]==='p').map(x=>x[1]).join(' ')).slice(skip);
  const label=id+'#'+i+(j===i?'':'–'+j)+'+'+skip;
  let exceptions=0;
  expected.forEach((w,n)=>{
    const v=t[n],loc=label+' word '+n;
    assert.ok(v,loc);
    if(id==='shacharit/1'&&i===17&&sk(w)==='זכר'){
      assert.equal(sk(v),'זכר');exceptions++;return;
    }
    if(sk(w)===sk(v))assert.equal(signature(v),signature(w),loc);
    else {
      assert.ok(variants.has(sk(w)+'/'+sk(v)),loc+' '+w+' '+v);
      assert.deepEqual(v.match(acc),w.match(acc),loc);
    }
  });
  results[label]={words:expected.length,exceptions};
}
for(const [idx,ps] of [[3,30],[9,67],[14,100]])passage('shacharit/1',idx,idx,source(ps));
for(const [id,i,j,k,l] of [['shacharit/1',17,39,41,60],['shabbat/1',108,129,131,150]]){
  passage(id,i,j,source(145));
  for(let n=0;n<5;n++)passage(id,k+2*n,k+2*n,source(146+n));
  passage(id,l,l,source('Exodus/14',30,31));
  passage(id,l+1,l+1,source('Exodus/15',1,18));
  passage(id,l+4,l+4,source('Exodus/15',19,19));
}
for(const [idx,book,a,b] of [[3,'Leviticus/6',1,6],[9,'Numbers/28',1,8],[10,'Leviticus/1',11,11]])
  passage('boker/4',idx,idx,source(book,a,b));
passage('boker/5',2,2,source('Exodus/30',34,36));
passage('boker/5',2,2,source('Exodus/30',7,8),43);
for(const [i,j,ps] of [[8,8,113],[10,10,114],[13,15,115],[18,20,116],[22,22,117]])
  passage('rc/1',i,j,source(ps));
const rows=docs['rc/1'][25][1];
for(const [i,verse] of [1,1,2,2,1,3,3,1,4,4,1].entries()){
  const text=rows[i].filter(x=>x[0]==='p').map(x=>x[1]).join(' ');
  assert.deepEqual(words(text).map(signature),source(118,verse,verse).map(signature));
}
console.log(JSON.stringify({notes:report,files:paths.length,say,tables,marks,accented,
  shema:{full,checked,verses},passages:results,hallelRows:rows.length},null,2));


