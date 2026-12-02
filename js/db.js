/* Racebook – Speicherschicht: IndexedDB für Einträge, Dateien und Verwaltungsdaten.
   - Jede Änderung läuft in genau einer Transaktion: entweder alles gespeichert oder nichts.
   - Das Schema wird über eine Kette von Migrationen hochgezogen. Scheitert eine Migration,
     bricht der Browser die ganze Aktualisierung ab und der alte Bestand bleibt unverändert.
   - Bestandskennung (epoch): ändert sich bei jedem Ersetzen des ganzen Bestands (Sicherung einspielen,
     Sicherheitskopie zurückholen, Übernahme). Ein Schreibvorgang nennt die Kennung des Bestands, zu dem er
     gehört, und wird in seiner Transaktion abgewiesen, wenn sie nicht mehr stimmt (Fehler 'stale').
     Das gilt für jedes Fenster und für Vorgänge, die vor dem Ersetzen begonnen haben.
   - Beziehungen werden in der Transaktion geprüft: Ein Eintrag, der zu einem Motorrad gehört, wird nur
     gespeichert, wenn es das Motorrad im Speicher gibt (Fehler 'orphan'). Ein Motorrad wird mit allen
     tatsächlich gespeicherten Einträgen entfernt, nicht nur mit denen, die ein Fenster kennt.
   - Bestandsänderungen bei Teilen (Einkauf, Plus/Minus) sind Änderungen um eine Anzahl, keine festen
     Zielwerte: Sie werden in der Transaktion auf den dann gespeicherten Bestand angewendet, jeweils genau
     einmal. Dafür hat jede Änderung eine feste Vorgangskennung; angewendete Kennungen stehen im
     Verwaltungsspeicher (meta, Eintrag 'ops'). Eine Wiederholung derselben Kennung ändert nichts; zwei
     verschiedene Einkäufe in zwei Fenstern zählen beide. Der Eintrag 'ops' gehört zu diesem Gerät und ist
     nicht Teil der Sicherung.
   - Keine Oberfläche, keine Fachlogik. */

import {bikeFp, canon, MAX_BUYS} from './util.js';

export const DB_NAME = 'racebook';
export const DB_VERSION = 4;
export const REC = ['bikes', 'log', 'rides', 'setups', 'parts', 'defects'];
/* Bereiche, deren Einträge immer zu einem Motorrad gehören (Teile: Motorrad oder 'both') */
export const DEP = ['log', 'rides', 'setups', 'defects'];
/* Persönliche Einstellungen in den Verwaltungsdaten: gehören zum Bestand (Sicherung, Wiederherstellungspunkte, Ersetzen) */
export const PREF_KEYS = ['navigation', 'tracks', 'dashboard', 'packing'];   /* ab 1.14.0: Auswahl der Startseite, ab 1.16.0: Packliste */
export const newEpoch = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

const T = () => (typeof window !== 'undefined' && window.__T) || null;
const wait = ms => new Promise(r => setTimeout(r, ms));

/* Migrationen: Index = Zielversion. Nur hinzufügen, nie bestehende ändern. */
export const MIGRATIONS = [
  null,
  /* 1: erste Fassung (Einträge, Dateien, Verwaltungsdaten) */
  (d) => {
    ['bikes', 'log', 'rides', 'setups', 'parts'].forEach(n => d.createObjectStore(n, {keyPath: 'id'}));
    d.createObjectStore('files', {keyPath: 'id'});
    d.createObjectStore('meta', {keyPath: 'k'});
  },
  /* 2: Mängel und Sicherheitskopie vor dem Ersetzen durch eine Sicherung */
  (d, tx) => {
    d.createObjectStore('defects', {keyPath: 'id'});
    d.createObjectStore('snapshots', {keyPath: 'id'});
    const m = tx.objectStore('meta'), r = m.get('info');
    r.onsuccess = () => { const i = r.result || {k: 'info', created: Date.now(), changeSeq: 0}; i.schema = 2; m.put(i); };
  },
  /* 3: Bestandskennung. Die Daten selbst bleiben unverändert. Ältere offene Fenster werden dabei vom
        Browser getrennt und können ohne Kennung nicht mehr schreiben. */
  (d, tx) => {
    const m = tx.objectStore('meta'), r = m.get('info');
    r.onsuccess = () => { const i = r.result || {k: 'info', created: Date.now(), changeSeq: 0}; i.schema = 3; if (typeof i.epoch !== 'string' || !i.epoch) i.epoch = newEpoch(); m.put(i); };
  },
  /* 4 (ab 1.2.0): Tätigkeiten im Logbuch, Checkliste und Favoriten je Motorrad, Schutz des ganzen Entwurfs beim Speichern.
        Die gespeicherten Einträge bleiben unverändert (neue Felder entstehen erst beim Bearbeiten). Die neue Version trennt
        noch offene Fenster mit 1.1.x vom Speicher: Sie kennen die neuen Felder und den Entwurfsschutz nicht und müssen neu
        laden, bevor sie wieder schreiben. Bestandskennung und Änderungszähler bleiben erhalten. */
  (d, tx) => {
    const m = tx.objectStore('meta'), r = m.get('info');
    r.onsuccess = () => { const i = r.result || {k: 'info', created: Date.now(), changeSeq: 0}; i.schema = 4; if (typeof i.epoch !== 'string' || !i.epoch) i.epoch = newEpoch(); m.put(i); };
  }
];

