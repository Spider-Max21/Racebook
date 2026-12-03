/* Racebook – Serviceheft-Teile der Fahrzeugseite (ab 1.17.0, Issue #34 „MyHubraum“, Teil 1).
   Übersicht (Fahrzeug-Kurzinfo, HU, Betriebsmittel), Stammdaten-Felder, Betriebsmittel eines Autos, eigene Unterlagen und die
   besonderen Einträge der Historie (Motortausch, Halterwechsel). Alles gehört genau einem Fahrzeug; nichts wird vermischt.
   Schreiben wie in den übrigen Bereichen: nur auf der Grundlage, auf der die Eingabe beruht (guard bzw. frisch gelesener Stand
   mit Prüfung im Speicher), mit Bestandskennung; Fehler und Konflikte werden gemeldet, Eingaben bleiben stehen. */
import {esc, str, fmt, uid, clone, canon, todayISO, fmtDate, safeUrl, isISO} from '../util.js';
import {S, curBike, U} from '../state.js';
import {partFor, canonDoc, FLUIDS, LIM} from '../domain.js';
import * as store from '../store.js';
import {flow, cleanupFiles, opFor, execOp, parkOp, bumpGen} from '../ops.js';
import {$, $$, toast, errText, arm, VErr, fieldNum, fieldDate, imgTag, hydrate, fileUrl, fmtSize} from '../ui.js';
import {makePhoto, makePdf} from '../images.js';
import * as drafts from '../drafts.js';
import {R} from '../registry.js';
import {isCar, typeName, REG_FIELDS, REG_DATES, FUELS, huState, SUPPLIES, SUPPLY_MAX, supplyEmpty, MAX_DOCS, DOC_NAME_MAX, evName, svcName, BY_MAX, OWNER_MAX} from '../vehicle.js';
import * as ty from './reifen.js';

const nu = v => v === undefined ? null : v;

/* ---------- Übersicht ---------- */
/* Karten, die es nur bei Motorrädern gibt (Schnell-Eintrag, Wartungsintervalle, Reifen & Kette, Vor der Fahrt) */
const BIKE_CARDS = ['c-quick', 'c-items', 'c-mount', 'c-check'];
export function renderOverview(b){
  const car = isCar(b);
  BIKE_CARDS.forEach(id => { const el = $('#' + id); if (el) el.hidden = car; });
  const vs = $('#vehSum'); if (vs) vs.innerHTML = vehSumHTML(b);
  const sup = supSumHTML(b), c = $('#c-sup');
  if (c) { c.hidden = !sup; $('#supSum').innerHTML = sup; $('#supSumGo').dataset.anchor = car ? 'g-sup' : 'g-oil'; }
}
const huHTML = b => {
  if (!isISO(b.hu)) return '';
  return esc(fmtDate(b.hu)) + (huState(b, todayISO()) === 'over' ? ' <span class="pill bad hu-over">überschritten</span>' : '');
};
function vehSumHTML(b){
  const rows = [['Typ', esc(typeName(b))]];
  if (b.regNo) rows.push(['Kennzeichen', esc(b.regNo)]);
  if (isISO(b.hu)) rows.push(['Nächste HU', huHTML(b)]);
  if (isISO(b.firstReg)) rows.push(['Erstzulassung', esc(fmtDate(b.firstReg))]);
  if (b.fuel) rows.push(['Kraftstoff', esc(b.fuel)]);
  if (b.power) rows.push(['Leistung', esc(b.power)]);
  const more = rows.length === 1 ? '<p class="hint">Kennzeichen, HU, Erstzulassung und weitere Angaben trägst du unter Fahrzeugdaten → Stammdaten ein.</p>' : '';
  return '<dl class="kv">' + rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>' + more;
}
function supRows(b){
  if (isCar(b)) { const s = b.supplies || {}; return SUPPLIES.filter(([k]) => !supplyEmpty(s[k])).map(([k, l]) => [l, supText(s[k], b)]); }
  const fl = b.fluids || {};
  return FLUIDS.map(([k, l]) => { const f = fl[k] || {}; return [l, [f.brand, f.spec, f.qty].filter(Boolean).join(' · ')]; }).filter(r => r[1]);
}
function supSumHTML(b){
  const rows = supRows(b);
  return rows.length ? '<dl class="kv">' + rows.map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd>').join('') + '</dl>' : '';
}
const partName = id => { const p = S.parts.find(x => x.id === id); return p ? p.name : ''; };
function supText(r, b){
  if (!r) return '';
  const own = [r.brand, r.spec, r.qty].filter(Boolean).join(' · ');
  const pn = r.part ? (partName(r.part) ? 'Lager: ' + partName(r.part) : 'Lagerartikel nicht mehr vorhanden') : '';
  return [own, pn].filter(Boolean).join(' · ');
}

