# Pro voice – implementation map (plan v13 -> code)

Status: shipped behind `pro: hidden` (opened per device by `?pro-unlock=<code>`; only the SHA-256 is in the repo).
Tests: `tests/pro-voice.test.mjs` (node, part of `npm test`); browser end-to-end: `/workspace/pro-tts/e2e` (headless
Chrome against the real `site/`, results in `verification/PRO-TTS-E2E.md`).

| Plan item | Where | Status |
|---|---|---|
| §4.1 analyzer, layer A (niqqud level, letter-wise merge with conflicts, priority edit > source > Phonikud > voc-lex > rules) | `site/js/analyzer.js` (`analyze`, `mergeNiqqud`, `niqqudLevel`, `wins`) | done |
| §4.1.3 voc-lex (uni/bi/tri, matres projection) | `tools/pro-tts/build-voclex.mjs` -> `site/voice/pro/voclex.json` (400 KB); holdout `tools/pro-tts/voclex-holdout.json` | done – holdout precision 0.935, hit rate 0.385 (test-enforced ≥ 0.90 / ≥ 0.30) |
| §4.1.7 `chooseCut` single cut source, tiers, boundary rule (negation, Divine Name, maqaf / construct, abbreviation, short quote) | `analyzer.js` | done |
| K14 punctuation for synthesis only | `completePunct` | done |
| K17 / T-ANY mixed script (URL, Latin, emoji, unknown) never silent | `scriptPass` + analysis view notes | done (Latin is announced as "טקסט באנגלית"; the `<en>` segment G2P is deferred, see below) |
| §4.2 opening planner (phrase cuts in the first 30 s, ramp), LONG_CLAUSE ≤ 12 s, continuation mark `,` with `final:false` | `splitChunk`, `ProSpeaker.planOpening` | done |
| §4.2 BlueV3 worker, ORT imported by URL, threads only under COI + SAB | `site/js/blue-worker.js`, `blue-core.js` | done (e2e: COI true, 4 threads) |
| §4.2 self-test (2 lengths, threads 2 / min(4, cores), RTF ≤ 0.8 at 4 steps, 32-bit refusal) | `runSelfTest` | done |
| §4.2 governor (EWMA 0.3, down > 0.85, up only at a paragraph after 60 s calm, pred ≤ 0.75; none in serial mode) | `pro-checks.js` `Governor` | done |
| §4.2 runtime check + re-render with another seed; per-chunk Piper fallback when still suspect | `runtimeCheck`, `blue-worker.js`, `ProSpeaker` | done |
| K18 crash sentinel (stages blue-load, synth, swap-load, phonikud-load, phonikud-run; 2 in 24 h disable) | `pro-checks.js` | done |
| §4.1.8 Phonikud, interleaved-serial (separate worker, terminated after each pass; T = cost + 3 s, M ≥ 60 s; swap at a paragraph; exhaustion ×2 -> off) | `phonikud-worker.js`, `phonikud-core.js` (chunks ≤ 82 tokens), `ProSpeaker.maybeSwap` | done; regular devices only (not lowMem / iOS) |
| Phonikud delivery: default int8 `.onnx` from Phonikud/phonikud-onnx @b806189f, SHA-256 streamed | `PHONIKUD_MODEL`, `pro-sha256.js` | done. `.ort` (lower memory) = later option, needs a mirror repo -> waits for Dudi |
| Caches: `voice-pro-v1` separate from Piper's `voice-v1`; shared ORT files copied, not re-downloaded; real MIME types | `pro-voice.js` `installPro` | done |
| §8.2 COI per device only (opt-in stored in `pro-state`), remote kill switch `coi:off`, `/voice/` from either cache | `site/sw.js` `coiState`, `addCOI`, `respond` | done (unit-tested with fakes; e2e: off before opt-in, on after) |
| §4.3 cloud: Azure BYOK (Avri / Hila), region allowlist, key only inside a worker (IndexedDB `pro-cloud`), opt-in versioned, personal text never sent (paste/file/siddur/Tehillim) | `cloud-core.js`, `cloud-worker.js`, `cloud.js`, `app.js personalText()` | done, mocked in tests; no live call made (no key, no paid use) |
| §4.4 UI: 2+2 voices, download / self-test / delete, Phonikud, cloud, "נתח והקרא טקסט" with source colours, "משוער", word edit, "שפר ניקוד לפני הקראה" | `site/js/pro-ui.js` (loaded with `import()` only when visible) | done |
| §4.4 flags: `flags.json` no-store 1.5 s, saved copy offline, `?safe=1` | `site/js/flags.js`, `site/flags.json`; the SW never caches `flags.json` | done |
| Byte budget K10 | nocfg, adam, emma removed from the site; pack 9 files | done |
| §5 licences | `site/voice/NOTICE.txt` §9–13, `THIRD-PARTY-NOTICES.txt`, `verification/BLUEV3-LICENCE.md`, OpenRAIL-M text shipped, in-app details | done |
| §8.2 rollback | `verification/PRO-TTS-ROLLBACK.md` | done |

## Deferred (each with its gate; nothing here is claimed as done)
- **Human gates (§12, §12.1):** K6-H listening, 30 T-HARM items, the licence sentence, gold reviews, S24 scripted check.
  Without them the deterministic end state applies: the pro voice stays `hidden`.
- **G1/G2 labelled sets (§6)** – K1/K2/K3/K15 sealed sets with Wilson bounds and `pro-tts-eval.yml` re-computation:
  not run in this pass; automatic proxies only (voc-lex holdout, ASR CER on the e2e samples, unit tests).
- **Prepared lessons (`prepared: off`)**, Opus "prepare for listening", HF Space keyless cloud, WebGPU path, `<en>`
  English segments, 24 kHz long-Blob buffer for iOS lock screen: scaffold / flag only, off.
- **iOS:** no Phonikud in v1 (memory); pro voice only where its own self-test passes.
- **Azure live:** only after Dudi confirms an F0 (free) resource and enters his own key.