/* Fehler des Browsers in feste Codes übersetzen */
export function mapErr(e){
  if (e && e.code && typeof e.code === 'string' && !(e instanceof Error)) return e;
  const n = e && e.name;
  const code = n === 'QuotaExceededError' ? 'quota_exceeded'
    : n === 'AbortError' ? 'aborted'
    : n === 'InvalidStateError' ? 'closed'
    : n === 'VersionError' ? 'version'
    : n === 'NotFoundError' ? 'not_found'
    : n === 'DataCloneError' ? 'clone'
    : n === 'ConstraintError' ? 'constraint'
    : n === 'SecurityError' ? 'blocked'
    : 'unknown';
  return {code, message: (e && e.message) || ''};
}
/* Diese Fehler bedeuten sicher: nichts gespeichert */
export const FINAL_CODES = ['quota_exceeded', 'aborted', 'closed', 'version', 'not_found', 'clone', 'constraint', 'blocked', 'unknown', 'invalid', 'stale', 'orphan', 'changed', 'limit'];

let db = null, name = DB_NAME, chan = null;
const changeCbs = [];
let onVersionChange = null, onBlocked = null;
export const dbName = () => name;
export const isOpen = () => !!db;
export function setHandlers(h){ onVersionChange = h.versionchange || null; onBlocked = h.blocked || null; }
export function onChange(cb){ changeCbs.push(cb); }

export function openDB(dbname){
  name = dbname || DB_NAME;
  return new Promise((resolve, reject) => {
    let req;
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) { reject({code: 'unavailable'}); return; }
      req = indexedDB.open(name, DB_VERSION);
    } catch (e) { reject(mapErr(e)); return; }
    let from = null, failed = null;
    req.onupgradeneeded = ev => {
      const d = req.result, tx = req.transaction;
      from = ev.oldVersion;
      try {
        for (let v = ev.oldVersion + 1; v <= DB_VERSION; v++) {
          const t = T();
          if (t && t.failMigration === v) throw new Error('Testfehler in Migration ' + v);
          MIGRATIONS[v](d, tx, ev.oldVersion);
        }
      } catch (e) { failed = e; try { tx.abort(); } catch (_) {} }
    };
    req.onblocked = () => { if (onBlocked) onBlocked(); };
    req.onsuccess = () => {
      db = req.result;
      db.onversionchange = () => { try { db.close(); } catch (e) {} db = null; if (onVersionChange) onVersionChange(); };
      db.onclose = () => { db = null; };
      try {
        if (chan) chan.close();
        chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('racebook:' + name) : null;
        if (chan) chan.onmessage = ev => { const s = ev.data && ev.data.stores; if (Array.isArray(s)) changeCbs.forEach(cb => cb(new Set(s), 'remote')); };
      } catch (e) { chan = null; }
      resolve({from, version: db.version});
    };
    req.onerror = () => {
      if (failed) reject({code: 'upgrade_failed', message: String(failed && failed.message || failed)});
      else reject(mapErr(req.error));
    };
  });
}
export function closeDB(){ if (db) { try { db.close(); } catch (e) {} db = null; } if (chan) { try { chan.close(); } catch (e) {} chan = null; } }
export function deleteDB(dbname){
  return new Promise((res, rej) => { const r = indexedDB.deleteDatabase(dbname); r.onsuccess = () => res(true); r.onerror = () => rej(mapErr(r.error)); r.onblocked = () => {}; });
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(mapErr(r.error)); });
const validOp = s => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s);
function txOf(stores, mode){
  if (!db) throw {code: 'closed'};
  try { return db.transaction(stores, mode || 'readonly'); } catch (e) { throw mapErr(e); }
}
/* Lesen mit Zeitlimit: eine hängende Nachfrage gilt als „unklar“, nie als „nicht vorhanden“ */
function withTimeout(p, ms){
  return Promise.race([p, wait(ms).then(() => { throw {code: 'timeout'}; })]);
}
export async function get(store, id, ms){ const tx = txOf([store]); return withTimeout(reqP(tx.objectStore(store).get(id)), ms || 15000); }
export async function getAll(store){ const tx = txOf([store]); return reqP(tx.objectStore(store).getAll()); }
/* Alle Einträge in einem einzigen Lesevorgang: ein stimmiger Stand für Anzeige und Sicherung */
export async function readRecords(stores){
  stores = stores || REC;
  const tx = txOf(stores);
  const out = {};
  await Promise.all(stores.map(s => reqP(tx.objectStore(s).getAll()).then(a => { out[s] = a; })));
  return out;
}
export async function getMeta(k){ return (await get('meta', k)) || null; }
export async function setMeta(rec, epoch){ return commit([{store: 'meta', type: 'put', value: rec}], {bump: false, epoch}); }
export const epochOf = meta => { const i = (meta || []).find(m => m && m.k === 'info'); return (i && typeof i.epoch === 'string') ? i.epoch : ''; };