/* ---------- Stammdaten (Fahrzeugdaten) ---------- */
export function regRowsHTML(b){
  const v = (k, val) => val ? esc(val) : '–';
  return '<dt>Fahrzeugtyp</dt><dd>' + esc(typeName(b)) + '</dd>'
    + '<dt>Kennzeichen</dt><dd>' + v('regNo', b.regNo) + '</dd>'
    + '<dt>Erstzulassung</dt><dd>' + (isISO(b.firstReg) ? esc(fmtDate(b.firstReg)) : '–') + '</dd>'
    + '<dt>Farbe (Lack)</dt><dd>' + v('paint', b.paint) + '</dd>'
    + '<dt>Kraftstoffart</dt><dd>' + v('fuel', b.fuel) + '</dd>'
    + '<dt>Leistung</dt><dd>' + v('power', b.power) + '</dd>'
    + '<dt>Nächste HU</dt><dd>' + (isISO(b.hu) ? huHTML(b) : '–') + '</dd>'
    + '<dt>Sonstiges</dt><dd class="pre">' + v('misc', b.misc) + '</dd>';
}
export function regEditHTML(v){
  const inp = (id, k, lbl, max, extra) => '<div class="f"><label for="' + id + '">' + lbl + '</label><input id="' + id + '" maxlength="' + max + '" autocomplete="off" value="' + esc(v[k] || '') + '"' + (extra || '') + '></div>';
  return '<p class="hint full reg-head">Fahrzeugtyp: <b>' + esc(typeName(v)) + '</b>. Die folgenden Angaben sind freiwillig.</p>'
    + inp('ebRegNo', 'regNo', 'Kennzeichen', 20, ' autocapitalize="characters"')
    + '<div class="f"><label for="ebFirstReg">Erstzulassung</label><input type="date" id="ebFirstReg" value="' + esc(v.firstReg || '') + '" max="' + todayISO() + '"></div>'
    + inp('ebPaint', 'paint', 'Farbe (Lack)', 40)
    + inp('ebFuel', 'fuel', 'Kraftstoffart', 40, ' list="ebFuels"') + '<datalist id="ebFuels">' + FUELS.map(f => '<option value="' + esc(f) + '"></option>').join('') + '</datalist>'
    + inp('ebPower', 'power', 'Leistung', 40, ' placeholder="z. B. 110 kW / 150 PS"')
    + '<div class="f"><label for="ebHu">Nächste HU</label><input type="date" id="ebHu" value="' + esc(v.hu || '') + '"></div>'
    + '<p class="hint full">Nur das Datum aus dem Fahrzeugschein bzw. der Plakette. Racebook erinnert nicht und rechnet nichts aus; ist das Datum vorbei, steht dort „überschritten“.</p>'
    + '<div class="f full"><label for="ebMisc">Sonstiges</label><textarea id="ebMisc" rows="2" maxlength="1000">' + esc(v.misc || '') + '</textarea></div>';
}
const REG_IDS = {regNo: 'ebRegNo', paint: 'ebPaint', fuel: 'ebFuel', power: 'ebPower', misc: 'ebMisc', firstReg: 'ebFirstReg', hu: 'ebHu'};
/* Felder für den Patch: nur, wenn eingetragen oder eine gespeicherte Angabe entfernt wird (leer = null). Fahrzeuge ohne diese
   Angaben bleiben beim Speichern anderer Stammdaten unverändert. */
