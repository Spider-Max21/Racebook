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
/* ab 1.18.0 (Teil 2): Radwechsel und neue Reifen eines Satzes – nur über das Reifen-Formular, nicht über „Besonderer Eintrag“ */
export const TYRE_EVENTS = [['wheels', 'Radwechsel'], ['tyres', 'Neue Reifen']];
export const evName = k => (EVENTS.concat(TYRE_EVENTS).find(x => x[0] === k) || [0, 'Eintrag'])[1];
export const OWNER_MAX = 80, WHY_MAX = 200;

/* ---------- Reifen (ab 1.18.0, Issue #34 Teil 2) ----------
   Zustand je Reifen, für Auto und Motorrad, nur eigene Feststellung: wear 'good' | 'watch' | 'change' (fehlt = unbekannt),
   depth Profiltiefe in mm, wdate Tag der Feststellung, wnote Notiz, pic = Kennung einer eigenen Unterlage dieses Fahrzeugs
   (das Foto liegt unter Unterlagen, wird dort gesichert und geht beim Reifenwechsel nicht verloren). Keine Diagnose, keine
   Restlaufzeit, keine Empfehlung. Ein neuer Reifen beginnt ohne Zustand.
   Motorrad: Zustand an tires.front/tires.rear (Montage, Teilehistorie und Reifenwechsel wie bisher).
   Auto: wheels = {on, summer, winter}; on = montierter Satz (fehlt = keine Angabe). Ein Satz {front, rear, pf, pr, dev}: Reifen
   vorn/hinten {maker, model, size, date, at, …Zustand} gelten für beide Räder der Achse; pf/pr Druck in bar; dev = Abweichungen
   einzelner Räder {fl, fr, rl, rr: {maker, model, size, …Zustand}} (nur, was abweicht). date/at = montiert am / bei Stand (nur
   Angabe, keine Berechnung). Ein Radwechsel schaltet nur on um und ist kein neuer Reifen. Bei neuen Reifen bleiben die bisherigen
   samt Zustand im Historieneintrag (old), beim Motorrad ein ausgebauter Reifen samt Zustand in der Teilehistorie (hist). */
