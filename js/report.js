/**
 * 出力（LINE報告テキスト・CSV・印刷用HTML）
 * PDF は印刷ダイアログの「PDFに保存」で作る。ブラウザの日本語フォントがそのまま使えるので氏名も文字化けしない。
 */
(function (root) {
  'use strict';
  const C = root.TKCalc;
  const G = C.GRADES;
  const UNIT_LABEL = { daily: '日別', weekly: '週別', monthly: '月別', yearly: '年別' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ===== LINE =====

  function lineDay(date, records, prices, prevBal) {
    const s = C.summarize(records);
    const lines = [`【タケノコ買取 日報】${date}`, ''];
    s.sumW.forEach((w, i) => {
      if (w > 0) lines.push(`${G[i]}：${w.toFixed(1)}kg × ${C.yen(prices[i])} = ${C.yen(C.gradeAmount(w, prices[i]))}`);
    });
    if (s.adj > 0) lines.push(`調整：${C.yen(s.adj)}`);
    lines.push('');
    lines.push(`受付件数：${s.count}名`);
    lines.push(`当日合計：${C.yen(s.totA)}`);
    lines.push(`前日残金：${C.yen(prevBal)}`);
    lines.push(`残　　金：${C.yen(prevBal - s.totA)}`);
    return lines.join('\n');
  }

  function lineHistory(rows, unit) {
    const lines = [`【タケノコ買取 ${UNIT_LABEL[unit]}集計】`, ''];
    rows.forEach(r => {
      lines.push(`■ ${r.key}`);
      r.sumW.forEach((w, i) => { if (w > 0) lines.push(`  ${G[i]}：${w.toFixed(1)}kg`); });
      lines.push(`  件数：${r.count}名 / 合計：${C.yen(r.totA)}`);
      lines.push('');
    });
    if (!rows.length) lines.push('確定済みデータがありません');
    return lines.join('\n').trimEnd();
  }

  // ===== CSV =====

  function csvCell(v) {
    let s = String(v == null ? '' : v);
    // Excel で開いたときに「=」「+」「-」「@」で始まる文字列が数式として実行されないようにする
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function downloadCSV(filename, rows) {
    const body = '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([body], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(filename, blob);
  }

  function downloadBlob(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function csvSummary(rows, unit) {
    const head = ['期間', '件数', ...G.map(g => `${g}(kg)`), '合計(kg)', '合計金額'];
    downloadCSV(`takenoko_${unit}.csv`, [head, ...rows.map(r => [r.key, r.count, ...r.sumW.map(w => w.toFixed(1)), r.totalKg.toFixed(1), r.totA])]);
  }

  function csvDetail(history) {
    const head = ['日付', 'No.', '氏名', ...G.map(g => `${g}(kg)`), '合計(kg)', '端数前金額', '支払額', '調整額'];
    const rows = [head];
    history.forEach(h => {
      (h.records || []).forEach((r, i) => {
        rows.push([h.date, i + 1, r.name, ...r.weights.map(w => (Number(w) || 0).toFixed(1)), C.sumKg(r.weights).toFixed(1), r.raw, r.rounded, r.adj]);
      });
    });
    downloadCSV('takenoko_detail.csv', rows);
  }

  // ===== 印刷 =====

  function printHTML(title, html) {
    const area = document.getElementById('print-area');
    area.innerHTML = html;
    const prevTitle = document.title;
    document.title = title; // Chrome などは PDF 保存時のファイル名に使う
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    // afterprint が来ないブラウザ（iOS など）向け。印刷内容（#print-area）は画面には出ないので残しておく
    setTimeout(restore, 3000);
  }

  function printDay(date, records, prices, prevBal) {
    const s = C.summarize(records);
    let gradeRows = '';
    s.sumW.forEach((w, i) => {
      if (w > 0) gradeRows += `<tr><td class="left">${G[i]}</td><td>${w.toFixed(1)}</td><td>${C.yen(prices[i])}</td><td>${C.yen(C.gradeAmount(w, prices[i]))}</td></tr>`;
    });
    if (s.adj > 0) gradeRows += `<tr><td class="left">調整（10円切り上げ分）</td><td>-</td><td>-</td><td>${C.yen(s.adj)}</td></tr>`;

    const recRows = records.map((r, i) => `<tr>
      <td>${i + 1}</td><td class="left">${esc(r.name)}</td>
      ${r.weights.map(w => `<td>${w > 0 ? w.toFixed(1) : '-'}</td>`).join('')}
      <td>${C.sumKg(r.weights).toFixed(1)}</td><td>${C.yen(r.rounded)}</td><td>${r.adj > 0 ? C.yen(r.adj) : '-'}</td>
    </tr>`).join('');

    printHTML(`takenoko_${date}`, `
      <h1>タケノコ買取 納品書</h1>
      <p class="meta">受付日：${esc(date)}　／　受付件数：${s.count}名　／　合計重量：${s.totalKg.toFixed(1)} kg</p>
      <table><thead><tr><th class="left">品名</th><th>数量 (kg)</th><th>単価 (円/kg)</th><th>金額</th></tr></thead><tbody>${gradeRows || '<tr><td colspan="4">データなし</td></tr>'}</tbody></table>
      <table class="sum">
        <tr><th>当日合計</th><td>${C.yen(s.totA)}</td></tr>
        <tr><th>前日残金</th><td>${C.yen(prevBal)}</td></tr>
        <tr><th>残金</th><td>${C.yen(prevBal - s.totA)}</td></tr>
      </table>
      <h2>受付者一覧</h2>
      <table class="small"><thead><tr><th>No.</th><th class="left">氏名</th>${G.map(g => `<th>${g}</th>`).join('')}<th>合計kg</th><th>支払額</th><th>調整</th></tr></thead><tbody>${recRows}</tbody></table>
    `);
  }

  function printSummary(rows, unit) {
    const body = rows.map(r => `<tr><td class="left">${esc(r.key)}</td><td>${r.count}</td>${r.sumW.map(w => `<td>${w > 0 ? w.toFixed(1) : '-'}</td>`).join('')}<td>${r.totalKg.toFixed(1)}</td><td>${C.yen(r.totA)}</td></tr>`).join('');
    printHTML(`takenoko_summary_${unit}`, `
      <div class="page-landscape">
      <h1>タケノコ買取 ${UNIT_LABEL[unit]}集計</h1>
      <p class="meta">出力日：${C.localDateStr()}</p>
      <table class="zebra"><thead><tr><th class="left">期間</th><th>件数</th>${G.map(g => `<th>${g} (kg)</th>`).join('')}<th>合計kg</th><th>合計金額</th></tr></thead>
      <tbody>${body || '<tr><td colspan="10">確定済みデータがありません</td></tr>'}</tbody></table>
      </div>
    `);
  }

  root.TKReport = { esc, lineDay, lineHistory, csvSummary, csvDetail, downloadBlob, printDay, printSummary, UNIT_LABEL };
})(window);
