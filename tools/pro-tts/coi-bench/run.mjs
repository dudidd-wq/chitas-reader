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
// Each config runs in a FRESH browser (memory decisions must not inherit a previous worker's heap); results carry commit + pack hashes.
const meta = { commit: process.env.GITHUB_SHA || null, runId: process.env.GITHUB_RUN_ID || null, packSha256: process.env.PACK_SHA || null };
const base = `http://127.0.0.1:${port}/index.html`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const open = async sw => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox'] });
  const p = await b.newPage(); p.on('console', m => m.type() === 'error' && console.log('console:', m.text()));
  await p.goto(base + (sw ? '?sw=1' : '')); await p.waitForFunction(() => document.title === 'ready', null, { timeout: 60000 });
  if (sw) { await p.waitForTimeout(1500); await p.waitForFunction(() => document.title === 'ready'); }
  return { b, p, coi: await p.evaluate(() => window.COI) };
};
const settle = async () => { let last = mem(), k = 0; while (k++ < 20) { await sleep(1000); const m = mem(); if (Math.abs(m.tree - last.tree) <= 10) return m; last = m; } return last; };
let idx = 0;
for (const c of cfgs) {
  const { b, p, coi } = await open(!c.nosw);
  const idle = await settle(); const samples = []; const iv = setInterval(() => samples.push(mem()), c.swap ? 250 : 1000); // swap: catch the terminate->load transient
  const r = c.swap ? await p.evaluate(cs => window.runSeq(cs), c.swap).then(parts => ({ ok: parts.every(x => x && x.ok), parts })) : c.concurrent ? await p.evaluate(cs => window.runMany(cs), c.concurrent).then(parts => ({ ok: parts.every(x => x && x.ok), parts })) : await p.evaluate(c => window.run(c), c); clearInterval(iv);
  const long = c.soakSec >= 120 || c.durSec >= 120 || (c.concurrent && c.concurrent.some(x => x.soakSec >= 120 || x.durSec >= 120));
  const med = k => { if (!long) return null; const t = samples.slice(c.swap ? -240 : -60).map(x => x[k]).sort((a, b) => a - b); return t[Math.floor(t.length / 2)] ?? null; };
  const pk = k => Math.max(0, ...samples.map(x => x[k]));
  const res = { ...c, ...meta, order: idx, pageCoi: coi, ...r, idle, peakTreePssMB: pk('tree'), peakRendererRssMB: pk('top'), peakTreeOverIdleMB: pk('tree') - idle.tree, peakRendererOverIdleMB: pk('top') - idle.top, steadyTreePssMB: med('tree'), steadyRendererRssMB: med('top') };
  const tag = process.env.TAG ? '_' + process.env.TAG : '';
  const name = (c.swap ? 'swap_' + (c.label || c.swap.map(x => x.engine ? x.engine + (x.model || '') + (x.tokens || '') + 'p' + (x.pthreads || 1) : `t${x.threads}s${x.steps}`).join('+')) : c.concurrent ? 'concurrent_' + c.concurrent.map(x => x.engine ? x.engine + (x.model || '') : `t${x.threads}s${x.steps}`).join('+') : c.engine === 'piper' ? `piper_${c.variant.replace(/\W+/g, '_')}_${coi ? 'coi' : 'nocoi'}_r${c.round ?? idx}` : c.engine === 'phonikud' ? `phonikud_alone_${c.src || 'buffer'}${c.model ? '_' + c.model : ''}${c.lean ? '_lean' : ''}` : `t${c.threads}_s${c.steps}_${c.voice || 'daniel'}${c.soakSec ? '_soak' + c.soakSec : ''}`) + tag;
  writeFileSync(`${outDir}/${name}.json`, JSON.stringify(res));
  const { chunks, prog, ...short } = res; console.log(JSON.stringify(short));
  await b.close(); idx++;
}
