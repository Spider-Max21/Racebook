/* Racebook – Fahrzeugtyp und Serviceheft (ab 1.17.0, Issue #34 „MyHubraum“, Teil 1).
   Autos und Motorräder in derselben App. Jedes Fahrzeug hat seine eigene Historie; nichts wird zwischen Fahrzeugen vermischt.
   Alle neuen Angaben sind optional und werden nur gespeichert, wenn sie benutzt werden: bestehende Motorräder, Einträge und
   Sicherungen bleiben exakt gleich. Nichts wird erfunden oder aus Herstellerdaten abgeleitet (kein Katalog, keine Intervalle,
   keine Füllmengen); Werte stehen nur so da, wie sie eingegeben wurden.
   Keine Oberfläche, kein Speicher: Konstanten und Prüfregeln (h = Prüfhilfe aus domain.js H). */
import {str, validId, safeUrl, isISO} from './util.js';

/* ---------- Fahrzeugtyp ----------
   kind 'car' = Auto. Fehlt das Feld, ist es ein Motorrad (alle Fahrzeuge bis 1.16.0). */
export const isCar = b => !!b && b.kind === 'car';
export const typeName = b => isCar(b) ? 'Auto' : 'Motorrad';
/* Bereiche, die es nur bei Motorrädern gibt (Auftrag und Feldliste von Max): Fahrten, Setup (Gabel/Federbein), Wartungsintervalle.
   „Vor der Fahrt“, Kette, Schnell-Eintrag und Wartungs-Übersicht werden innerhalb der Bereiche ausgeblendet. */
export const BIKE_ONLY = ['rides', 'setup', 'maintenance'];
export const sectionFor = (b, section) => isCar(b) && BIKE_ONLY.includes(section) ? 'status' : section;

/* ---------- Stammdaten (beide Typen) ----------
   regNo Kennzeichen, firstReg Erstzulassung (Datum), paint Farbe (Lack; nicht color = Kartenfarbe), fuel Kraftstoffart,
   power Leistung (frei, z. B. „110 kW / 150 PS“), misc Sonstiges, hu nächste HU (nur ein Datum: keine Erinnerung,
   kein Intervall, nichts wird berechnet). */
export const REG_FIELDS = [['regNo', 'Kennzeichen', 20], ['paint', 'Farbe', 40], ['fuel', 'Kraftstoffart', 40], ['power', 'Leistung', 40], ['misc', 'Sonstiges', 1000]];
export const REG_DATES = [['firstReg', 'Erstzulassung'], ['hu', 'Nächste HU']];
export const REG_KEYS = REG_FIELDS.map(f => f[0]).concat(REG_DATES.map(f => f[0]));
export const FUELS = ['Benzin', 'Diesel', 'Elektro', 'Hybrid', 'Autogas (LPG)', 'Erdgas (CNG)'];
/* HU: Stand am Tag today ('YYYY-MM-DD'); nur Anzeige */
export const huState = (b, today) => !b || !isISO(b.hu) ? null : b.hu < today ? 'over' : 'ok';

/* ---------- Betriebsmittel / technische Merkliste für Autos ----------
   Je Zeile Marke/Hersteller, Sorte/Spezifikation bzw. Teilenummer, Menge – nur eigene Eingaben – und optional ein Lagerartikel
   (part = Kennung; die Verknüpfung ändert keinen Bestand). Motorräder behalten ihre Öle und Flüssigkeiten (fluids). */
export const SUPPLIES = [['motor', 'Motoröl'], ['gear', 'Getriebeöl'], ['oilFilter', 'Motorölfilter'], ['gearFilter', 'Getriebeölfilter'],
  ['cabin', 'Innenraumfilter'], ['air', 'Luftfilter'], ['fuelFilter', 'Kraftstofffilter'], ['plugs', 'Zündkerzen'],
  ['discF', 'Bremsscheiben vorn'], ['discR', 'Bremsscheiben hinten'], ['padsF', 'Bremsbeläge vorn'], ['padsR', 'Bremsbeläge hinten'],
  ['brake', 'Bremsflüssigkeit'], ['coolant', 'Kühlflüssigkeit'], ['battery', 'Batterie'], ['other', 'Sonstiges']];
export const SUPPLY_MAX = {brand: 120, spec: 120, qty: 60};
export const supplyEmpty = r => !r || !(str(r.brand) || str(r.spec) || str(r.qty) || (r.part && validId(r.part)));