export function readReg(raw0){
  const patch = {};
  REG_FIELDS.forEach(([k, , max]) => { const v = str($('#' + REG_IDS[k]).value).slice(0, max); if (v || (raw0[k] != null && raw0[k] !== '')) patch[k] = v || null; });
  REG_DATES.forEach(([k, l]) => { const v = fieldDate(REG_IDS[k], l, {future: k === 'hu'}); if (v || (raw0[k] != null && raw0[k] !== '')) patch[k] = v || null; });
  return patch;
}

/* ---------- Betriebsmittel eines Autos ---------- */
export function supBodyHTML(b){
  const s = b.supplies || {};
  return '<dl class="kv">' + SUPPLIES.map(([k, l]) => { const t = supText(s[k], b); return '<dt>' + esc(l) + '</dt><dd>' + (t ? esc(t) : '<span class="hint">–</span>') + '</dd>'; }).join('') + '</dl>';
}
function partOptions(bid, sel){
  const list = S.parts.filter(p => partFor(p, bid)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const known = !sel || list.some(p => p.id === sel);
  return '<option value="">– kein Lagerartikel –</option>' + list.map(p => '<option value="' + esc(p.id) + '"' + (p.id === sel ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('')
    + (known ? '' : '<option value="' + esc(sel) + '" selected>' + esc(partName(sel) || 'nicht mehr im Lager') + '</option>');
}
export function supEditHTML(v, bid, warn){
  const s = v.supplies || {};
  return '<form id="supForm" class="stack" data-bike="' + esc(bid) + '" novalidate>' + (warn || '')
    + SUPPLIES.map(([k, l]) => { const r = s[k] || {};
      return '<fieldset class="sup-row"><legend>' + esc(l) + '</legend><div class="grid3">'
        + '<div class="f"><label for="s_' + k + '_b">Marke</label><input id="s_' + k + '_b" value="' + esc(r.brand || '') + '" maxlength="' + SUPPLY_MAX.brand + '" autocomplete="off"></div>'
        + '<div class="f"><label for="s_' + k + '_s">Sorte / Teilenummer</label><input id="s_' + k + '_s" value="' + esc(r.spec || '') + '" maxlength="' + SUPPLY_MAX.spec + '" autocomplete="off"></div>'
        + '<div class="f"><label for="s_' + k + '_q">Menge</label><input id="s_' + k + '_q" value="' + esc(r.qty || '') + '" maxlength="' + SUPPLY_MAX.qty + '" autocomplete="off"></div>'
        + '<div class="f full"><label for="s_' + k + '_p">Lagerartikel (optional)</label><select id="s_' + k + '_p">' + partOptions(bid, r.part || '') + '</select></div></div></fieldset>'; }).join('')
    + '<p class="hint">Die Verknüpfung mit einem Lagerartikel ändert keinen Bestand.</p>'
    + '<div class="row"><button class="btn primary" type="submit">Speichern</button><button class="btn ghost" type="button" data-cancel="sup">Abbrechen</button></div></form>';
}
export function readSupplies(){
  const out = {};
  SUPPLIES.forEach(([k]) => {
    const r = {brand: str($('#s_' + k + '_b').value).slice(0, SUPPLY_MAX.brand), spec: str($('#s_' + k + '_s').value).slice(0, SUPPLY_MAX.spec), qty: str($('#s_' + k + '_q').value).slice(0, SUPPLY_MAX.qty), part: $('#s_' + k + '_p').value || ''};
    if (!supplyEmpty(r)) out[k] = r;
  });
  return Object.keys(out).length ? out : null;
}

/* ---------- Eigene Unterlagen ---------- */
let docOp = null;   /* laufender bzw. ungeklärter Vorgang „Unterlage hinzufügen“: {bike, sig, doc, files, epoch} */
let docBusy = false;
const docLabel = l => 'Nr. ' + (l.no || '–') + ' · ' + fmtDate(l.date) + (Array.isArray(l.work) && l.work.length ? ' · ' + l.work.map(w => w.name).join(', ') : l.note ? ' · ' + l.note : '');
const proofsOf = bid => S.log.filter(l => l.bike === bid && l.kind === 'service').slice().sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.created || 0) - (a.created || 0));
export function renderDocs(b){
  const list = Array.isArray(b.docs) ? b.docs : [];
  $('#docsCount').textContent = list.length ? list.length + (list.length === 1 ? ' Unterlage' : ' Unterlagen') : '';
  const logOf = id => id ? S.log.find(l => l.id === id && l.bike === b.id) : null;
  const html = list.length ? '<ul class="doc-list">' + list.map(d => {
    const l = logOf(d.log), img = d.kind === 'file' && d.type !== 'application/pdf';
    const icon = d.kind === 'link' ? 'LINK' : img ? '' : 'PDF';
    const meta = d.kind === 'link' ? 'Link, braucht Internet' : (img ? 'Bild' : 'PDF') + ', ' + fmtSize(d.size) + ', auf diesem Gerät';
    const open = d.kind === 'link' ? '<a class="mini" href="' + esc(safeUrl(d.url)) + '" target="_blank" rel="noopener">Öffnen</a>'
      : '<a class="mini" data-filehref="' + esc(d.fileId) + '" href="#" target="_blank" rel="noopener">Öffnen</a>';
    return '<li class="doc-row" data-docrow="' + esc(d.id) + '">' + (img ? imgTag(d.thumbId || d.fileId, d.name, 'doc-thumb', ' loading="lazy"') : '<span class="doc-icon">' + icon + '</span>')
      + '<div class="doc-main"><b>' + esc(d.name) + '</b><span class="hint">' + esc(meta) + '</span>'
      + (d.log ? '<span class="hint">' + (l ? 'Gehört zu Nachweis ' + esc(docLabel(l)) : 'Der verknüpfte Nachweis wurde gelöscht.') + '</span>' : '') + '</div>'
      + '<span class="row doc-act">' + open + '<button class="mini" type="button" data-docdel="' + esc(d.id) + '" data-arm="Wirklich entfernen?" aria-label="' + esc('„' + d.name + '“ entfernen') + '"' + (docBusy ? ' disabled' : '') + '>Entfernen</button></span></li>';
  }).join('') + '</ul>' : '<p class="hint">Noch keine eigenen Unterlagen.</p>';
  const box = $('#docsList');
  if (box.dataset.v !== html) { box.innerHTML = html; box.dataset.v = html; hydrate(box); hydrateFiles(box); }
  /* Auswahl „Gehört zu“: nur Nachweise dieses Fahrzeugs; eine getroffene Auswahl bleibt */
  const sel = $('#docLog'), keep = sel.value;
  const opts = '<option value="">– zu keinem Nachweis –</option>' + proofsOf(b.id).map(l => '<option value="' + esc(l.id) + '">' + esc(docLabel(l)) + '</option>').join('');
  if (sel.dataset.v !== opts) { sel.innerHTML = opts; sel.dataset.v = opts; sel.value = proofsOf(b.id).some(l => l.id === keep) ? keep : ''; }
  docKindUi();
  $('#docSave').disabled = docBusy;
  const f = $('#docForm'); if (f && f.dataset.bike !== b.id) { resetDocForm(); f.dataset.bike = b.id; f.dataset.epoch = S.epoch || ''; }
}
/* Befund P1 aus PR #37: „Unterlage hinzufügen“ und „Besonderer Eintrag“ gehören wie alle Formulare zu Fahrzeug UND Bestand.
   Wurde inzwischen ein anderer Bestand geladen (z. B. eine Sicherung eingespielt), wird nichts gespeichert und das Formular
   geschlossen – nie ein alter Entwurf mit der neuen Bestandskennung freigegeben. */
function staleForm(f, clear, details){
  if (f.dataset.epoch == null || f.dataset.epoch === (S.epoch || '')) return false;
  toast('Das Formular gehörte zum vorherigen Datenbestand und wurde geschlossen. Es wurde nichts gespeichert.');
  clear(); const d = $('#' + details); if (d) d.open = false; R.renderAll();
  return true;
}
function hydrateFiles(root){
  $$('a[data-filehref]', root).forEach(a => { const id = a.dataset.filehref; fileUrl(id).then(u => { if (a.dataset.filehref !== id) return; if (u) a.href = u; else { a.removeAttribute('href'); a.setAttribute('aria-disabled', 'true'); a.textContent = 'Datei fehlt'; } }, () => {}); });
}
function docKindUi(){ const link = $('#docKind').value === 'link'; $('#docFileWrap').hidden = link; $('#docUrlWrap').hidden = !link; }
function docMsg(t){ const m = $('#docMsg'); m.textContent = t || ''; m.hidden = !t; }
export function resetDocForm(){
  const f = $('#docForm'); if (!f) return;
  f.reset(); docMsg(''); docKindUi();
  /* ein ungeklärter Vorgang bleibt nur im selben Bestand erhalten (Wiederholung ohne Doppel), aus einem früheren Bestand nie */
  if (docOp && (docOp.state !== 'unclear' || docOp.epoch !== (S.epoch || ''))) docOp = null;
  f.dataset.epoch = S.epoch || '';
  drafts.mark('doc');
}
/* Liste der Unterlagen ändern: frisch gelesener Stand, Prüfung im Speicher (guard), bei einer Änderung aus einem anderen
   Fenster dieselbe Änderung auf den neuen Stand anwenden. change(list) → {list} | {same} | {err} */
async function docsWrite(bid, change, files, epoch){
  for (let i = 0; i < 3; i++) {
    const raw = store.peek('bikes', bid); if (!raw) return {r: 'gone'};
    const cur = Array.isArray(raw.docs) ? raw.docs : null;
    const res = change(clone(cur || []));
    if (res.err) return {r: 'err', err: res.err};
    if (res.same) return {r: 'ok', same: true};
    const r = await flow(() => store.commitR([{coll: 'bikes', id: bid, patch: {docs: res.list.length ? res.list : null}, guard: {docs: cur}}], files, 'unterlagen', {epoch}));
    if (r === 'ok') return {r: 'ok'};
    if (r === 'fail' && S.lastErr && S.lastErr.code === 'changed') { await store.reloadAll().catch(() => {}); continue; }
    return {r, e: S.lastErr};
  }
  return {r: 'conflict'};
}
const failMsg = o => o.r === 'conflict' ? 'Die Unterlagen ändern sich gerade laufend in einem anderen Fenster. Es wurde nichts gespeichert; versuch es gleich noch einmal.'
  : o.r === 'gone' ? 'Dieses Fahrzeug gibt es nicht mehr. Es wurde nichts gespeichert.'
  : o.e && o.e.code === 'stale' ? 'Die Daten wurden inzwischen ersetzt (z. B. eine Sicherung eingespielt). Es wurde nichts gespeichert.'
  : o.r === 'unclear' ? 'Unklar, ob gespeichert wurde. Tipp noch einmal auf „Hinzufügen“: Racebook sieht zuerst nach, es entsteht nichts doppelt.'
  : errText(o.e) + ' Es wurde nichts gespeichert.';
export async function submitDoc(busy){
  const f = $('#docForm');
  if (staleForm(f, () => { docOp = null; resetDocForm(); }, 'docsDetails')) return true;
  const b = S.bikes[f.dataset.bike] || curBike();
  if (!b) { toast('Dieses Fahrzeug gibt es nicht mehr.'); return true; }
  if (docBusy) { toast('Einen Moment, die Unterlage wird gerade gespeichert.'); return true; }
  const kind = $('#docKind').value === 'link' ? 'link' : 'file';
  const file = kind === 'file' ? ($('#docFile').files && $('#docFile').files[0]) || null : null;
  const url = kind === 'link' ? safeUrl($('#docUrl').value) : '';
  if (kind === 'link' && !url) throw new VErr($('#docUrl'), 'Der Link muss mit https:// beginnen.');
  if (kind === 'file' && !file) throw new VErr($('#docFile'), 'Wähl eine Datei (PDF oder Bild).');
  let name = str($('#docName').value).slice(0, DOC_NAME_MAX);
  if (!name) name = kind === 'file' ? String(file.name || 'Datei').slice(0, DOC_NAME_MAX) : (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return 'Link'; } })();
  const log = $('#docLog').value || '';
  const sig = canon([b.id, kind, name, url, log, file ? file.name + ':' + file.size + ':' + file.lastModified : '']);
  /* Wiederholung nach unklarem Ergebnis: dieselbe Unterlage (gleiche Kennung und Datei), nichts doppelt */
  const ep = f.dataset.epoch || S.epoch || '';   /* Bestand, in dem das Formular geöffnet wurde */
  if (!docOp || docOp.sig !== sig || docOp.bike !== b.id || docOp.epoch !== ep) docOp = {bike: b.id, sig, doc: null, files: null, epoch: ep, state: 'new'};
  const op = docOp;
  busy(true); docBusy = true; R.renderAll();
  try {
    if (!op.doc) {
      const id = 'd' + uid(), added = Date.now();
      if (kind === 'link') op.doc = {id, kind, name, url, log, added};
      else {
        const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        try {
          if (pdf) { const rec = await makePdf(file); op.files = [rec]; op.doc = {id, kind, name, fileId: rec.id, thumbId: '', type: 'application/pdf', size: rec.size, log, added}; }
          else { const m = await makePhoto(file); op.files = m.files; op.doc = {id, kind, name, fileId: m.photo.id, thumbId: m.photo.thumbId || '', type: m.files[0].type, size: m.files[0].size, log, added}; }
        } catch (e) { docOp = null; docMsg(e && e.code === 'too_big' ? 'Die Datei ist größer als 40 MB. Füg stattdessen einen Link ein.' : e && e.code === 'not_pdf' ? 'Das ist keine PDF-Datei.' : 'Die Datei konnte nicht gelesen werden. Es wurde nichts gespeichert.'); return true; }
      }
      op.doc = canonDoc('bikes', {brand: 'x', docs: [op.doc]}).docs[0];
    }
    const doc = op.doc;
    const o = await docsWrite(b.id, list => list.some(d => d.id === doc.id) ? {same: true} : list.length >= MAX_DOCS ? {err: 'full'} : {list: list.concat([doc])}, op.files, op.epoch);
    if (o.r === 'ok') { docOp = null; resetDocForm(); $('#docsDetails').open = false; toast(o.same ? 'Die Unterlage war schon gespeichert.' : 'Unterlage gespeichert.'); return true; }
    if (o.r === 'err') { docOp = null; if (op.files) cleanupFiles(op.files.map(x => x.id)); docMsg('Ein Fahrzeug kann höchstens ' + MAX_DOCS + ' eigene Unterlagen haben. Entferne zuerst eine andere; deine Eingabe bleibt stehen.'); return true; }
    if (o.r === 'unclear') { op.state = 'unclear'; docMsg(failMsg(o)); return true; }
    docOp = null; if (op.files) cleanupFiles(op.files.map(x => x.id));
    docMsg(failMsg(o) + ' Deine Eingabe bleibt stehen.');
    return true;
  } finally { docBusy = false; R.renderAll(); }
}
async function delDoc(id){
  const b = curBike(); if (!b) return;
  const before = (b.docs || []).find(d => d.id === id);
  docBusy = true; R.renderAll();
  let o;
  try { o = await docsWrite(b.id, list => list.some(d => d.id === id) ? {list: list.filter(d => d.id !== id)} : {err: 'gone'}, null, S.epoch || ''); }
  finally { docBusy = false; R.renderAll(); }
  if (o.r === 'ok') { if (before && before.kind === 'file') cleanupFiles([before.fileId, before.thumbId].filter(Boolean)); toast('„' + (before ? before.name : 'Unterlage') + '“ entfernt.'); return; }
  if (o.r === 'err') { toast('Diese Unterlage wurde schon entfernt (in einem anderen Fenster). Hier steht jetzt der aktuelle Stand.'); return; }
  toast(failMsg(o).replace('„Hinzufügen“', '„Entfernen“'));
}

