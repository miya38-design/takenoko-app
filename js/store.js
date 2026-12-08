/**
 * データ保存層
 *
 * - firebase-config.js に設定があれば Firestore（複数端末で共有・リアルタイム同期・オフライン対応）
 * - なければ この端末の localStorage のみ
 *
 * Firestore の保存場所は旧版と同じ（cfg/main, records/main, names/main, history/{日付}）。
 * 旧版は records/main.data に「配列まるごと」を上書き保存していたため、2台で同時に登録すると
 * 片方が消えることがあった。新版は records/main.items.{受付ID} に1件ずつ書き込む。
 */
(function (root) {
  'use strict';
  const C = root.TKCalc;

  const LS = { cfg: 'tk_cfg2', records: 'tk_records2', names: 'tk_names2', history: 'tk_history2' };

  function defaultCfg() {
    return { date: C.localDateStr(), prices: C.DEFAULT_PRICES.slice(), prevBal: 0, _autobal: false };
  }

  function normalizeCfg(raw) {
    const cfg = Object.assign(defaultCfg(), raw || {});
    if (!Array.isArray(cfg.prices) || cfg.prices.length < 6) cfg.prices = C.DEFAULT_PRICES.slice();
    cfg.prices = cfg.prices.slice(0, 6).map(p => Math.round(Number(p) || 0));
    cfg.prevBal = Number(cfg.prevBal) || 0;
    return cfg;
  }

  function normalizeRecord(r, fallbackOrder) {
    const weights = Array.isArray(r.weights) ? r.weights.slice(0, 6).map(w => Number(w) || 0) : [0, 0, 0, 0, 0, 0];
    while (weights.length < 6) weights.push(0);
    return Object.assign({}, r, {
      id: String(r.id),
      name: String(r.name || ''),
      weights,
      createdAt: Number(r.createdAt) || fallbackOrder || 0,
    });
  }

  function sortRecords(list) {
    return list.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
  }

  function sortHistory(list) {
    return list.filter(h => h && h.date).sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function readJSON(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  // ======================================================================
  // localStorage 版
  // ======================================================================
  function createLocalBackend() {
    let listener = () => {};

    function load() {
      const recs = readJSON(LS.records, []);
      return {
        cfg: normalizeCfg(readJSON(LS.cfg, null)),
        records: sortRecords((Array.isArray(recs) ? recs : []).map((r, i) => normalizeRecord(r, i + 1))),
        names: readJSON(LS.names, {}) || {},
        history: sortHistory(readJSON(LS.history, []) || []),
      };
    }

    let state = load();

    function commit(mutator) {
      mutator(state);
      localStorage.setItem(LS.cfg, JSON.stringify(state.cfg));
      localStorage.setItem(LS.records, JSON.stringify(state.records));
      localStorage.setItem(LS.names, JSON.stringify(state.names));
      localStorage.setItem(LS.history, JSON.stringify(state.history));
      emit();
      return Promise.resolve();
    }

    function emit() {
      listener(Object.assign({}, state, { sync: { mode: 'local', online: navigator.onLine, pending: 0 } }));
    }

    // 別タブでの変更を反映
    window.addEventListener('storage', e => {
      if (Object.values(LS).includes(e.key)) { state = load(); emit(); }
    });

    return {
      mode: 'local',
      start(onChange) { listener = onChange; emit(); return Promise.resolve(); },
      saveCfg(patch) { return commit(s => { s.cfg = normalizeCfg(Object.assign({}, s.cfg, patch)); }); },
      putRecord(rec, nameDelta) {
        return commit(s => {
          const i = s.records.findIndex(r => r.id === rec.id);
          if (i >= 0) s.records[i] = rec; else s.records.push(rec);
          sortRecords(s.records);
          if (nameDelta) s.names[rec.name] = (s.names[rec.name] || 0) + 1;
        });
      },
      deleteRecord(id) { return commit(s => { s.records = s.records.filter(r => r.id !== id); }); },
      deleteName(name) { return commit(s => { delete s.names[name]; }); },
      confirmDay(entry, ids, cfgPatch) {
        return commit(s => {
          const i = s.history.findIndex(h => h.date === entry.date);
          if (i >= 0) s.history[i] = entry; else s.history.push(entry);
          s.history = sortHistory(s.history);
          s.records = s.records.filter(r => !ids.includes(r.id));
          s.cfg = normalizeCfg(Object.assign({}, s.cfg, cfgPatch));
        });
      },
      saveHistory(entry) {
        return commit(s => {
          const i = s.history.findIndex(h => h.date === entry.date);
          if (i >= 0) s.history[i] = entry; else s.history.push(entry);
          s.history = sortHistory(s.history);
        });
      },
      deleteHistory(date) { return commit(s => { s.history = s.history.filter(h => h.date !== date); }); },
    };
  }

  // ======================================================================
  // Firestore 版
  // ======================================================================
  function createFirestoreBackend(config) {
    firebase.initializeApp(config);
    const db = firebase.firestore();
    const FV = firebase.firestore.FieldValue;

    // オフラインでも入力できるようにキャッシュを有効化（失敗しても動作は続ける）
    const persistence = db.enablePersistence({ synchronizeTabs: true }).catch(e => {
      console.warn('Firestore offline persistence unavailable:', e.code || e);
    });

    const ref = {
      cfg: db.collection('cfg').doc('main'),
      records: db.collection('records').doc('main'),
      names: db.collection('names').doc('main'),
      history: db.collection('history'),
    };

    const state = { cfg: defaultCfg(), records: [], names: {}, history: [] };
    let listener = () => {};
    let onError = () => {};
    let pending = 0;
    let fromCache = false;
    let migrated = false;

    function emit() {
      listener(Object.assign({}, state, {
        sync: { mode: 'cloud', online: navigator.onLine && !fromCache, pending },
      }));
    }

    window.addEventListener('online', emit);
    window.addEventListener('offline', emit);

    /** 書き込みは待たずに画面へ反映し（オフライン時はキューされる）、完了/失敗だけ追跡する */
    function track(promise) {
      pending++;
      emit();
      promise
        .catch(e => { console.error(e); onError(e); })
        .finally(() => { pending--; emit(); });
      return Promise.resolve();
    }

    function migrateLegacyRecords(legacy) {
      if (migrated || !legacy.length) return;
      migrated = true;
      const items = {};
      legacy.forEach(r => { items[r.id] = r; });
      track(ref.records.set({ items, data: FV.delete() }, { merge: true }));
    }

    function start(onChange, handleError) {
      listener = onChange;
      onError = handleError || onError;
      const ready = { cfg: false, records: false, names: false, history: false };
      return persistence.then(() => new Promise(resolve => {
        const markReady = key => {
          if (ready[key]) return;
          ready[key] = true;
          if (Object.values(ready).every(Boolean)) resolve();
        };
        const opts = { includeMetadataChanges: true };
        const fail = key => e => { console.error(key, e); onError(e); markReady(key); };

        ref.cfg.onSnapshot(opts, snap => {
          state.cfg = normalizeCfg(snap.exists ? snap.data() : null);
          fromCache = snap.metadata.fromCache;
          markReady('cfg'); emit();
        }, fail('cfg'));

        ref.records.onSnapshot(opts, snap => {
          const d = snap.exists ? snap.data() : {};
          const legacy = Array.isArray(d.data)
            ? d.data.map((r, i) => normalizeRecord(Object.assign({}, r, { id: 'legacy' + (i + 1) }), i + 1))
            : [];
          const items = Object.values(d.items || {}).map(r => normalizeRecord(r, 0));
          state.records = sortRecords(legacy.concat(items));
          if (!snap.metadata.fromCache) migrateLegacyRecords(legacy);
          markReady('records'); emit();
        }, fail('records'));

        ref.names.onSnapshot(opts, snap => {
          const d = snap.exists ? snap.data() : {};
          state.names = d.data || {};
          markReady('names'); emit();
        }, fail('names'));

        ref.history.onSnapshot(opts, snap => {
          state.history = sortHistory(snap.docs.map(doc => doc.data()));
          markReady('history'); emit();
        }, fail('history'));
      }));
    }

    return {
      mode: 'cloud',
      start,
      saveCfg(patch) { return track(ref.cfg.set(patch, { merge: true })); },
      putRecord(rec, nameDelta) {
        const batch = db.batch();
        // rec は毎回すべての項目（entries は6規格すべて）を持つので merge でも古い値は残らない
        batch.set(ref.records, { items: { [rec.id]: rec } }, { merge: true });
        if (nameDelta) batch.set(ref.names, { data: { [rec.name]: FV.increment(1) } }, { merge: true });
        return track(batch.commit());
      },
      deleteRecord(id) {
        return track(ref.records.update(new firebase.firestore.FieldPath('items', id), FV.delete()));
      },
      deleteName(name) {
        return track(ref.names.update(new firebase.firestore.FieldPath('data', name), FV.delete()));
      },
      confirmDay(entry, ids, cfgPatch) {
        const batch = db.batch();
        batch.set(ref.history.doc(entry.date), entry);
        ids.forEach(id => batch.update(ref.records, new firebase.firestore.FieldPath('items', id), FV.delete()));
        batch.set(ref.cfg, cfgPatch, { merge: true });
        return track(batch.commit());
      },
      saveHistory(entry) { return track(ref.history.doc(entry.date).set(entry)); },
      deleteHistory(date) { return track(ref.history.doc(date).delete()); },
    };
  }

  // ======================================================================

  function isConfigured(cfg) {
    return !!(cfg && cfg.apiKey && cfg.projectId && !/^YOUR_/.test(cfg.apiKey) && typeof firebase !== 'undefined');
  }

  function create() {
    const config = root.TAKENOKO_FIREBASE_CONFIG;
    if (isConfigured(config)) {
      try {
        return createFirestoreBackend(config);
      } catch (e) {
        console.error('Firestore init failed, falling back to localStorage', e);
      }
    }
    return createLocalBackend();
  }

  root.TKStore = { create, newId, normalizeRecord };
})(window);
