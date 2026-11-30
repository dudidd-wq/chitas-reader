#!/usr/bin/env python3
"""Repair wikisource_extract head/body splits caused by wrap_display omitting spaces.

The hybrid builder joined head word tokens without the captured whitespace, then
sliced the body at len(joined_without_spaces). The displayed head lost its spaces
and the last N characters of the head (N = omitted spaces) were repeated at the
start of the body. This script respaces heads from the 1.0.242 dibbur (or verse
words) and strips the duplicated suffix from r and rs.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from html import unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TORAH = ROOT / "site/data/torah"
BASELINE = "cdf381ef"

HEB = re.compile(r"[\u05D0-\u05EA]")
MARK = re.compile(r"[\u0591-\u05C7]")
WORD = re.compile(r"[\u05D0-\u05EA][^\s]*")
VEGOMER = {"וגומר", "וגו", "וגו'", "וגו׳", "וגומ׳", "וגומ'"}


def letters(s: str) -> str:
    return "".join(ch for ch in s if "\u05D0" <= ch <= "\u05EA")


def is_letter(ch: str) -> bool:
    return "\u05D0" <= ch <= "\u05EA"


def is_mark(ch: str) -> bool:
    return "\u0591" <= ch <= "\u05C7"


def strip_html(s: str) -> str:
    return unescape(re.sub(r"<[^>]+>", "", s or ""))


def head_of(html: str) -> str | None:
    m = re.search(r"<b>(.*?)</b>", html or "", re.S)
    return unescape(m.group(1)) if m else None


def break_after_letter_indexes(template: str) -> list[int]:
    """Letter indices (0-based) after which a word separator appears in template."""
    idxs = [i for i, ch in enumerate(template) if is_letter(ch)]
    breaks = []
    for n, i in enumerate(idxs[:-1]):
        mid = template[i + 1 : idxs[n + 1]]
        if re.search(r"[\s\u05BE]", mid):
            breaks.append(n)
    return breaks


def insert_breaks(concat: str, breaks: list[int]) -> str:
    out = []
    let = -1
    i = 0
    n = len(concat)
    while i < n:
        ch = concat[i]
        if not is_letter(ch):
            out.append(ch)
            i += 1
            continue
        out.append(ch)
        i += 1
        while i < n and (is_mark(concat[i]) or concat[i] in "\"'״׳"):
            out.append(concat[i])
            i += 1
        # keep an attached ellipsis with the current word, then maybe space
        if concat[i : i + 3] == "...":
            out.append("...")
            i += 3
        elif i < n and concat[i] == "…":
            out.append("…")
            i += 1
        let += 1
        if let in breaks and (i >= n or not concat[i].isspace()):
            out.append(" ")
    return re.sub(r" +", " ", "".join(out)).strip()


def verse_vocab(verse: str, extra: list[str] | None = None) -> list[str]:
    words = [letters(w) for w in re.findall(r"[\u05D0-\u05EA]+", verse or "")]
    extras = [
        "וגומר",
        "וגו",
        "ה",
        "יי",
        "השם",
        "אלהים",
        "האלהים",
    ]
    if extra:
        extras.extend(letters(w) for w in extra if letters(w))
    # unique, longest first for greedy
    seen = set()
    out = []
    for w in words + extras:
        if w and w not in seen:
            seen.add(w)
            out.append(w)
    out.sort(key=len, reverse=True)
    return out


def segment_letters(key: str, vocab: list[str]) -> list[int] | None:
    """Return break-after letter indexes if key can be segmented into vocab words."""
    n = len(key)
    # dp[i] = previous break position (or -1 at 0)
    prev = {0: -1}
    for i in range(n):
        if i not in prev:
            continue
        for w in vocab:
            j = i + len(w)
            if j <= n and key[i:j] == w and j not in prev:
                prev[j] = i
    if n not in prev:
        return None
    ends = []
    cur = n
    while cur > 0:
        ends.append(cur)
        cur = prev[cur]
    ends.reverse()  # word end letter-counts (exclusive)
    # breaks after the letter at index end-1, except the last word
    breaks = [e - 1 for e in ends[:-1]]
    return breaks


def split_vegomer_key(key: str) -> tuple[str, str]:
    for tail in ("וגומר", "וגו"):
        if key.endswith(tail) and len(key) > len(tail):
            return key[: -len(tail)], tail
    return key, ""


def breaks_for(concat: str, template: str | None, verse: str) -> list[int] | None:
    key = letters(concat)
    if template:
        a, b = key, letters(template)
        core_a, tail_a = split_vegomer_key(a)
        core_b, tail_b = split_vegomer_key(b)
        if core_a and core_a == core_b:
            br = break_after_letter_indexes(template)
            # template may already break before וגו'; concat may spell וגומר
            if tail_a:
                br = sorted(set(br + [len(core_a) - 1]))
            return br
        if a == b:
            return break_after_letter_indexes(template)
        # template is a prefix of concat (e.g. 242 "עד יעבר" vs "עד יעבר...עד יעבר")
        if a.startswith(b) and b:
            br = break_after_letter_indexes(template)
            rest_start = len(b)
            rest = a[rest_start:]
            vocab = verse_vocab(verse, WORD.findall(template) + WORD.findall(concat))
            extra = segment_letters(rest, vocab)
            if extra is not None:
                br = br + [rest_start + x for x in extra]
            if rest_start:
                br = br + [rest_start - 1]
            return sorted(set(br))
    vocab = verse_vocab(verse, WORD.findall(template or "") + WORD.findall(concat))
    return segment_letters(key, vocab)


def leftover_len(concat: str, spaced: str) -> int:
    """Omitted spaces (and only spaces) equal the body offset."""
    # spaces we inserted that were not already in concat
    return spaced.count(" ") + spaced.count("\u05BE") - concat.count(" ") - concat.count("\u05BE")


def tidy_punct(spaced: str) -> str:
    """Keep a space after mid-head commas, not before; no trailing space after a final comma."""
    spaced = re.sub(r" +([,.;:]) *", r"\1 ", spaced)
    return spaced.strip()


def strip_leftover(body: str, concat_head: str, spaced_head: str, n: int) -> tuple[str, str]:
    """Strip the wrap_display leftover: last n chars of the spaced (or concat) head."""
    body = body or ""

    def try_frag(frag: str) -> tuple[str, str] | None:
        if not frag:
            return None
        for f in (frag, frag.lstrip(" ."), frag.lstrip()):
            if f and body.startswith(f):
                return body[len(f):].lstrip(" ."), f
        return None

    bases = [spaced_head, concat_head, concat_head + ".", spaced_head + ".", concat_head + ",", spaced_head + ","]
    ks = [k for k in {n, n - 1, n + 1, n + 2} if k and k > 0]
    for base in bases:
        for k in ks:
            if k <= len(base):
                hit = try_frag(base[-k:])
                if hit:
                    return hit
    last = (spaced_head.split() or [""])[-1].rstrip(".,;:")
    if last and len(last) >= 2:
        hit = try_frag(last)
        if hit:
            return hit
    return body.lstrip(" "), ""


def load_baseline(book: str, ch: int) -> dict:
    raw = subprocess.check_output(
        ["git", "show", f"{BASELINE}:site/data/torah/{book}/{ch}.json"],
        cwd=ROOT,
    )
    return json.loads(raw)


def repair_comment(html: str, rs: str, template: str | None, verse: str) -> dict | None:
    head = head_of(html)
    if head is None:
        return None
    if " " in head or "\u05BE" in head:
        return None  # already spaced; leave (the one spaced extract)
    br = breaks_for(head, template, verse)
    if not br:
        # single-word head: no spaces expected, nothing to repair
        return None
    spaced = tidy_punct(insert_breaks(head, br))
    n = leftover_len(head, spaced)
    body_m = re.search(r"</b>\s*[.:]?\s*(.*)$", html, re.S)
    body = unescape(body_m.group(1)) if body_m else ""
    new_body, frag = strip_leftover(body, head, spaced, n)
    new_html = f"<b>{spaced}</b>. {new_body}".rstrip() if new_body else f"<b>{spaced}</b>."

    # speech: same boundary, preserve ole in remaining text
    rs = rs or ""
    # split speech on first ". " after the (concat) head, or first period
    rs_plain_head = head  # speech head usually equals display head (maybe plus ole)
    # allow ole in rs head
    def split_rs(text: str, concat: str):
        # try "<concat>. leftover"
        # olés may sit inside concat or after it
        # walk: find a prefix with the same letters as concat, then optional period
        acc_letters = []
        i = 0
        target = letters(concat)
        while i < len(text) and "".join(acc_letters) != target:
            ch = text[i]
            if is_letter(ch):
                acc_letters.append(ch)
            i += 1
        # include following marks on last letter already consumed; skip trailing marks already in i
        # i is now just after the last letter of the head; consume trailing marks
        while i < len(text) and (is_mark(text[i]) or text[i] in "\"'״׳.…"):
            # don't swallow the leftover's first letter; leftover may start with a mark
            break
        # also consume attached ellipsis already in display head
        if text[i : i + 3] == "...":
            i += 3
        elif i < len(text) and text[i] == "…":
            i += 1
        old_head_rs = text[:i]
        rest = text[i:].lstrip()
        if rest.startswith("."):
            rest = rest[1:].lstrip()
        return old_head_rs, rest

    old_head_rs, rs_body = split_rs(rs, head)
    new_rs_body, _ = strip_leftover(rs_body, head, spaced, n)
    # respace the speech head the same way (ole stays attached to its letters)
    spaced_rs = tidy_punct(insert_breaks(old_head_rs, br))
    new_rs = f"{spaced_rs}. {new_rs_body}".rstrip() if new_rs_body else f"{spaced_rs}."

    return {
        "old_head": head,
        "new_head": spaced,
        "n": n,
        "frag": frag,
        "old_body": body[:80],
        "new_body": new_body[:80],
        "new_html": new_html,
        "new_rs": new_rs,
        "breaks": br,
    }


def main() -> int:
    apply = "--apply" in sys.argv
    report_rows = []
    skipped = []
    changed_files = 0
    baseline_cache: dict[tuple[str, int], dict] = {}

    for path in sorted(TORAH.glob("*/*.json")):
        book, ch = path.parent.name, int(path.stem)
        data = json.loads(path.read_text())
        rSrc = data.get("rSrc")
        if not rSrc:
            continue
        dirty = False
        for vi, comments in enumerate(data["r"]):
            verse = data["v"][vi] if vi < len(data["v"]) else ""
            for ci, html in enumerate(comments):
                src = rSrc[vi][ci] if vi < len(rSrc) and ci < len(rSrc[vi]) else "?"
                if src != "wikisource_extract":
                    continue
                loc = f"{book} {ch}:{vi + 1} c{ci + 1}"
                template = None
                try:
                    if (book, ch) not in baseline_cache:
                        baseline_cache[(book, ch)] = load_baseline(book, ch)
                    base = baseline_cache[(book, ch)]
                    template = head_of(base["r"][vi][ci])
                except Exception as e:
                    skipped.append((loc, f"baseline:{e}"))
                rs = data["rs"][vi][ci]
                result = repair_comment(html, rs, template, verse)
                if not result:
                    skipped.append((loc, "no-repair", head_of(html) or strip_html(html)[:80]))
                    continue
                report_rows.append(
                    {
                        "loc": loc,
                        "old_head": result["old_head"],
                        "new_head": result["new_head"],
                        "n": result["n"],
                        "frag": result["frag"],
                        "old_body": result["old_body"],
                        "new_body": result["new_body"],
                        "template": template,
                    }
                )
                if apply:
                    data["r"][vi][ci] = result["new_html"]
                    data["rs"][vi][ci] = result["new_rs"]
                    dirty = True
        if apply and dirty:
            path.write_text(
                json.dumps(data, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )
            changed_files += 1

    out = ROOT / "verification/EXTRACT-REPAIR-243.json"
    summary = {
        "repaired": len(report_rows),
        "skipped": [
            {"loc": s[0], "reason": s[1], "head": s[2] if len(s) > 2 else ""} for s in skipped
        ],
        "changed_files": changed_files,
        "applied": apply,
        "rows": report_rows,
    }
    out.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"repaired={len(report_rows)} skipped={len(skipped)} files={changed_files} apply={apply}"
    )
    print(f"report: {out}")
    # preview first / the five Codex cases
    want = {
        "Exodus 15:16 c3",
        "Exodus 20:13 c1",
        "Exodus 24:1 c1",
        "Exodus 24:11 c3",
        "Exodus 24:16 c1",
    }
    for row in report_rows:
        if row["loc"] in want:
            print(
                f"  {row['loc']}: {row['old_head']!r} -> {row['new_head']!r}  frag={row['frag']!r} body={row['new_body']!r}"
            )
    return 0


if __name__ == "__main__":
    sys.exit(main())