/* ---------- Service-Nachweis (Logbuch-Eintrag „service“) ----------
   no = fortlaufende Nummer je Fahrzeug (nur Anzeige; am Fahrzeug gezählt: svcNo, bleibt beim Löschen stabil),
   svc = Art (Haupt-/Zwischenservice; leer = keine Angabe), skip = bewusst nicht gemachte Tätigkeiten („Nein“, wie work aufgebaut;
   wirken nie auf Wartungsintervalle), by = durchgeführt von, parts = verwendete Lagerartikel ohne Abbuchung, docs = Belege/Fotos.
   work bleibt wie bisher: „Ja“ = erledigt. Was weder Ja noch Nein ist, wird nicht gespeichert (unbekannt). */
export const SVC_KINDS = [['main', 'Hauptservice'], ['inter', 'Zwischenservice']];
export const svcName = k => (SVC_KINDS.find(x => x[0] === k) || [0, ''])[1];
export const BY_MAX = 120, MAX_LOG_PARTS = 30, MAX_LOG_DOCS = 10, MAX_SVC_NO = 99999;
export const DOC_TYPES = ['image/jpeg', 'image/webp', 'image/png', 'application/pdf'];
/* Tätigkeiten im Nachweis eines Autos (Feldliste von Max). grp: neu = „Erneuert“, extra = „Zusatzarbeiten“ */
export const CAR_GROUPS = [['neu', 'Erneuert'], ['extra', 'Zusatzarbeiten']];
export const CAR_WORK = [
  {id: 'c-oil', short: 'Motoröl', name: 'Motoröl erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-oil-filter', short: 'Motorölfilter', name: 'Motorölfilter erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-air', short: 'Luftfilter', name: 'Luftfilter erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-cabin', short: 'Innenraumfilter', name: 'Innenraumfilter erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-plugs', short: 'Zündkerzen', name: 'Zündkerzen erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-brake-fluid', short: 'Bremsflüssigkeit', name: 'Bremsflüssigkeit erneuert', grp: 'neu', cat: 'wartung'},
  {id: 'c-brakes-f', short: 'Bremsen vorn', name: 'Bremsen vorn erneuert', grp: 'neu', cat: 'umbau'},
  {id: 'c-brakes-r', short: 'Bremsen hinten', name: 'Bremsen hinten erneuert', grp: 'neu', cat: 'umbau'},
  {id: 'c-check', short: 'Fahrzeugcheck', name: 'Fahrzeugcheck', grp: 'extra', cat: 'pflege'},
  {id: 'c-gear-oil', short: 'Getriebeöl', name: 'Getriebeöl erneuert', grp: 'extra', cat: 'wartung'},
  {id: 'c-fuel-filter', short: 'Kraftstofffilter', name: 'Kraftstofffilter erneuert', grp: 'extra', cat: 'wartung'},
  {id: 'c-coolant', short: 'Kühlflüssigkeit', name: 'Kühlflüssigkeit erneuert', grp: 'extra', cat: 'wartung'},
  {id: 'c-ac', short: 'Klimaservice', name: 'Klimaservice', grp: 'extra', cat: 'wartung'},
  {id: 'c-belt', short: 'Zahnriemen', name: 'Zahnriemen erneuert', grp: 'extra', cat: 'umbau'},
  {id: 'c-battery', short: 'Batterie', name: 'Batterie erneuert', grp: 'extra', cat: 'umbau'}
];

/* ---------- Besondere Einträge in der Historie (Logbuch-Art „event“) ----------
   ev 'engine' = Motortausch: engOld/engNew = Stand des alten bzw. neuen Motors (nicht der Fahrzeugzähler; setzt weder
   Laufleistung noch Reifen oder Teile zurück). ev 'owner' = Halterwechsel: km = Stand des Fahrzeugs laut Eintrag (nur Angabe,
   kein abgelesener Stand für die Berechnung), name = Name (optional). Keine Adresse, kein Telefon, keine Firma, kein Land.
   Ereignisse haben keinen Stand at und gehen nie in Zähler, Fälligkeiten oder Kosten ein. Der Tachotausch bleibt der
   Zählerwechsel (kind 'meter'), ergänzt um why (Grund) und by. */
export const EVENTS = [['engine', 'Motortausch'], ['owner', 'Halterwechsel']];
export const evName = k => (EVENTS.find(x => x[0] === k) || [0, 'Eintrag'])[1];
export const OWNER_MAX = 80, WHY_MAX = 200;

/* ---------- Unterlagen je Fahrzeug ----------
   bike.docs: eigene Dateien (PDF, Bilder) und Links, optional mit einem Nachweis verknüpft (log = Kennung). Dateien liegen
   lokal und gehören zur Sicherung; Links bleiben Links (nicht offline verfügbar). Die frühere Bedienungsanleitung (manual)
   bleibt, wo sie ist, und erscheint unter Unterlagen – ohne Kopie. */
export const MAX_DOCS = 50, DOC_NAME_MAX = 120;