export const WEAR = [['good', 'gut'], ['watch', 'beobachten'], ['change', 'wechseln']];
export const wearName = k => (WEAR.find(x => x[0] === k) || [0, 'unbekannt'])[1];
export const WEAR_KEYS = ['wear', 'depth', 'wdate', 'wnote', 'pic'];
export const WNOTE_MAX = 300, DEPTH_MAX = 30, PRESS_MAX = 9.9;
export const TYRE_MAX = {maker: 60, model: 120, size: 40};
export const SETS = [['summer', 'Sommerreifen'], ['winter', 'Winterreifen']];
export const setName = k => (SETS.find(x => x[0] === k) || [0, ''])[1];
export const AXLES = [['front', 'vorn'], ['rear', 'hinten']];
export const WHEELS = [['fl', 'vorn links', 'front'], ['fr', 'vorn rechts', 'front'], ['rl', 'hinten links', 'rear'], ['rr', 'hinten rechts', 'rear']];
export const TYRE_ID = ['maker', 'model', 'size'];
const hasAny = (o, keys) => !!o && typeof o === 'object' && keys.some(k => o[k] != null && o[k] !== '');
/* Zustand eines Reifens (nur benutzte Felder) */
export function cleanWear(t, h, f){
  const o = {};
  if (!t || typeof t !== 'object') return o;
  if (t.wear != null && t.wear !== '') { const v = h.one(t.wear, f + ' Zustand', WEAR.map(x => x[0]), ''); if (v) o.wear = v; }
  if (t.depth != null && t.depth !== '') { const v = h.n(t.depth, f + ' Profiltiefe', {min: 0, max: DEPTH_MAX}); if (v != null) o.depth = Math.round(v * 10) / 10; }
  if (t.wdate != null && t.wdate !== '') { const v = h.d(t.wdate, f + ' Zustand (Datum)'); if (v) o.wdate = v; }
  if (t.wnote != null && t.wnote !== '') { const v = h.s(t.wnote, f + ' Zustand (Notiz)', {max: WNOTE_MAX}); if (v) o.wnote = v; }
  if (t.pic != null && t.pic !== '') { if (validId(t.pic)) o.pic = t.pic; else h.fail(f + ' (Foto)', 'ist ungültig.'); }
  return o;
}
export const wearOf = t => { const o = {}; WEAR_KEYS.forEach(k => { if (t && t[k] != null && t[k] !== '') o[k] = t[k]; }); return o; };
export const withoutWear = t => { const o = Object.assign({}, t || {}); WEAR_KEYS.forEach(k => { delete o[k]; }); return o; };
const cleanIdent = (t, h, f) => { const o = {}; TYRE_ID.forEach(k => { if (t[k] != null && t[k] !== '') { const v = h.s(t[k], f + ' (' + ({maker: 'Hersteller', model: 'Modell', size: 'Größe'})[k] + ')', {max: TYRE_MAX[k]}); if (v) o[k] = v; } }); return o; };
function cleanAxle(t, h, f){
  if (t == null) return null;
  t = h.o(t, f);
  const o = cleanIdent(t, h, f);
  if (t.date != null && t.date !== '') { const v = h.d(t.date, f + ' (montiert am)'); if (v) o.date = v; }
  if (t.at != null && t.at !== '') { const v = h.n(t.at, f + ' (montiert bei Stand)', {min: 0, max: 1e7}); if (v != null) o.at = v; }
  Object.assign(o, cleanWear(t, h, f));
  return Object.keys(o).length ? o : null;
}
function cleanDev(t, h, f){
  if (t == null) return null;
  t = h.o(t, f);
  const o = Object.assign(cleanIdent(t, h, f), cleanWear(t, h, f));
  return Object.keys(o).length ? o : null;
}
function cleanSet(v, h, f){
  if (v == null) return null;
  v = h.o(v, f);
  const o = {};
  AXLES.forEach(([k, l]) => { const a = cleanAxle(v[k], h, f + ' ' + l); if (a) o[k] = a; });
  [['pf', 'Druck vorn'], ['pr', 'Druck hinten']].forEach(([k, l]) => { if (v[k] != null && v[k] !== '') { const n = h.n(v[k], f + ' ' + l, {gt: 0, max: PRESS_MAX}); if (n != null) o[k] = Math.round(n * 100) / 100; } });
  if (v.dev != null) {
    const d = h.o(v.dev, f + ' (abweichende Räder)'), out = {};
    Object.keys(d).forEach(k => { const w = WHEELS.find(x => x[0] === k); if (!w) { h.fail(f + ' (abweichende Räder)', 'enthält ein unbekanntes Rad.'); return; } const r = cleanDev(d[k], h, f + ' ' + w[1]); if (r) out[k] = r; });
    if (Object.keys(out).length) o.dev = out;
  }
  return Object.keys(o).length ? o : null;
}
export function cleanWheels(v, h){
  if (v == null) return null;
  v = h.o(v, 'Reifensätze');
  const o = {};
  if (v.on != null && v.on !== '') { const s = h.one(v.on, 'Montierter Satz', SETS.map(x => x[0]), null); if (s) o.on = s; }
  SETS.forEach(([k, l]) => { const s = cleanSet(v[k], h, l); if (s) o[k] = s; });
  return Object.keys(o).length ? o : null;
}
/* Reifen an einem Rad eines Satzes: Achse plus Abweichung des Rads (nur, was abweicht) */
export function wheelOf(set, wheel){
  const w = WHEELS.find(x => x[0] === wheel); if (!w || !set) return {};
  const ax = set[w[2]] || {}, dv = (set.dev || {})[wheel] || {};
  return Object.assign({}, ax, dv);
}
/* Zustand an einem Rad: eigene Angabe des Rads, sonst die der Achse (nie gemischt: eine Messung gehört zu genau einem Reifen) */
export function wheelWear(set, wheel){
  const w = WHEELS.find(x => x[0] === wheel); if (!w || !set) return {};
  const dv = (set.dev || {})[wheel];
  return dv && WEAR_KEYS.some(k => dv[k] != null && dv[k] !== '') ? wearOf(dv) : wearOf(set[w[2]]);
}
/* Angaben eines Satzes, die zu einem neuen Reifen gehören (Hersteller, Modell, Größe, Montage) – für den Historieneintrag */
export const identOf = t => { const o = {}; TYRE_ID.concat(['date', 'at']).forEach(k => { if (t && t[k] != null && t[k] !== '') o[k] = t[k]; }); return o; };
/* Ein bisheriger Reifen, wie er beim Wechsel war: Angaben, Montage und zuletzt eingetragener Zustand (Zustand, Profiltiefe, Datum,
   Notiz, Foto-Verknüpfung). Neue Reifen übernehmen davon nichts. */
export const snapOf = t => Object.assign(identOf(t), wearOf(t));
export const tyreKnown = t => hasAny(t, TYRE_ID);
/* Reifen eines Eintrags „Neue Reifen“ (axles = gewechselte Achsen): fit = neue Reifen (Angaben und Montage, ohne Zustand);
   old = bisherige Reifen samt Zustand und – unter dev – die abweichenden Räder dieser Achsen mit ihren Angaben und ihrem Zustand */
