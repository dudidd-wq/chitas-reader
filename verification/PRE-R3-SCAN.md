# Pre-r3 systematic scan (2026-11-30, Asia/Jerusalem)

Full-corpus scan of all 278 `wikisource_extract` comments and of all 7,816 comments for the defect classes already found in r1/r2, plus adjacent-head mismatches versus 1.0.242. Run before Codex r3 so those classes would not be caught one-by-one.

## Counts after the pre-r3 head fixes

| Check | Count | Notes |
|---|---:|---|
| joined multi-word heads (r1 class) | 0 | |
| leftover suffix after `</b>` | 1 | false positive: Ex 20:22 c4 `וַתְּחַלְלֶהָ` / body `הָא לָמַדְתָּ` (single-word wikisource; body happens to start with the same letters as the head suffix) |
| orphan niqqud at body start | 0 | |
| r/rs letter mismatch | 0 | |
| new overlaps vs 1.0.242 (r2 class: later comment starts with previous comment's full text, and 242 did not) | 0 | the five r2 fixes remain in place |
| exact duplicate comments | 0 | |
| http(s) leaks in r or rs | 0 | |
| extract lost 242 core mid-word | 0 | |
| extract mid-word truncation vs WS and 242 | 14 flags | all false positives (see below) |
| same head as previous where 242 heads were distinct words | 1 remaining | Num 36:4 c1/c2: typographic plene `הַיּוֹבֵל` vs 242 c1 defective `היבל` — same lemma, not a wrong dibbur. Left unchanged. |

## Same-head mismatches that were real, and were fixed before r3

Wikisource (or the hybrid assignment) used the previous comment's head while 1.0.242 used a distinct lemma. Bodies were already the correct distinct comments (not the r2 "merged paragraph repeated" pattern). Heads were restored from the verse / 242 lemma, with niqqud; speech regenerated via `to_speech_text` + `transfer_ole`.

1. **Deuteronomy 28:22 c3** (harmful wrong dibbur): display head was `וּבַקַּדַּחַת` (duplicate of c2). 242 and the verse are `ובדלקת` / `וּבַדַּלֶּקֶת`. The body is correctly `חַמָּה יוֹתֵר מִקַּדַּחַת`. Parsed WS itself repeats `וּבַקַּדַּחַת.` for this comment — a WS lemma error, not followed. Head restored to `וּבַדַּלֶּקֶת`.
2. Genesis 43:14 c2: was `וְאֵל שַׁדַּי` like c1; 242 c2 is `אל שדי`. Head now `אֵל שַׁדַּי`.
3. Exodus 12:28 c1: was `וַיֵּלְכוּ וַיַּעֲשׂוּ וְגוֹמֵר`; 242 is `וילכו ויעשו בני ישראל`. Head now `וַיֵּלְכוּ וַיַּעֲשׂוּ בְּנֵי יִשְׂרָאֵל` (from the verse).
4. Leviticus 15:23 c3: shortened from `בְּנָגְעוֹ בוֹ יִטְמָא` to `בְּנָגְעוֹ בוֹ` so c4 keeps the longer 242 lemma.
5. Numbers 6:23 c1: shortened from `אָמוֹר לָהֶם` to `אָמוֹר` (242 c1 / c2 split).
6. Numbers 8:4 c3: shortened from `עַד יְרֵכָהּ עַד פִּרְחָהּ` to `עַד יְרֵכָהּ` (242 c3 / c4 split).

## 14 mid-word-truncation flags — all left unchanged

These are not mid-phrase cuts of 242's core commentary. In every case 242 already ends at the same point (`core242_extra` empty or not-prefix). The leftover Wikisource tail is a bracketed extra, a Targum expansion, a citation, or a Gemara block that 242 also omitted (omit-extras policy). Examples: Ex 14:7 / 19:4 / Lev 9:24 / Num 21:19 / 33:55 end at `כְּתַרְגּוּמוֹ` while WS continues the Aramaic; Gen 16:13 / 40:14 / 30:8 have `[דבר אחר]` or Targum in brackets; Gen 17:13 stops after "מסכת שבת" where 242 also stops and only adds a folio cite.

Do not add 242's trailing unvocalized bold verse-words at comment ends (Ex 13:9 `לאות`, Gen 20:16 `לך כסות עינים`, etc.) — typographic convention, not missing commentary.

## 398 "incompatible head letters" vs 242

A naive letters-not-contained check flags 398 heads. Almost all are typographic (plene/defective, `וגומר` vs ellipsis, a dropped Name in a quote). Not treated as wrong dbburim and not bulk-rewritten.
