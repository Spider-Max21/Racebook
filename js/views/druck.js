/* Racebook – Serviceheft als PDF (ab 1.18.0, Issue #34 „MyHubraum“, Teil 2).
   Je Fahrzeug eine druckbare Ausgabe: Stammdaten, Betriebsmittel, Reifen und alle Einträge der Historie in zeitlicher Reihenfolge.
   Sie entsteht auf dem Gerät aus den gespeicherten Daten, ohne Dienst, Konto oder zusätzliche Bibliothek: eine Vorschau in der
   App, gedruckt bzw. als PDF gespeichert über die Druckansicht des Browsers (window.print). Unbekannte Angaben stehen als
   „unbekannt“ da; nichts wird ergänzt oder berechnet, was die App nicht ohnehin anzeigt. Das ist keine Benutzeranleitung. */
import {S, U, bikeName} from '../state.js';
import {$, toast} from '../ui.js';
import {esc, fmt, eur, fmtDate, todayISO, isISO} from '../util.js';
import {FLUIDS, curOf, svcAtOf, derive} from '../domain.js';
import {workLabel} from '../work.js';
import {APP_VERSION} from '../backup.js';
import {isCar, typeName, SUPPLIES, supplyEmpty, svcName, evName, SETS, setName, AXLES, WHEELS, wearName} from '../vehicle.js';
import * as ty from './reifen.js';

const UNK = '<span class="p-unk">unbekannt</span>';
const val = v => v == null || v === '' ? UNK : esc(v);
const row = (k, v) => '<tr><th scope="row">' + esc(k) + '</th><td>' + v + '</td></tr>';
const table = rows => '<table class="p-kv"><tbody>' + rows.join('') + '</tbody></table>';
const partName = id => { const p = S.parts.find(x => x.id === id); return p ? p.name : ''; };