/* Atomarer Schreibvorgang.
   ops: [{store, type: 'put'|'del'|'patch'|'clear'|'delBike'|'adjust', value | id | patch}]
     delBike: Motorrad samt aller gespeicherten Einträge mit bike === id entfernen (Teile mit 'both' bleiben)
     create (nur parts, ab 1.6.0): {value, op} – Artikel genau einmal anlegen: schon angewendet (op im Vorgangsbuch) → nichts;
       gibt es die Kennung schon ohne diesen Vorgang → Fehler 'changed'.
     adjust (nur parts): {id, op, add, low, set} – Anzahl um add ändern (Ergebnis 0 … 99999), bei low danach
       „nachkaufen ab“ mindestens auf den Bestand setzen, set: weitere Felder im selben Schritt (Name, Motorrad,
       nachkaufen ab). op: feste Vorgangskennung; schon angewendet → nichts ändern (Ergebnis dup).
   opts.bump (Standard true): Änderungszähler für die Sicherungserinnerung erhöhen.
   opts.epoch: Bestandskennung, zu der der Vorgang gehört. Stimmt sie nicht mehr, wird nichts geschrieben.
   patch mit guard ({Feld: Wert}, ab 1.2.0): nur schreiben, wenn diese Felder im Speicher noch genau den Werten entsprechen, auf
     denen der Entwurf beruht (Vergleich über canon); sonst Fehler 'changed'. So überschreibt ein älterer Entwurf keine
     inzwischen gespeicherten Änderungen dieser Felder, auch nicht aus einem anderen Fenster.
   opts.expect: {bike, fp} – nur schreiben, wenn Motorrad, Logbuch und Fahrten dieses Motorrads im Speicher noch genau
     dem Stand entsprechen, auf dem der Vorgang beruht (Fingerabdruck, util.bikeFp); sonst Fehler 'changed'.
     Für Berichtigungen, deren Vorschau aus mehreren Einträgen berechnet wurde.
   Ergebnis: {changeSeq, removed: [{store, doc}], adjusted: [{id, doc, dup}]} oder Fehler {code}. */
