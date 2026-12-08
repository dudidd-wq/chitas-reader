// Usage: node summarize.mjs <outDir>  ->  <outDir>/g0-exit.json : pass/fail per automated G0 exit item (plan §7).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { analyseSwap } from './swap-sim.mjs';
const d = process.argv[2]; const R = Object.fromEntries(readdirSync(d).filter(f => f.endsWith('.json') && f !== 'g0-exit.json').map(f => [f.slice(0, -5), JSON.parse(readFileSync(`${d}/${f}`, 'utf8'))]));
const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const rng = (seed => () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296)(7);
const bootRatio = (A, B, n = 2000) => { const r = []; for (let i = 0; i < n; i++) { const a = A.map(() => A[Math.floor(rng() * A.length)]), b = B.map(() => B[Math.floor(rng() * B.length)]); r.push(med(b) / med(a)); } r.sort((x, y) => x - y); return [r[Math.floor(n * 0.025)], r[Math.floor(n * 0.975)]]; };
const out = { items: {} };
const rtf = Object.entries(R).filter(([k, v]) => /^t\d_s\d_[a-z]+$/.test(k) && v.ok).map(([k, v]) => ({ k, warmShort: v.rtfShort, warmLong: v.rtfLong, cold: v.coldRtf, shortRuns: v.shortRuns, longRuns: v.longRuns, coi: v.coi, threads: v.threads }));
for (const c of rtf) c.pass = Math.max(c.warmShort, c.warmLong) <= 0.8; // per (voice, steps, threads) cell
out.items['1_rtf'] = { cells: rtf, pass_t4s4: !!R.t4_s4_daniel?.ok && Math.max(R.t4_s4_daniel.rtfShort, R.t4_s4_daniel.rtfLong) <= 0.8, midrange_t2_le_0_5: Math.max(R.t2_s4_daniel?.rtfShort ?? 9, R.t2_s4_daniel?.rtfLong ?? 9) <= 0.5 };
const failed = Object.entries(R).filter(([, v]) => !v.ok).map(([k, v]) => ({ k, err: String(v.err || (v.parts || []).map(x => x && x.err).filter(Boolean).join(' | ')).slice(0, 300) }));
out.failedConfigs = failed;
const mems = Object.entries(R).filter(([k, v]) => v.ok && !k.startsWith('piper')).map(([k, v]) => ({ k, peakTree: v.peakTreePssMB, peakRenderer: v.peakRendererRssMB, overIdleTree: v.peakTreeOverIdleMB, steadyTree: v.steadyTreePssMB, steadyRenderer: v.steadyRendererRssMB }));
const blueMem = mems.filter(m => /^t\d/.test(m.k));
for (const m of mems) { m.passPeak = m.peakRenderer != null && m.peakRenderer <= 900; m.passSteady = m.steadyRenderer == null ? null : m.steadyRenderer <= 800; } // per configuration: only served configurations must pass (plan K9(c))
// K9(c): the renderer RSS (page + dedicated workers + ORT pthreads) governs both ceilings; tree PSS is reported
const steadyRows = blueMem.filter(m => m.steadyRenderer != null);
out.items['2_memory'] = { rows: mems, governs: 'renderer RSS', note: 'per-configuration passPeak/passSteady; the global flags below are informational', pass_blue_peak_le_900: blueMem.length > 0 && blueMem.every(m => m.peakRenderer <= 900), pass_blue_steady_le_800: steadyRows.length > 0 && steadyRows.every(m => m.steadyRenderer <= 800) };
out.items['2b_phonikud_alone_le_900'] = Object.entries(R).filter(([k]) => k.startsWith('phonikud_alone')).map(([k, v]) => ({ k, ok: !!v.ok, loadMs: v.loadMs, msMedian: v.msMedian, peakRenderer: v.peakRendererRssMB, pass: !!v.ok && v.peakRendererRssMB <= 900 }));
const ccs = Object.entries(R).filter(([k]) => k.startsWith('concurrent_')); // every concurrent config (int8 and ort+lean)
// 12_swap: K9(f) serial is judged on the sustained .onnx runs (the v1 default); .ort runs are the approval-gain comparison (item 13). Peak renderer RSS across all swaps <= 1400 MB.
out.items['12_swap'] = Object.entries(R).filter(([k]) => k.startsWith('swap_')).map(([k, v]) => { const parts = v.parts || []; const a = analyseSwap(parts);
  return { k, ok: !!v.ok, gatesK9f: /^swap_sustained\d+_onnx_settle$/.test(k), stressBound: /^swap_sustained\d+_onnx$/.test(k), peakRenderer: v.peakRendererRssMB, passPeak: v.peakRendererRssMB != null && v.peakRendererRssMB <= 1400,
    phonikudBlockMs: parts.filter(q => q && q.engine === 'phonikud').map(q => q.blockMs), phonikudLoadMs: parts.filter(q => q && q.engine === 'phonikud').map(q => q.loadMs), phonikudThreads: parts.filter(q => q && q.engine === 'phonikud').map(q => q.threads), blueLoadMs: parts.filter(q => q && !q.engine).map(q => q.loadMs), ...a,
    passTtfa: a.ttfaMs != null && a.ttfaMs <= 3000, ttfaNote: 'bench TTFA includes the cold BlueV3 load (production: cached) - conservative bound' }; });