function masterHTML(b){
  derive();
  const cur = curOf(b), u = U(b);
  return '<h2>Fahrzeug</h2>' + table([
    row('Typ', esc(typeName(b))), row('Marke', val(b.brand)), row('Modell', val(b.model)), row('Baujahr', val(b.year)),
    row('Fahrgestellnummer', val(b.vin)), row('Kennzeichen', val(b.regNo)), row('Erstzulassung', isISO(b.firstReg) ? esc(fmtDate(b.firstReg)) : UNK),
    row('Farbe (Lack)', val(b.paint)), row('Kraftstoffart', val(b.fuel)), row('Leistung', val(b.power)),
    row('Nächste HU', isISO(b.hu) ? esc(fmtDate(b.hu)) + (b.hu < todayISO() ? ' (überschritten)' : '') : UNK),
    row('Zählerstand', cur == null ? UNK : esc(fmt(cur, 2) + ' ' + u)),
    row('Sonstiges', b.misc ? '<span class="p-pre">' + esc(b.misc) + '</span>' : UNK)]);
}
function suppliesHTML(b){
  if (isCar(b)) {
    const s = b.supplies || {};
    return '<h2>Betriebsmittel</h2>' + table(SUPPLIES.map(([k, l]) => { const r = s[k];
      if (supplyEmpty(r)) return row(l, UNK);
      const own = [r.brand, r.spec, r.qty].filter(Boolean).join(' · ');
      const pn = r.part ? (partName(r.part) ? 'Lagerartikel: ' + partName(r.part) : 'Lagerartikel nicht mehr vorhanden') : '';
      return row(l, esc([own, pn].filter(Boolean).join(' · '))); }));
  }
  const fl = b.fluids || {};
  return '<h2>Öle und Flüssigkeiten</h2>' + table(FLUIDS.map(([k, l]) => { const f = fl[k] || {}; const v = [f.brand, f.spec, f.qty].filter(Boolean).join(' · '); return row(l, v ? esc(v) : UNK); }));
}
function wearText(t){
  const bits = [t && t.wear ? wearName(t.wear) : 'Zustand unbekannt'];
  if (t && t.depth != null) bits.push(fmt(t.depth, 1) + ' mm Profil');
  if (t && isISO(t.wdate)) bits.push('festgestellt ' + fmtDate(t.wdate));
  if (t && t.wnote) bits.push(t.wnote);
  return bits.join(', ');
}
function tyreCell(t, b, withMount){
  const id = ty.identText(t);
  const m = withMount ? [t && isISO(t.date) ? 'montiert am ' + fmtDate(t.date) : '', t && t.at != null ? 'bei ' + fmt(t.at, 2) + ' ' + U(b) : ''].filter(Boolean).join(' ') : '';
  return (id ? esc(id) : UNK) + (m ? '<br>' + esc(m) : '') + '<br>' + esc(wearText(t));
}
function tyresHTML(b){
  if (!isCar(b)) {
    const t = b.tires || {};
    return '<h2>Reifen</h2>' + table(AXLES.map(([a, l]) => { const x = t[a] || {};
      const m = [isISO(x.date) ? 'montiert am ' + fmtDate(x.date) : '', x.at != null ? 'bei ' + fmt(x.at, 2) + ' ' + U(b) : ''].filter(Boolean).join(' ');
      return row('Reifen ' + l, (x.model ? esc([x.maker, x.model].filter(Boolean).join(' ')) : UNK) + (m ? '<br>' + esc(m) : '') + '<br>' + esc(wearText(x))); }));
  }
  const w = b.wheels || {};
  let h = '<h2>Reifen</h2><p>Montiert: ' + (w.on ? esc(setName(w.on)) : UNK) + '</p>';
  SETS.forEach(([k]) => {
    const s = w[k] || {};
    const rows = AXLES.map(([a, l]) => row(l[0].toUpperCase() + l.slice(1), tyreCell(s[a], b, true)))
      .concat([row('Druck vorn', s.pf != null ? esc(fmt(s.pf, 2) + ' bar') : UNK), row('Druck hinten', s.pr != null ? esc(fmt(s.pr, 2) + ' bar') : UNK)])
      .concat(WHEELS.filter(([x]) => s.dev && s.dev[x]).map(([x, l]) => { const d = s.dev[x];
        return row(l + ' (abweichend)', esc([ty.identText(d), wearText(ty.wheelWear(s, x))].filter(Boolean).join(', '))); }));
    h += '<h3>' + esc(setName(k)) + (w.on === k ? ' (montiert)' : '') + '</h3>' + table(rows);
  });
  return h;
}
const KINDS = {service: 'Wartung', tire: 'Reifen', chain: 'Kette', note: 'Notiz', reading: 'Stand', meter: 'Zähler ersetzt'};
function entryRow(l, b){
  const u = U(b), num = v => v == null ? 'unbekannt' : fmt(v, 2) + ' ' + u;
  let kind, at = '', lines = [];
  if (l.kind === 'event') {
    kind = evName(l.ev);
    if (l.ev === 'wheels' || l.ev === 'tyres') { const x = ty.eventLines(l, b); lines.push(x.title); if (x.sub) lines.push(x.sub); x.worn.forEach(w => lines.push(w.text)); }
    else if (l.ev === 'engine') lines.push('Alter Motor: ' + num(l.engOld) + ', neuer Motor: ' + num(l.engNew));
    else lines.push([l.km != null ? 'Stand ' + num(l.km) : '', l.name ? 'Name: ' + l.name : ''].filter(Boolean).join(', '));
  } else if (l.kind === 'meter') {
    kind = KINDS.meter; at = num(l.meterNew);
    lines.push('Alter Zähler zuletzt ' + num(l.at) + ', neuer Zähler ab ' + num(l.meterNew));
    if (l.why) lines.push('Grund: ' + l.why);
  } else if (l.kind === 'reading') {
    kind = l.correction || l.fix ? 'Stand berichtigt' : 'Stand abgelesen'; at = num(l.at);
  } else {
    kind = (l.no ? 'Nachweis Nr. ' + l.no + ' · ' : '') + (l.svc ? svcName(l.svc) : l.repairOf ? 'Reparatur' : (KINDS[l.kind] || 'Eintrag'));
    const sa = l.kind === 'service' ? svcAtOf(l) : {v: l.at};
    at = sa.v == null ? 'unbekannt' : fmt(sa.v, 2) + ' ' + u;
    const hasWork = Array.isArray(l.work) && l.work.length;
    const title = hasWork ? l.work.map(workLabel).concat(l.extra ? [l.extra] : [], l.title ? [l.title] : []).join(' · ') : [].concat(l.taskNames || [], l.extra ? [l.extra] : [], l.title ? [l.title] : []).join(' · ');
    if (title) lines.push((l.kind === 'service' && hasWork ? 'Erledigt: ' : '') + title);
    if (l.skip && l.skip.length) lines.push('Nicht gemacht: ' + l.skip.map(workLabel).join(', '));
    if (l.parts && l.parts.length) lines.push('Verwendete Artikel: ' + l.parts.map(p => p.name + (p.qty != null ? ' × ' + fmt(p.qty, 2) : '')).join(', '));
    if (l.cost != null) lines.push('Kosten: ' + eur(l.cost));
    if (l.docs && l.docs.length) lines.push(l.docs.length === 1 ? '1 Beleg in der App' : l.docs.length + ' Belege in der App');
  }
  if (l.by) lines.push('Durchgeführt von: ' + l.by);
  if (l.note) lines.push(l.note);
  return '<tr><td class="p-date">' + esc(fmtDate(l.date)) + '</td><td class="p-at">' + (at === 'unbekannt' ? UNK : esc(at)) + '</td><td><b>' + esc(kind) + '</b>' + lines.filter(Boolean).map(x => '<div class="p-pre">' + esc(x) + '</div>').join('') + '</td></tr>';
}
function historyHTML(b){
  const list = S.log.filter(l => l.bike === b.id && !l._pending).slice().sort((x, y) => (x.date || '').localeCompare(y.date || '') || (x.created || 0) - (y.created || 0));
  return '<h2>Historie</h2>' + (list.length ? '<table class="p-hist"><thead><tr><th scope="col">Datum</th><th scope="col">Stand</th><th scope="col">Eintrag</th></tr></thead><tbody>' + list.map(l => entryRow(l, b)).join('') + '</tbody></table>' : '<p>Noch keine Einträge.</p>');
}
export function sheetHTML(b){
  const title = b.nickname || bikeName(b) || typeName(b);
  return '<header class="p-head"><h1>Serviceheft</h1><p class="p-title">' + esc(title) + '</p><p class="p-meta">Erstellt am ' + esc(fmtDate(todayISO())) + ' mit Racebook ' + esc(APP_VERSION) + ' aus den Angaben auf diesem Gerät. „unbekannt“ = nicht eingetragen.</p></header>'
    + masterHTML(b) + suppliesHTML(b) + tyresHTML(b) + historyHTML(b);
}

