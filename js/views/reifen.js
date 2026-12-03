/* Racebook – Reifen (ab 1.18.0, Issue #34 „MyHubraum“, Teil 2).
   Zustand je Reifen für Auto und Motorrad (gut / beobachten / wechseln / unbekannt, optional Profiltiefe, Datum, Notiz, Foto) und
   beim Auto Sommer- und Wintersatz mit „montiert“, Druck vorn/hinten und optional abweichenden Rädern. Ein Radwechsel ist ein
   Eintrag in der Historie und kein neuer Reifen; neue Reifen eines Satzes halten die bisherigen in der Historie fest – mit Angaben,
   Montage, zuletzt eingetragenem Zustand (samt Notiz und Foto-Verknüpfung) und den abweichenden Rädern der gewechselten Achsen.
   Nichts davon wirkt auf Lager, Kosten, Wartungsintervalle oder den Zählerstand. Keine Diagnose, keine Restlaufzeit.
   Ein Formular auf einmal (S.tyForm), gebunden an Fahrzeug UND Bestand (epoch). Gespeichert wird in einem Vorgang auf dem frisch
   gelesenen Stand mit Prüfung im Speicher (guard). Grundlage des Entwurfs ist der Reifen bzw. Satz beim Öffnen: Hat ein anderes
   Fenster ihn inzwischen geändert, wird nichts überschrieben – die Eingaben bleiben stehen (Hinweis, erneut speichern).
   Ein Foto wird als eigene Unterlage des Fahrzeugs gespeichert (gesichert, bleibt beim Reifenwechsel erhalten) und verknüpft. */
import {S, U} from '../state.js';
import {$, $$, toast, errText, VErr, fieldNum, fieldDate, imgTag, hydrate} from '../ui.js';
import {esc, str, fmt, uid, canon, clone, todayISO, fmtDate, isISO} from '../util.js';
import {canonDoc, curOf, LIM} from '../domain.js';
import * as store from '../store.js';
import {opFor, parkOp, execOp, flow, cleanupFiles} from '../ops.js';
import {makePhoto} from '../images.js';
import * as drafts from '../drafts.js';
import {R} from '../registry.js';
import {isCar, WEAR, wearName, WEAR_KEYS, wearOf, withoutWear, SETS, setName, AXLES, WHEELS, TYRE_ID, TYRE_MAX, WNOTE_MAX, DEPTH_MAX, PRESS_MAX,
  wheelOf, wheelWear, identOf, snapOf, tyreKnown, MAX_DOCS, DOC_NAME_MAX, BY_MAX} from '../vehicle.js';

const nu = v => v === undefined ? null : v;
const axleName = k => (AXLES.find(a => a[0] === k) || [0, ''])[1];
const wheelName = k => (WHEELS.find(w => w[0] === k) || [0, ''])[1];
const posName = p => axleName(p) || wheelName(p);
const wheelsOfAxle = a => WHEELS.filter(w => w[2] === a).map(w => w[0]);
const wheelsRaw = raw => (raw && raw.wheels && typeof raw.wheels === 'object') ? raw.wheels : {};
const tiresRaw = raw => (raw && raw.tires && typeof raw.tires === 'object') ? raw.tires : {};
const identText = t => TYRE_ID.map(k => t && t[k]).filter(Boolean).join(' ');
const docOf = (b, id) => (Array.isArray(b && b.docs) ? b.docs : []).find(d => d.id === id) || null;

