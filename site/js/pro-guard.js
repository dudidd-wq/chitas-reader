// Divine-Name runtime guard (plan §4.1.7 C, defence in depth): the last check in the synthesis workers (BlueV3 and the
// cloud worker) before G2P. The reading policy (divine-tts / tts-prep) normally replaces every Name before any text
// reaches a voice; a Name that still arrives written (a new caller, a tool, a bug) is never voiced as written:
//   the Tetragrammaton in any pointing (יהוה, יְהֹוָה, יֱהֹוִה…), the abbreviations ה' / ה׳ / יי / ייי / יְיָ
//   -> הַשֵּׁם (the safe reading for every context). Returns {text, guarded: count}.
// The IPA is checked as well (ipaGuard): a voiced Tetragrammaton (jehov…, jahv…, jəhov…) fails the chunk.
// Pure module, no DOM.
const MARKS = '[\\u0591-\\u05C7]*';
const L = ch => ch + MARKS;
const TETRA = new RegExp('(^|[^\\u05D0-\\u05EA\\u0591-\\u05C7])((?:[ובלכמהש]' + MARKS + '){0,2})(' + L('י') + L('ה') + L('ו') + L('ה') + ')(?![\\u05D0-\\u05EA])', 'g');
const ABBR = new RegExp('(^|[\\s\\u05BE(\\[\\-–—"״“])((?:[ובלכמהש]' + MARKS + '){0,2})(' + L('ה') + "['׳]|" + L('י') + L('י') + '(?:' + L('י') + ')?(?![\\u05D0-\\u05EA]))', 'g');
export const SAFE_NAME = 'הַשֵּׁם';
export function divineGuard(text) {
  let n = 0; const sub = (m, pre, prefix) => { n++; return pre + prefix + SAFE_NAME; };
  const t = String(text).replace(TETRA, sub).replace(ABBR, sub);
  return { text: t, guarded: n };
}
/** true when an IPA string voices the Tetragrammaton as written */
export const ipaGuard = ipa => /(^|[\s,.])j[eəa]?h?o?v[aeiə]|(^|[\s,.])jahv/.test(String(ipa).replace(/ˈ/g, ''));
