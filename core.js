/* 原交付工具的文本、周次、寝室号和姓名规范化。 */
(function (root) {
  'use strict';

  function toText(v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') return String(v);
    let s = String(v);
    // 全角 -> 半角（FF01-FF5E -> 21-7E）
    s = s.replace(/[\uFF01-\uFF5E]/g, ch =>
      String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    s = s.replace(/\u3000/g, ' ');        // 全角空格
    return s.trim();
  }

  const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };

  /** 中文数字转整数，支持 1~99：三 -> 3，十二 -> 12，二十一 -> 21。
   *  学校文件里「3号楼」和「三号楼」会混着出现。 */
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

  /** 寝室号归一：'301' '3-301' '301室' 'Ａ－２０１' ' 301 ' -> '301' / 'A201' */
  function normRoom(v) {
    let s = toText(v).replace(/\s/g, '').toUpperCase();
    s = s.replace(/[－—–_]/g, '-');
    s = s.replace(/(寝室|房间|室)$/, '');
    s = s.replace(/^\d+-/, '');        // 3-301 -> 301（数字楼栋前缀整个删掉）
    return s.replace(/-/g, '');        // A-201 -> A201（字母前缀只去连字符）
  }

  /** 姓名归一：去掉所有空格，保留少数民族名的间隔号「·」 */
  function normName(v) {
    return toText(v).replace(/\s/g, '');
  }

  root.CORE = { toText, cnToInt, normRoom, normName };
})(globalThis);
