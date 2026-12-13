# Pro voice – implementation map (plan v13 -> code)

Status: shipped behind `pro: hidden` (opened per device by `?pro-unlock=<code>`; only the SHA-256 is in the repo).
Tests: `tests/pro-r4.test.mjs`, `tests/pro-voice.test.mjs` & `tests/pro-corpus-e2e.test.mjs` (node + Playwright Chrome, part of `npm test`); SW upgrade Playwright check: `tools/pro-tts/sw-upgrade.mjs` (`npm run sw-upgrade`); browser E2E evidence in `verification/PRO-TTS-E2E.md`.

## Implementation map

| Plan item | Where | Status |
|---|---|---|
| §4.1 analyzer, layer A (niqqud level, letter-wise merge with `keepPh`, priority edit > source > Phonikud > voc-lex > rules; edits keyed by `${offset}:${skel}` with skeleton verification) | `site/js/analyzer.js` (`analyze`, `mergeNiqqud`, `niqqudLevel`, `wins`), `LOCKED` Divine-Name substitutes | done |
| §4.1.3 voc-lex (uni/bi/tri, matres projection) | `tools/pro-tts/build-voclex.mjs` -> `site/voice/pro/voclex.json` (400 KB); holdout `tools/pro-tts/voclex-holdout.json` | done – holdout precision 0.935, hit rate 0.385 (test-enforced ≥ 0.90 / ≥ 0.30) |
| §4.1.4 stress (cantillation incl. prepositive/postpositive `NONSTRESS`, verified exception list `stress-he.json` `excForce`, Torah/Tehillim suffix model, vocal shva & qamatz katan, Ashkenazi `milelStress`, Aramaic speech compilation with `NACH` `\|`) | `site/js/g2p.js` (`stressFromAccents`, `predictStress`, `markShvaNa`, `markQamatzKatan`, `milelStress`, `textToIPA`, trace `raw` field), `tools/aramaic-speech.mjs` | done in shared G2P / build tools (homograph separator, unpointed Aramaic dialect tagging, Yiddish detection deferred – see below) |
| §4.1.7 `chooseCut` single cut source, tiers, boundary rule (extended negation list + prefixes, Divine Name compounds, maqaf / construct `isNasmach`, abbreviation, short quote) | `site/js/analyzer.js` (`CUT_KINDS`, `isNegation`, `isDivine`, `isNasmach`, `boundaryOK`, `chooseCut`) | done |
| §4.1.7 C runtime guards (Divine Name in text & IPA, bare geresh consonant check using `raw`, pointed negation/`אל` preservation, `NEGATION_NIQQUD` finite negation vocabulary, vowel guard on unpointed `לא`/`לו`/`אל`, per-match Name evidence and trace-based prefixed IPA defence, `encodeIPA` dropped IPA check; unpointed `אל` disambiguation explicitly out of scope per `PRO-TTS-NEGATION.md`) | `site/js/pro-guard.js` (`divineGuard`, `ipaGuard`, `gereshGuard`, `safeNegationNiqqud`, `NEGATION_NIQQUD`), `blue-worker.js`, `blue-core.js` (`dropped`), `cloud-core.js` | done |
| K14 punctuation for synthesis only (`Q_OPEN`, separate `K14` list, no `?` in source-pointed/cantillated text or after `:`/quote, 18-word clause cut) | `site/js/analyzer.js` (`completePunct`, `splitChunk`) | done |
| K17 / T-ANY mixed script (URL, Latin, emoji, curly quotes/brackets/slash/ellipsis, unknown) never silent | `site/js/analyzer.js` (`scriptPass`) + analysis view notes | done (Latin announced as "טקסט באנגלית"; `<en>` segment G2P deferred) |
| §4.2 opening planner (first-chunk target `(1.3 - 0.1)/RTF_short`, phrase cuts in first 30 s, ramp, `HEADING` kind support), `LONG_CLAUSE` ≤ 12 s, continuation mark `,` with `final:false`, sentence-end `final:true` | `site/js/analyzer.js` (`splitChunk`, `carryPrimary`), `site/js/pro-voice.js` (`ProSpeaker.planOpening`) | done |
| §4.2 BlueV3 worker, ORT imported by URL, threads only under COI + SAB, idle release, duplicate-play guard `played`, `setVoice` serial when Phonikud active, `suspectChunk` per-half `pieceAcc` | `site/js/blue-worker.js`, `blue-core.js`, `pro-voice.js` | done |
| §4.2 self-test (2 lengths, threads 2 / min(4, cores), RTF ≤ 0.8 at 4 steps, 64-bit probe only when unknown, verdict bound to COI/threads/pack, refuses while playing) | `site/js/pro-voice.js` (`runSelfTest`, `selfTestValid`, `proBitness`) | done |
| §4.2 governor (EWMA 0.3, down > 0.85 or buffer starvation after 3 chunks, never below min, up only at paragraph after 60 s calm, pred ≤ 0.75) | `site/js/pro-checks.js` (`Governor`) | done |
| §4.2 runtime check + re-render with another seed; `suspectChunk` (Piper any gender + `lowMem` BlueV3 release, split halves, else fail to existing engine) | `site/js/pro-checks.js` (`runtimeCheck`), `blue-worker.js`, `pro-voice.js` | done |
| K18 crash sentinel (stages `blue-load`, `synth`, `swap-load`, `phonikud-load`, `phonikud-run`; `crashed` vs `terminated-by-swap`; 2-crash session cap stops with `pro-crashed` even with Piper; max 1 retry/entry+text, stable across queue splices; `resetCrashes` on unlock/settings reload) | `site/js/pro-checks.js`, `pro-voice.js` (`workerCrashes`, `resetCrashes`), `pro-ui.js` | done |
| §4.1.8 & §7.1 Phonikud pre-pass (see ARM decision below): separate worker terminated after pass, `AbortSignal` cancel on `pause`/`stop`/`pagehide`/`visibilitychange`, 3000-char cap (`PREPASS_MAX_CHARS`), watchdog `phonikud-timeout`, mark stripping, skeleton alignment `alignPhonikud`, `repointPiece`, `settleMemory` | `site/js/phonikud-worker.js`, `phonikud-core.js`, `pro-voice.js` (`SERIAL_SWAP = false`, `PREPASS_MAX_CHARS`, `runPrepass`, `runPhonikud`, `abortPhonikud`, `applyPhonikud`), `pro-ui.js` | done (pre-pass opt-in; serial `maybeSwap` kept unit-tested via `opts.serialSwap` for future `.ort`) |
| Phonikud delivery: default int8 `.onnx` from `Phonikud/phonikud-onnx` @b806189f, streaming SHA-256 via `TransformStream` + staging cache `voice-pro-tmp` | `site/js/pro-files.js` (`PHONIKUD_MODEL`), `pro-sha256.js`, `pro-voice.js` (`fetchVerified`) | done |
| Caches: `voice-pro-v1` separate from Piper's `voice-v1`; shared ORT files copied with real MIME types & SHA-256 checked on fetch | `site/js/pro-voice.js` (`installPro`, `mimeOf`) | done |
| §8.2 COI per device only (Chromium-only marker in `pro-state`, non-blocking `coiState` + `caches.has` + single-flight background `flags.json` refresh, fail-open `addCOI`, `?safe=1`/`?no-coi=1`/non-isolated cleanup with boot-time `hadCoiAtBoot` guard) | `site/sw.js`, `site/js/flags.js` (`isChromium`, `coiStartup`, `clearCoiMarker`), `site/js/app.js`, `site/sw-kill.js`, `tools/pro-tts/sw-upgrade.mjs` | done |
| §4.3 cloud: Azure BYOK (Avri / Hila), region allowlist, key only inside worker (cached IDB `pro-cloud`, atomic usage tx), opt-in versioned, personal text refused 3×, `analyzer.js` pointing + `loadVoclex()`, `capPieces ≤ 3000`, 450K monthly counter, `divineGuard`, `cloud-empty` on empty audio, separate `R.cloudBroken` | `site/js/cloud-core.js`, `cloud-worker.js`, `cloud.js`, `app.js` | done, mocked in tests; no live call made |
| §4.4 UI: 2+2 voices, download / self-test / delete, Phonikud + pre-pass checkbox (up to 3,000 chars), cloud opt-in/usage/threat-model note, "נתח והקרא טקסט" (`#pa-read` uses `ana.text` + clean `escHtmlText`, `#pa-ph` aborts on close), previous engine restored, OpenRAIL-M link | `site/js/pro-ui.js` (loaded with `import()` only when visible) | done |
| §4.4 flags: `flags.json` `no-store` 1.5 s, saved copy offline, storage-safe getters, `?pro-unlock` stripped with `history.replaceState`, `?safe=1` | `site/js/flags.js`, `site/flags.json`; SW never caches `flags.json` | done |
| Byte budget K10 | `nocfg`, `adam`, `emma` removed from site; pack 9 files | done |
| §5 licences | `site/voice/NOTICE.txt` §9–13, `THIRD-PARTY-NOTICES.txt`, `verification/BLUEV3-LICENCE.md`, OpenRAIL-M text shipped | done |
| §8.2 rollback | `verification/PRO-TTS-ROLLBACK.md`, `site/sw-kill.js` | done |