/* ---------- Besondere Einträge der Historie ---------- */
export function renderEvents(b){
  const u = U(b), kind = $('#evKind').value;
  $$('#evForm [data-ev]').forEach(el => { el.hidden = el.dataset.ev !== kind; });
  $('#evOldLbl').textContent = 'Stand alter Motor (' + u + ')'; $('#evNewLbl').textContent = 'Stand neuer Motor (' + u + ')'; $('#evKmLbl').textContent = 'Stand des Fahrzeugs (' + u + ', optional)';
  $('#evHint').textContent = kind === 'engine'
    ? 'Die Stände gehören zu den Motoren, nicht zum Zähler des Fahrzeugs. Ein Motortausch setzt weder die Laufleistung noch Reifen, Teile oder Wartungen zurück.'
    : 'Nur Datum, Stand und – wenn du willst – ein Name. Keine Adresse oder weiteren Daten. Der Stand ist nur eine Angabe im Eintrag und ändert den Zählerstand nicht.';
  if (!$('#evDate').value) $('#evDate').value = todayISO();
  $('#evDate').max = todayISO();
  const f = $('#evForm'); if (f.dataset.bike !== b.id) { resetEvent(); f.dataset.bike = b.id; f.dataset.epoch = S.epoch || ''; }
}
export function resetEvent(){
  const f = $('#evForm'); if (!f) return;
  f.reset(); $('#evDate').value = todayISO(); const m = $('#evMsg'); m.hidden = true; m.textContent = '';
  $$('#evForm [data-ev]').forEach(el => { el.hidden = el.dataset.ev !== 'engine'; });
  f.dataset.epoch = S.epoch || '';
  bumpGen('evForm'); drafts.mark('event');
}
export async function submitEvent(busy){
  const f = $('#evForm');
  if (staleForm(f, () => { parkOp('evForm'); resetEvent(); }, 'evDetails')) return true;
  const b = S.bikes[f.dataset.bike] || curBike();
  if (!b) { toast('Dieses Fahrzeug gibt es nicht mehr.'); return true; }
  const lim = LIM[U(b)].cnt, ev = $('#evKind').value === 'owner' ? 'owner' : 'engine';
  const date = fieldDate('evDate', 'Datum', {req: true});
  const d = {bike: b.id, kind: 'event', ev, date, note: str($('#evNote').value).slice(0, 4000), tasks: [], taskNames: [], at: null};
  if (ev === 'engine') {
    d.engOld = fieldNum('evOld', 'Stand alter Motor', {min: 0, max: lim}); d.engNew = fieldNum('evNew', 'Stand neuer Motor', {min: 0, max: lim});
    d.by = str($('#evBy').value).slice(0, BY_MAX);
  } else { d.km = fieldNum('evKm', 'Stand', {min: 0, max: lim}); d.name = str($('#evName').value).slice(0, OWNER_MAX); }
  const o = opFor('evForm', b.id, 'log', null, canon(d)); if (o.saving) return true;
  const g = S.gen.evForm || 0;
  if (!o.payload) { o.payload = canonDoc('log', Object.assign({}, d, {created: o.created})); o.label = evName(ev); }
  busy(true);
  const r = await execOp('evForm', o, () => store.sSetR('log', o.op, o.payload, null, {epoch: o.epoch}));
  if (r === 'ok') { if ((S.gen.evForm || 0) === g) { resetEvent(); $('#evDetails').open = false; } toast(evName(ev) + ' eingetragen.'); }
  return true;
}
/* Eintrag der Historie für ein Ereignis (Anzeige) */
export function eventHTML(l, b){
  const u = U(b), num = v => v == null ? 'unbekannt' : fmt(v, 2) + ' ' + u;
  if (l.ev === 'wheels' || l.ev === 'tyres') {   /* ab 1.18.0 (Teil 2): Radwechsel, neue Reifen */
    const x = ty.eventLines(l, b);
    return '<div class="entry event"><div><div class="entry-date">' + fmtDate(l.date) + '</div></div>'
      + '<div class="entry-body"><span class="kind">' + esc(evName(l.ev)) + '</span><div class="entry-title">' + esc(x.title) + '</div>'
      + (x.sub ? '<div class="hint">' + esc(x.sub) + '</div>' : '')
      + x.worn.map(w => '<div class="ty-old"><span class="hint">Zustand bisher ' + esc(w.label) + ':</span> ' + ty.wearHTML(w.t, b, false) + '</div>').join('')
      + (l.by ? '<div class="hint">Durchgeführt von: ' + esc(l.by) + '</div>' : '')
      + (l.note ? '<div class="entry-note">' + esc(l.note) + '</div>' : '')
      + '<div class="hint">' + esc(x.hint) + '</div>'
      + '<div class="entry-foot"><span></span><button class="mini" type="button" data-del="log/' + esc(l.id) + '" data-arm="Löschen?">Löschen</button></div></div></div>';
  }
  const lines = l.ev === 'engine' ? ['Alter Motor: ' + num(l.engOld), 'neuer Motor: ' + num(l.engNew)].join(', ') : [l.km != null ? 'Stand ' + num(l.km) : '', l.name ? 'Name: ' + l.name : ''].filter(Boolean).join(', ');
  return '<div class="entry event"><div><div class="entry-date">' + fmtDate(l.date) + '</div></div>'
    + '<div class="entry-body"><span class="kind">' + esc(evName(l.ev)) + '</span>'
    + (lines ? '<div class="entry-title">' + esc(lines) + '</div>' : '')
    + (l.by ? '<div class="hint">Durchgeführt von: ' + esc(l.by) + '</div>' : '')
    + (l.note ? '<div class="entry-note">' + esc(l.note) + '</div>' : '')
    + (l.ev === 'engine' ? '<div class="hint">Laufleistung, Reifen, Teile und Wartungen bleiben unverändert.</div>' : '')
    + '<div class="entry-foot"><span></span><button class="mini" type="button" data-del="log/' + esc(l.id) + '" data-arm="Löschen?">Löschen</button></div></div></div>';
}

