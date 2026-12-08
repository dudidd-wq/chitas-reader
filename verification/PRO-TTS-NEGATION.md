# Default pro negation policy (round 5)

`safeNegationNiqqud` runs in the analyzer even with Phonikud off. Source pointing and explicit user edits remain authoritative; quoted abbreviations such as א"ל are not reinterpreted as negation skeletons. Inferred readings remain marked estimated.

For אל and ואל, אֶל/אֵל are nonnegative and אַל is negative. A next-word initial is **not** morphological evidence. Known Divine epithets receive אֵל. A right-context table containing only nonnegative readings cannot insert אַל, including before ת-initial nouns. Positive evidence is required: an attested negative right context, a reviewed command form, or a documented negative phrase. Nouns/homographs are excluded unless a specific phrase disambiguates them. Conflicting Phonikud vowels cannot authorize negation. Uncertain cases use the safe lexicon or אֶל; both אֶל and אַל have audible vowels.

This is deliberately asymmetric: inserting “do not” into an otherwise affirmative phrase is avoided at the cost of potentially missing an unfamiliar unpointed command. The finite vocabulary does not claim general Hebrew morphological analysis or universal zero error. The analysis view exposes estimated pointing for review. An unknown prefixed negation must not become a bare consonant string merely because the pre-pass is disabled.

The hand-reviewed command vocabulary covers Biblical, Mishnaic/Rambam and plene forms (for example תעשה, תאמר, ייהרג, תפרעני), with two-sided noun/epithet regressions. Fitted phrase rules are explicitly regression rules: נתיבה/מות; כי קרא; בני/בנתי כי; אדני איש האלהים; טל/מטר/לארך; איש/יותר; ויאמר/יודע; תמר בו; ירך לבב / לבבך אל ירך. Also fitted: explicit metalinguistic prohibitions אזהרה בלשון אל, במלת אל אין לוקין, and השמר פן אל לא. They are not a general language model. The command list and these cases were inspected during development.

`negR` (bare אל) and `negRV` (ואל, stored without conjunction) are built only from the non-held-out vocalised passages selected by the existing hash split. No prose lesson directory or holdout passage is added to training. A separate conjunction table preserves nonverbal prohibitions without contaminating the bare אל epithet contexts. Existing uni/bi/tri entries and the 3,000-passage holdout are unchanged. The builder regenerates the versioned download URL, size and SHA-256.

The finite `NEGATION_NIQQUD` table and bounded prefix rules point שלא/כשלא/ולא/בלא/דלא/הלא, בלי/בלתי/לבלתי/מבלי, פן/בל, inflected אין, and Aramaic לית/לאו forms. They do not strip arbitrary letters from words: כלא, מלא, שאל, הבל, בבל, etc. are ambiguous or nonnegative words. The prose audit lists such exclusions explicitly; this list is not a waiver of a known unambiguous negation failure. `isNegation` is intentionally broader for preventing chunk cuts and is not itself a pronunciation classifier.

## Reproduction and interpretation

- `node --test tests/pro-r4.test.mjs tests/pro-r5.test.mjs`: reviewer sentences, all R3 jussives, source/edit priority, conflicting model output, vowels in Israeli/Chabad IPA, two-sided builder holdout and prepared Torah/Nach/Tehillim.
- `node tools/pro-tts/scan-negation-r5.mjs <output.json>`: eight prose directories (tanya, hayomyom, rambam, sbiur, mitzvot, notes, ravyomi, tolt); fail on unpointed or vowelless unambiguous negations or a negative reading before the audited noun/epithet families. All אל/ואל contexts are exported for review.
- `npm test`: full existing suite, including corpus/real-browser worker playback (offline ONNX stub), and release safety checks.

The prose corpus is out of the lexicon's training domain, and the builder holdout is excluded from training. Neither is a newly sealed evaluation of the hand-reviewed rules: both were available during fixing. Report domain counts, manually reviewed polarity cases and raw gold mismatches separately, rather than claiming a statistical generalization guarantee. The two prefixed Rashi source typos in Exodus 13 are reported explicitly; they do not train an inserted negation. No source corpus bytes or hidden feature flag are changed.
