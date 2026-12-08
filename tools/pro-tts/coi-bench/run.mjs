// Usage: node run.mjs <port> <outDir> <configs-json>   env CHROME=<path>. Samples PSS/RSS of the launched browser process tree every 1 s.
import { writeFileSync } from 'node:fs'; import { execSync } from 'node:child_process';
const PW = process.env.PW || 'playwright-core'; const { chromium } = await import(PW);
const [port, outDir, cfgJson] = process.argv.slice(2); const cfgs = JSON.parse(cfgJson);
import { readFileSync } from 'node:fs';
const pss = pid => { try { return +/Pss:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))[1]; } catch { return 0; } };
// memory of this node process's descendants only (browser, GPU, renderer; dedicated workers + ORT pthreads live in the renderer):
// tree PSS (shared pages split, no double count) and the largest single process RSS (= the renderer) in MB
const mem = () => { try {
  const rows = execSync('ps -eo pid=,ppid=,rss=').toString().trim().split('\n').map(l => l.trim().split(/\s+/).map(Number));
  const kids = new Map(); for (const [pid, pp] of rows) { if (!kids.has(pp)) kids.set(pp, []); kids.get(pp).push(pid); }
  const rs = new Map(rows.map(r => [r[0], r[2]])); let tree = 0, top = 0; const st = [...(kids.get(process.pid) || [])];
  while (st.length) { const x = st.pop(); tree += pss(x); top = Math.max(top, rs.get(x) || 0); st.push(...(kids.get(x) || [])); }
  return { tree: Math.round(tree / 1024), top: Math.round(top / 1024) }; } catch { return { tree: 0, top: 0 }; } };
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
const p = await b.newPage(); p.on('console', m => m.type() === 'error' && console.log('console:', m.text()));
const base = `http://127.0.0.1:${port}/index.html`;
const one = async (c, coi) => {
  const idle = mem(); const samples = []; const iv = setInterval(() => samples.push(mem()), 1000);
  const r = c.concurrent ? { ok: true, parts: await p.evaluate(cs => window.runMany(cs), c.concurrent) } : await p.evaluate(c => window.run(c), c); clearInterval(iv);
  const long = c.soakSec >= 120 || (c.concurrent && c.concurrent.some(x => x.soakSec >= 120 || x.durSec >= 120));
  const med = k => { if (!long) return null; const t = samples.slice(-60).map(x => x[k]).sort((a, b) => a - b); return t[Math.floor(t.length / 2)] ?? null; };
  const res = { ...c, pageCoi: coi, ...r, idle, peakTreePssMB: Math.max(0, ...samples.map(x => x.tree)), peakRendererRssMB: Math.max(0, ...samples.map(x => x.top)), steadyTreePssMB: med('tree'), steadyRendererRssMB: med('top') };
  const tag = process.env.TAG ? '_' + process.env.TAG : '';
  const name = (c.concurrent ? 'concurrent_' + c.concurrent.map(x => x.engine || `t${x.threads}s${x.steps}`).join('+') : null) || (c.engine === 'piper' ? `piper_${c.variant.replace(/\W+/g, '_')}_${coi ? 'coi' : 'nocoi'}` : c.engine === 'phonikud' ? 'phonikud_alone' : `t${c.threads}_s${c.steps}_${c.voice || 'daniel'}${c.soakSec ? '_soak' + c.soakSec : ''}`) + tag;
  writeFileSync(`${outDir}/${name}.json`, JSON.stringify(res));
  const { chunks, prog, ...short } = res; console.log(JSON.stringify(short));
};
const pre = cfgs.filter(c => c.nosw), post = cfgs.filter(c => !c.nosw);
if (pre.length) { await p.goto(base); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 }); const c0 = await p.evaluate(() => window.COI); for (const c of pre) await one(c, c0); }
await p.goto(base + '?sw=1'); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 }); await p.waitForTimeout(1500); await p.waitForFunction(() => document.title === 'ready');
const coi = await p.evaluate(() => window.COI); console.log('page coi', coi);
for (const c of post) await one(c, coi);
await b.close();