/* ---------- Ereignisse ---------- */
export async function onClick(t){
  if (t.dataset && t.dataset.docdel) { if (!arm(t)) return true; await delDoc(t.dataset.docdel); return true; }
  return false;
}
export function onChange(t){
  if (t.id === 'docKind') { docKindUi(); return true; }
  if (t.id === 'evKind') { const b = curBike(); if (b) renderEvents(b); return true; }
  if (t.id === 'docFile' && t.files && t.files[0] && !str($('#docName').value)) { $('#docName').value = String(t.files[0].name || '').replace(/\.[a-z0-9]{2,4}$/i, '').slice(0, DOC_NAME_MAX); }
  return false;
}
export function register(show){
  drafts.register({key: 'doc', label: 'Unterlage hinzufügen', root: () => $('#docForm'), isOpen: () => $('#docsDetails').open,
    save: async () => { const f = $('#docForm'); if (!f) return true; await R.submitForm(f); return !$('#docsDetails').open; }, discard: () => { docOp = null; resetDocForm(); }, reveal: show('manual', 'docsDetails', 'docsDetails')});
  drafts.register({key: 'event', label: 'Besonderer Eintrag', root: () => $('#evForm'), isOpen: () => $('#evDetails').open,
    save: async () => { const f = $('#evForm'); if (!f) return true; await R.submitForm(f); return !$('#evDetails').open; }, discard: () => { parkOp('evForm'); resetEvent(); }, reveal: show('log', 'evDetails', 'evDetails')});
}
export {svcName, nu};