/* ---------- Anzeige ---------- */
function wearHTML(t, b, short){
  const w = t && t.wear, cls = w === 'good' ? 'ok' : w === 'watch' ? 'warn' : w === 'change' ? 'bad' : 'unk';
  const bits = [];
  if (t && t.depth != null) bits.push(fmt(t.depth, 1) + ' mm Profil');
  if (t && isISO(t.wdate)) bits.push('festgestellt ' + fmtDate(t.wdate));
  let h = '<span class="pill ' + cls + ' wear-pill">' + esc(w ? wearName(w) : 'Zustand unbekannt') + '</span>' + (bits.length ? ' <span class="hint">' + esc(bits.join(', ')) + '</span>' : '');
  if (!short && t && t.wnote) h += '<div class="hint pre">' + esc(t.wnote) + '</div>';
  if (!short && t && t.pic) {
    const d = docOf(b, t.pic);
    h += d && d.kind === 'file' && d.type !== 'application/pdf' ? '<div>' + imgTag(d.thumbId || d.fileId, 'Foto zum Zustand', 'doc-thumb wear-pic', ' loading="lazy"') + '</div>' : '<div class="hint">Das verknüpfte Foto gibt es unter Unterlagen nicht mehr.</div>';
  }
  return h;
}
function mountText(t, b){
  const bits = [];
  if (t && isISO(t.date)) bits.push('montiert am ' + fmtDate(t.date));
  if (t && t.at != null) bits.push('bei ' + fmt(t.at, 2) + ' ' + U(b));
  return bits.join(' ');
}
/* Ein Satz eines Autos: Achsen, Druck, abweichende Räder */
function setHTML(b, k, set){
  set = set || {};
  const on = wheelsRaw(b).on === k;
  const rows = AXLES.map(([a, l]) => {
    const t = set[a] || {};
    const p = set[a === 'front' ? 'pf' : 'pr'];
    const devs = wheelsOfAxle(a).filter(w => set.dev && set.dev[w]).map(w => {
      const d = set.dev[w], id = identText(d), ww = WEAR_KEYS.some(x => d[x] != null);
      return '<li><b>' + esc(wheelName(w)) + ':</b> ' + (id ? esc(id) + ' ' : '') + (ww ? wearHTML(wheelWear(set, w), b, false) : '') + '</li>';
    }).join('');
    return '<div class="ty-axle"><div class="ty-axle-h"><b>' + esc(l[0].toUpperCase() + l.slice(1)) + '</b> ' + (identText(t) ? esc(identText(t)) : '<span class="hint">keine Angaben</span>') + '</div>'
      + (mountText(t, b) ? '<div class="hint">' + esc(mountText(t, b)) + '</div>' : '')
      + (p != null ? '<div class="hint">Druck ' + esc(fmt(p, 2)) + ' bar</div>' : '')
      + '<div>' + wearHTML(t, b, false) + '</div>'
      + (devs ? '<ul class="ty-devs">' + devs + '</ul>' : '') + '</div>';
  }).join('');
  return '<section class="ty-set" data-tyset="' + k + '"><div class="ty-set-h"><h3>' + esc(setName(k)) + '</h3>' + (on ? '<span class="pill ok">montiert</span>' : '') + '</div>' + rows
    + '<div class="row"><button class="mini" type="button" data-ty="' + esc('wear|' + k + '|front') + '">Zustand eintragen</button><button class="mini" type="button" data-ty="' + esc('set|' + k) + '">Bearbeiten</button><button class="mini" type="button" data-ty="' + esc('new|' + k) + '">Neue Reifen</button></div></section>';
}
function bodyHTML(b){
  if (isCar(b)) {
    const w = wheelsRaw(b);
    return '<p class="hint">Montiert: <b>' + esc(w.on ? setName(w.on) : 'keine Angabe') + '</b></p>'
      + '<div class="row"><button class="mini" type="button" data-ty="swap|">Radwechsel eintragen</button></div>'
      + SETS.map(([k]) => setHTML(b, k, w[k])).join('');
  }
  const t = tiresRaw(b);
  return AXLES.map(([a, l]) => { const x = t[a] || {};
    return '<div class="ty-axle"><div class="ty-axle-h"><b>Reifen ' + esc(l) + '</b> ' + (x.model ? esc([x.maker, x.model].filter(Boolean).join(' ')) : '<span class="hint">nicht eingetragen</span>') + '</div>'
      + '<div>' + wearHTML(x, b, false) + '</div><div class="row"><button class="mini" type="button" data-ty="' + esc('wear||' + a) + '">Zustand eintragen</button></div></div>'; }).join('');
}
/* Übersicht: aktueller Reifenzustand (kurz) */
export function overviewHTML(b){
  if (isCar(b)) {
    const w = wheelsRaw(b), set = w.on ? w[w.on] : null;
    if (!w.on) return '<p class="hint">Welcher Satz montiert ist, ist nicht eingetragen.</p>' + (SETS.some(([k]) => w[k]) ? '' : '<p class="hint">Noch keine Reifen eingetragen.</p>');
    const lines = AXLES.map(([a, l]) => { const t = (set || {})[a] || {};
      const devs = wheelsOfAxle(a).filter(x => set && set.dev && set.dev[x] && WEAR_KEYS.some(k => set.dev[x][k] != null)).map(x => '<div class="hint">' + esc(wheelName(x)) + ': ' + wearHTML(wheelWear(set, x), b, true) + '</div>').join('');
      return '<dt>' + esc(l[0].toUpperCase() + l.slice(1)) + '</dt><dd>' + (identText(t) ? esc(identText(t)) + '<br>' : '') + wearHTML(t, b, true) + devs + '</dd>'; }).join('');
    return '<p>Montiert: <b>' + esc(setName(w.on)) + '</b></p><dl class="kv">' + lines + '</dl>';
  }
  const t = tiresRaw(b);
  return '<dl class="kv">' + AXLES.map(([a, l]) => { const x = t[a] || {}; return '<dt>' + esc(l[0].toUpperCase() + l.slice(1)) + '</dt><dd>' + (x.model ? esc(x.model) + '<br>' : '') + wearHTML(x, b, true) + '</dd>'; }).join('') + '</dl>';
}
export function refresh(b){
  if (!b) return;
  const f = S.tyForm;
  if (f && (f.bike !== b.id || f.epoch !== (S.epoch || ''))) close();
  const h = $('#tyHead'); if (h) h.textContent = isCar(b) ? 'Reifen' : 'Reifenzustand';
  const box = $('#tyList'); if (!box) return;
  const html = bodyHTML(b);
  if (box.dataset.v !== html) { keepFocus(box, () => { box.innerHTML = html; box.dataset.v = html; hydrate(box); }); }
  const c = $('#tyOver'); if (c) { const o = overviewHTML(b); if (c.dataset.v !== o) { c.innerHTML = o; c.dataset.v = o; hydrate(c); } }
  if (S.tyForm && !$('#tyForm')) renderForm();
}
function keepFocus(list, fn){
  const a = document.activeElement, key = a && list.contains(a) && a.dataset.ty ? '[data-ty="' + CSS.escape(a.dataset.ty) + '"]' : '';
  fn();
  if (key) { const el = list.querySelector(key); if (el) el.focus(); }
}