const LEDGER_MAX = 1000;
const needsBike = o => {
  if (o.type === 'put') return !!o.value && (DEP.includes(o.store) || (o.store === 'parts' && o.value.bike !== 'both'));
  if (o.type === 'patch') return !!o.patch && Object.prototype.hasOwnProperty.call(o.patch, 'bike') && (DEP.includes(o.store) || (o.store === 'parts' && o.patch.bike !== 'both'));
  if (o.type === 'adjust') return !!o.set && Object.prototype.hasOwnProperty.call(o.set, 'bike') && o.set.bike !== 'both';
  if (o.type === 'create') return !!o.value && o.value.bike !== 'both';
  return false;
};
/* Motorräder, die es für den Vorgang geben muss. Ab 1.5.0 bei Lagerartikeln mit Auswahl ('some') jedes ausgewählte. */
const bikesOfOp = o => {
  const v = o.type === 'put' || o.type === 'create' ? o.value : o.type === 'adjust' ? o.set : o.patch;
  if (o.store === 'parts' && v.bike === 'some') return Array.isArray(v.bikes) ? v.bikes : [];
  return [v.bike];
};
const clampQty = n => Math.max(0, Math.min(99999, Math.round(Number(n) || 0)));
/* Älteste Kennungen entfernen, damit der Eintrag klein bleibt */
function pruneLedger(led){
  const ids = Object.keys(led.ids);
  if (ids.length <= LEDGER_MAX) return;
  ids.sort((a, b) => led.ids[a] - led.ids[b]).slice(0, ids.length - LEDGER_MAX).forEach(k => { delete led.ids[k]; });
}
export function commit(ops, opts){
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const stores = new Set(ops.map(o => o.store));
    const bump = opts.bump === true || (opts.bump !== false && ops.some(o => REC.includes(o.store)));
    const guard = typeof opts.epoch === 'string';
    const adj = ops.filter(o => o.type === 'adjust' || o.type === 'create');
    if (adj.some(o => o.store !== 'parts' || !validOp(o.op) || (o.type === 'adjust' ? !Number.isInteger(o.add) : !(o.value && typeof o.value.id === 'string')))) { reject({code: 'invalid', message: 'Ungültige Bestandsänderung'}); return; }
    if (bump || guard || adj.length || opts.expectMeta) stores.add('meta');
    const expect = opts.expect && typeof opts.expect.fp === 'string' ? opts.expect : null;
    if (expect) ['bikes', 'log', 'rides'].forEach(s => stores.add(s));
    if (ops.some(needsBike)) stores.add('bikes');
    if (ops.some(o => o.type === 'delBike')) REC.forEach(s => stores.add(s));
    let tx;
    try { tx = txOf(Array.from(stores), 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    const t = T(), result = {removed: [], adjusted: [], updated: []};
    let injected = null, done = false;
    const fail = e => { if (!injected) injected = e; try { tx.abort(); } catch (_) {} };
    tx.oncomplete = () => {
      done = true;
      resolve(result);
      /* Verwaltungsdaten nur melden, wenn persönliche Einstellungen dabei sind (Menübelegung, ab 1.13.0 Lieblingsstrecken, ab 1.14.0 Startseite, ab 1.16.0 Packliste) */
      const touched = Array.from(stores).filter(s => s !== 'meta' || ops.some(o => o.store === 'meta' && (o.value ? PREF_KEYS.includes(o.value.k) : PREF_KEYS.includes(o.id))));
      if (touched.length) {
        changeCbs.forEach(cb => cb(new Set(touched), 'local'));
        try { if (chan) chan.postMessage({stores: touched}); } catch (e) {}
      }
    };
    tx.onabort = () => { if (!done) reject(injected || mapErr(tx.error || {name: 'AbortError'})); };
    tx.onerror = ev => { /* Abbruch folgt; Fehler dort melden */ };
    let n = 0;
    /* Testfall „unterbrochenes Schreiben“: nach n Teilschritten abbrechen (alles wird zurückgenommen) */
    const step = () => {
      if (injected) return false;
      if (t && t.abortAfter != null && n >= t.abortAfter) { t.abortAfter = null; fail({code: 'aborted', message: 'Test: Schreibvorgang unterbrochen'}); return false; }
      n++; return true;
    };
    const run = () => {
      try {
        const putBikes = new Set(ops.filter(o => o.store === 'bikes' && o.type === 'put' && o.value).map(o => o.value.id));
        /* Angewendete Bestandsänderungen zuerst lesen; die Anfragen danach sehen das Ergebnis (gleiche Reihenfolge) */
        let led = null, adjLeft = adj.length;
        if (adj.length) {
          const lr = tx.objectStore('meta').get('ops');
          lr.onsuccess = () => { const v = lr.result; led = (v && v.ids && typeof v.ids === 'object' && !Array.isArray(v.ids)) ? v : {k: 'ops', ids: {}}; };
        }
        for (const o of ops) {
          if (!step()) return;
          const st = tx.objectStore(o.store);
          if (needsBike(o)) {
            /* Beziehung in derselben Transaktion prüfen: gibt es das Motorrad (noch)? */
            bikesOfOp(o).forEach(bid => {
              if (putBikes.has(bid)) return;
              const c = tx.objectStore('bikes').count(bid);
              c.onsuccess = () => { if (!c.result) fail({code: 'orphan', message: o.store + ' → Motorrad ' + bid}); };
            });
          }
          if (o.type === 'put') st.put(o.value);
          else if (o.type === 'del') st.delete(o.id);
          else if (o.type === 'clear') st.clear();
          else if (o.type === 'patch') {
            const r = st.get(o.id);
            r.onsuccess = () => {
              if (!r.result) { fail({code: 'not_found', message: o.store + '/' + o.id}); return; }
              if (o.guard && Object.keys(o.guard).some(f => canon(r.result[f] === undefined ? null : r.result[f]) !== canon(o.guard[f] === undefined ? null : o.guard[f]))) { fail({code: 'changed', message: 'Diese Daten wurden inzwischen geändert.'}); return; }
              st.put(Object.assign(r.result, o.patch));
            };
          } else if (o.type === 'adjust') {
            const r = st.get(o.id);
            r.onsuccess = () => {
              if (injected) return;
              if (led.ids[o.op]) result.adjusted.push({id: o.id, doc: r.result || null, dup: true});
              else if (!r.result) { fail({code: 'not_found', message: o.store + '/' + o.id}); return; }
              else {
                const d = r.result;
                /* Ab 1.3.1: geänderte Artikelangaben nur auf der Grundlage beim Öffnen (guard). Steht dort inzwischen ein
                   anderer Wert (und nicht schon derselbe neue), wird nichts geändert, auch nicht die Anzahl. */
                const cv = v => canon(v === undefined ? null : v);
                if (o.guard && Object.keys(o.guard).some(f => cv(d[f]) !== cv(o.guard[f]) && !(o.set && cv(d[f]) === cv(o.set[f])))) { fail({code: 'changed', message: 'Dieser Artikel wurde inzwischen geändert.'}); return; }
                /* Ab 1.5.0: Einkaufsverlauf nie kürzen; ist die Grenze erreicht, wird nichts gespeichert */
                if (o.buy && Array.isArray(d.buys) && d.buys.length >= MAX_BUYS) { fail({code: 'limit', message: 'Für diesen Artikel sind schon ' + MAX_BUYS + ' Einkäufe mit Preis gespeichert. Weitere lassen sich nicht erfassen; einen Zugang ohne Preis kannst du weiter eintragen.'}); return; }
                d.qty = clampQty(clampQty(d.qty) + o.add);
                if (o.set) Object.assign(d, o.set);
                /* Ab 1.5.0: Einkauf (Zugang) mit Preis genau einmal je Vorgang festhalten */
                /* Ab 1.6.0 in derselben Form wie beim Anlegen (cleanBuy): fehlende Angaben als leere Standardwerte, damit eine
                   Sicherung den Einkauf unverändert zurückbringt */
                if (o.buy) d.buys = (Array.isArray(d.buys) ? d.buys : []).concat([Object.assign({unit: '', pack: '', vendor: '', doc: null, docHash: ''}, o.buy, {op: o.op})]);
                if (o.low) d.min = Math.max(clampQty(d.min), d.qty);
                st.put(d); led.ids[o.op] = Date.now();
                result.adjusted.push({id: o.id, doc: d, dup: false});
              }
              if (--adjLeft === 0) { pruneLedger(led); tx.objectStore('meta').put(led); }
            };
          } else if (o.type === 'create') {
            /* Ab 1.6.0: neuer Artikel aus einem Beleg – genau einmal, auch bei Wiederholung nach unklarem Ergebnis */
            const r = st.get(o.value.id);
            r.onsuccess = () => {
              if (injected) return;
              if (led.ids[o.op]) result.adjusted.push({id: o.value.id, doc: r.result || null, dup: true});
              else if (r.result) { fail({code: 'changed', message: 'Diese Kennung ist schon vergeben.'}); return; }
              else {
                if (Array.isArray(o.value.buys) && o.value.buys.length > MAX_BUYS) { fail({code: 'limit', message: 'Zu viele Einkäufe.'}); return; }
                st.put(o.value); led.ids[o.op] = Date.now(); result.adjusted.push({id: o.value.id, doc: o.value, dup: false});
              }
              if (--adjLeft === 0) { pruneLedger(led); tx.objectStore('meta').put(led); }
            };
          } else if (o.type === 'delBike') {
            const g = st.get(o.id);
            g.onsuccess = () => { if (g.result) result.removed.push({store: 'bikes', doc: g.result}); };
            st.delete(o.id);
            /* Abhängige Einträge aus dem tatsächlich gespeicherten Bestand, nicht aus der Anzeige */
            DEP.forEach(s => {
              const ds = tx.objectStore(s), r = ds.getAll();
              r.onsuccess = () => { for (const d of r.result) { if (d && d.bike === o.id) { if (!step()) return; ds.delete(d.id); result.removed.push({store: s, doc: d}); } } };
            });
            /* Ab 1.5.0: Lagerartikel bleiben mit ihrem Bestand erhalten. Das Motorrad fällt nur aus ihrer Zuordnung;
               war es die letzte, steht der Artikel auf „Zuordnung prüfen“ (bike 'some' ohne Motorräder), nie still auf 'both'. */
            const ps = tx.objectStore('parts'), pr = ps.getAll();
            pr.onsuccess = () => {
              for (const d of pr.result) {
                if (!d) continue;
                const inSome = d.bike === 'some' && Array.isArray(d.bikes) && d.bikes.includes(o.id);
                if (d.bike !== o.id && !inSome) continue;
                if (!step()) return;
                const n = Object.assign({}, d, {bike: 'some', bikes: inSome ? d.bikes.filter(b => b !== o.id) : []});
                ps.put(n); result.updated.push({store: 'parts', doc: n, before: d});
              }
            };
          } else throw {code: 'invalid', message: 'Unbekannte Operation'};
        }
        if (t && t.quota) {
          if (t.quota !== 'always') t.quota = false;
          fail({code: 'quota_exceeded', message: 'Test: Speicher voll'}); return;
        }
        if (bump) {
          const ms = tx.objectStore('meta'), r = ms.get('info');
          r.onsuccess = () => {
            if (injected) return;
            const i = r.result || {k: 'info', created: Date.now(), changeSeq: 0, schema: DB_VERSION};
            i.changeSeq = (i.changeSeq || 0) + 1; i.lastChange = Date.now();
            ms.put(i); result.changeSeq = i.changeSeq;
          };
        }
      } catch (e) { fail(mapErr(e)); }
    };
    /* Vor dem Schreiben prüfen (in derselben Transaktion): Bestandskennung, dann der erwartete Stand */
    const checkExpect = next => {
      if (!expect) { next(); return; }
      const got = {};
      let left = 3;
      const done1 = () => {
        if (--left || injected) return;
        const fp = bikeFp(got.bike || null, (got.log || []).filter(d => d && d.bike === expect.bike), (got.rides || []).filter(d => d && d.bike === expect.bike));
        if (fp !== expect.fp) { fail({code: 'changed', message: 'Die Daten des Motorrads haben sich inzwischen geändert.'}); return; }
        next();
      };
      const b = tx.objectStore('bikes').get(expect.bike); b.onsuccess = () => { got.bike = b.result || null; done1(); };
      const l = tx.objectStore('log').getAll(); l.onsuccess = () => { got.log = l.result; done1(); };
      const r = tx.objectStore('rides').getAll(); r.onsuccess = () => { got.rides = r.result; done1(); };
    };
    const checkMeta = next => {
      if (!opts.expectMeta) { next(); return; }
      const r = tx.objectStore('meta').get(opts.expectMeta.k);
      r.onsuccess = () => { if (canon(r.result || null) !== canon(opts.expectMeta.value || null)) { fail({code:'changed', message: opts.expectMeta.k === 'tracks' ? 'Die Lieblingsstrecken wurden in einem anderen Fenster geändert.' : opts.expectMeta.k === 'dashboard' ? 'Die Startseite wurde in einem anderen Fenster geändert.' : opts.expectMeta.k === 'packing' ? 'Die Packliste wurde in einem anderen Fenster geändert.' : 'Die Menübelegung wurde in einem anderen Fenster geändert.'}); return; } next(); };
    };
    if (guard) {
      /* Bestandskennung zuerst lesen; erst wenn sie stimmt, wird geschrieben */
      const r = tx.objectStore('meta').get('info');
      r.onsuccess = () => {
        const ep = (r.result && typeof r.result.epoch === 'string') ? r.result.epoch : '';
        if (ep !== opts.epoch) { fail({code: 'stale', message: 'Der Bestand wurde inzwischen ersetzt.'}); return; }
        checkMeta(() => checkExpect(run));
      };
    } else checkMeta(() => checkExpect(run));
  });
}

