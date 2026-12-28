// Node 22+. Run in the project root. --check fails if a second pass would edit anything.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const accents = /[\u0591-\u05af]/g;
const read = path => JSON.parse(fs.readFileSync(path,'utf8'));
const files = glob => fs.globSync(glob).map(x=>x.replaceAll('\\','/')).sort();
const clean = s=>s.replace(accents,'');
const letters = s=>s.replace(/[^א-ת]/g,'');
const divine = /^([ובכלמשה]*)(יי|יהוה|אדני)$/;
function key(word, next) {
  const s = letters(word);
  if (/^[ובכלמש]*ה$/.test(s) && /^[׳']/.test(next)) return s.slice(0,-1)+'יהוה';
  // Do not mistake ordinary אדני (my master) for the Divine Name.
  return s.endsWith('אדני') && !word.includes('נָ') ? s : s.replace(divine,'$1יהוה');
}
function tokens(html) {
  const words=[];
  for(const m of html.matchAll(/<[^>]*>|[א-ת][א-ת\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]*/g)){
    if(m[0][0]==='<') continue;
    const prev=words.at(-1);
    if(prev && /^<\/?b>$/.test(html.slice(prev.at+prev.word.length,m.index))){
      prev.word=html.slice(prev.at,m.index+m[0].length);
      prev.k=key(prev.word,html[m.index+m[0].length]||'');
      continue;
    }
    words.push({word:m[0], at:m.index, k:key(m[0],html[m.index+m[0].length]||'')});
  }
  return words;
}
const seed = (a,i)=>a.slice(i,i+4).map(x=>x.k).join(' ');
export function bible(){
  const index=new Map(), chapters=new Map();
  let count=0;
  for(const path of files('site/data/{torah/*,tehillim}/*.json').filter(p=>/\/\d+\.json$/.test(p))){
    const id=path.split('/').slice(-2).join('/').slice(0,-5);
    const verses=read(path).v.map((v,n)=>{
      const s=v.replaceAll('\u034f','').replace(/<i class="fn">.*?<\/i>/gs,'').replace(/<[^>]*>/g,'')
        .replace(/\{[^}]*\}|\([^)]*\)/g,' '); // qere, not ketiv
      count++;
      const list=tokens(s);
      // In the prayer book the two components of הללו־יה form a single word.
      for(let i=1;i<list.length;i++)if(list[i-1].k==='הללו' && list[i].k==='יה'){
        list[i-1].word+=list[i].word;
        list[i-1].k='הללויה';
        list.splice(i,1);
      }
      return list.map(t=>({...t,ref:id+'/'+(n+1)}));
    });
    chapters.set(id,verses);
    const a=verses.flat();
    for(let i=0;i<=a.length-4;i++){
      const k=seed(a,i);
      if(!index.has(k))index.set(k,[]);
      index.get(k).push({a,i});
    }
  }
  const range=(c,i,j)=>chapters.get(c).slice(i-1,j).flat();
  const shema=[range('Deuteronomy/6',4,4),range('Deuteronomy/6',5,9),
    range('Deuteronomy/11',13,21),range('Numbers/15',37,41)];
  assert.deepEqual(shema.map(x=>x.length),[6,42,122,69]);
  return {index,shema,count,source:chapters,chapters:chapters.size};
}
// Explicitly reviewed full/defective spellings. Each digit is the zero-based
// destination of a source consonant. Never start a match from a variant.
const variants=new Map([
  ['tehillim/145/1 אלוהי אלהי','01123'],['tehillim/145/13 עלמים עולמים','02345'],
  ['tehillim/146/8 זקף זוקף','023'],['tehillim/147/2 ירושלם ירושלים','012346'],
  ['tehillim/147/12 ירושלם ירושלים','012346'],['tehillim/147/3 הרפא הרופא','0134'],
  ['tehillim/147/19 דברו דבריו','0124'],['tehillim/148/2 צבאו צבאיו','0124'],
  ['tehillim/115/17 ירדי יורדי','0234'],['tehillim/116/6 דלתי דלותי','0134'],
  ['tehillim/116/19 ירושלם ירושלים','012346'],['tehillim/116/12 ליהוה יהוה','00123'],
  ['Exodus/15/16 זרועך זרעך','01123'],['Exodus/15/17 כוננו כננו','00123'],
  ['Exodus/15/19 עלהם עליהם','0134']
]);
const mapping=(src,dst)=>variants.get(src.ref+' '+letters(src.word)+' '+letters(dst.word));
function transfer(to,from,map){
  const marks=Array.from({length:letters(to).length},()=> '');
  let n=-1;
  for(const c of from){
    if(/[א-ת]/.test(c)) n++;
    if(/[\u0591-\u05af]/.test(c)){
      // For an abbreviated Name put the accent on its final letter.
      const j=map?Number(map[n]):letters(to).length===letters(from).length?n:marks.length-1;
      assert.ok(Number.isInteger(j) && j>=0 && j<marks.length);
      marks[j]+=c;
    }
  }
  let i=0;
  return clean(to).replace(/[א-ת][\u05b0-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]*/g,c=>c+marks[i++]);
}
export const readings={
  'shacharit/2':[3,8,10,12], 'shacharit/7':[1,6,8,9], 'maariv/2':[3,8,10,12],
  'kabbalat/4':[3,8,10,12], 'shabbat/2':[3,8,10,12], 'shema/1':[8,13,15,17],
  'boker/3':[10,14], 'regalim/7':[25], 'shabbat/6':[29], 'shabbat/5':[23],
  'shacharit/4':[23],'sukkot/2':[38],'sukkot/3':[24]
};
function locate(words,source){
  const i=words.findIndex((_,i)=>source.every((s,j)=>words[i+j]?.k===s.k));
  assert.ok(i>=0,'Missing '+source[0].ref+' in '+words.slice(0,10).map(t=>t.k).join(' '));
  return words.slice(i,i+source.length);
}
// These literal display prefixes are part of smart-siddur-244.test.mjs.
function protectedWord(id,i,n){
  if(id==='shabbat/1' && i===22 && n===6)return true; // H068
  if(id==='brachot/4' && i===11 && n===52)return true; // H097
  if(id==='shacharit/5' && i===87 && n===182)return true; // M028
  if(id==='mincha/1' && i===32 && n===0)return true; // H088
  if(((id==='shacharit/1' && i===24)||(id==='shacharit/5' && i===67)) && n===0)return true; // M5
  return n<2 && ((id==='regalim/7' && [93,96,99,105].includes(i)) ||
    (id==='maariv/3' && i===107));
}
export function inject(write=false,check=false){
  const db=bible(), stats={chapters:db.chapters,verses:db.count,files:0,changed:0,p:0,t:0,cells:0,
    matched:0,accented:0,editedWords:0,marks:0,added:0,protected:0,tableWords:0,byFile:{},shema:{}};
  const pending=[];
  for(const path of files('site/data/siddur/*/*.json')){
    const id=path.slice('site/data/siddur/'.length,-5),d=read(path);
    const stat=stats.byFile[id]={matched:0,accented:0,edited:0};
    stats.files++;
    const runs=[], parts=[], blocks=new Map();
    let run=[];
    function add(cell,i,group,table){
      const words=tokens(cell[1]);
      words.forEach((w,n)=>Object.assign(w,{i,n,table}));
      parts.push({cell,words}); group.push(...words);
      if(!table)blocks.set(i,words);
    }
    d.b.forEach((b,i)=>{
      if(b[0]==='p'){
        if(!run.length)runs.push(run);
        stats.p++;add(b,i,run,false);
      }else{
        run=[];
        if(b[0]==='t'){
          stats.t++;
          for(const row of b[1]){
            const group=[];runs.push(group);
            for(const cell of row)if(cell[0]==='p'){stats.cells++;add(cell,i,group,true);}
          }
        }
      }
    });
    for(const group of runs){
      for(let j=0;j<=group.length-4;j++){
        for(const {a,i} of db.index.get(seed(group,j))||[]){
          if(j && i && group[j-1].k===a[i-1].k)continue;
          let n=4;
          while(j+n<group.length && i+n<a.length && group[j+n].k===a[i+n].k)n++;
          // Prefer complete verse boundaries when identical phrases occur in several places.
          const score=4*n+Number(a[i-1]?.ref!==a[i].ref)+Number(a[i+n]?.ref!==a[i+n-1].ref)
            +Number(id==='rc/1' && a[i].ref.startsWith('tehillim/118/'));
          let start=0,end=n;
          const extendsRun=k=>group[j+k] && a[i+k] &&
            (group[j+k].k===a[i+k].k || mapping(a[i+k],group[j+k]));
          while(extendsRun(start-1))start--;
          while(extendsRun(end))end++;
          for(let k=start;k<end;k++){
            const w=group[j+k];
            if(!w.source || w.score<score){w.source=a[i+k];w.score=score;}
          }
        }
      }
    }
    if(readings[id]){
      stats.shema[id]=readings[id].map((i,j)=>{
        const src=db.shema[j],phrase=locate(blocks.get(i),src);
        phrase.forEach((w,k)=>{w.source=src[k];});
        return {i,words:src.length,marks:src.reduce((n,w)=>n+(w.word.match(accents)||[]).length,0)};
      });
    }
    for(const {cell,words} of parts){
      let out='',last=0;
      for(const w of words){
        if(!w.source)continue;
        stats.matched++;stat.matched++;
        const next=transfer(w.word,w.source.word,mapping(w.source,w));
        if(protectedWord(id,w.i,w.n)&&next!==w.word){stats.protected++;continue;}
        const n=(next.match(accents)||[]).length;
        if(n){stats.accented++;stat.accented++;stats.marks+=n;if(w.table)stats.tableWords++;}
        if(next===w.word)continue;
        stats.editedWords++;stat.edited++;stats.added+=n-(w.word.match(accents)||[]).length;
        out+=cell[1].slice(last,w.at)+next;
        last=w.at+w.word.length;
      }
      out+=cell[1].slice(last);
      assert.equal(clean(out),clean(cell[1]));
      cell[1]=out;
    }
    if(stat.edited){stats.changed++;pending.push([path,d]);}
  }
  assert.equal(stats.files,73);
  assert.equal(Object.keys(stats.shema).length,Object.keys(readings).length);
  if(check)assert.equal(pending.length,0,'New changes found');
  if(write)for(const [path,d] of pending)fs.writeFileSync(path,JSON.stringify(d));
  return stats;
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  const check=process.argv.includes('--check');
  console.log(JSON.stringify(inject(!check&&!process.argv.includes('--dry-run'),check),null,2));
}