/* ---------- Vorschau, Drucken, Schließen ---------- */
let backTo = null;
export const isOpen = () => document.body.classList.contains('printing');
export function open(b){
  if (!b) return;
  backTo = document.activeElement;
  $('#printBody').innerHTML = sheetHTML(b);
  $('#printSheet').dataset.bike = b.id;
  $('#printSheet').hidden = false;
  document.body.classList.add('printing');
  window.scrollTo(0, 0);
  const g = $('#printGo'); if (g) g.focus();
}
export function close(){
  if (!isOpen()) return;
  document.body.classList.remove('printing');
  $('#printSheet').hidden = true; $('#printBody').innerHTML = ''; delete $('#printSheet').dataset.bike;
  if (backTo && document.contains(backTo)) backTo.focus();
  backTo = null;
}
export function onClick(t){
  if (t.id === 'printBtn') { const b = S.bikes[S.bike]; if (b) open(b); return true; }
  if (t.id === 'printClose') { close(); return true; }
  if (t.id === 'printGo') {
    try { window.print(); } catch (e) { toast('Drucken ist in diesem Browser nicht möglich. Es wurde nichts verändert.'); }
    return true;
  }
  return false;
}
/* Wechsel der Ansicht (Zurück, anderer Bereich) oder Escape schließt die Vorschau */
export function init(){
  window.addEventListener('hashchange', close);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && isOpen()) close(); });
}
