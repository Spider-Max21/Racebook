/* Racebook – Packliste (ab 1.16.0, Issue #32; Roadmap 10 nur in diesem begrenzten Umfang).
   Eine gemeinsame, wiederverwendbare Liste der Ausrüstung für alle Motorräder: abhaken, abwählen, „Alle Häkchen zurücksetzen“,
   eigene Gegenstände als Freitext hinzufügen, einzelne Einträge löschen. Keine Reisen, Termine oder Lagerbuchungen.
   - Gespeicherte Form (Verwaltungsdaten, meta 'packing'): {k: 'packing', items: [{id, name, done}]} in der angezeigten
     Reihenfolge. Wie Menübelegung, Lieblingsstrecken und Startseite in Sicherung, Wiederherstellungspunkten, Sicherheitskopie und
     Sicherungsdatei.
   - Ohne Datensatz gilt die Grundausstattung (DEFAULT_ITEMS), nichts abgehakt. Weicht die Liste davon ab, wird sie vollständig
     gespeichert. Deshalb kommen gelöschte Standardpunkte bei Neustart, Update oder Zurücksetzen nicht zurück, und eine bewusst
     geleerte Liste bleibt leer (items: []). Entspricht die Liste genau der Grundausstattung ohne Häkchen, wird nichts gespeichert.
   - Abhaken und Zurücksetzen ändern nur den Packstatus (done); nur removeItem entfernt einen Eintrag.
   - Namen sind reiner Text: Steuerzeichen werden zu Leerzeichen, mehrere Leerzeichen zu einem, außen nichts; höchstens NAME_MAX
     Zeichen. Gleiche Namen (ohne Groß-/Kleinschreibung) stehen nur einmal in der Liste.
   Ohne Abhängigkeiten: wird auch beim Einlesen einer Sicherung (./domain.js) und in den Prüfungen ohne Browser verwendet. */

export const PACK_MAX = 100;
export const NAME_MAX = 80;
export const DEFAULT_ITEMS = Object.freeze([['p0', 'Helm'], ['p1', 'Brille'], ['p2', 'Handschuhe'], ['p3', 'Stiefel'], ['p4', 'Protektoren'],
  ['p5', 'Trikot/Hose'], ['p6', 'Trinksystem'], ['p7', 'Werkzeug'], ['p8', 'Ersatzteile'], ['p9', 'Spanngurte']].map(([id, name]) => Object.freeze({id, name, done: false})));

const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CTRL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const copy = x => ({id: x.id, name: x.name, done: x.done});

/* Gespeicherte Schreibweise eines Namens */
export function normName(v){
  return typeof v === 'string' ? v.replace(new RegExp(CTRL.source, 'g'), ' ').replace(/\s+/g, ' ').trim() : '';
}
export const nameKey = s => normName(s).toLocaleLowerCase('de-DE');
export const validName = s => typeof s === 'string' && s !== '' && s.length <= NAME_MAX && s === normName(s) && !CTRL.test(s);

export function validItems(v){
  if (!Array.isArray(v) || v.length > PACK_MAX) return false;
  const ids = new Set(), names = new Set();
  for (const x of v) {
    if (!x || typeof x !== 'object' || Array.isArray(x) || Object.keys(x).some(k => k !== 'id' && k !== 'name' && k !== 'done')) return false;
    if (typeof x.id !== 'string' || !ID_RE.test(x.id) || ids.has(x.id)) return false;
    if (!validName(x.name) || names.has(nameKey(x.name))) return false;
    if (typeof x.done !== 'boolean') return false;
    ids.add(x.id); names.add(nameKey(x.name));
  }
  return true;
}
export const isDefault = items => Array.isArray(items) && items.length === DEFAULT_ITEMS.length
  && items.every((x, i) => x.id === DEFAULT_ITEMS[i].id && x.name === DEFAULT_ITEMS[i].name && x.done === false);

/* Angezeigte Einträge aus dem gespeicherten Datensatz; ohne Datensatz die Grundausstattung */
export function itemsOf(rec){
  return rec && validItems(rec.items) ? rec.items.map(copy) : DEFAULT_ITEMS.map(copy);
}
/* Zu speichernder Datensatz (null = nichts gespeichert, es gilt die Grundausstattung) */
export function packRecord(items){
  if (!validItems(items)) throw new Error('Die Packliste ist ungültig.');
  return isDefault(items) ? null : {k: 'packing', items: items.map(copy)};
}
/* Prüfung beim Einlesen einer Sicherung: ungültig → Fehler (nichts still verwerfen, kürzen oder ergänzen) */
export function packingOf(v){
  if (v == null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v) || v.k !== 'packing' || !validItems(v.items) || Object.keys(v).some(k => k !== 'k' && k !== 'items'))
    throw new Error('Die Packliste in der Sicherung ist ungültig.');
  return {k: 'packing', items: v.items.map(copy)};
}

/* ---------- Änderungen (rein; Ergebnis {items} oder {err}) ----------
   err: 'empty' (kein Text), 'long' (zu lang), 'dup' (steht schon in der Liste; item = vorhandener Eintrag), 'full' (PACK_MAX erreicht),
   'gone' (Eintrag nicht mehr vorhanden). same: true = nichts zu ändern. */
export function addItem(items, text, id){
  const name = normName(text);
  if (!name) return {err: 'empty'};
  if (name.length > NAME_MAX) return {err: 'long'};
  const dup = items.find(x => nameKey(x.name) === nameKey(name));
  if (dup) return {err: 'dup', item: copy(dup)};
  if (items.length >= PACK_MAX) return {err: 'full'};
  if (typeof id !== 'string' || !ID_RE.test(id) || items.some(x => x.id === id)) throw new Error('Ungültige Kennung für die Packliste.');
  return {items: items.map(copy).concat([{id, name, done: false}]), item: {id, name, done: false}};
}
export function setDone(items, id, done){
  const it = items.find(x => x.id === id);
  if (!it) return {err: 'gone'};
  if (it.done === !!done) return {items: items.map(copy), same: true, item: copy(it)};
  return {items: items.map(x => x.id === id ? {id: x.id, name: x.name, done: !!done} : copy(x)), item: {id: it.id, name: it.name, done: !!done}};
}
export function removeItem(items, id){
  const it = items.find(x => x.id === id);
  if (!it) return {err: 'gone'};
  return {items: items.filter(x => x.id !== id).map(copy), item: copy(it)};
}
export function resetDone(items){
  if (!items.some(x => x.done)) return {items: items.map(copy), same: true};
  return {items: items.map(x => ({id: x.id, name: x.name, done: false}))};
}
export const doneIds = items => items.filter(x => x.done).map(x => x.id);
export const countText = items => items.filter(x => x.done).length + ' von ' + items.length;
