# Pro voice – end-to-end evidence (headless Chrome on the box, real `site/`, 2026-12-08)

Box: x64, 8 vCPU, Chrome stable headless, site served locally; scripts and raw JSON in the review packet `e2e/`
(`run.mjs`, `ph.mjs`, `ui.mjs`, `asr.py`). Not a phone: phone-class numbers are the G0 ARM runner's (§3.1) and the
on-device self-test; S24 remains a human gate.

| Check | Result |
|---|---|
| Hidden by default; wrong unlock code | section absent; wrong code rejected |
| `?pro-unlock=<code>` (hash match) | section shown: 4 voices אליהו, שמעון (male), רחל, שרה (female); download 107 MB |
| Install (pack + voc-lex, verified SHA-256, streamed) | 3.4 s locally; status pack ✓ voc-lex ✓ |
| COI per device | `crossOriginIsolated` false before opt-in, true after the one reload; false again after opt-out |
| Install -> reload -> automatic self-test | threads 2: RTF 0.48/0.39, threads 4: 0.26/0.20 -> pass at 4 steps (limit 0.8) |
| Synthesis, 8 texts × 4 voices (production worker, 4 steps) | RTF 0.22–0.42 (mean 0.28); 0 runtime-check suspects; 0 page errors |
| ASR CER (ivrit-ai whisper-large-v3-turbo, float32; includes plene-spelling differences, so an upper bound) | pointed texts without a Divine Name: daniel 0.033, jonathan 0.061, noa 0.049, yael 0.049. **Note on t3/t6:** in round 1 `e2e/run.mjs` called the raw worker before `pro-guard.js` existed, so t3 (`יְהֹוָה`) and t6 (`ה'`) were voiced/dropped as written by the raw worker. `site/js/pro-guard.js` (`divineGuard` + `ipaGuard`) now guards `blue-worker.js` and `cloud-core.js`, replacing any raw Name with `הַשֵּׁם` |
| Unpointed text: rules/voc-lex only vs after Phonikud | t5/t6 CER 0.16–0.27 -> 0.02–0.10 (mean 0.045) with Phonikud's pointing |
| Phonikud download from HF (pinned commit, 308 MB, streamed SHA-256 via tee, no second copy) | 23–26 s; pass on 5 chunks: load 1.4–2.0 s, run 1.0 s |
| ProSpeaker, interleaved-serial Phonikud (20 paragraphs, unpointed) | Box round 1 passed, **but** ARM run `47979515537` hit peak renderer RSS 1937–1984 MB (> 1.4 GB cap) -> serial K9(f) failed (§7.1); `SERIAL_SWAP = false`, replaced by pre-pass mode (`#pro-ph-prepass`) |
| Real app flow (rebased site) | unlock -> settings -> download button -> reload -> self-test "מותקן ועבר בדיקה (0.27, 4 תהליכונים)" -> engine "מקצועי במכשיר" -> today's Chumash -> key P: reading, first chunks PHRASE_OPEN 1.9 s / RAMP 2.7 s (synth 0.75 s each). Note on `ui-report.json` `reading.first[2]` and `[3]` both containing `"אֵין נָבוֹן וְחָכָם כָּמוֹךָ."`: chunk `[2]` is the end of Gen 41:39 and chunk `[3]` is Rashi's dibur hamatchil (`ד"ה אֵין נָבוֹן וְחָכָם כָּמוֹךָ.`) on Gen 41:39 (verified in `app.js` `ttsSegments` + `vowelHeadword`); `ProSpeaker.speakCurrent` enforces monotonic `this.played` so no queue index is voiced twice |
| `?safe=1` | section hidden |
| COI smoke over 18 main pages (G0 item 8, `tools/pro-tts/coi-pages.mjs`) | 18/18: isolated, rendered, 0 errors, 0 broken images, fonts loaded |
| Existing suite + new tests | `npm test` 973/973 after the rebase on main 1.0.244 |
| voc-lex holdout (3,000 passages, 55,561 words) | precision 0.935, hit rate 0.385 |

