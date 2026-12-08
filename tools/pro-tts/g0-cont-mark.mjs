// G0 item 7: continuation-mark test. For clauses cut at a comma, render (a) the whole clause and (b) the first part alone with
// final:false + cont ',' and cont '' (production normalizeIPA/encodeIPA), then g0-cont-mark.py compares the cut tail with the
// same point in the whole render (F0 drop in the last 200 ms, lengthening). Usage:
// node tools/pro-tts/g0-cont-mark.mjs <packDir> <voicesDir> <outDir> [voices=daniel,yael] [n=40] [steps=4]
import fs from 'node:fs'; import { pathToFileURL } from 'node:url';
import { createBlue, SR } from '../../site/js/blue-core.js';
import { prepareForTTS, pauseChunks } from '../../site/js/tts-prep.js';
import { textToIPA } from '../../site/js/g2p.js';
const [P, VD, OUT, voices = 'daniel,yael', N = '40', STEPS = '4'] = process.argv.slice(2);
const data = JSON.parse(fs.readFileSync(new URL('../../site/voice/stress-he.json', import.meta.url), 'utf8'));
const items = []; const D = new URL('../../site/data/torah/Genesis/', import.meta.url).pathname;
for (const ch of fs.readdirSync(D).sort((a, b) => parseInt(a) - parseInt(b))) {
  for (const v of JSON.parse(fs.readFileSync(D + ch, 'utf8')).v) {
    const prep = prepareForTTS(v, { stress: true, divineName: 'hashem' });
    const cs = pauseChunks(prep).map(x => x.c).filter(Boolean).map(c => textToIPA(c, { data, accents: v }));
    for (let i = 0; i + 1 < cs.length; i++) {
      const a = cs[i].trim(), b = cs[i + 1].trim();
      if (a.endsWith(',') && a.split(' ').length >= 3 && b.split(' ').length >= 2) items.push({ id: `gen${parseInt(ch)}_${items.length}`, a, b });
    }
    if (items.length >= +N) break;
  }
  if (items.length >= +N) break;
}
const ORT = new URL('../../site/voice/ort/', import.meta.url).pathname; const ort = await import(pathToFileURL(ORT + 'ort.wasm.bundle.min.mjs'));
ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = fs.readFileSync(ORT + 'ort-wasm-simd-threaded.wasm');
const f = n => async () => new Uint8Array(fs.readFileSync(`${P}/${n}`));
const blue = await createBlue(ort, { files: { dp: f('duration_predictor_style.onnx'), te: f('text_encoder.onnx'), ve: f('vector_estimator.onnx'), voc: f('vocoder.onnx') }, vocab: JSON.parse(fs.readFileSync(`${P}/vocab.json`, 'utf8')) });
function wav(a) { const b = Buffer.alloc(44 + a.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + a.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(a.length * 2, 40); for (let i = 0; i < a.length; i++) b.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(a[i] * 32767))), 44 + i * 2); return b; }
fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(`${OUT}/items.json`, JSON.stringify(items, null, 1));
for (const vn of voices.split(',')) {
  const voice = JSON.parse(fs.readFileSync(`${VD}/${vn}.json`, 'utf8'));
  for (const it of items) {
    const o = { voice, steps: +STEPS };
    fs.writeFileSync(`${OUT}/${it.id}_${vn}_full.wav`, wav((await blue.synth(`${it.a} ${it.b}`, o)).audio));
    fs.writeFileSync(`${OUT}/${it.id}_${vn}_comma.wav`, wav((await blue.synth(it.a, { ...o, final: false, cont: ',' })).audio));
    fs.writeFileSync(`${OUT}/${it.id}_${vn}_none.wav`, wav((await blue.synth(it.a, { ...o, final: false, cont: '' })).audio));
  }
}
await blue.release(); console.log(JSON.stringify({ items: items.length, voices, steps: +STEPS }));
