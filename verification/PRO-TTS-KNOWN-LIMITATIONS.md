# Pro read-aloud (hidden) — known limitations at release 1.0.257

Released hidden (`site/flags.json` `"pro": "hidden"`) by owner decision on 16 Dec 2026
("לשחרר מוסתר כמו שהוא עכשיו"), on the r11c head, without further fixes.
External review of this head: Gemini 9.7 (no blockers); Codex final gate 8.5 (three blockers).
The pro voice stays hidden until the owner approves the licence sentence.

## Known limitations (Codex gate, round 11c)

| ID | Where | Limitation |
|---|---|---|
| B1 / H1 | `site/js/tts-prep.js` ~533 | The weekday exception suppresses the Divine Name in shipped passages such as `קָרוֹב יוֹם ה׳ הַגָּדוֹל`: the Name is read as the letter הֵא. |
| B1 / H2 | `site/js/tts-prep.js` ~533 | A pointed word fused to the Tetragrammaton (e.g. pointed `לִפְנֵי`/`וְלִפְנֵי` + יהוה) can escape both final guards, so the raw Name can reach Piper IPA and Azure. |
| B2 / H3 | `site/js/analyzer.js` ~252 | Unpointed Aramaic affirmative אִין in multi-word contrasts (Zevachim) can become the Hebrew negative אֵין. |
| B2 / H4 | `site/js/analyzer.js` ~252 | A conflicting Phonikud אִין prediction can turn a clear Hebrew negative (e.g. `אין כֶּסֶף בַּחֶשְׁבּוֹן`) into the affirmative. |
| B3 / H5 | `site/js/tts-prep.js` ~607 | Tanya ch. 53: `בְּי׳ הַדִּבְּרוֹת` stops local playback, and Azure emits a wrong phoneme for it. |
| H6 | greeting/farewell | The farewell `ביי` and its variants can be read as the Divine Name. |
| H7 | numeral | The numeral `ה׳` (five), e.g. `בַּכִּתָּה יֵשׁ ה׳ תַּלְמִידִים`, can be read as the Divine Name. |

Also out of scope by owner decision: disambiguation of unpointed `אל`
(see `PRO-TTS-NEGATION.md`).

These affect only the hidden pro voice. Before the voice is made visible, the
limitations above should be reviewed by the owner (and fixed if wanted).

## Release check 17 Dec 2026 (1.0.258 beta opt-in) — blocked

With `flags.json` pro set to "beta", `tests/tap-targets.test.mjs`
("every control is at least 44×44") fails on `#/settings` at 568x320: the pro
cloud inputs `pro-cloud-region` and `pro-cloud-key` are 468x32 and the licence
link "טקסט הרישיון" is 72x17. With pro "hidden" the same test passes.
Fixed in 1.0.258 by CSS only (min-height 44px on the two inputs; the link is inline-block with min-height/min-width 44px); tap-targets passes.
