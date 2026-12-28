// Node 22+. Input is the reviewed ledger, keyed by exact Hebrew and original location.
// Run in the project root. --check verifies without writing, --dry-run previews counts.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const base='site/data/siddur/';
const ledger=read('siddur_notes_verdict.json');
const index=read(base+'index.json');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const unique={keep:0,remove:0,fix:0},blocks={...unique},slots=new Map();
assert.equal(ledger.length,782);
assert.equal(new Set(ledger.map(r=>r.he)).size,782);
for(const row of ledger){
  assert.ok(Object.hasOwn(unique,row.verdict) && /[א-ת]/.test(row.reason));
  unique[row.verdict]++;
  assert.ok(row.occurrences.length);
  for(const n of row.occurrences){
    const key=n.file+'#'+n.idx;
    assert.ok(!slots.has(key),key);
    const before=['n',n.en,row.he];
    const after=row.verdict==='keep'?before:row.verdict==='remove'?['','']:
      ['n',n.replacement.en,n.replacement.he];
    slots.set(key,{before,after});
    blocks[row.verdict]++;
  }
}
assert.equal(slots.size,1525);
if(fs.existsSync('siddur_notes_all.json')){
  const original=read('siddur_notes_all.json');
  assert.equal(original.length,slots.size);
  for(const n of original)assert.deepEqual(slots.get(n.file+'#'+n.idx)?.before,['n',n.en,n.he]);
}
const writes=[],translations=new Map();
let sections=0,after=0;
function record([type,en,he]){
  if(type!=='n')return;
  assert.ok(en && /[א-ת]/.test(he));
  if(translations.has(en))assert.equal(translations.get(en),he,en);
  translations.set(en,he);
}
for(const book of index.books)for(let j=1;j<=book.secs.length;j++){
  const file=book.id+'/'+j+'.json',d=read(base+file),orig=structuredClone(d);
  sections++;
  for(let i=0;i<d.b.length;i++){
    const key=file+'#'+i,slot=slots.get(key);
    if(slot){
      assert.ok(equal(d.b[i],slot.before)||equal(d.b[i],slot.after),'Unexpected note at '+key);
      d.b[i]=slot.after;
      slots.delete(key);
    }else assert.notEqual(d.b[i][0],'n','Unclassified '+key);
    if(d.b[i][0]==='n')after++;
    if(d.b[i][0]==='t')d.b[i][1].flat().forEach(record);
    else record(d.b[i]);
  }
  for(const k in d.say){
    assert.ok(['p','t'].includes(d.b[k]?.[0]),file+'#'+k);
    assert.deepEqual(orig.b[k],d.b[k]);
  }
  assert.deepEqual(d.say,orig.say);
  if(!equal(orig,d))writes.push([base+file,d]);
}
assert.equal(sections,73);
assert.equal(slots.size,0);
assert.equal(after,blocks.keep+blocks.fix);
assert.ok(translations.size>900);
const tablePath='tools/data/siddur-he.json';
const table=fs.existsSync(tablePath)?read(tablePath):{};
const updated={...table,notes:Object.fromEntries(translations),runs:{...table.runs,...index.heRuns}};
const refresh=!equal(table,updated);
console.log(JSON.stringify({sections,unique,blocks,before:1525,after,translations:translations.size,changed:writes.length,refresh}));
if(process.argv.includes('--check')){
  assert.equal(writes.length,0);
  assert.ok(!refresh);
}else if(!process.argv.includes('--dry-run')){
  fs.mkdirSync('tools/data',{recursive:true});
  if(refresh)writes.push([tablePath,updated]);
  for(const [path,obj] of writes)fs.writeFileSync(path,JSON.stringify(obj));
}
