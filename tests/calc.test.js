// 実行: node tests/calc.test.js
const assert = require('assert');
const C = require('../js/calc.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); }
  catch (e) { console.error('  NG  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

const P = C.DEFAULT_PRICES;

test('浮動小数点誤差で切り上げが1段ずれない (0.1+0.2kg × ¥200 = ¥60)', () => {
  const w = C.weightsFromEntries([[0.1, 0.2], [], [], [], [], []]);
  assert.strictEqual(w[0], 0.3);
  assert.deepStrictEqual(C.calcAmount(w, P), { raw: 60, rounded: 60, adj: 0 });
});

test('10円単位に切り上げ、調整額を出す', () => {
  // 1.3kg×200=260, 0.7kg×80=56 → 316 → 320, 調整4
  const r = C.calcAmount([1.3, 0, 0, 0.7, 0, 0], P);
  assert.deepStrictEqual(r, { raw: 316, rounded: 320, adj: 4 });
});

test('ちょうど10円単位なら切り上げない', () => {
  assert.deepStrictEqual(C.calcAmount([45.7, 0, 0, 0, 0, 0], P), { raw: 9140, rounded: 9140, adj: 0 });
});

test('単価が奇数でも0.1円単位で正確', () => {
  // 0.3kg × 55 = 16.5 → 20, 調整3.5
  assert.deepStrictEqual(C.calcAmount([0, 0, 0, 0, 0, 0.3], [0, 0, 0, 0, 0, 55]), { raw: 16.5, rounded: 20, adj: 3.5 });
});

test('未入力・負の値は0扱い', () => {
  assert.deepStrictEqual(C.calcAmount([undefined, -3, '', 0, null, NaN], P), { raw: 0, rounded: 0, adj: 0 });
});

test('当日集計', () => {
  const recs = [
    { weights: [1.3, 0, 0, 0.7, 0, 0], rounded: 320, adj: 4 },
    { weights: [0.1, 0.2, 0, 0, 0, 0], rounded: 60, adj: 0 },
  ];
  const s = C.summarize(recs);
  assert.strictEqual(s.count, 2);
  assert.deepStrictEqual(s.sumW, [1.4, 0.2, 0, 0.7, 0, 0]);
  assert.strictEqual(s.totalKg, 2.3);
  assert.strictEqual(s.totA, 380);
  assert.strictEqual(s.adj, 4);
});

test('ISO週番号', () => {
  assert.strictEqual(C.isoWeekKey('2025-03-30'), '2025-W13'); // 日曜
  assert.strictEqual(C.isoWeekKey('2025-03-31'), '2025-W14'); // 月曜
  assert.strictEqual(C.isoWeekKey('2024-12-30'), '2025-W01'); // 年またぎ
  assert.strictEqual(C.isoWeekKey('2021-01-03'), '2020-W53');
});

test('期間キー', () => {
  assert.strictEqual(C.periodKey('2025-03-30', 'daily'), '2025-03-30');
  assert.strictEqual(C.periodKey('2025-03-30', 'monthly'), '2025-03');
  assert.strictEqual(C.periodKey('2025-03-30', 'yearly'), '2025');
});

test('履歴の月別集計', () => {
  const hist = [
    { date: '2025-04-02', count: 3, sumW: [0.1, 0, 0, 0, 0, 0], totA: 100 },
    { date: '2025-03-30', count: 2, sumW: [0.2, 1, 0, 0, 0, 0], totA: 500 },
    { date: '2025-04-01', count: 1, sumW: [0.2, 0, 0, 0, 0, 0.5], totA: 50 },
  ];
  const rows = C.aggregateHistory(hist, 'monthly');
  assert.deepStrictEqual(rows.map(r => r.key), ['2025-03', '2025-04']);
  assert.deepStrictEqual(rows[1].sumW, [0.3, 0, 0, 0, 0, 0.5]);
  assert.strictEqual(rows[1].count, 4);
  assert.strictEqual(rows[1].days, 2);
  assert.strictEqual(rows[1].totA, 150);
});

test('ローカル日付（UTCにずれない）', () => {
  assert.strictEqual(C.localDateStr(new Date(2025, 2, 30, 1, 0)), '2025-03-30');
});

test('金額表示', () => {
  assert.strictEqual(C.yen(18500), '¥18,500');
  assert.strictEqual(C.yen(-1200), '-¥1,200');
  assert.strictEqual(C.yen(3.5), '¥3.5');
});

test('氏名の正規化（ひらがな/カタカナ・全角半角）', () => {
  assert.strictEqual(C.normalizeName('やまだ　太郎'), C.normalizeName('ヤマダ太郎'));
  assert.strictEqual(C.normalizeName('ＡＢＣ'), 'abc');
});

console.log(`\n${passed} passed`);