/* Dateien atomar prüfen und entfernen: nur, wenn kein gespeicherter Eintrag, keine Sicherheitskopie
   und kein offener Vorgang (keep) sie verwendet. refsOf(records) liefert die verwendeten IDs. */
export function releaseFiles(ids, refsOf, keep, opts){
  opts = opts || {};
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = txOf(REC.concat(['files', 'snapshots']), 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    const deleted = [], recs = {};
    let snaps = [], files = null;
    tx.oncomplete = () => resolve(deleted);
    tx.onabort = () => reject(mapErr(tx.error || {name: 'AbortError'}));
    let pending = REC.length + 2;
    const step = () => {
      if (--pending) return;
      const used = refsOf(recs);
      snaps.forEach(s => (s.fileIds || []).forEach(id => used.add(id)));
      (keep || new Set()).forEach(id => used.add(id));
      const fs = tx.objectStore('files');
      const cand = ids === 'orphans' ? files.filter(f => !opts.olderThan || (f.created || 0) < opts.olderThan).map(f => f.id) : ids;
      cand.forEach(id => { if (id && !used.has(id)) { fs.delete(id); deleted.push(id); } });
    };
    REC.forEach(s => { const r = tx.objectStore(s).getAll(); r.onsuccess = () => { recs[s] = r.result; step(); }; });
    const rs = tx.objectStore('snapshots').getAll(); rs.onsuccess = () => { snaps = rs.result; step(); };
    if (ids === 'orphans') { const rf = tx.objectStore('files').getAll(); rf.onsuccess = () => { files = rf.result; step(); }; }
    else step();
  });
}