## ARM K9(f) decision (run 47979515537)
- **Measured on ARM Chromium (GitHub runner `47979515537`):** interleaved-serial Phonikud+BlueV3 swaps achieved `D = 0.52–0.60` and 0 playback gaps, **but** peak renderer RSS reached `1937–1984 MB` even with a `1.5 s` settle (`1972 MB` on a single swap), exceeding the `1.4 GB` cap.
- **Per PLAN §7.1** (`"שיא RSS בהחלפות > 1.4GB (גם אחרי settle)"`): serial K9(f) is declared **FAILED** for `.onnx`.
- **Implementation:** `ProSpeaker` disables in-player swaps via `SERIAL_SWAP = false` (keeping `maybeSwap()` tested via `opts.serialSwap` for a future `.ort` model). On regular devices with Phonikud installed and the reader's opt-in (`#pro-ph-prepass`, `"שפר ניקוד לפני הקראה (לא בזמן אמת)"`, stored in `localStorage` via `flags.js`), `ProSpeaker.play()` terminates any BlueV3 worker, runs Phonikud on all unpointed entries with progress and time estimate from `swapPlan` `msPer82`, applies via `applyPhonikud`, waits `1.5 s` settle (`settleMemory`), and only then loads BlueV3. Without opt-in, playback starts immediately with voc-lex/rules (`"משוער"`). The paste dialog keeps its explicit `#pa-ph` button. Recorded in `tools/pro-tts/decisions.json` (`k9f_serial_arm_result`).