for (const r of out.items['12_swap']) r.passK9f = r.ok && r.passD && r.passGaps && r.passPeak;
const gate = out.items['12_swap'].filter(r => r.gatesK9f);
out.items['12_k9f_serial'] = { judgedOn: gate.map(r => r.k), pass: gate.length > 0 && gate.every(r => r.passK9f), ttfaPass: gate.length > 0 && gate.every(r => r.passTtfa), stressBoundNoSettle: out.items['12_swap'].filter(r => r.stressBound).map(r => ({ k: r.k, passK9f: r.passK9f, peakRenderer: r.peakRenderer })) };
out.items['5_concurrent_le_1400'] = ccs.map(([k, cc]) => ({ k, governs: 'renderer RSS', peakRenderer: cc.peakRendererRssMB, peakTree: cc.peakTreePssMB, overIdle: cc.peakTreeOverIdleMB, ok: !!cc.ok, blueRtf: cc.parts?.[1] && { short: cc.parts[1].rtfShort, long: cc.parts[1].rtfLong }, pass: !!cc.ok && cc.peakRendererRssMB != null && cc.peakRendererRssMB <= 1400 && Math.max(cc.parts?.[1]?.rtfShort ?? 9, cc.parts?.[1]?.rtfLong ?? 9) <= 0.8 }));
const soak = Object.entries(R).filter(([k]) => /_soak1800$/.test(k)).map(([k, v]) => ({ k, drift: v.drift, chunks: v.soakChunks, pass: v.ok && v.drift != null && v.drift <= 1.15 }));
out.items['3_soak'] = { rows: soak, pass: soak.length > 0 && soak.every(x => x.pass) };
const pip = c => Object.entries(R).filter(([k, v]) => v.ok && k.startsWith('piper_') && k.includes(c)).map(([, v]) => v.rtfMedian).filter(x => x != null);
const A = pip('_nocoi_'), B = pip('_coi_');
const ci = A.length && B.length ? bootRatio(A, B) : null;
out.items['4_piper_coi'] = ci ? { rounds: [A.length, B.length], medNoCoi: med(A), medCoi: med(B), ratioCI95: ci, fail: ci[0] > 1.05 } : null;
const th = R['t4_s4_daniel_soak300_taskset2'], base = R.t4_s4_daniel;
out.items['6_os_throttle_valid'] = th?.ok && base?.ok ? { ratioLong: +(th.rtfLong / base.rtfLong).toFixed(2), valid: th.rtfLong / base.rtfLong >= 1.4, note: 'validates the throttle only; the governor-under-throttle test is G2' } : null;
out.items['7_continuation_mark'] = 'tools/pro-tts/g0-cont-mark.mjs (G0, box/runner; not in this job)';
out.items['8_coi_pages'] = 'tests/playwright/coi-pages.spec (G0 smoke over main pages with the SW; not in this job)';
writeFileSync(`${d}/g0-exit.json`, JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1).slice(0, 3000));