/* Gesamten Bestand ersetzen (Sicherung einspielen, Übernahme): eine einzige Transaktion.
   Vorher wird der bisherige Bestand als Sicherheitskopie abgelegt (sofern vorhanden).
   next: {coll: [docs mit id]}, files: [{id, blob, ...}] */
export function replaceAll(next, files, info){
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = txOf(REC.concat(['files', 'meta', 'snapshots']), 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    const t = T();
    let injected = null, done = false;
    const res = {snapshot: null};
    tx.oncomplete = () => {
      done = true; resolve(res);
      changeCbs.forEach(cb => cb(new Set(REC.concat(['files'])), 'local'));
      try { if (chan) chan.postMessage({stores: REC.concat(['files'])}); } catch (e) {}
    };
    tx.onabort = () => { if (!done) reject(injected || mapErr(tx.error || {name: 'AbortError'})); };
    const old = {};
    let pending = REC.length + 5, existing = new Map(), oldNavigation = null, oldTracks = null, oldDashboard = null, oldPacking = null;
    const nr = tx.objectStore('meta').get('navigation'); nr.onsuccess = () => { oldNavigation = nr.result || null; step(); };
    const tr = tx.objectStore('meta').get('tracks'); tr.onsuccess = () => { oldTracks = tr.result || null; step(); };   /* ab 1.13.0 */
    const dr = tx.objectStore('meta').get('dashboard'); dr.onsuccess = () => { oldDashboard = dr.result || null; step(); };   /* ab 1.14.0 */
    const pr = tx.objectStore('meta').get('packing'); pr.onsuccess = () => { oldPacking = pr.result || null; step(); };   /* ab 1.16.0 */
    REC.forEach(s => { const r = tx.objectStore(s).getAll(); r.onsuccess = () => { old[s] = r.result; step(); }; });
    const fr = tx.objectStore('files').getAll();
    fr.onsuccess = () => { fr.result.forEach(f => existing.set(f.id, f)); step(); };
    function step(){
      if (--pending) return;
      try {
        /* Gleiche Datei-ID mit anderem Inhalt: abbrechen, nichts überschreiben */
        for (const f of files) {
          if (!f || !(f.blob instanceof Blob)) { injected = {code: 'invalid', message: 'Datei ohne Inhalt'}; tx.abort(); return; }
          const ex = existing.get(f.id);
          if (ex && ex.sha256 && f.sha256 && ex.sha256 !== f.sha256) { injected = {code: 'conflict', message: f.id}; tx.abort(); return; }
        }
        const had = REC.some(s => old[s].length) || !!oldNavigation || !!oldTracks || !!oldDashboard || !!oldPacking;
        const snapStore = tx.objectStore('snapshots');
        if (had && info.snapshot !== false) {
          const fileIds = info.refsOf ? Array.from(info.refsOf(old)) : [];
          const snap = {id: 'vor-ersetzen', created: Date.now(), reason: info.reason || 'Ersetzen', data: old, navigation: oldNavigation, fileIds};
          if (oldTracks) snap.tracks = oldTracks;
          if (oldDashboard) snap.dashboard = oldDashboard;   /* ab 1.14.0: nur mit eigener Auswahl der Startseite */
          if (oldPacking) snap.packing = oldPacking;   /* ab 1.16.0: nur mit gespeicherter Packliste */
          snapStore.put(snap); res.snapshot = {created: snap.created, counts: REC.reduce((a, s) => { a[s] = old[s].length; return a; }, {})};
        } else if (info.dropSnapshot) snapStore.delete('vor-ersetzen');   /* ab 1.10.0: Wiederherstellungspunkte bleiben */
        let n = 0;
        REC.forEach(s => tx.objectStore(s).clear());
        for (const s of REC) {
          for (const d of (next[s] || [])) {
            if (t && t.abortAfter != null && n >= t.abortAfter) { t.abortAfter = null; injected = {code: 'aborted', message: 'Test: Schreibvorgang unterbrochen'}; tx.abort(); return; }
            tx.objectStore(s).put(d); n++;
          }
        }
        const fs = tx.objectStore('files');
        files.forEach(f => { if (!existing.has(f.id)) fs.put(f); });
        if (t && t.quota) { if (t.quota !== 'always') t.quota = false; injected = {code: 'quota_exceeded', message: 'Test: Speicher voll'}; tx.abort(); return; }
        const ms = tx.objectStore('meta'), r = ms.get('info');
        r.onsuccess = () => {
          const i = r.result || {k: 'info', created: Date.now(), changeSeq: 0, schema: DB_VERSION};
          i.changeSeq = (i.changeSeq || 0) + 1; i.lastChange = Date.now();
          /* Neuer Bestand, neue Kennung: was zum bisherigen Bestand gehört, wird ab jetzt abgewiesen */
          i.epoch = newEpoch(); i.schema = DB_VERSION;
          ms.put(i); res.changeSeq = i.changeSeq; res.epoch = i.epoch;
          if (info.meta) info.meta.forEach(m => ms.put(m));
          if (info.navigation) ms.put(info.navigation); else ms.delete('navigation');
          if (info.tracks) ms.put(info.tracks); else ms.delete('tracks');   /* ab 1.13.0: Lieblingsstrecken gehören zum Bestand */
          if (info.dashboard) ms.put(info.dashboard); else ms.delete('dashboard');   /* ab 1.14.0: Auswahl der Startseite ebenso */
          if (info.packing) ms.put(info.packing); else ms.delete('packing');   /* ab 1.16.0: Packliste ebenso */
          if (info.importSeq) {
            /* Eine frisch eingespielte Sicherung gilt als gesichert: Stand = Sicherung */
            const b = {k: 'backup', at: info.importSeq.at, seq: i.changeSeq, name: info.importSeq.name, size: info.importSeq.size, how: 'import', epoch: i.epoch};
            ms.put(b);
          }
        };
      } catch (e) { injected = mapErr(e); try { tx.abort(); } catch (_) {} }
    }
  });
}

