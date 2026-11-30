# Pre-r4 systematic scan (2026-11-30, Asia/Jerusalem)

After Codex r3 HOLD (overall 8.5, harmful_error_count=2). New defect class: a complete next-verse word (not a suffix of the already-repaired head) left at the start of the body, sometimes with a stranded closing quote. Orphan-niqqud / head-suffix checks do not catch this.

## Scan

For every comment, if the head is a contiguous span of verse words and the body starts with the next verse word, but the 1.0.242 body does not start with that word, flag it. After the fixes below: **0 remaining hits**. Letter mismatches 0, new overlaps vs 242 0. A loose “body starts with a token that contains `"`” check only finds loaz (פלנט"א) and genuine opening citations, not stranded closers.

## Seven cases found and fixed

r3 demonstrated two; the same scan found five more. Bodies already had the correct commentary after the leftover word(s). Speech regenerated with `to_speech_text` + `transfer_ole`.

1. **Exodus 24:1 c1** (r3): leftover `עֲלֵה` before `פָּרָשָׁה זוֹ`. Parsed WS dibbur is `וְאֶל מֹשֶׁה אָמַר עֲלֵה`. Head now includes `עֲלֵה`; body starts `פָּרָשָׁה זוֹ`. The later `נֶאֶמְרָה לוֹ "עֲלֵה"` is unchanged.
2. **Numbers 3:32 c2** (r3): leftover `הַקֹּדֶשׁ",` before `עַל יָדוֹ`. Head now `פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ`; body starts `עַל יָדוֹ הִיא פְּקֻדַּת כֻּלָּם`.
3. **Genesis 32:19 c2** extract: leftover `אַחֲרֵינוּ` before `יַעֲקֹב`. WS dibbur is `וְהִנֵּה גַם הוּא אַחֲרֵינוּ`. Head now includes `אַחֲרֵינוּ`; body is `יַעֲקֹב`.
4. **Numbers 24:10 c1** extract: leftover `אֶת כַּפָּיו` before `הִכָּה זוֹ עַל זוֹ`. WS has `[אֶת כַּפָּיו]` in brackets (omit-extras), so the words were stripped from the body only; head stays `וַיִּסְפֹּק`.
5. **Exodus 22:6 c2** wikisource: body started `יְשַׁלֵּם`; 242 head already includes `ישלם`. Head now `אִם יִמָּצֵא הַגַּנָּב יְשַׁלֵּם`; body starts `הַגַּנָּב שְׁנַיִם`.
6. **Exodus 28:20 c1** wikisource: body started `יִהְיוּ הַטּוּרִים`; 242 head includes `יהיו`. Head now `מְשֻׁבָּצִים זָהָב יִהְיוּ`; body starts `הַטּוּרִים`.
7. **Leviticus 4:20 c1** wikisource: body started `לְפָר זֶה`; 242 head is `ועשה לפר`. Head now `וְעָשָׂה לַפָּר`; body starts `זֶה, כַּאֲשֶׁר עָשָׂה`.
