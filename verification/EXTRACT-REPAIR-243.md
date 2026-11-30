# Extract head/body repair for 1.0.243 (after Codex r1 HOLD)

Date: 2026-11-30 Asia/Jerusalem

Codex r1 (HOLD, overall 7.0, harmful_error_count=5) demonstrated five `wikisource_extract` comments whose dibbur had lost word spaces and whose body began with a suffix of that dibbur. The same defect is systematic: `wrap_display` in the hybrid builder appended word tokens, skipped the captured space tokens, then sliced `rest = span[len(joined_without_spaces):]`. The body therefore started N characters early (N = omitted spaces), and the head was concatenated.

## Repair (worktree only; builder not re-run, no paid APIs)

Script: `tools/repair-extract-heads-243.py`

- Respace 188 joined extract heads from the 1.0.242 dibbur (and verse words / וגומר when needed).
- Strip the duplicated suffix from the display body.
- Regenerate speech from the repaired display (`to_speech_text`) and copy ole (U+05AB) from the pre-repair candidate speech via `transfer_ole`.
- 90 extracts left unchanged: 64 are already single-word heads; the rest have no `<b>` wrapper (plain wrapped span with spaces).
- 88 chapter files rewritten as compact one-line JSON.

Verified after repair:

- The five r1 cases are well-formed in both `r` and `rs` (Ex 15:16 c3, 20:13 c1, 24:1 c1, 24:11 c3, 24:16 c1).
- Hebrew-letter identity of `r` and `rs` is 0 mismatches on the whole 7,816-comment corpus.
- No comment body after `</b>` starts with an orphan niqqud mark.
- Verses unchanged (hash `bde7f7f3…` still holds). Display hash updated to `1bee1ada86b4194787b2432d07ae0a2169dbd505d48db5b2f4723e29f549b832`.

Also in this pass (for S3=9.4):

- About now names רש״י מנוקד על המקרא, ויקיטקסט, חומש זילברמן, and CC BY-SA 4.0.
- Sources opening line says most texts came via Sefaria, and that Chumash Rashi is from Wikisource.

DATA_VERSION after rebuild: `6e9409770afc`. VERSION remains 1.0.243.