/* Sicherheitskopie zurückholen: der aktuelle Stand wird dabei selbst zur Kopie (Tausch). */
export async function getSnapshot(){ return (await get('snapshots', 'vor-ersetzen')) || null; }
export function dropSnapshot(){ return commit([{store: 'snapshots', type: 'del', id: 'vor-ersetzen'}], {bump: false}); }

/* ---------- Wiederherstellungspunkte (ab 1.10.0, Issue #18) ----------
   Liegen im Speicherbereich 'snapshots' neben der Sicherheitskopie ('vor-ersetzen'), Kennung 'punkt-…'. Ein Punkt enthält
   alle gespeicherten Einträge, die Menübelegung, Bestandskennung und Änderungszähler sowie die Liste der verwendeten Dateien
   (Kennung, Größe, Prüfsumme). Die Dateien selbst bleiben einmal gespeichert; releaseFiles räumt keine Datei auf, die ein
   Eintrag dieses Bereichs nennt. Gelesen und abgelegt wird in einer einzigen Transaktion: ein Punkt zeigt immer einen ganzen
   Stand, auch wenn ein anderes Fenster gleichzeitig speichert oder eine Sicherung einspielt (die Vorgänge laufen nacheinander).
   Ein neuer Punkt gilt erst nach dem Zurücklesen und Prüfen als geprüft (confirmPoint); erst dann werden ältere entfernt. */
/* Ein nicht geprüfter Punkt, der älter ist, stammt aus einem abgebrochenen Vorgang (App beendet zwischen Ablegen und Prüfen) und
   wird ersetzt; jünger gilt er als noch laufende Prüfung (anderes Fenster) und wird nicht doppelt angelegt. */
export const POINT_STALE = 2 * 60000;
const staleMs = () => { const t = T(); return t && typeof t.pointStale === 'number' ? t.pointStale : POINT_STALE; };
export const isPoint = s => !!s && s.kind === 'punkt' && typeof s.id === 'string' && s.id.slice(0, 6) === 'punkt-';
const tellPoints = () => {
  changeCbs.forEach(cb => cb(new Set(['snapshots']), 'local'));
  try { if (chan) chan.postMessage({stores: ['snapshots']}); } catch (e) {}
};
/* opts: {refsOf, minGap (ms seit dem letzten Punkt dieses Bestands), now}
   Ergebnis: {result: 'new', point} | 'same' (dieser Stand hat schon einen Punkt) | 'wait' (next: frühester Zeitpunkt) | 'empty' */