/* ---------- Prüfregeln (nur benutzte Felder; strict = Sicherung: Fehler statt still ändern) ---------- */
export function cleanVehicle(x, h){
  const o = {};
  if (x.kind != null) { const k = h.one(x.kind, 'Fahrzeugtyp', ['car'], null); if (k) o.kind = k; }
  REG_FIELDS.forEach(([k, l, max]) => { if (x[k] != null && x[k] !== '') { const v = h.s(x[k], l, {max}); if (v) o[k] = v; } });
  REG_DATES.forEach(([k, l]) => { if (x[k] != null && x[k] !== '') { const v = h.d(x[k], l); if (v) o[k] = v; } });
  if (x.svcNo != null) { const n = h.n(x.svcNo, 'Nachweis-Zähler', {int: true, min: 1, max: MAX_SVC_NO}); if (n != null) o.svcNo = n; }
  if (x.supplies != null) {
    const s = h.o(x.supplies, 'Betriebsmittel'), out = {};
    Object.keys(s).forEach(k => {
      const def = SUPPLIES.find(d => d[0] === k);
      if (!def) { h.fail('Betriebsmittel', 'enthält eine unbekannte Zeile.'); return; }
      const r = h.o(s[k], def[1]);
      const row = {brand: h.s(r.brand, def[1] + ' (Marke)', {max: SUPPLY_MAX.brand}), spec: h.s(r.spec, def[1] + ' (Sorte)', {max: SUPPLY_MAX.spec}), qty: h.s(r.qty, def[1] + ' (Menge)', {max: SUPPLY_MAX.qty}), part: h.id(r.part, def[1] + ' (Lagerartikel)', {opt: true})};
      if (!supplyEmpty(row)) out[k] = row;
    });
    if (Object.keys(out).length) o.supplies = out;
  }
  if (x.docs != null) {
    const list = h.a(x.docs, 'Unterlagen');
    if (list.length > MAX_DOCS) h.fail('Unterlagen', 'sind mehr als ' + MAX_DOCS + ' Einträge.');
    const seen = new Set();
    const docs = list.slice(0, MAX_DOCS).map((d, i) => cleanDocRef(d, h, 'Unterlage ' + (i + 1), seen)).filter(Boolean);
    if (docs.length) o.docs = docs;
  }
  return o;
}
function cleanDocRef(d, h, w, seen){
  if (!d || typeof d !== 'object' || Array.isArray(d)) { h.fail(w, 'ist ungültig.'); return null; }
  const id = h.id(d.id, w + ' (ID)'); if (!id) return null;
  if (seen.has(id)) { h.fail(w, 'kommt doppelt vor.'); return null; }
  seen.add(id);
  const kind = h.one(d.kind, w + ' (Art)', ['file', 'link'], null);
  const name = h.s(d.name, w + ' (Name)', {req: true, max: DOC_NAME_MAX});
  const o = {id, kind, name, log: h.id(d.log, w + ' (Nachweis)', {opt: true}), added: h.n(d.added, w + ' (Zeit)', {int: true, min: 0}) || 0};
  if (kind === 'file') {
    if (!validId(d.fileId) || !DOC_TYPES.includes(d.type)) { h.fail(w, 'hat keine gültige Datei.'); return null; }
    o.fileId = d.fileId; o.thumbId = validId(d.thumbId) ? d.thumbId : ''; o.type = d.type; o.size = h.n(d.size, w + ' (Größe)', {int: true, min: 0}) || 0;
  } else if (kind === 'link') {
    const url = safeUrl(d.url); if (!url) { h.fail(w, 'hat keinen gültigen Link.'); return null; }
    o.url = url;
  } else return null;
  if (!name) return null;
  return o;
}
/* Belege/Fotos eines Nachweises: {id (Datei), thumbId, name, type, size} */
function cleanFileRef(d, h, w){
  if (!d || typeof d !== 'object' || Array.isArray(d) || !validId(d.id) || !DOC_TYPES.includes(d.type)) { h.fail(w, 'ist ungültig.'); return null; }
  return {id: d.id, thumbId: validId(d.thumbId) ? d.thumbId : '', name: h.s(d.name, w + ' (Name)', {max: DOC_NAME_MAX}), type: d.type, size: h.n(d.size, w + ' (Größe)', {int: true, min: 0}) || 0};
}
/* Zusätze am Logbuch-Eintrag d (schon geprüfte Grundfelder) aus x; workOf = Prüfung einer Tätigkeit wie bei work */
export function cleanLogExtra(d, x, h, workOf){
  if (d.kind === 'service') {
    if (x.no != null) { const n = h.n(x.no, 'Nachweis-Nummer', {int: true, min: 1, max: MAX_SVC_NO}); if (n != null) d.no = n; }
    if (x.svc != null && x.svc !== '') { const s = h.one(x.svc, 'Art des Service', SVC_KINDS.map(k => k[0]), null); if (s) d.svc = s; }
    if (x.skip != null) { const s = h.a(x.skip, 'Nicht gemacht').slice(0, 40).map((w, i) => workOf(w, 'Nicht gemacht ' + (i + 1))).filter(Boolean); if (s.length) d.skip = s; }
    if (x.parts != null) {
      const list = h.a(x.parts, 'Verwendete Artikel'); if (list.length > MAX_LOG_PARTS) h.fail('Verwendete Artikel', 'sind mehr als ' + MAX_LOG_PARTS + '.');
      const seen = new Set();
      const p = list.slice(0, MAX_LOG_PARTS).map((r, i) => {
        const w = 'Verwendeter Artikel ' + (i + 1);
        if (!r || typeof r !== 'object' || Array.isArray(r)) { h.fail(w, 'ist ungültig.'); return null; }
        const id = h.id(r.id, w + ' (Lagerartikel)'); if (!id) return null;
        if (seen.has(id)) { h.fail(w, 'kommt doppelt vor.'); return null; }
        seen.add(id);
        return {id, name: h.s(r.name, w + ' (Name)', {req: true, max: 120}) || 'Artikel', qty: h.n(r.qty, w + ' (Menge)', {gt: 0, max: 99999})};
      }).filter(Boolean);
      if (p.length) d.parts = p;
    }
  }
  if (d.kind === 'service' || d.kind === 'event' || d.kind === 'meter') {
    if (x.by != null && x.by !== '') { const v = h.s(x.by, 'Durchgeführt von', {max: BY_MAX}); if (v) d.by = v; }
  }
  if (d.kind === 'service' && x.docs != null) {
    const list = h.a(x.docs, 'Belege'); if (list.length > MAX_LOG_DOCS) h.fail('Belege', 'sind mehr als ' + MAX_LOG_DOCS + '.');
    const seen = new Set();
    const docs = list.slice(0, MAX_LOG_DOCS).map((r, i) => { const c = cleanFileRef(r, h, 'Beleg ' + (i + 1)); if (c && seen.has(c.id)) { h.fail('Beleg ' + (i + 1), 'kommt doppelt vor.'); return null; } if (c) seen.add(c.id); return c; }).filter(Boolean);
    if (docs.length) d.docs = docs;
  }
  if (d.kind === 'meter' && x.why != null && x.why !== '') { const v = h.s(x.why, 'Grund', {max: WHY_MAX}); if (v) d.why = v; }
  if (d.kind === 'event') {
    d.ev = h.one(x.ev, 'Art des Eintrags', EVENTS.map(e => e[0]), null);
    if (!d.ev) { h.fail('Art des Eintrags', 'fehlt.'); d.ev = 'engine'; }
    if (d.ev === 'engine') {
      const a = h.n(x.engOld, 'Stand alter Motor', {min: 0, max: 1e7}), b = h.n(x.engNew, 'Stand neuer Motor', {min: 0, max: 1e7});
      if (a != null) d.engOld = a; if (b != null) d.engNew = b;
    } else {
      const k = h.n(x.km, 'Stand beim Halterwechsel', {min: 0, max: 1e7}); if (k != null) d.km = k;
      if (x.name != null && x.name !== '') { const n = h.s(x.name, 'Name', {max: OWNER_MAX}); if (n) d.name = n; }
    }
    /* Ereignisse haben nie einen Stand für die Berechnung */
    d.at = null; d.atAuto = null; d.tasks = []; d.taskNames = [];
  }
  return d;
}

/* ---------- Sicherungsversion 20 ----------
   Nur wenn eine der neuen Angaben benutzt wird. 1.15.0 kennt sie nicht und würde Autos als Motorräder einlesen bzw. die
   Angaben still verwerfen; deshalb lehnt es Version 20 als „neuer“ ab. Version 19 (Packliste, 1.16.0) liest 1.17.0 wie 1.16.0. */
const has = v => v != null && v !== '';
export const hasV20Bike = b => !!b && typeof b === 'object' && (has(b.kind) || REG_KEYS.some(k => has(b[k])) || has(b.svcNo)
  || (b.supplies != null && typeof b.supplies === 'object' && Object.keys(b.supplies).length > 0) || (Array.isArray(b.docs) && b.docs.length > 0));
export const hasV20Log = l => !!l && typeof l === 'object' && (l.kind === 'event' || has(l.no) || has(l.svc) || has(l.by) || has(l.why)
  || (Array.isArray(l.skip) && l.skip.length > 0) || (Array.isArray(l.parts) && l.parts.length > 0) || (Array.isArray(l.docs) && l.docs.length > 0));
export const needsV20 = next => Object.values((next && next.bikes) || {}).some(hasV20Bike) || Object.values((next && next.log) || {}).some(hasV20Log);
