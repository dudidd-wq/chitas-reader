// Unit tests of the interleaved-serial swap analysis (plan §4.1.8, G0 item 12) on synthetic timelines.
import test from 'node:test'; import assert from 'node:assert/strict';
import { analyseSwap } from '../tools/pro-tts/coi-bench/swap-sim.mjs';
const blue = (loadMs, n, sec, ms) => ({ wallMs: loadMs + n * ms, chunks: Array.from({ length: n }, () => [sec, ms]) });
const ph = ms => ({ engine: 'phonikud', wallMs: ms });
test('feasible: D <= 0.85 per cycle and no gap', () => {
  // 60 s initial span at RTF 0.35, then cycles of Phonikud 15 s + BlueV3 (1 s load, 60 s audio at RTF 0.35 = 21 s)
  const r = analyseSwap([blue(1000, 12, 5, 1750), ph(15000), blue(1000, 12, 5, 1750), ph(15000), blue(1000, 12, 5, 1750)]);
  assert.equal(r.nCycles, 2); assert.ok(r.cycles.every(c => c.D < 0.85)); assert.equal(r.passD, true); assert.equal(r.nGaps, 0); assert.equal(r.passGaps, true); assert.equal(r.ttfaMs, 2750);
});
test('infeasible: D > 0.85 fails passD and produces gaps', () => {
  const r = analyseSwap([blue(1000, 4, 5, 3500), ph(40000), blue(1000, 4, 5, 3500), ph(40000), blue(1000, 4, 5, 3500)]);
  assert.ok(r.Dmax > 0.85); assert.equal(r.passD, false); assert.ok(r.nGaps > 0);
});
test('exhaustion: a short initial span runs dry during the first swap', () => {
  // 10 s of initial audio, then a 30 s swap: playback waits ~20 s
  const r = analyseSwap([blue(1000, 2, 5, 1750), ph(30000), blue(1000, 12, 5, 1750)]);
  assert.equal(r.nGaps, 1); assert.ok(r.maxGapMs > 19000 && r.maxGapMs < 25000); assert.equal(r.passGaps, false);
});