## Release notes (live-app impact, L2–L4)
- **SW precache (L2):** `site/sw.js` `ASSETS` precaches the pro modules (~110 KB) so offline mode works cleanly; at runtime `app.js` statically imports only `flags.js` (~3.5 KB) and dynamically `import()`s `pro-ui.js` / `pro-voice.js` / `cloud.js` only when `proVisible()` is true.
- **No `'pro-state'` cache for non-opted users (L3):** `sw.js` `coiState()` checks `caches.has('pro-state')` before `caches.open('pro-state')`, so devices that never enabled Pro never create a `'pro-state'` cache.
- **`flags.json` fetch (L3):** `app.js` fetches `flags.json` (`cache: 'no-store'`, 1.5 s timeout) non-blocking after startup.
- **Preferences / backups unchanged (L4):** `DEFAULT_PREFS` in `store.js` has no new pro keys; pro voice settings (`pro-voice`, `pro-prev-engine`, `pro-ph-prepass`) live in `localStorage` via `flags.js`.

## Deferred (each with its gate; nothing here is claimed as done)

| Item | Gate |
|---|---|
| Human gates (§12, §12.1): K6-H listening, 30 T-HARM items, licence sentence, gold reviews, S24 scripted check | Deterministic end state: pro voice stays `pro: hidden` until approved |
| G1/G2 labelled sets (§6): K1, K2, K3, K15 sealed sets with Wilson bounds and `pro-tts-eval.yml` | G1/G2 eval run on box/CI |
| §4.1.4 homograph separator in context (`בָּנוּ`, `בָּאָה`, `קָמָה`, 50 dev / 100 sealed) | K2 homograph sub-gate (≥ 92% sealed, Wilson LB ≥ 85%) |
| §4.1.4 Aramaic dialect tagging of unpointed text & §4.1.4 / K17 Yiddish detection (`<yi>`) | K15 / G1 20-sentence Yiddish check |
| §4.1.7 / §4.2 `<en>` English segment G2P (`frontend/` size & licence audit; currently announced `"טקסט באנגלית"`) | G0 `frontend/` audit + K17 |
| §4.3 Azure `<phoneme>` per-word SSML tags & live Azure synthesis | Dudi F0 resource confirmation + T-ACOUSTIC calibration (≤ 40K chars) + user key |
| §4.3 `prepared: off` lessons, Opus `"הכן להאזנה"`, HF Space keyless cloud | G3 pilot + `PREPARED_PUBLISH=true` + HF Space account |
| §4.1.8 Phonikud `.ort` mirror & serial/lowMem re-enablement; `"Phonikud מציע…"` diff view (`phSuggest`) | Dudi HF repo approval + ARM RSS ≤ 900 MB (`lowMem`) / ≤ 1.4 GB across swaps |
| §4.2 pre-download ~1 s WASM probe (`duration` 1.5 MB RTF warning before 91 MB download) | G2 / K9 |
| §4.2 numeric-equivalence mel-envelope correlation check in `runSelfTest` | G0/G2 threshold calibration |
| §4.2 iOS 60 s soak in `runSelfTest` & 24 kHz long-Blob lockscreen buffer; no Phonikud on iOS in v1 | iOS Safari device verification / K9(e) |
| §4.2 optional syllable-nuclei runtime guard | T-OMIT detector calibration |
| §4.4 `"הקראת כותרות"` UI setting + lesson data heading markers (`CUT_KINDS.HEADING` wired in `splitChunk`/`ProSpeaker.load`) | G4 / Playwright Piper invariance check |
| §4.4 Web Share Target (`manifest.webmanifest` + app route; existing WebAPKs update after manifest refresh) | G4 |
| §4.4 per-pack storage management UI & Opus voice samples (≤ 40 KB per voice) | G2 / G4 |
| §4.2 WebGPU JSEP runtime path (`navigator.gpu` + 29.5 MB prompt) | Mobile GPU verification |
| Eight fused-geresh tts-prep residuals (N6b); guarded, never silently accepted by BlueV3 | Shared preparation fix + corpus and Piper invariance tests before beta |
| Additional negation ASR (`אל תעשה`, `יהרג ואל יעבור`, `שלא`, `אל אמת`) | Optional box follow-up. N8 Divine-Name check is resolved: DIVINE 8 name rows, 0 failures (box result supplied for round 5). |