export function takePoint(opts){
  opts = opts || {};
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = txOf(REC.concat(['files', 'meta', 'snapshots']), 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    const t = T();
    let injected = null, done = false, res = null;
    tx.oncomplete = () => { done = true; resolve(res); };
    tx.onabort = () => { if (!done) reject(injected || mapErr(tx.error || {name: 'AbortError'})); };
    const data = {};
    let info = null, nav = null, trk = null, dsh = null, pk = null, snaps = [], files = [], pending = REC.length + 7;
    REC.forEach(s => { const r = tx.objectStore(s).getAll(); r.onsuccess = () => { data[s] = r.result; step(); }; });
    const ri = tx.objectStore('meta').get('info'); ri.onsuccess = () => { info = ri.result || null; step(); };
    const rn = tx.objectStore('meta').get('navigation'); rn.onsuccess = () => { nav = rn.result || null; step(); };
    const rt = tx.objectStore('meta').get('tracks'); rt.onsuccess = () => { trk = rt.result || null; step(); };   /* ab 1.13.0 */
    const rd = tx.objectStore('meta').get('dashboard'); rd.onsuccess = () => { dsh = rd.result || null; step(); };   /* ab 1.14.0 */
    const rp = tx.objectStore('meta').get('packing'); rp.onsuccess = () => { pk = rp.result || null; step(); };   /* ab 1.16.0 */
    const rs = tx.objectStore('snapshots').getAll(); rs.onsuccess = () => { snaps = rs.result; step(); };
    const rf = tx.objectStore('files').getAll(); rf.onsuccess = () => { files = rf.result; step(); };
    function step(){
      if (--pending) return;
      try {
        const now = opts.now || Date.now();
        const epoch = info && typeof info.epoch === 'string' ? info.epoch : '';
        const seq = info ? info.changeSeq || 0 : 0;
        if (!REC.some(s => data[s].length) && !nav && !trk && !dsh && !pk) { res = {result: 'empty'}; return; }
        const mine = snaps.filter(s => isPoint(s) && s.epoch === epoch).sort((a, b) => b.created - a.created);
        /* Derselbe Stand (z. B. aus einem anderen Fenster schon abgelegt): kein zweiter Punkt */
        const stale = staleMs();
        const same = mine.find(s => s.changeSeq === seq && canon(s.navigation || null) === canon(nav) && canon(s.tracks || null) === canon(trk) && canon(s.dashboard || null) === canon(dsh) && canon(s.packing || null) === canon(pk) && (s.verified || now - s.created < stale));
        /* ab Prüfbefund PR #24: ein noch nicht geprüfter Punkt desselben Stands → 'pending' mit Zeitpunkt, ab dem er als liegengeblieben gilt */
        if (same) { res = same.verified ? {result: 'same'} : {result: 'pending', next: same.created + stale}; return; }
        /* Mindestabstand ab dem letzten geprüften oder noch laufenden Punkt; ein liegengebliebener (ungeprüft, älter als die Frist)
           zählt nicht, sonst würde sein Ersatz um den ganzen Abstand verzögert (Prüfbefund PR #24) */
        const live = mine.filter(s => s.verified || now - s.created < stale);
        if (live[0] && opts.minGap && now - live[0].created < opts.minGap) { res = {result: 'wait', next: live[0].created + opts.minGap}; return; }
        const fmap = new Map(files.map(f => [f.id, f]));
        const used = Array.from(opts.refsOf ? opts.refsOf(data) : []).sort();
        const fl = [], missing = [];
        used.forEach(id => { const f = fmap.get(id); if (f && f.blob instanceof Blob) fl.push({id, size: f.blob.size, sha256: typeof f.sha256 === 'string' ? f.sha256 : ''}); else missing.push(id); });
        const p = {id: 'punkt-' + now.toString(36) + '-' + Math.random().toString(36).slice(2, 8), kind: 'punkt', created: now, epoch, changeSeq: seq,
          data, navigation: nav, fileIds: fl.map(f => f.id), files: fl, missing, verified: false, sum: ''};
        if (trk) p.tracks = trk;   /* ab 1.13.0: nur wenn markiert – ältere Punkte bleiben unverändert gültig */
        if (dsh) p.dashboard = dsh;   /* ab 1.14.0: nur mit eigener Auswahl der Startseite – ebenso */
        if (pk) p.packing = pk;   /* ab 1.16.0: nur mit gespeicherter Packliste – ebenso */
        if (t && t.pointQuota) { if (t.pointQuota !== 'always') t.pointQuota = false; injected = {code: 'quota_exceeded', message: 'Test: Speicher voll'}; tx.abort(); return; }
        if (t && t.pointAbort) { t.pointAbort = false; injected = {code: 'aborted', message: 'Test: Schreibvorgang unterbrochen'}; tx.abort(); return; }
        tx.objectStore('snapshots').put(p);
        res = {result: 'new', point: p};
      } catch (e) { injected = mapErr(e); try { tx.abort(); } catch (_) {} }
    }
  });
}
/* Punkt als geprüft vermerken und in derselben Transaktion die Aufbewahrung anwenden (keep: Liste geprüfter Punkte →
   Kennungen, die bleiben; je Punkt mit complete = keine Datei fehlte beim Anlegen). Nicht geprüfte Punkte, die älter als
   POINT_STALE sind, stammen aus abgebrochenen Vorgängen. */
export function confirmPoint(id, sum, keep, now){
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = txOf(['snapshots'], 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    const res = {result: 'ok', removed: []};
    let done = false;
    tx.oncomplete = () => { done = true; resolve(res); tellPoints(); };
    tx.onabort = () => { if (!done) reject(mapErr(tx.error || {name: 'AbortError'})); };
    const st = tx.objectStore('snapshots'), r = st.getAll();
    r.onsuccess = () => {
      const all = r.result.filter(isPoint), me = all.find(p => p.id === id);
      if (!me) { res.result = 'gone'; return; }
      me.verified = true; me.sum = sum; st.put(me);
      now = now || Date.now();
      const ok = all.filter(p => p.verified);
      const stay = new Set(keep(ok.map(p => ({id: p.id, created: p.created, complete: !(p.missing && p.missing.length)}))));
      stay.add(id);
      all.forEach(p => { if ((p.verified && !stay.has(p.id)) || (!p.verified && p.id !== id && now - p.created > staleMs())) { st.delete(p.id); res.removed.push(p.id); } });
    };
  });
}
export function dropPoint(id){
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = txOf(['snapshots'], 'readwrite'); } catch (e) { reject(mapErr(e)); return; }
    tx.oncomplete = () => { resolve(true); tellPoints(); };
    tx.onabort = () => reject(mapErr(tx.error || {name: 'AbortError'}));
    tx.objectStore('snapshots').delete(id);
  });
}
export async function getPoints(){ return (await getAll('snapshots')).filter(isPoint); }

export async function estimate(){
  try { if (navigator.storage && navigator.storage.estimate) return await navigator.storage.estimate(); } catch (e) {}
  return null;
}
export async function persisted(){
  try { if (navigator.storage && navigator.storage.persisted) return await navigator.storage.persisted(); } catch (e) {}
  return null;
}
export async function persist(){
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) {}
  return null;
}