/* ---------- Grundlage eines Entwurfs ---------- */
/* Was das Formular ändert, im gespeicherten Stand raw (für Grundlage und „schon gespeichert?“) */
function targetOf(raw, h){
  const w = wheelsRaw(raw);
  if (h.mode === 'wear') {
    if (!h.set) return nu(tiresRaw(raw)[h.pos]);
    const s = w[h.set] || {}, dev = s.dev || {};
    if (h.pos === 'front' || h.pos === 'rear') return [nu(s[h.pos]), wheelsOfAxle(h.pos).map(x => nu(dev[x]))];
    const ax = (WHEELS.find(x => x[0] === h.pos) || [])[2];
    return [nu(s[ax]), nu(dev[h.pos])];
  }
  if (h.mode === 'set') return [nu(w[h.set]), w.on === h.set];
  if (h.mode === 'swap') return nu(w.on);
  if (h.mode === 'new') return nu(w[h.set]);
  return null;
}

/* ---------- Formular ---------- */
export const isOpen = () => !!S.tyForm;
export function close(){
  if (!S.tyForm) return;
  S.tyForm = null; drafts.forget('tyre');
  const box = $('#tyBox'); if (box) box.innerHTML = '';
}
/* Öffnen erst im Rückruf von drafts.begin: Grundlage aus dem Speicher (nicht aus einem vorher gemerkten Objekt) */
function open(mode, set, pos){
  const b = S.bikes[S.bike]; if (!b) return;
  const raw = store.peek('bikes', b.id); if (!raw) return;
  const car = isCar(raw);
  if (mode !== 'wear' && !car) return;
  const h = {bike: b.id, epoch: S.epoch || '', mode, set: car ? (set || (mode === 'swap' ? '' : 'summer')) : '', pos: pos || 'front', base: '', msg: '', ok: '', lastOp: null};
  h.base = canon(targetOf(raw, h));
  S.tyForm = h;
  renderForm(Object.assign(clone(raw), {id: b.id}));
  R.setSection('components', 'tyBox');
  drafts.mark('tyre');
  const first = $('#tyForm input:not([type=hidden]), #tyForm select'); if (first) first.focus();
}
const fld = (id, label, input, full) => '<div class="f' + (full ? ' full' : '') + '"><label for="' + id + '">' + esc(label) + '</label>' + input + '</div>';
const inp = (id, val, extra) => '<input id="' + id + '" value="' + esc(val == null ? '' : val) + '"' + (extra || '') + '>';
const num = v => v == null ? '' : String(v).replace('.', ',');
function wearFields(t, wheel){
  const cur = (t && t.wear) || '';
  const radios = WEAR.map(([k, l]) => [k, l]).concat([['', wheel ? 'wie die ganze Achse' : 'unbekannt']]).map(([k, l]) =>
    '<label><input type="radio" name="tyWear" value="' + k + '"' + (cur === k ? ' checked' : '') + '><span>' + esc(l) + '</span></label>').join('');
  return '<fieldset class="f full plainset ty-wear"><legend class="lbl">Zustand</legend><div class="seg">' + radios + '</div></fieldset>'
    + fld('tyDepth', 'Profiltiefe in mm (optional)', inp('tyDepth', num(t && t.depth), ' inputmode="decimal" autocomplete="off" placeholder="z. B. 4,5"'))
    + fld('tyWdate', 'Festgestellt am', '<input type="date" id="tyWdate" value="' + esc((t && t.wdate) || todayISO()) + '" max="' + todayISO() + '">')
    + fld('tyWnote', 'Notiz (optional)', '<textarea id="tyWnote" rows="2" maxlength="' + WNOTE_MAX + '" placeholder="z. B. Flanke angeschlagen">' + esc((t && t.wnote) || '') + '</textarea>', true);
}
function picFields(b, t){
  const d = t && t.pic ? docOf(b, t.pic) : null;
  return (t && t.pic ? '<div class="f full">' + (d && d.kind === 'file' && d.type !== 'application/pdf' ? imgTag(d.thumbId || d.fileId, 'Foto zum Zustand', 'doc-thumb') : '<span class="hint">Das verknüpfte Foto gibt es unter Unterlagen nicht mehr.</span>')
      + '<label class="check-filter"><input type="checkbox" id="tyPicDrop"> Foto nicht mehr mit diesem Reifen verknüpfen (bleibt unter Unterlagen)</label></div>' : '')
    + fld('tyPic', t && t.pic ? 'Anderes Foto (optional)' : 'Foto (optional)', '<input type="file" id="tyPic" accept="image/*">', true)
    + '<p class="hint full">Das Foto wird als eigene Unterlage dieses Fahrzeugs gespeichert und gehört zur Sicherung.</p>';
}
function identFields(pre, t, withMount, b){
  return fld(pre + '_maker', 'Hersteller', inp(pre + '_maker', t && t.maker, ' maxlength="' + TYRE_MAX.maker + '" autocomplete="off"'))
    + fld(pre + '_model', 'Modell', inp(pre + '_model', t && t.model, ' maxlength="' + TYRE_MAX.model + '" autocomplete="off"'))
    + fld(pre + '_size', 'Größe', inp(pre + '_size', t && t.size, ' maxlength="' + TYRE_MAX.size + '" autocomplete="off" placeholder="z. B. 205/55 R16"'))
    + (withMount ? fld(pre + '_date', 'Montiert am', '<input type="date" id="' + pre + '_date" value="' + esc((t && t.date) || '') + '" max="' + todayISO() + '">')
      + fld(pre + '_at', 'Montiert bei Stand (' + U(b) + ')', inp(pre + '_at', num(t && t.at), ' inputmode="decimal" autocomplete="off"')) : '');
}
function renderForm(rb){
  const h = S.tyForm, box = $('#tyBox'); if (!h || !box) return;
  const raw = rb || store.peek('bikes', h.bike); if (!raw) return;
  const b = Object.assign(clone(raw), {id: h.bike}), w = wheelsRaw(raw), s = w[h.set] || {};
  const msg = h.msg ? '<p class="warnbox full" role="alert">' + esc(h.msg) + '</p>' : '';
  const actions = lbl => '<div class="f full row"><button class="btn primary" type="submit">' + esc(lbl) + '</button><button class="btn ghost" type="button" id="tyCancel">Abbrechen</button></div>';
  let html = '';
  if (h.mode === 'wear') {
    let t, title, hint = '';
    if (!h.set) { t = tiresRaw(raw)[h.pos] || {}; title = 'Zustand Reifen ' + axleName(h.pos); }
    else {
      const isWheel = !axleName(h.pos);
      t = isWheel ? Object.assign({}, (s.dev || {})[h.pos] || {}) : s[h.pos] || {};
      title = 'Zustand ' + setName(h.set);
      hint = isWheel ? 'Nur dieses Rad. „Wie die ganze Achse“ entfernt die abweichende Angabe.' : 'Gilt für beide Räder dieser Achse. Abweichende Angaben einzelner Räder zum Zustand werden dabei ersetzt.';
    }
    const posSel = h.set ? fld('tyPos', 'Reifen', '<select id="tyPos">' + AXLES.map(([a, l]) => '<option value="' + a + '"' + (h.pos === a ? ' selected' : '') + '>' + esc(l + ' (beide Räder)') + '</option>').join('')
      + WHEELS.map(([k, l]) => '<option value="' + k + '"' + (h.pos === k ? ' selected' : '') + '>' + esc(l + ' (nur dieses Rad)') + '</option>').join('') + '</select>', true) : '';
    html = '<h3>' + esc(title) + '</h3>' + msg + '<div class="grid">' + posSel + wearFields(t, h.set && !axleName(h.pos)) + picFields(b, t) + '</div>'
      + (hint ? '<p class="hint">' + esc(hint) + '</p>' : '')
      + '<p class="hint">Nur deine eigene Einschätzung. Racebook stellt keine Diagnose und sagt nichts über Restlaufzeit oder Sicherheit.</p>' + actions('Zustand speichern');
  } else if (h.mode === 'set') {
    html = '<h3>' + esc(setName(h.set)) + ' bearbeiten</h3>' + msg
      + AXLES.map(([a, l]) => '<fieldset class="sup-row"><legend>Reifen ' + esc(l) + '</legend><div class="grid">' + identFields('ty_' + a, s[a], true, b) + '</div></fieldset>').join('')
      + '<div class="grid">' + fld('tyPf', 'Druck vorn in bar (optional)', inp('tyPf', num(s.pf), ' inputmode="decimal" autocomplete="off" placeholder="z. B. 2,3"'))
      + fld('tyPr', 'Druck hinten in bar (optional)', inp('tyPr', num(s.pr), ' inputmode="decimal" autocomplete="off"'))
      + '<label class="check-filter full"><input type="checkbox" id="tyOn"' + (w.on === h.set ? ' checked' : '') + '> Dieser Satz ist montiert</label></div>'
      + '<p class="hint">Die Angaben gelten für beide Räder einer Achse. Für ein tatsächlich gewechseltes Rad oder neue Reifen nutze „Radwechsel eintragen“ bzw. „Neue Reifen“; dann steht es in der Historie.</p>'
      + '<details class="ty-dev"><summary>Abweichende Räder (optional)</summary>' + WHEELS.map(([k, l]) => '<fieldset class="sup-row"><legend>' + esc(l) + '</legend><div class="grid">' + identFields('ty_' + k, (s.dev || {})[k], false, b) + '</div></fieldset>').join('')
      + '<p class="hint">Nur ausfüllen, was an diesem Rad anders ist. Leer = wie die Achse.</p></details>'
      + actions('Speichern');
  } else if (h.mode === 'swap') {
    const next = w.on === 'summer' ? 'winter' : 'summer', cur = curOf(b);
    html = '<h3>Radwechsel eintragen</h3>' + msg + '<div class="grid">'
      + fld('tySwSet', 'Jetzt montiert', '<select id="tySwSet">' + SETS.map(([k, l]) => '<option value="' + k + '"' + (k === next ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select>', true)
      + fld('tySwDate', 'Datum', '<input type="date" id="tySwDate" value="' + todayISO() + '" max="' + todayISO() + '">')
      + fld('tySwKm', 'Stand (' + U(b) + ', optional)', inp('tySwKm', '', ' inputmode="decimal" autocomplete="off"' + (cur != null ? ' placeholder="zuletzt ' + esc(fmt(cur, 2)) + '"' : '')))
      + fld('tySwBy', 'Durchgeführt von (optional)', inp('tySwBy', '', ' maxlength="' + BY_MAX + '" autocomplete="off"'))
      + fld('tySwNote', 'Notiz (optional)', '<textarea id="tySwNote" rows="2" maxlength="4000"></textarea>', true) + '</div>'
      + '<p class="hint">Ein Radwechsel ist kein neuer Reifen. Der Stand ist nur eine Angabe im Eintrag; Zählerstand, Lager, Kosten und Wartung bleiben unverändert.</p>' + actions('Radwechsel speichern');
  } else if (h.mode === 'new') {
    html = '<h3>Neue Reifen: ' + esc(setName(h.set)) + '</h3>' + msg + '<div class="grid">'
      + fld('tyNwAxle', 'Welche Reifen?', '<select id="tyNwAxle"><option value="both">vorn und hinten</option><option value="front">nur vorn</option><option value="rear">nur hinten</option></select>', true)
      + identFields('tyNw', null, false, b)
      + fld('tyNwDate', 'Montiert am', '<input type="date" id="tyNwDate" value="' + todayISO() + '" max="' + todayISO() + '">')
      + fld('tyNwKm', 'Stand (' + U(b) + ', optional)', inp('tyNwKm', '', ' inputmode="decimal" autocomplete="off"'))
      + fld('tyNwBy', 'Durchgeführt von (optional)', inp('tyNwBy', '', ' maxlength="' + BY_MAX + '" autocomplete="off"'))
      + fld('tyNwNote', 'Notiz (optional)', '<textarea id="tyNwNote" rows="2" maxlength="4000"></textarea>', true) + '</div>'
      + '<p class="hint">Die bisherigen Reifen bleiben mit Hersteller, Modell, Größe, abweichenden Rädern und ihrem zuletzt eingetragenen Zustand in der Historie. Der Zustand der neuen Reifen ist zunächst unbekannt. Lager, Kosten und Wartung bleiben unverändert.</p>' + actions('Neue Reifen speichern');
  }
  box.innerHTML = '<form id="tyForm" class="stack ty-form" data-bike="' + esc(h.bike) + '" novalidate>' + html + '</form>';
  hydrate(box);
}
function keepValues(fn){
  const vals = {};
  $$('#tyForm input, #tyForm textarea, #tyForm select').forEach(el => { if (el.type === 'file') return; vals[el.id || el.name + ':' + el.value] = el.type === 'radio' || el.type === 'checkbox' ? el.checked : el.value; });
  fn();
  $$('#tyForm input, #tyForm textarea, #tyForm select').forEach(el => { const k = el.id || el.name + ':' + el.value; if (!(k in vals) || el.type === 'file') return; if (el.type === 'radio' || el.type === 'checkbox') el.checked = vals[k]; else el.value = vals[k]; });
}

/* ---------- Werte lesen ---------- */
function readWear(){
  const r = $('#tyForm input[name="tyWear"]:checked');
  const v = {wear: r ? r.value : '', depth: fieldNum('tyDepth', 'Profiltiefe', {min: 0, max: DEPTH_MAX}), wdate: fieldDate('tyWdate', 'Festgestellt am') || '', wnote: str($('#tyWnote').value).slice(0, WNOTE_MAX)};
  const o = {}; if (v.wear) o.wear = v.wear; if (v.depth != null) o.depth = Math.round(v.depth * 10) / 10; if (v.wnote) o.wnote = v.wnote;
  if (v.wdate && (o.wear || o.depth != null || o.wnote)) o.wdate = v.wdate;
  return o;
}
function readIdent(pre, withMount, lim){
  const o = {};
  TYRE_ID.forEach(k => { const v = str(($('#' + pre + '_' + k) || {}).value).slice(0, TYRE_MAX[k]); if (v) o[k] = v; });
  if (withMount) { const d = fieldDate(pre + '_date', 'Montiert am'); if (d) o.date = d; const a = fieldNum(pre + '_at', 'Stand', {min: 0, max: lim}); if (a != null) o.at = a; }
  return o;
}

/* ---------- Änderungen am gespeicherten Stand ---------- */
function applyWearTo(raw, h, wv, pic, drop){
  const keepPic = t => drop ? null : (t && t.pic) || null;
  if (!h.set) {
    const tires = clone(tiresRaw(raw)), t = tires[h.pos] || {}, p = pic || keepPic(t);
    tires[h.pos] = Object.assign(withoutWear(t), wv, p ? {pic: p} : {});
    return {tires: canonDoc('bikes', {brand: 'x', tires}).tires};
  }
  const wheels = clone(wheelsRaw(raw)), s = wheels[h.set] = wheels[h.set] || {};
  if (axleName(h.pos)) {
    const t = s[h.pos] || {}, p = pic || keepPic(t);
    s[h.pos] = Object.assign(withoutWear(t), wv, p ? {pic: p} : {});
    if (!Object.keys(s[h.pos]).length) delete s[h.pos];
    if (s.dev) { wheelsOfAxle(h.pos).forEach(x => { if (s.dev[x]) { s.dev[x] = withoutWear(s.dev[x]); if (!Object.keys(s.dev[x]).length) delete s.dev[x]; } }); if (!Object.keys(s.dev).length) delete s.dev; }
  } else {
    s.dev = s.dev || {};
    const t = s.dev[h.pos] || {}, p = pic || keepPic(t);
    s.dev[h.pos] = Object.assign(withoutWear(t), wv, p ? {pic: p} : {});
    if (!Object.keys(s.dev[h.pos]).length) delete s.dev[h.pos];
    if (!Object.keys(s.dev).length) delete s.dev;
  }
  if (!Object.keys(s).length) delete wheels[h.set];
  return {wheels: canonDoc('bikes', {brand: 'x', kind: 'car', wheels}).wheels || null};
}
const picName = h => (h.set ? setName(h.set) + ' ' + posName(h.pos) : 'Reifen ' + axleName(h.pos)) + ' – Zustand ' + fmtDate(todayISO());

/* ---------- Speichern ---------- */
export async function submit(busy){
  const h = S.tyForm; if (!h) return true;
  if (!S.bikes[h.bike] || h.epoch !== (S.epoch || '')) { close(); toast('Das Formular gehörte zu einem anderen Datenstand und wurde geschlossen. Es wurde nichts gespeichert.'); R.renderAll(); return true; }
  const b = S.bikes[h.bike], lim = LIM[U(b)].cnt;
  let v;
  if (h.mode === 'wear') {
    v = {wear: readWear(), drop: !!($('#tyPicDrop') && $('#tyPicDrop').checked), file: ($('#tyPic').files && $('#tyPic').files[0]) || null};
    /* einzelnes Rad, „wie die ganze Achse“: die abweichende Angabe dieses Rads entfällt ganz (auch Notiz, Profiltiefe, Foto-Verknüpfung) */
    if (h.set && !axleName(h.pos) && !v.wear.wear) v = {wear: {}, drop: true, file: null};
  } else if (h.mode === 'set') {
    v = {front: readIdent('ty_front', true, lim), rear: readIdent('ty_rear', true, lim), pf: fieldNum('tyPf', 'Druck vorn', {gt: 0, max: PRESS_MAX}), pr: fieldNum('tyPr', 'Druck hinten', {gt: 0, max: PRESS_MAX}),
      on: !!$('#tyOn').checked, dev: {}};
    WHEELS.forEach(([k]) => { v.dev[k] = readIdent('ty_' + k, false, lim); });
  } else if (h.mode === 'swap') {
    v = {set: $('#tySwSet').value === 'winter' ? 'winter' : 'summer', date: fieldDate('tySwDate', 'Datum', {req: true}), km: fieldNum('tySwKm', 'Stand', {min: 0, max: lim}),
      by: str($('#tySwBy').value).slice(0, BY_MAX), note: str($('#tySwNote').value).slice(0, 4000)};
  } else if (h.mode === 'new') {
    const id = readIdent('tyNw', false, lim);
    if (!id.maker && !id.model) throw new VErr($('#tyNw_model'), 'Gib Hersteller oder Modell der neuen Reifen an.');
    v = {axle: ['front', 'rear'].includes($('#tyNwAxle').value) ? $('#tyNwAxle').value : 'both', id, date: fieldDate('tyNwDate', 'Montiert am', {req: true}), km: fieldNum('tyNwKm', 'Stand', {min: 0, max: lim}),
      by: str($('#tyNwBy').value).slice(0, BY_MAX), note: str($('#tyNwNote').value).slice(0, 4000)};
  }
  busy(true);
  for (let i = 0; i < 3; i++) {
    const r = await saveOnce(h, v);
    if (r !== 'retry') return true;
    await store.reloadAll().catch(() => {});
    if (S.tyForm !== h) return true;
  }
  toast('Die Daten ändern sich gerade laufend. Es wurde nichts gespeichert; versuch es gleich noch einmal.');
  return true;
}
function warn(h, msg, note){ h.msg = msg; keepValues(() => renderForm()); toast(note || msg); }
const CHANGED = 'Diese Reifen wurden inzwischen geändert (zum Beispiel in einem anderen Fenster). Es wurde nichts gespeichert. Deine Eingaben stehen noch im Formular; prüf sie und tipp erneut auf Speichern.';
async function saveOnce(h, v){
  const raw = store.peek('bikes', h.bike);
  if (!raw) { close(); toast('Dieses Fahrzeug gibt es nicht mehr. Es wurde nichts gespeichert.'); return 'done'; }
  const key = 'tyForm', sig = canon([h.mode, h.set, h.pos, Object.assign({}, v, {file: v.file ? [v.file.name, v.file.size, v.file.lastModified] : null})]);
  /* Ein unklarer Versuch ist inzwischen als gespeichert erkannt: abschließen, nichts neu aufbauen */
  const last = h.lastOp;
  if (last && await applied(last)) { if (S.ops[key] === last) delete S.ops[key]; done(h, last.sig === sig ? '' : 'Der vorherige Versuch ist gespeichert. Spätere Änderungen im Formular bitte neu eintragen.'); return 'done'; }
  /* Grundlage: der Stand beim Öffnen. Geändert → nichts speichern, Eingaben behalten */
  if (canon(targetOf(raw, h)) !== h.base) { h.base = canon(targetOf(raw, h)); parkOp(key); warn(h, CHANGED, 'Inzwischen geändert. Es wurde nichts gespeichert.'); return 'done'; }
  const o = opFor(key, h.bike, h.mode === 'swap' || h.mode === 'new' ? 'log' : 'bikes', null, sig); if (o.saving) return 'done';
  o.quietFail = true;
  if (h.mode === 'wear' || h.mode === 'set') o.noTrack = true;
  if (!o.payload) {
    const r = await build(h, v, raw, o);
    if (!r) return 'done';
    o.payload = r.payload; o.items = r.items; o.files = r.files || null; o.label = r.label;
  }
  if (o.state === 'unclear' && await applied(o)) { delete S.ops[key]; done(h); return 'done'; }
  const r = await execOp(key, o, () => store.commitR(o.items, o.files, 'reifen', {epoch: o.epoch}));
  if (r === 'ok') { done(h); return 'done'; }
  if (r === 'unclear') { h.lastOp = o; return 'done'; }
  if (r === 'fail' && S.lastErr && S.lastErr.code === 'changed') return 'retry';
  if (r === 'fail') toast(errText(S.lastErr) + ' Es wurde nichts gespeichert.');
  return 'done';
}
/* Gespeichert? Log-Vorgänge: Eintrag mit der Kennung vorhanden; Änderungen am Fahrzeug: gewünschter Stand erreicht */
async function applied(o){
  if (o.coll === 'log') { const n = await store.askStore('log', o.op); return n.state === 'known' && n.exists; }
  const raw = store.peek('bikes', o.bike); if (!raw || !o.items) return false;
  const it = o.items[0];
  return Object.keys(it.patch).every(k => canon(nu(raw[k])) === canon(nu(it.patch[k])));
}
async function build(h, v, raw, o){
  const items = [], bid = h.bike;
  if (h.mode === 'wear') {
    let pic = null, files = null, doc = null;
    if (v.file) {
      const docs = Array.isArray(raw.docs) ? raw.docs : [];
      if (docs.length >= MAX_DOCS) throw new VErr($('#tyPic'), 'Dieses Fahrzeug hat schon ' + MAX_DOCS + ' eigene Unterlagen. Entferne zuerst eine unter Unterlagen; deine Eingaben bleiben stehen.');
      try {
        const m = await makePhoto(v.file); files = m.files;
        doc = canonDoc('bikes', {brand: 'x', docs: [{id: 'd' + uid(), kind: 'file', name: picName(h).slice(0, DOC_NAME_MAX), fileId: m.photo.id, thumbId: m.photo.thumbId || '', type: m.files[0].type, size: m.files[0].size, added: Date.now()}]}).docs[0];
        pic = doc.id;
      } catch (e) { parkOp('tyForm'); toast('Das Foto konnte nicht gelesen werden. Es wurde nichts gespeichert.'); return null; }
    }
    const patch = applyWearTo(raw, h, v.wear, pic, v.drop), guard = {};
    Object.keys(patch).forEach(k => { guard[k] = clone(nu(raw[k])); });
    if (doc) { patch.docs = (Array.isArray(raw.docs) ? raw.docs : []).concat([doc]); guard.docs = clone(nu(raw.docs)); }
    items.push({coll: 'bikes', id: bid, patch, guard});
    return {payload: {bike: bid, docs: doc ? [doc] : []}, items, files, label: 'Reifenzustand'};
  }
  const wheels = clone(wheelsRaw(raw));
  if (h.mode === 'set') {
    const s = wheels[h.set] || {};
    /* Andere Reifen als bisher? Dann wohl neue Reifen: einmal nachfragen (erneut speichern = Berichtigung) */
    const changed = AXLES.filter(([a]) => tyreKnown(s[a]) && identText(s[a]) !== identText(v[a])).map(([a, l]) => l);
    if (changed.length && h.ok !== canon(v)) {
      h.ok = canon(v); parkOp('tyForm');
      warn(h, 'Hersteller, Modell oder Größe ' + changed.join(' und ') + ' ändern sich. Sind das neue Reifen? Dann brich ab und nutze „Neue Reifen“, damit die bisherigen in der Historie bleiben. Ist es nur eine Berichtigung, tipp erneut auf „Speichern“.', 'Bitte bestätigen. Es wurde nichts gespeichert.');
      return null;
    }
    const n = {};
    AXLES.forEach(([a]) => { const t = Object.assign({}, wearOf(s[a]), v[a]); if (Object.keys(t).length) n[a] = t; });
    if (v.pf != null) n.pf = v.pf; if (v.pr != null) n.pr = v.pr;
    const dev = {};
    WHEELS.forEach(([k]) => { const t = Object.assign({}, wearOf((s.dev || {})[k]), v.dev[k]); if (Object.keys(t).length) dev[k] = t; });
    if (Object.keys(dev).length) n.dev = dev;
    if (Object.keys(n).length) wheels[h.set] = n; else delete wheels[h.set];
    if (v.on) wheels.on = h.set; else if (wheels.on === h.set) delete wheels.on;
    items.push({coll: 'bikes', id: bid, patch: {wheels: canonDoc('bikes', {brand: 'x', kind: 'car', wheels}).wheels || null}, guard: {wheels: clone(nu(raw.wheels))}});
    return {payload: {bike: bid}, items, label: 'Reifensatz'};
  }
  const base = {bike: bid, kind: 'event', date: v.date, note: v.note, tasks: [], taskNames: [], at: null, created: o.created};
  if (v.by) base.by = v.by;
  if (v.km != null) base.km = v.km;
  if (h.mode === 'swap') {
    if (wheels.on === v.set) throw new VErr($('#tySwSet'), setName(v.set) + ' sind schon als montiert eingetragen.');
    wheels.on = v.set;
    items.push({coll: 'log', id: o.op, data: canonDoc('log', Object.assign(base, {ev: 'wheels', set: v.set}))});
  } else {
    const s = wheels[h.set] = wheels[h.set] || {}, axles = v.axle === 'both' ? ['front', 'rear'] : [v.axle];
    const old = {}, fit = {}, odev = {};
    axles.forEach(a => {
      /* bisherige Reifen dieser Achse, wie sie waren: Achse und abweichende Räder mit Angaben und zuletzt eingetragenem Zustand */
      const prev = snapOf(s[a]); if (Object.keys(prev).length) old[a] = prev;
      wheelsOfAxle(a).forEach(x => { const d = snapOf((s.dev || {})[x]); if (Object.keys(d).length) odev[x] = d; });
      const nw = Object.assign({}, v.id, {date: v.date}, v.km != null ? {at: v.km} : {});
      fit[a] = nw;
      s[a] = nw;   /* neuer Reifen: ohne Zustand, ohne Foto */
      if (s.dev) { wheelsOfAxle(a).forEach(x => { delete s.dev[x]; }); if (!Object.keys(s.dev).length) delete s.dev; }
    });
    if (Object.keys(odev).length) old.dev = odev;
    items.push({coll: 'log', id: o.op, data: canonDoc('log', Object.assign(base, {ev: 'tyres', set: h.set, axle: v.axle}, Object.keys(old).length ? {old} : {}, {fit}))});
  }
  items.push({coll: 'bikes', id: bid, patch: {wheels: canonDoc('bikes', {brand: 'x', kind: 'car', wheels}).wheels || null}, guard: {wheels: clone(nu(raw.wheels))}});
  return {payload: items[0].data, items, label: h.mode === 'swap' ? 'Radwechsel' : 'Neue Reifen'};
}
/* Log-Vorgänge: payload ist der Eintrag (Abgleich ungeklärter Versuche wie bei anderen Einträgen); die Schreibschritte stehen in o.items */
function done(h, msg){
  const mode = h.mode;
  close();
  toast(msg || (mode === 'swap' ? 'Radwechsel eingetragen.' : mode === 'new' ? 'Neue Reifen eingetragen.' : 'Gespeichert.'));
  R.renderAll();
}

/* ---------- Ereignisse ---------- */
export async function onClick(t){
  if (t.dataset && t.dataset.ty) {
    const [mode, set, pos] = t.dataset.ty.split('|');
    drafts.begin(() => open(mode, set, pos));
    return true;
  }
  if (t.id === 'tyCancel') { parkOp('tyForm'); close(); return true; }
  return false;
}
export function onChange(t){
  if (t.id === 'tyPos' && S.tyForm && S.tyForm.mode === 'wear') {
    /* anderer Reifen gewählt: Werte und Grundlage dieses Reifens */
    const h = S.tyForm; parkOp('tyForm'); h.pos = t.value; h.msg = '';
    const raw = store.peek('bikes', h.bike); if (raw) { h.base = canon(targetOf(raw, h)); renderForm(); drafts.mark('tyre'); const p = $('#tyPos'); if (p) p.focus(); }
    return true;
  }
  return false;
}
export function register(reveal){
  drafts.register({key: 'tyre', label: 'Reifen', root: () => $('#tyForm'), extra: () => S.tyForm ? [S.tyForm.mode, S.tyForm.set, S.tyForm.pos] : null,
    isOpen: () => !!S.tyForm, save: async () => { const f = $('#tyForm'); if (!f) return true; await R.submitForm(f); return !S.tyForm; },
    discard: () => { parkOp('tyForm'); close(); }, close: () => { parkOp('tyForm'); close(); }, reveal});
}

/* ---------- Historie: Radwechsel und neue Reifen ---------- */
const hasWear = t => WEAR_KEYS.some(k => t && t[k] != null && t[k] !== '');
/* Zustand eines bisherigen Reifens als Text (Historie, Serviceheft): nur, was eingetragen war */
function wearLine(t){
  const bits = [t.wear ? wearName(t.wear) : 'Zustand unbekannt'];
  if (t.depth != null) bits.push(fmt(t.depth, 1) + ' mm Profil');
  if (isISO(t.wdate)) bits.push('festgestellt ' + fmtDate(t.wdate));
  if (t.wnote) bits.push('Notiz: ' + t.wnote);
  if (t.pic) bits.push('Foto in der App');
  return bits.join(', ');
}
/* Bisherige Reifen eines Eintrags „Neue Reifen“: je gewechselte Achse der Reifen der Achse, dann ihre abweichenden Räder */
function oldTyres(l, ax){
  const old = l.old || {}, dev = old.dev || {}, out = [];
  ax.forEach(a => {
    if (old[a]) out.push({label: axleName(a), t: old[a]});
    wheelsOfAxle(a).forEach(x => { if (dev[x]) out.push({label: wheelName(x), t: dev[x]}); });
  });
  return out;
}
/* title, sub (bisherige Reifen), worn (bisheriger Zustand je Reifen: {label, t, text}), hint */
export function eventLines(l, b){
  const u = U(b);
  if (l.ev === 'wheels') return {title: 'Jetzt montiert: ' + setName(l.set) + (l.km != null ? ', Stand ' + fmt(l.km, 2) + ' ' + u : ''), worn: [], hint: 'Kein neuer Reifen. Zählerstand, Lager, Kosten und Wartung bleiben unverändert.'};
  const ax = l.axle === 'front' ? ['front'] : l.axle === 'rear' ? ['rear'] : ['front', 'rear'];
  const fit = l.fit || {}, olds = oldTyres(l, ax);
  const same = ax.length === 2 && canon(identOf(fit.front)) === canon(identOf(fit.rear));
  const nw = same ? 'vorn und hinten: ' + (identText(fit.front) || 'ohne Angabe') : ax.map(a => axleName(a) + ': ' + (identText(fit[a]) || 'ohne Angabe')).join('; ');
  const was = olds.filter(x => identText(x.t)).map(x => x.label + ' ' + identText(x.t) + (isISO(x.t.date) ? ' (montiert ' + fmtDate(x.t.date) + ')' : '')).join('; ');
  const worn = olds.filter(x => hasWear(x.t)).map(x => ({label: x.label, t: wearOf(x.t), text: 'Zustand bisher ' + x.label + ': ' + wearLine(x.t)}));
  return {title: setName(l.set) + ' ' + nw + (l.km != null ? ', Stand ' + fmt(l.km, 2) + ' ' + u : ''),
    sub: was ? 'Bisher: ' + was : worn.length ? 'Bisherige Reifen: Hersteller und Modell unbekannt' : 'Bisherige Reifen: unbekannt', worn, hint: 'Lager, Kosten und Wartung bleiben unverändert.'};
}
export {wearHTML, identText, wheelWear};
