# Status: chitas-reader 1.0.243 (Wikisource Rashi)

Updated: 2026-11-30 03:39 Asia/Jerusalem (IST, UTC+2)

## Verdict: PUBLISHED

Commit **`0fee01c743abbd596264839fa40bf584daf55b46`** (`0fee01c7`) as dudidd-wq, pushed `cdf381ef..0fee01c7` to `origin/main` at 03:21 Asia/Jerusalem.

Live `https://dudidd-wq.github.io/chitas-reader/sw.js`: **1.0.243** / DATA_VERSION **`fe9ae2282d19`**. GitHub Pages deploy run `46334355663` completed successfully at 03:36 Asia/Jerusalem (build + deploy).

## Codex reviews

| Round | Time (Asia/Jerusalem) | overall | harmful | verdict |
|---|---|---:|---:|---|
| r1 | 01:33:30–01:37:26 | 7.0 | 5 | HOLD — concatenated extract heads / leftover suffixes |
| r2 | 02:00:56–02:05:50 | 8.0 | 2 | HOLD — Deut 10:8 overlap, Ex 24:16 truncation |
| r3 | 02:42:45–02:46:30 | 8.5 | 2 | HOLD — Ex 24:1 `עֲלֵה` and Num 3:32 `הַקֹּדֶשׁ"` left in the body |
| r4 | 02:55:42–02:59:29 | **9.7** | **0** | **SHIP** |

r4 scores: `{"S1":9.8,"S2":9.8,"S3":9.8,"S4":9.7,"S5":10.0,"overall":9.7,"harmful_error_count":0,"verdict":"SHIP"}`

Artifacts: `verification/codex-r1/` … `codex-r4/`. X1XG2-N, auth_mode=chatgpt, no API key. Chavruta/SK OCR processes were not touched.

## Tests

Focused tests after the pre-r4 boundary fixes (02:54): 64 pass, 0 fail.

Full `npm test -- --test-concurrency=1 --test-force-exit` after the r4 SHIP, finished 03:20 Asia/Jerusalem: **914 tests, 913 pass, 0 fail, 1 skipped**, duration ~1195s, exit 0.

## Data

- 7,816 comments; wikisource 7,459; wikisource_extract 278; mixed 2; auto 77; original 0.
- Verses hash unchanged: `bde7f7f319bcb3400daad0310b0ac769c5393582a2ee9476279d23dfc8e8d54b`
- Display+verses hash: `9a9eaa627f847354fd503fe0a09227da75128968dadb2590d1d34d12379b258a`
- 187 chapters raw 7,272,273 bytes (6.94 MB), gzip-9 1,756,769 bytes (1.68 MB); search torah shards 1,479,783 bytes.

## How to verify

Hard refresh; About shows 1.0.243 and names Wikisource/Silberman/CC BY-SA 4.0; Vayeshev display+speech with בַּעֲשָׂרָה / מִדְרַשׁ אַגָּדָה / וַיֵּשֶׁב; Ex 20:5 addition absent; Ex 20:13 starts `לֹא תִנְאָף. אֵין נֵאוּף`; Ex 24:1 starts `וְאֶל מֹשֶׁה אָמַר עֲלֵה. פָּרָשָׁה זוֹ` and later still has `נֶאֶמְרָה לוֹ "עֲלֵה"`; Ex 24:16 first comment includes `שֶׁמֵּרֹאשׁ חֹדֶשׁ עַד עֲצֶרֶת`; Deut 10:8 second comment starts `בָּעֵת הַהִוא. בַּשָּׁנָה הָרִאשׁוֹנָה`; Deut 28:22 third comment starts `וּבַדַּלֶּקֶת. חַמָּה יוֹתֵר מִקַּדַּחַת`; Num 3:32 second comment starts `פְּקֻדַּת שֹׁמְרֵי מִשְׁמֶרֶת הַקֹּדֶשׁ. עַל יָדוֹ`; credits on מקורות and the lesson footer.
