/**
 * 金額・重量・期間の計算（画面にもデータ保存にも依存しない純粋関数）
 *
 * 重量は 0.1kg 単位の整数（tenths）に直してから計算する。
 * 浮動小数点のまま足すと 0.1 + 0.2 = 0.30000000000000004 のような誤差が出て、
 * 10円切り上げで 1 段多く払ってしまうため。
 */
(function (root) {
  'use strict';

  const GRADES = ['規格1', '規格2', '規格3', '規格4', '規格5', 'キズ'];
  const DEFAULT_PRICES = [200, 200, 100, 80, 60, 50];
  const MAX_ENTRIES_PER_GRADE = 20;

  /** kg → 0.1kg 単位の整数 */
  function toTenths(kg) {
    const n = Number(kg);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.round(n * 10);
  }

  /** 0.1kg 単位の整数 → kg */
  function fromTenths(t) {
    return t / 10;
  }

  /** 重量の配列(kg)を誤差なく合計する */
  function sumKg(list) {
    return fromTenths((list || []).reduce((acc, w) => acc + toTenths(w), 0));
  }

  /** 規格ごとの計量リスト entries[6][] → 規格別合計 weights[6] */
  function weightsFromEntries(entries) {
    return GRADES.map((_, g) => sumKg(entries && entries[g]));
  }

  /**
   * 1件分の金額計算
   * raw     = Σ 重量 × 単価（端数前、0.1円単位で正確）
   * rounded = 10円単位に切り上げた支払額
   * adj     = rounded − raw
   */
  function calcAmount(weights, prices) {
    let raw10 = 0; // 0.1円単位
    for (let i = 0; i < GRADES.length; i++) {
      const price = Math.round(Number(prices[i]) || 0);
      raw10 += toTenths(weights[i]) * price;
    }
    const rounded = Math.ceil(raw10 / 100) * 10;
    return {
      raw: raw10 / 10,
      rounded,
      adj: (rounded * 10 - raw10) / 10,
    };
  }

  /** 規格別の金額（集計表・納品書用） */
  function gradeAmount(kg, price) {
    return (toTenths(kg) * Math.round(Number(price) || 0)) / 10;
  }

  /** 当日分 records から集計値を作る */
  function summarize(records) {
    const sumT = GRADES.map(() => 0);
    let adj10 = 0;
    let total = 0;
    (records || []).forEach(r => {
      (r.weights || []).forEach((w, i) => { if (i < sumT.length) sumT[i] += toTenths(w); });
      adj10 += Math.round((Number(r.adj) || 0) * 10);
      total += Number(r.rounded) || 0;
    });
    const sumW = sumT.map(fromTenths);
    return {
      count: (records || []).length,
      sumW,
      totalKg: fromTenths(sumT.reduce((a, b) => a + b, 0)),
      adj: adj10 / 10,
      totA: total,
    };
  }

  // ===== 日付 =====

  /** ローカル時刻での YYYY-MM-DD（toISOString は UTC なので朝9時前に前日になる） */
  function localDateStr(d) {
    const dt = d || new Date();
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /** ISO 8601 週番号 → 'YYYY-Www' */
  function isoWeekKey(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dayNum = dt.getUTCDay() || 7; // 月=1 … 日=7
    dt.setUTCDate(dt.getUTCDate() + 4 - dayNum); // その週の木曜日
    const isoYear = dt.getUTCFullYear();
    const yearStart = new Date(Date.UTC(isoYear, 0, 1));
    const week = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
    return `${isoYear}-W${String(week).padStart(2, '0')}`;
  }

  function periodKey(dateStr, unit) {
    if (unit === 'weekly') return isoWeekKey(dateStr);
    if (unit === 'monthly') return dateStr.slice(0, 7);
    if (unit === 'yearly') return dateStr.slice(0, 4);
    return dateStr;
  }

  /** 確定済み履歴を期間ごとにまとめる */
  function aggregateHistory(history, unit) {
    const map = new Map();
    (history || []).forEach(h => {
      if (!h || !h.date) return;
      const key = periodKey(h.date, unit);
      if (!map.has(key)) map.set(key, { key, days: 0, count: 0, sumT: GRADES.map(() => 0), totA: 0 });
      const a = map.get(key);
      a.days += 1;
      a.count += Number(h.count) || 0;
      (h.sumW || []).forEach((w, i) => { if (i < a.sumT.length) a.sumT[i] += toTenths(w); });
      a.totA += Number(h.totA) || 0;
    });
    return [...map.values()]
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
      .map(a => ({
        key: a.key,
        days: a.days,
        count: a.count,
        sumW: a.sumT.map(fromTenths),
        totalKg: fromTenths(a.sumT.reduce((x, y) => x + y, 0)),
        totA: a.totA,
      }));
  }

  // ===== 表示用 =====

  function yen(n) {
    const v = Number(n) || 0;
    const sign = v < 0 ? '-' : '';
    // 調整額など 0.5円 単位があり得るので小数は必要なときだけ表示
    const abs = Math.abs(v);
    const s = Number.isInteger(abs)
      ? abs.toLocaleString('ja-JP')
      : abs.toLocaleString('ja-JP', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return `${sign}¥${s}`;
  }

  function kg(n) {
    return (Number(n) || 0).toFixed(1) + ' kg';
  }

  /** ひらがな → カタカナ、全角英数 → 半角、空白除去（氏名検索用） */
  function normalizeName(s) {
    return String(s || '')
      .normalize('NFKC')
      .replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60))
      .replace(/\s+/g, '')
      .toLowerCase();
  }

  const api = {
    GRADES, DEFAULT_PRICES, MAX_ENTRIES_PER_GRADE,
    toTenths, fromTenths, sumKg, weightsFromEntries,
    calcAmount, gradeAmount, summarize,
    localDateStr, isoWeekKey, periodKey, aggregateHistory,
    yen, kg, normalizeName,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TKCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
