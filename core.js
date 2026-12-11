/* Text, week, room number and name normalization from the original reporting tool. */
(function (root) {
  'use strict';

  function toText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v);
    let s = String(v);
    // Convert fullwidth ASCII characters (FF01–FF5E) to ASCII (21–7E).
    s = s.replace(/[\uFF01-\uFF5E]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    s = s.replace(/\u3000/g, ' ');        // Fullwidth space.
    return s.trim();
  }

  const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

  /** Convert Chinese numerals from 1 to 99 to integers, e.g. 三 → 3, 十二 → 12, 二十一 → 21.
   * School files may use both 3号楼 and 三号楼 for Building 3. */
  function cnToInt(text) {
    if (!text) return null;
    if (/^\d+$/.test(text)) return parseInt(text, 10);
    let total = 0, section = 0, seen = false;
    for (const ch of text) {
      if (ch === '十') {
        section = section === 0 ? 1 : section;
        total += section * 10;
        section = 0;
        seen = true;
      } else if (ch in CN_DIGIT) {
        section = CN_DIGIT[ch];
        seen = true;
      } else {
        return null;
      }
    }
    return seen ? total + section : null;
  }

  /** Normalize room numbers, e.g. '301', '3-301', '301室' and ' 301 ' → '301', 'Ａ－２０１' → 'A201'. */
  function normRoom(v) {
    let s = toText(v).replace(/\s/g, '').toUpperCase();
    s = s.replace(/[－—–_]/g, '-');
    s = s.replace(/(寝室|房间|室)$/, '');
    s = s.replace(/^\d+-/, '');        // Drop the numeric building prefix, e.g. 3-301 → 301.
    return s.replace(/-/g, '');        // Keep the letter prefix and remove the hyphen, e.g. A-201 → A201.
  }

  /** Remove whitespace from names while preserving the middle dot (·) used in some ethnic minority names. */
  function normName(v) {
    return toText(v).replace(/\s/g, '');
  }

  root.CORE = { toText, cnToInt, normRoom, normName };
})(globalThis);