function cleanTyreSnap(v, h, f, axles, old){
  if (v == null) return null;
  v = h.o(v, f);
  const o = {};
  AXLES.forEach(([k, l]) => { if (v[k] == null) return;
    if (!axles.includes(k)) { h.fail(f + ' ' + l, 'gehört nicht zu den gewechselten Reifen.'); return; }
    const t = h.o(v[k], f + ' ' + l), r = cleanIdent(t, h, f + ' ' + l);
    if (t.date != null && t.date !== '') { const d = h.d(t.date, f + ' ' + l + ' (montiert am)'); if (d) r.date = d; }
    if (t.at != null && t.at !== '') { const n = h.n(t.at, f + ' ' + l + ' (Stand)', {min: 0, max: 1e7}); if (n != null) r.at = n; }
    if (old) Object.assign(r, cleanWear(t, h, f + ' ' + l));
    if (Object.keys(r).length) o[k] = r; });
  if (old && v.dev != null) {
    const d = h.o(v.dev, f + ' (abweichende Räder)'), out = {};
    Object.keys(d).forEach(k => { const w = WHEELS.find(x => x[0] === k);
      if (!w) { h.fail(f + ' (abweichende Räder)', 'enthält ein unbekanntes Rad.'); return; }
      if (!axles.includes(w[2])) { h.fail(f + ' ' + w[1], 'gehört nicht zu den gewechselten Reifen.'); return; }
      const r = cleanDev(d[k], h, f + ' ' + w[1]); if (r) out[k] = r; });
    if (Object.keys(out).length) o.dev = out;
  }
  return Object.keys(o).length ? o : null;
}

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
  /* ab 1.18.0: Reifensätze nur bei Autos */
  if (x.wheels != null) {
    if (o.kind !== 'car') h.fail('Reifensätze', 'gibt es nur bei Autos.');
    else { const w = cleanWheels(x.wheels, h); if (w) o.wheels = w; }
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
    d.ev = h.one(x.ev, 'Art des Eintrags', EVENTS.concat(TYRE_EVENTS).map(e => e[0]), null);
    if (!d.ev) { h.fail('Art des Eintrags', 'fehlt.'); d.ev = 'engine'; }
    if (d.ev === 'engine') {
      const a = h.n(x.engOld, 'Stand alter Motor', {min: 0, max: 1e7}), b = h.n(x.engNew, 'Stand neuer Motor', {min: 0, max: 1e7});
      if (a != null) d.engOld = a; if (b != null) d.engNew = b;
    } else if (d.ev === 'wheels' || d.ev === 'tyres') {
      /* ab 1.18.0: Radwechsel (set = jetzt montierter Satz) bzw. neue Reifen eines Satzes (axle, old = bisherige Reifen samt Zustand
         und abweichenden Rädern, fit = neue Reifen ohne Zustand);
         km = Stand laut Eintrag (nur Angabe, kein abgelesener Stand für die Berechnung) */
      d.set = h.one(x.set, 'Reifensatz', SETS.map(s => s[0]), null);
      if (!d.set) { h.fail('Reifensatz', 'fehlt.'); d.set = 'summer'; }
      const k = h.n(x.km, 'Stand', {min: 0, max: 1e7}); if (k != null) d.km = k;
      if (d.ev === 'tyres') {
        d.axle = h.one(x.axle, 'Achse', ['both', 'front', 'rear'], 'both');
        const ax = d.axle === 'both' ? ['front', 'rear'] : [d.axle];
        const o = cleanTyreSnap(x.old, h, 'Bisherige Reifen', ax, true), f = cleanTyreSnap(x.fit, h, 'Neue Reifen', ax, false);
        if (o) d.old = o; if (f) d.fit = f;
      }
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

/* ---------- Sicherungsversion 21 (ab 1.18.0, Teil 2) ----------
   Nur wenn Reifensätze eines Autos, ein Reifenzustand (auch der eines ausgebauten Motorradreifens in der Teilehistorie) oder ein
   Radwechsel bzw. neue Reifen in der Historie benutzt werden. 1.17.0 kennt sie nicht (Zustand und Sätze würden still verworfen,
   die Einträge abgelehnt); deshalb lehnt es Version 21 ab. */
export const hasV21Bike = b => !!b && typeof b === 'object' && ((b.wheels != null && typeof b.wheels === 'object')
  || [b.tires && b.tires.front, b.tires && b.tires.rear].some(t => hasAny(t, WEAR_KEYS))
  || (Array.isArray(b.hist) && b.hist.some(r => hasAny(r, WEAR_KEYS))));
export const hasV21Log = l => !!l && typeof l === 'object' && l.kind === 'event' && (l.ev === 'wheels' || l.ev === 'tyres');
export const needsV21 = next => Object.values((next && next.bikes) || {}).some(hasV21Bike) || Object.values((next && next.log) || {}).some(hasV21Log);