**Round 3 in-repo verification (`2026-12-08`, Windows headless Chrome):**
- `tests/pro-voice.test.mjs`: `46/46` passed.
- `tests/pro-corpus-e2e.test.mjs`: `2/2` passed — (1) full corpus scan across all 15 non-gemara `site/data/` directories plus `gemara` sample: 0 `ipaGuard` hits (Israeli + Chabad havara, incl. `יְהָבִי`), 0 unexpected `gereshGuard` hits (with closing-quote fix for `בְּלִבִּי'"` and exact 8-token `tts-prep` fused-prefix set), 0 false-positive `divineGuard` hits (only 37 genuine un-substituted Name occurrences across `torah`/`tanya`/`rambam`/`sbiur`/`siddur`, 0 in all 10 other dirs); (2) Playwright real-app Chumash playback with real `blue-worker.js` + `pro-guard.js` + `g2p.js` (ONNX `createBlue` session stubbed offline): unique queue index per chunk, 0 duplicate consecutive segments, `guarded === 0`, direct worker t3 (`שְׁמַע יְהֹוָה`) & t6 (`בָּרוּךְ ה'`) -> `haʃˈem`, B2 words `guarded === 0`, B1 `#pa-read` clean second-sentence voicing.
- `npm run sw-upgrade` (`tools/pro-tts/sw-upgrade.mjs`, Chrome): `ok: true`, `newVer: "1.0.247"`, COI headers active with marker & offline reload passes, non-opted headers unchanged & no `'pro-state'` cache created, K12 median `old=890.82ms`, `new=838.74ms` (`ratio: 0.942`).
- Pending box-side (`E2E-BOX-WHISPER-PENDING`): external `e2e/` (`e2e/run.mjs`, `e2e/ph.mjs`, `e2e/ui.mjs`, `e2e/asr.py` with `ivrit-ai/whisper-large-v3-turbo` and real downloaded ONNX pack) is outside `repo/` and remains to be re-run on the Linux review box.

Bugs found by these runs and fixed before review: ORT bundle stored with a non-JS MIME type (module import failed under
COI); 308 MB `Cache.put` from an in-memory Blob failing; RTF measured on wall time (queue wait); swap deadlock behind
look-ahead requests and `terminated` errors at swap time; look-ahead rendering the blocks Phonikud was meant to point;
the crash sentinel counting the page's own live load as a crash; the self-test running before isolation was active;
a second "?" from K14.

### Round 4 operational notes

Screen lock / `visibilitychange: hidden` cancels a Phonikud pre-pass even during initial play. The reader is notified and can continue with estimated pointing; a new load() or page reload can run the pre-pass again (pause/resume on the same ProSpeaker does not restart it). This bounds background memory. After two in-page worker crashes, reload the page and then run self-test; clearing the persistent crash log alone does not bypass the in-page cap.

The runtime still rejects eight known fused-prefix geresh tokens from shared tts-prep: `בֵּיתחי'`, `גִּימֶל|בחי'`, `הֵאוי'`, `שֶׁ"הוֹי'`, `וְ"ד'`, `בְּי'`, `שֶׁבְּי'`, `אָלֶףוע'`. These are an explicit continuity limitation (Piper fallback if available, otherwise stop), not waived guards. The corpus test diagnoses affected sample lesson paths. Shared tts-prep corrections and real-model audio verification remain gates before beta.

Round 4's offline evidence includes actual browser `#pa-read` edits in sentences 2 and 3 and negative-command corpus regressions. It does not establish absence of acoustic omissions, repeated audio, or mispronunciation in live ONNX output. The round-4 box-ASR status below is superseded by the round-5 Name result: DIVINE 8 name rows, 0 failures. Additional negation ASR items are optional follow-up; no model downloads or paid/cloud calls were made in this fix round.

Observed residual sample lesson paths (final round-4 corpus run; all still guarded):
- `site/data/notes/tolt/vezot-haberacha.json`: ביתחי / גימל|בחי fused tokens.
- `site/data/sbiur/tolt/vaera.json`: האוי / quoted הוי fused tokens.
- `site/data/tanya/IK/29.json`: quoted וְד'.
- `site/data/tanya/LA/53.json`: בְּי' / שֶׁבְּי' (including equivalent mark order).
- `site/data/tolt/w/vayeshev.json`: אָלֶףוע'.

Round-4 full offline corpus and actual browser playback/paste tests pass. The all-pointed negative regression covers 991 bare AL and 6,737 LO tokens; the builder holdout covers 46 and 591 respectively. These are text-path regressions, not an acoustic sign-off.

## Round 5 update

**Name ASR / N8 resolved:** the supplied review-box recognition check reports **DIVINE: 8 name rows, 0 failures**. This supersedes the historical `E2E-BOX-WHISPER-PENDING` Name status above. This fix round did not rerun the external models locally. Optional extra ASR items: `אל תעשה`, `יהרג ואל יעבור`, `שלא`, `אל אמת`. Text/IPA tests do not replace human listening gates.

Two-sided default-path regressions and a reproducible prose-domain audit are in `tests/pro-r5.test.mjs` and `tools/pro-tts/scan-negation-r5.mjs`. See [the policy and measurement limits](PRO-TTS-NEGATION.md). The 3,000-passage builder holdout has zero polarity flips, including ואל. Prepared Torah/Nach/Tehillim has zero inserted negations and zero dropped bare negations; two prefixed source-gold mismatches are duplicate Rashi source typos `וְאַל עַל פִּי` (Exodus 13, intended `וְאַף עַל פִּי`). Source-pointed text is preserved; the rules deliberately do not learn a false prohibition from that typo.