## Round 4 safety evidence and limitations

- `tests/pro-r4.test.mjs`: shipped bi/tri conflicts (`או אל תעשה`, `ויאמר יוסף אל תיראו` and the other N1 examples), Phonikud conflicts, noun/name counterexamples, prefixed geresh abbreviations and closing quotes, per-token Name matches, Chabad milel and prefixed IPA traces. Corpus regressions strip pointing from the 3,000-passage builder holdout and every pointed Torah/Nach/Tehillim sentence containing bare AL/LO negatives. The latter corpus was inspected during development: it is regression evidence, **not a new sealed quality evaluation**.
- Unpointed `אל` negation disambiguation is out of scope by owner decision (round 9): there is no `negR` table or right-context rule; unpointed `אל` takes the lexicon/Phonikud/rules output, and only already-pointed `אַל`/`אֶל`/`אֵל` is protected (see PRO-TTS-NEGATION.md). Original pointing and explicit user edits retain their priority. Every inferred reading remains labelled estimated.
- `tests/pro-corpus-e2e.test.mjs` checks the actual matched Name body rather than the presence of some other Name elsewhere in the sentence. Paste UI coverage edits words in both the second and third sentences, preserving the first sentence's LOCKED substitute. Existing queue/number/prefix regressions remain enabled.
- `tools/pro-tts/build-voclex.mjs` updates the versioned URL, byte size and SHA-256 in `pro-files.js` whenever rebuilding the lexicon. No new runtime module; SW patch is 1.0.248. `flags.json` remains hidden.
- Backgrounding / locking the screen during the optional Phonikud pre-pass aborts it; the existing notice explains the return to estimated pointing. The two-crash in-page cap is intentionally retained: the settings message now explicitly requires reload, then self-test.
- The eight known fused-geresh corpus residuals remain fail-closed in BlueV3 (Piper fallback or stop). Correcting shared tts-prep expansion is deferred to a separately tested change before beta; no claim of uninterrupted BlueV3 playback for those residuals. See E2E notes.

## Round 9 negation finalization (known limitation)

By final owner decision, disambiguation of unpointed `אל` / `ואל` (`אֶל` / `אֵל` / `אַל`) is **out of scope** (documented known limitation; see [PRO-TTS-NEGATION.md](PRO-TTS-NEGATION.md) for r6/r7/r8 evidence and guaranteed invariants). All experimental unpointed-`אל` heuristics (`isJussiveNext`, `COMMAND_NEXT`, `DERIVED_NAMES_TY`, `PREP_PREV`, and `negR`/`negRV`/`verbTY`/`nounTY` tables) were removed from `pro-guard.js`, `analyzer.js`, and `build-voclex.mjs`. Unpointed `אל` receives whatever `Phonikud` or `voclex` (`uni`/`bi`/`tri`) produces (falling back to `אֶל` / `וְאֶל` when unpointed). Users can pass pointed text or edit words in the paste dialog; pointed `אַל`/`אֶל`/`אֵל`, Divine Name guards, `LOCKED` substitutes, `NEGATION_NIQQUD`, and `לא`/`לו` guards remain guaranteed.

Historical Name ASR note: the review-box ASR result supplied for round 5 reports **DIVINE: 8 name rows, 0 failures**; planned human listening and release gates remain unchanged (`pro: hidden`).
