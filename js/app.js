/**
 * タケノコ買取受付 - 画面
 */
(function () {
  'use strict';
  const C = window.TKCalc;
  const R = window.TKReport;
  const G = C.GRADES;
  const esc = R.esc;
  const $ = id => document.getElementById(id);

  let store;
  let S = null; // 最新のデータ（store から受け取る）
  let unit = 'daily';
  let histModalDate = null;

  const form = {
    editingId: null,
    editingCreatedAt: 0,
    editingName: '',
    grade: 0,
    entries: G.map(() => []),
  };
  let suggestIdx = -1;

  // ==================================================================
  // 共通
  // ==================================================================

  let toastTimer;
  function toast(msg, type) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast' + (type ? ' toast-' + type : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), type === 'error' ? 6000 : 3000);
  }

  function onStoreError(e) {
    const code = (e && e.code) || '';
    if (code === 'permission-denied') {
      toast('保存できませんでした（Firestore のルールで拒否されました）。管理者に確認してください。', 'error');
    } else {
      toast('保存・読み込みでエラーが発生しました：' + (code || (e && e.message) || e), 'error');
    }
  }

  async function copyText(text) {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast('📋 コピーしました');
  }

  function today() { return C.localDateStr(); }

  function prices() { return S.cfg.prices; }

  // ==================================================================
  // タブ
  // ==================================================================

  const TABS = ['entry', 'list', 'close', 'history', 'settings'];

  function showTab(name) {
    if (!TABS.includes(name)) name = 'entry';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
    if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
    if (name === 'settings') fillSettingsForm();
    window.scrollTo(0, 0);
  }

  // ==================================================================
  // ヘッダー
  // ==================================================================

  function renderHeader() {
    const chip = $('header-date');
    const d = S.cfg.date;
    const [y, m, day] = d.split('-').map(Number);
    const wd = '日月火水木金土'[new Date(y, m - 1, day).getDay()];
    chip.textContent = `受付日 ${m}/${day}（${wd}）`;
    chip.classList.toggle('warn', d !== today());
    chip.title = d !== today() ? `受付日（${d}）が今日ではありません。タップして変更` : '受付日を変更（設定）';

    const sync = S.sync;
    const el = $('sync-status');
    if (sync.mode === 'local') {
      el.textContent = '💾 この端末のみ';
      el.className = 'sync sync-local';
    } else if (!sync.online) {
      el.textContent = sync.pending ? `📴 オフライン（未送信 ${sync.pending}）` : '📴 オフライン';
      el.className = 'sync sync-off';
    } else if (sync.pending) {
      el.textContent = `⏳ 送信中 ${sync.pending}`;
      el.className = 'sync sync-pending';
    } else {
      el.textContent = '☁️ 同期済み';
      el.className = 'sync sync-ok';
    }

    $('list-badge').textContent = S.records.length ? S.records.length : '';
  }

  // ==================================================================
  // 受付入力
  // ==================================================================

  function buildGradeGrid() {
    $('grade-grid').innerHTML = G.map((g, i) => `
      <button type="button" class="grade${i === 5 ? ' grade-kizu' : ''}" data-grade="${i}">
        <span class="grade-name">${g}</span>
        <span class="grade-price" id="gp-${i}"></span>
        <span class="grade-sum" id="gs-${i}">-</span>
      </button>`).join('');
    $('grade-grid').addEventListener('click', e => {
      const b = e.target.closest('.grade');
      if (!b) return;
      selectGrade(Number(b.dataset.grade));
      $('weight').focus();
    });
  }

  function selectGrade(g) {
    form.grade = g;
    document.querySelectorAll('.grade').forEach(b => b.classList.toggle('active', Number(b.dataset.grade) === g));
    $('weigh-target').textContent = G[g];
    $('weigh-target').classList.toggle('kizu', g === 5);
    $('weigh-msg').textContent = '';
  }

  function parseWeight(str) {
    const s = String(str || '').normalize('NFKC').replace(/[,，、]/g, '.').replace(/\s/g, '');
    if (!s) return { error: '重量を入力してください' };
    if (!/^\d*\.?\d+$/.test(s) && !/^\d+\.$/.test(s)) return { error: '数字で入力してください' };
    const v = Number(s);
    if (!(v > 0)) return { error: '0より大きい値を入力してください' };
    if (v > 999.9) return { error: '999.9kg 以下で入力してください' };
    if ((s.split('.')[1] || '').length > 1) return { error: '小数点以下は1桁（0.1kg単位）で入力してください' };
    return { value: C.fromTenths(C.toTenths(v)) };
  }

  function addWeight() {
    const input = $('weight');
    const g = form.grade;
    const msg = $('weigh-msg');
    if (form.entries[g].length >= C.MAX_ENTRIES_PER_GRADE) {
      msg.textContent = `${G[g]} は最大${C.MAX_ENTRIES_PER_GRADE}回までです`;
      msg.className = 'weigh-msg error';
      return;
    }
    const r = parseWeight(input.value);
    if (r.error) {
      msg.textContent = r.error;
      msg.className = 'weigh-msg error';
      input.select();
      return;
    }
    form.entries[g].push(r.value);
    input.value = '';
    msg.textContent = `${G[g]} に ${r.value.toFixed(1)} kg を追加しました`;
    msg.className = 'weigh-msg ok';
    input.focus();
    renderEntryForm();
  }

  function removeWeight(g, idx) {
    form.entries[g].splice(idx, 1);
    renderEntryForm();
  }

  function currentWeights() { return C.weightsFromEntries(form.entries); }

  function renderEntryForm() {
    if (!S) return;
    const weights = currentWeights();

    G.forEach((_, i) => {
      $('gp-' + i).textContent = `¥${prices()[i]}/kg`;
      const n = form.entries[i].length;
      $('gs-' + i).textContent = n ? `${weights[i].toFixed(1)} kg（${n}回）` : '-';
      document.querySelector(`.grade[data-grade="${i}"]`).classList.toggle('has', n > 0);
    });

    const rows = G.map((g, i) => {
      const list = form.entries[i];
      if (!list.length) return '';
      const chips = list.map((w, j) => `
        <span class="chip">${w.toFixed(1)}<button type="button" class="chip-x" data-g="${i}" data-j="${j}" aria-label="${g} ${j + 1}回目 ${w.toFixed(1)}kg を削除">✕</button></span>`).join('');
      return `<div class="entry-row${i === 5 ? ' kizu' : ''}">
        <div class="entry-label">${g}</div>
        <div class="entry-chips">${chips}</div>
        <div class="entry-sum">${weights[i].toFixed(1)} kg</div>
      </div>`;
    }).join('');
    $('entries').innerHTML = rows || '<p class="empty">まだ重量が入力されていません。規格を選び、重量を入れて「追加」（Enter）を押してください。</p>';

    const amt = C.calcAmount(weights, prices());
    $('pv-kg').textContent = C.kg(C.sumKg(weights));
    $('pv-raw').textContent = C.yen(amt.raw);
    $('pv-adj').textContent = C.yen(amt.adj);
    $('pv-adj').parentElement.classList.toggle('adj-on', amt.adj > 0);
    $('pv-pay').textContent = C.yen(amt.rounded);

    const ok = $('name').value.trim() && weights.some(w => w > 0);
    $('btn-register').disabled = !ok;
    $('btn-register').textContent = form.editingId ? '💾 修正を保存' : '✅ 登録する';

    $('edit-banner').classList.toggle('hidden', !form.editingId);
    if (form.editingId) {
      const idx = S.records.findIndex(r => r.id === form.editingId);
      $('edit-banner-no').textContent = `No.${idx + 1}`;
    }
  }

  function resetForm() {
    form.editingId = null;
    form.editingCreatedAt = 0;
    form.editingName = '';
    form.entries = G.map(() => []);
    $('name').value = '';
    $('weight').value = '';
    $('weigh-msg').textContent = '';
    closeSuggest();
    selectGrade(0);
    renderEntryForm();
  }

  function formHasInput() {
    return !!($('name').value.trim() || form.entries.some(l => l.length));
  }

  function register() {
    const name = $('name').value.trim().replace(/\s+/g, ' ');
    const weights = currentWeights();
    if (!name || !weights.some(w => w > 0)) return;

    const amt = C.calcAmount(weights, prices());
    const entries = {};
    form.entries.forEach((l, i) => { entries[i] = l.slice(); });
    const isEdit = !!form.editingId;
    const rec = {
      id: form.editingId || window.TKStore.newId(),
      name,
      weights,
      entries,
      raw: amt.raw,
      rounded: amt.rounded,
      adj: amt.adj,
      createdAt: form.editingCreatedAt || Date.now(),
      updatedAt: Date.now(),
    };
    const nameDelta = !isEdit || name !== form.editingName;
    const no = isEdit ? S.records.findIndex(r => r.id === rec.id) + 1 : S.records.length + 1;
    store.putRecord(rec, nameDelta);

    toast(`${isEdit ? '💾 修正しました' : '✅ 登録しました'}：No.${no} ${name} さん ${C.yen(rec.rounded)}`, 'ok');
    resetForm();
    $('name').focus();
  }

  function startEdit(id) {
    const rec = S.records.find(r => r.id === id);
    if (!rec) return;
    if (formHasInput() && form.editingId !== id && !confirm('入力中の内容を破棄して、この受付を編集しますか？')) return;
    form.editingId = rec.id;
    form.editingCreatedAt = rec.createdAt;
    form.editingName = rec.name;
    form.entries = G.map((_, i) => {
      const e = rec.entries && (rec.entries[i] || rec.entries[String(i)]);
      if (Array.isArray(e) && e.length) return e.map(Number);
      return rec.weights[i] > 0 ? [rec.weights[i]] : [];
    });
    $('name').value = rec.name;
    showTab('entry');
    selectGrade(Math.max(0, rec.weights.findIndex(w => w > 0)));
    renderEntryForm();
  }

  // ----- 氏名候補 -----

  function showSuggest() {
    const q = C.normalizeName($('name').value);
    const list = Object.entries(S.names || {})
      .filter(([n]) => !q || C.normalizeName(n).includes(q))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'))
      .slice(0, 8);
    const box = $('suggest');
    if (!list.length || (list.length === 1 && list[0][0] === $('name').value.trim())) { closeSuggest(); return; }
    suggestIdx = -1;
    box.innerHTML = list.map(([n, c]) =>
      `<div class="suggest-item" role="option" data-name="${esc(n)}"><span>${esc(n)}</span><span class="muted">${c}回</span></div>`).join('');
    box.classList.remove('hidden');
  }

  function closeSuggest() {
    $('suggest').classList.add('hidden');
    suggestIdx = -1;
  }

  function pickSuggest(name) {
    $('name').value = name;
    closeSuggest();
    renderEntryForm();
    $('weight').focus();
  }

  function bindEntry() {
    buildGradeGrid();
    selectGrade(0);

    const name = $('name');
    name.addEventListener('focus', showSuggest);
    name.addEventListener('input', () => { showSuggest(); renderEntryForm(); });
    name.addEventListener('blur', () => setTimeout(closeSuggest, 150));
    name.addEventListener('keydown', e => {
      const items = [...$('suggest').querySelectorAll('.suggest-item')];
      const open = !$('suggest').classList.contains('hidden');
      if (e.key === 'ArrowDown' && open) {
        e.preventDefault();
        suggestIdx = Math.min(suggestIdx + 1, items.length - 1);
      } else if (e.key === 'ArrowUp' && open) {
        e.preventDefault();
        suggestIdx = Math.max(suggestIdx - 1, -1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (open && suggestIdx >= 0 && items[suggestIdx]) pickSuggest(items[suggestIdx].dataset.name);
        else { closeSuggest(); $('weight').focus(); }
        return;
      } else if (e.key === 'Escape') {
        closeSuggest();
        return;
      } else {
        return;
      }
      items.forEach((el, i) => el.classList.toggle('active', i === suggestIdx));
      if (items[suggestIdx]) items[suggestIdx].scrollIntoView({ block: 'nearest' });
    });
    $('suggest').addEventListener('mousedown', e => {
      const item = e.target.closest('.suggest-item');
      if (!item) return;
      e.preventDefault();
      pickSuggest(item.dataset.name);
    });

    $('weight').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); addWeight(); }
    });
    $('btn-add').addEventListener('click', addWeight);
    $('entries').addEventListener('click', e => {
      const x = e.target.closest('.chip-x');
      if (x) removeWeight(Number(x.dataset.g), Number(x.dataset.j));
    });
    $('btn-register').addEventListener('click', register);
    $('btn-edit-cancel').addEventListener('click', () => {
      resetForm();
      showTab('list');
    });
  }

  // ==================================================================
  // 受付一覧
  // ==================================================================

  function renderList() {
    const s = C.summarize(S.records);
    $('st-count').textContent = s.count + ' 件';
    $('st-kg').textContent = C.kg(s.totalKg);
    $('st-total').textContent = C.yen(s.totA);
    $('st-balance').textContent = C.yen(S.cfg.prevBal - s.totA);
    $('st-balance').classList.toggle('neg', S.cfg.prevBal - s.totA < 0);

    const body = $('records-body');
    if (!S.records.length) {
      body.innerHTML = '<tr><td colspan="12" class="empty">受付データがありません</td></tr>';
      return;
    }
    body.innerHTML = S.records.map((r, i) => `
      <tr class="${r.id === form.editingId ? 'editing' : ''}">
        <td>${i + 1}</td>
        <td class="left name-cell">${esc(r.name)}</td>
        ${r.weights.map(w => `<td>${w > 0 ? w.toFixed(1) : '<span class="dim">-</span>'}</td>`).join('')}
        <td><b>${C.sumKg(r.weights).toFixed(1)}</b></td>
        <td><b>${C.yen(r.rounded)}</b></td>
        <td>${r.adj > 0 ? `<span class="tag tag-warn">${C.yen(r.adj)}</span>` : '<span class="dim">-</span>'}</td>
        <td class="actions">
          <button type="button" class="btn btn-ghost btn-sm" data-edit="${esc(r.id)}">編集</button>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-del="${esc(r.id)}">削除</button>
        </td>
      </tr>`).join('');
  }

  function bindList() {
    $('records-body').addEventListener('click', e => {
      const ed = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (ed) startEdit(ed.dataset.edit);
      if (del) {
        const id = del.dataset.del;
        const idx = S.records.findIndex(r => r.id === id);
        const rec = S.records[idx];
        if (!rec) return;
        if (!confirm(`No.${idx + 1} ${rec.name} さん（${C.yen(rec.rounded)}）を削除しますか？`)) return;
        store.deleteRecord(id);
        if (form.editingId === id) resetForm();
        toast('削除しました');
      }
    });
  }

  // ==================================================================
  // 集計・確定
  // ==================================================================

  function renderClose() {
    const recs = S.records;
    const s = C.summarize(recs);
    const p = prices();
    $('close-date').textContent = S.cfg.date;

    let rows = '';
    s.sumW.forEach((w, i) => {
      if (w > 0) rows += `<tr><td class="left">${G[i]}</td><td>${w.toFixed(1)}</td><td>${C.yen(p[i])}</td><td>${C.yen(C.gradeAmount(w, p[i]))}</td></tr>`;
    });
    if (s.adj > 0) rows += `<tr class="adj"><td class="left"><span class="tag tag-warn">調整</span> 10円切り上げ分</td><td>-</td><td>-</td><td>${C.yen(s.adj)}</td></tr>`;
    if (rows) rows += `<tr class="total"><td class="left">合計</td><td>${s.totalKg.toFixed(1)}</td><td></td><td>${C.yen(s.totA)}</td></tr>`;
    $('delivery-body').innerHTML = rows || '<tr><td colspan="4" class="empty">受付データがありません</td></tr>';

    const prev = S.cfg.prevBal;
    $('ag-total').textContent = C.yen(s.totA);
    $('ag-prev').textContent = C.yen(prev);
    $('ag-balance').textContent = C.yen(prev - s.totA);
    $('ag-balance').classList.toggle('neg', prev - s.totA < 0);

    $('line-day').value = R.lineDay(S.cfg.date, recs, p, prev);

    const notes = [];
    if (S.cfg.date !== today()) notes.push(`受付日が <b>${esc(S.cfg.date)}</b> になっています（今日は ${today()}）。違う場合は設定で変更してください。`);
    const done = S.history.find(h => h.date === S.cfg.date);
    if (done) notes.push(`${esc(S.cfg.date)} は確定済みです（${done.count}件・${C.yen(done.totA)}）。確定すると今回の分を<b>合算</b>して保存します。`);
    $('close-notice').innerHTML = notes.map(n => `<div>⚠️ ${n}</div>`).join('');
    $('close-notice').classList.toggle('hidden', !notes.length);
    $('btn-confirm').disabled = !recs.length;
  }

  function confirmDay() {
    const recs = S.records.slice();
    if (!recs.length) { alert('受付データが1件もありません'); return; }
    const date = S.cfg.date;
    const existing = S.history.find(h => h.date === date);
    const cur = C.summarize(recs);
    const msg = existing
      ? `${date} は確定済み（${existing.count}件）です。\n今回の ${cur.count}件（${C.yen(cur.totA)}）を合算して保存しますか？`
      : `${date} の受付 ${cur.count}件（合計 ${C.yen(cur.totA)}）を確定して保存しますか？\n保存後、受付一覧は空になります。`;
    if (!confirm(msg)) return;

    const all = (existing && Array.isArray(existing.records) ? existing.records : []).concat(recs);
    const prevBal = existing ? (Number(existing.prevBal) || 0) : S.cfg.prevBal;
    const s = C.summarize(all);
    const entry = {
      date,
      records: JSON.parse(JSON.stringify(all)),
      sumW: s.sumW,
      totA: s.totA,
      prevBal,
      balance: prevBal - s.totA,
      adj: s.adj,
      count: s.count,
      prices: prices().slice(),
      confirmedAt: Date.now(),
    };
    const cfgPatch = { prevBal: entry.balance, _autobal: true };
    const rolled = date < today();
    if (rolled) cfgPatch.date = today(); // 過去日付の分を確定したら、次の受付は今日の日付で始める
    store.confirmDay(entry, recs.map(r => r.id), cfgPatch);
    if (form.editingId && recs.some(r => r.id === form.editingId)) resetForm();
    toast('✅ 保存しました。前日残金を次回に自動引き継ぎます。' + (rolled ? `（受付日を今日 ${today()} にしました）` : ''), 'ok');
  }

  function bindClose() {
    $('btn-print-day').addEventListener('click', () => {
      if (!S.records.length && !confirm('受付データがありません。空の納品書を印刷しますか？')) return;
      R.printDay(S.cfg.date, S.records, prices(), S.cfg.prevBal);
    });
    $('btn-confirm').addEventListener('click', confirmDay);
  }

  // ==================================================================
  // 履歴
  // ==================================================================

  function historyRows() { return C.aggregateHistory(S.history, unit); }

  function renderHistory() {
    const rows = historyRows();
    const daily = unit === 'daily';
    $('hist-extra-head').textContent = daily ? '残金' : '日数';
    const byDate = {};
    S.history.forEach(h => { byDate[h.date] = h; });

    const body = $('history-body');
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="12" class="empty">確定済みデータがありません</td></tr>';
      $('history-foot').innerHTML = '';
    } else {
      body.innerHTML = rows.slice().reverse().map(r => {
        const extra = daily ? C.yen(byDate[r.key] ? byDate[r.key].balance : 0) : r.days + '日';
        const act = daily ? `<button type="button" class="btn btn-ghost btn-sm" data-hist="${esc(r.key)}">明細</button>` : '';
        return `<tr>
          <td class="left nowrap">${esc(r.key)}</td><td>${r.count}</td>
          ${r.sumW.map(w => `<td>${w > 0 ? w.toFixed(1) : '<span class="dim">-</span>'}</td>`).join('')}
          <td><b>${r.totalKg.toFixed(1)}</b></td><td><b>${C.yen(r.totA)}</b></td><td>${extra}</td><td class="actions">${act}</td>
        </tr>`;
      }).join('');
      const t = C.aggregateHistory(S.history.map(h => Object.assign({}, h, { date: '0000-00-00' })), 'yearly')[0];
      $('history-foot').innerHTML = `<tr class="total"><td class="left">合計</td><td>${t.count}</td>
        ${t.sumW.map(w => `<td>${w > 0 ? w.toFixed(1) : '-'}</td>`).join('')}
        <td>${t.totalKg.toFixed(1)}</td><td>${C.yen(t.totA)}</td><td>${t.days}日</td><td></td></tr>`;
    }
    $('line-hist').value = R.lineHistory(rows, unit);

    if (histModalDate) renderHistModal();
  }

  function openHistModal(date) {
    histModalDate = date;
    $('hist-modal').classList.remove('hidden');
    renderHistModal(true);
  }

  function closeHistModal() {
    histModalDate = null;
    $('hist-modal').classList.add('hidden');
  }

  function renderHistModal(fillForm) {
    const h = S.history.find(x => x.date === histModalDate);
    if (!h) { closeHistModal(); return; }
    $('hist-modal-title').textContent = `${h.date} の確定データ（${h.count}件・${C.yen(h.totA)}）`;
    const recs = Array.isArray(h.records) ? h.records : [];
    $('hist-detail-body').innerHTML = recs.length
      ? recs.map((r, i) => `<tr><td>${i + 1}</td><td class="left">${esc(r.name)}</td>
          ${(r.weights || []).map(w => `<td>${w > 0 ? Number(w).toFixed(1) : '<span class="dim">-</span>'}</td>`).join('')}
          <td>${C.yen(r.rounded)}</td></tr>`).join('')
      : '<tr><td colspan="9" class="empty">明細がありません</td></tr>';
    if (fillForm) {
      $('ed-count').value = h.count || 0;
      $('ed-total').value = h.totA || 0;
      $('ed-prev').value = h.prevBal || 0;
      G.forEach((_, i) => { $('ed-w' + i).value = ((h.sumW || [])[i] || 0); });
      document.querySelector('#hist-modal details').open = false;
    }
  }

  function bindHistory() {
    $('unit-switch').addEventListener('click', e => {
      const b = e.target.closest('[data-unit]');
      if (!b) return;
      unit = b.dataset.unit;
      document.querySelectorAll('#unit-switch button').forEach(x => x.classList.toggle('active', x === b));
      renderHistory();
    });
    $('history-body').addEventListener('click', e => {
      const b = e.target.closest('[data-hist]');
      if (b) openHistModal(b.dataset.hist);
    });
    $('btn-csv').addEventListener('click', () => R.csvSummary(historyRows(), unit));
    $('btn-csv-detail').addEventListener('click', () => R.csvDetail(S.history));
    $('btn-print-summary').addEventListener('click', () => R.printSummary(historyRows(), unit));

    $('ed-weights').innerHTML = G.map((g, i) =>
      `<label>${g} (kg)<input type="number" id="ed-w${i}" class="input" min="0" step="0.1"></label>`).join('');

    document.querySelectorAll('[data-close-modal]').forEach(b => b.addEventListener('click', closeHistModal));
    $('hist-modal').addEventListener('click', e => { if (e.target === $('hist-modal')) closeHistModal(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && histModalDate) closeHistModal(); });

    $('btn-hist-save').addEventListener('click', () => {
      const h = S.history.find(x => x.date === histModalDate);
      if (!h) return;
      const totA = Math.round(Number($('ed-total').value) || 0);
      const prevBal = Math.round(Number($('ed-prev').value) || 0);
      const entry = Object.assign({}, h, {
        count: Math.max(0, Math.round(Number($('ed-count').value) || 0)),
        sumW: G.map((_, i) => C.fromTenths(C.toTenths($('ed-w' + i).value))),
        totA,
        prevBal,
        balance: prevBal - totA,
        editedAt: Date.now(),
      });
      store.saveHistory(entry);
      toast('💾 修正を保存しました。※ 以降の日の前日残金は自動では変わりません', 'ok');
      document.querySelector('#hist-modal details').open = false;
    });

    $('btn-hist-delete').addEventListener('click', () => {
      const date = histModalDate;
      if (!confirm(`${date} の確定データを削除しますか？\nこの操作は元に戻せません。\n※ 前日残金は自動では戻りません。必要なら設定で修正してください。`)) return;
      store.deleteHistory(date);
      closeHistModal();
      toast('削除しました');
    });
  }

  // ==================================================================
  // 設定
  // ==================================================================

  function buildPriceGrid() {
    $('price-grid').innerHTML = G.map((g, i) => `
      <label class="field">${g} 単価 (円/kg)
        <input type="number" id="price-${i}" class="input" min="0" step="1" inputmode="numeric">
      </label>`).join('');
  }

  function fillSettingsForm() {
    if (!S) return;
    $('cfg-date').value = S.cfg.date;
    G.forEach((_, i) => { $('price-' + i).value = S.cfg.prices[i]; });
  }

  function renderSettings() {
    $('prevbal-value').textContent = C.yen(S.cfg.prevBal);
    $('prevbal-value').classList.toggle('neg', S.cfg.prevBal < 0);
    $('prevbal-auto').classList.toggle('hidden', !S.cfg._autobal);

    const q = C.normalizeName($('names-filter').value);
    const all = Object.entries(S.names || {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja'));
    const list = all.filter(([n]) => !q || C.normalizeName(n).includes(q));
    $('names-count').textContent = `（${all.length}名）`;
    $('names-list').innerHTML = list.length
      ? list.map(([n, c]) => `<div class="name-item"><span>${esc(n)} <span class="muted">${c}回</span></span>
          <button type="button" class="btn btn-danger-ghost btn-sm" data-del-name="${esc(n)}">削除</button></div>`).join('')
      : `<p class="empty">${all.length ? '該当する氏名がありません' : 'まだ登録された氏名がありません（受付を登録すると自動で追加されます）'}</p>`;

    $('storage-info').textContent = S.sync.mode === 'cloud'
      ? 'Firebase（クラウド）に保存しています。複数の端末で同じデータを共有でき、電波が届かない場所で入力した分は再接続時に自動で送信されます。'
      : 'この端末のブラウザ内にだけ保存しています（他の端末とは共有されません）。ブラウザのデータを消すと失われるため、定期的にバックアップしてください。';
  }

  function bindSettings() {
    buildPriceGrid();
    $('btn-save-cfg').addEventListener('click', () => {
      const date = $('cfg-date').value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { alert('受付日付を入力してください'); return; }
      const ps = G.map((_, i) => Number($('price-' + i).value));
      if (ps.some(p => !Number.isFinite(p) || p < 0 || !Number.isInteger(p))) {
        alert('単価は0以上の整数（円）で入力してください');
        return;
      }
      if (date !== S.cfg.date && S.records.length &&
        !confirm(`受付中の ${S.records.length}件は、確定時に ${date} の分として保存されます。よろしいですか？`)) return;
      if (S.records.length && ps.some((p, i) => p !== S.cfg.prices[i])) {
        toast('※ 単価の変更は、これから登録・修正する受付から反映されます', 'warn');
      }
      store.saveCfg({ date, prices: ps });
      setTimeout(() => toast('💾 設定を保存しました', 'ok'), S.records.length ? 1500 : 0);
    });

    $('btn-prevbal').addEventListener('click', () => {
      const raw = $('prevbal-input').value;
      const v = Number(raw);
      if (raw === '' || !Number.isFinite(v)) { alert('金額を入力してください'); return; }
      store.saveCfg({ prevBal: Math.round(v), _autobal: false });
      $('prevbal-input').value = '';
      toast('💰 前日残金を変更しました', 'ok');
    });

    $('names-filter').addEventListener('input', renderSettings);
    $('names-list').addEventListener('click', e => {
      const b = e.target.closest('[data-del-name]');
      if (!b) return;
      const n = b.dataset.delName;
      if (confirm(`「${n}」を氏名マスタから削除しますか？\n（受付データ・履歴は消えません）`)) {
        store.deleteName(n);
      }
    });

    $('btn-backup').addEventListener('click', () => {
      const data = { app: 'takenoko', exportedAt: new Date().toISOString(), cfg: S.cfg, records: S.records, names: S.names, history: S.history };
      R.downloadBlob(`takenoko_backup_${today()}.json`, new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    });

    $('header-date').addEventListener('click', () => { showTab('settings'); $('cfg-date').focus(); });
  }

  // ==================================================================
  // 起動
  // ==================================================================

  /** 受付が残っていない状態で日付が過去なら、今日に進める（前日の画面を開きっぱなしの対策） */
  function rollDate() {
    if (!S || S.records.length || formHasInput()) return;
    if (S.cfg.date < today()) store.saveCfg({ date: today() });
  }

  function renderAll() {
    renderHeader();
    renderEntryForm();
    renderList();
    renderClose();
    renderHistory();
    renderSettings();
  }

  let firstState = true;
  function onState(state) {
    S = state;
    if (form.editingId && !S.records.some(r => r.id === form.editingId)) {
      form.editingId = null;
      form.editingCreatedAt = 0;
      toast('編集中の受付が削除・確定されました。登録すると新しい受付になります。', 'warn');
    }
    if (firstState) { firstState = false; fillSettingsForm(); }
    renderAll();
  }

  async function init() {
    bindEntry();
    bindList();
    bindClose();
    bindHistory();
    bindSettings();

    document.getElementById('tabs').addEventListener('click', e => {
      const t = e.target.closest('.tab');
      if (t) showTab(t.dataset.tab);
    });
    document.querySelectorAll('[data-copy]').forEach(b =>
      b.addEventListener('click', () => copyText($(b.dataset.copy).value)));

    window.addEventListener('beforeunload', e => {
      if (formHasInput()) { e.preventDefault(); e.returnValue = ''; }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { rollDate(); if (S) renderHeader(); } });

    store = window.TKStore.create();
    try {
      await store.start(onState, onStoreError);
    } catch (e) {
      onStoreError(e);
    }
    $('loading').classList.add('hidden');
    showTab(location.hash.slice(1) || 'entry');
    rollDate();
    if (!S) toast('データを読み込めませんでした。再読み込みしてください。', 'error');
  }

  document.addEventListener('DOMContentLoaded', init);
})();
