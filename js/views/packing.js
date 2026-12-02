/* Racebook – Seite „Packliste“ (ab 1.16.0, Issue #32). Adresse #/packliste; erreichbar unter „Mehr“ in der Gruppe Racebook
   (wie Lager, Auswertung und Strecken; kein neuer Platz in der Leiste). Eine Liste für alle Motorräder, Inhalt und Regeln in
   ../packing.js. Bedienung wie „Vor der Fahrt“: Häkchen setzen und wieder entfernen, „Alle Häkchen zurücksetzen“; dazu eigene
   Gegenstände als Freitext und „Löschen“ je Eintrag (zweimal tippen: „Wirklich löschen?“). Anders als „Vor der Fahrt“ gelten die
   Häkchen nicht nur für einen Tag: sie bleiben gespeichert, bis sie zurückgesetzt oder abgewählt werden.
   Jede Änderung wird sofort gespeichert, atomar und nur auf dem gerade gespeicherten Stand:
   - Der gespeicherte Stand wird frisch gelesen, die Änderung darauf angewendet und nur geschrieben, wenn er beim Schreiben noch
     derselbe ist (expectMeta) und der Bestand nicht inzwischen ersetzt wurde (epoch). Hat ein anderes Fenster dazwischen etwas
     geändert, wird neu gelesen und dieselbe Änderung auf den neuen Stand angewendet; fremde Einträge und Häkchen bleiben.
   - Abhaken setzt den gewünschten Zustand (nicht „umschalten“); ist er dort schon so, wird nichts geschrieben. Ein in einem anderen
     Fenster gelöschter Eintrag wird nicht wieder angelegt.
   - „Alle Häkchen zurücksetzen“ nur, wenn die Häkchen noch dieselben sind wie angezeigt; sonst neuer Stand mit Hinweis.
   - Fehler beim Speichern: sichtbare Meldung, die Eingabe im Feld bleibt stehen. Ungeklärtes Ergebnis: neu lesen und nachsehen,
     ob die Änderung angekommen ist.
   Der Text im Feld „Gegenstand hinzufügen“ ist ein Entwurf (./drafts.js): Wer mit eingegebenem Text die Seite verlässt, wird gefragt. */
import {S} from '../state.js';
import * as DB from '../db.js';
import * as drafts from '../drafts.js';
import * as P from '../packing.js';
import {$, toast, errText, arm} from '../ui.js';
import {flow} from '../ops.js';
import {esc, canon, uid} from '../util.js';
import {R} from '../registry.js';

let busy = false, msg = '';
const T = () => (typeof window !== 'undefined' && window.__T) || null;

export async function refreshPacking(){ if (DB.isOpen()) S.packing = (await DB.getMeta('packing')) || null; }
export const itemsNow = () => P.itemsOf(S.packing);
/* Bestand ersetzt (Sicherung eingespielt, anderes Fenster): eingegebener Text und Meldung gehören zum alten Bestand */
export function resetEditor(){ const n = $('#packNew'); if (n) n.value = ''; msg = ''; drafts.mark('packing'); }
export const hasInput = () => { const n = $('#packNew'); return !!(n && n.value.trim()); };

export function renderPacking(){
  if (S.mode !== 'ready') return;
  const list = itemsNow(), box = $('#packList'); if (!box) return;
  const html = list.length
    ? '<ul class="pack-list" id="packItems">' + list.map(it => '<li class="pack-row' + (it.done ? ' done' : '') + '" data-packrow="' + esc(it.id) + '">'
      + '<label class="check' + (it.done ? ' done' : '') + '"><input type="checkbox" data-pack="' + esc(it.id) + '"' + (it.done ? ' checked' : '') + (busy ? ' disabled' : '') + '><span>' + esc(it.name) + '</span></label>'
      + '<button class="mini" type="button" data-packdel="' + esc(it.id) + '" data-arm="Wirklich löschen?" aria-label="' + esc('„' + it.name + '“ löschen') + '"' + (busy ? ' disabled' : '') + '>Löschen</button></li>').join('') + '</ul>'
    : '<p class="hint" id="packEmpty">Die Packliste ist leer. Unten kannst du Gegenstände hinzufügen.</p>';
  if (box.dataset.v !== html) { box.innerHTML = html; box.dataset.v = html; }
  $('#packCount').textContent = P.countText(list);
  const m = $('#packMsg'); m.hidden = !msg; m.textContent = msg;
  $('#packReset').disabled = busy || !list.some(x => x.done);
  $('#packAdd').disabled = busy;
}

/* Gemeinsamer Schreibvorgang. change(items) → {items} | {err} | {same}. Ergebnis {r: 'ok'|'same'|'err'|'fail'|'conflict', res, e} */
async function write(change){
  const ep = S.epoch || '';
  for (let i = 0; i < 3; i++) {
    let cur;
    try { cur = (await DB.getMeta('packing')) || null; } catch (e) { return {r: 'fail', e}; }
    /* Testfall „anderes Fenster speichert dazwischen“: nach dem Lesen kurz warten (nur mit window.__T.packHoldMs) */
    const t = T(); if (t && t.packHoldMs) await new Promise(res => setTimeout(res, t.packHoldMs));
    const res = change(P.itemsOf(cur));
    if (res.err) { S.packing = cur; return {r: 'err', res}; }
    const rec = res.same ? cur : P.packRecord(res.items);
    if (res.same || canon(rec) === canon(cur)) { S.packing = cur; return {r: 'same', res}; }
    const op = rec ? {store: 'meta', type: 'put', value: rec} : {store: 'meta', type: 'del', id: 'packing'};
    try {
      await flow(() => DB.commit([op], {epoch: ep, bump: true, expectMeta: {k: 'packing', value: cur}}));
      /* Testfall „gespeichert, aber die Antwort geht verloren“ (nur mit window.__T.packLost) */
      if (t && t.packLost) { t.packLost = false; throw {code: 'timeout', message: 'Test: Antwort verloren'}; }
      S.packing = rec; return {r: 'ok', res};
    } catch (e) {
      if (e && e.code === 'changed') continue;
      /* Ungeklärt oder abgewiesen: nachsehen, was jetzt gespeichert ist; nichts als gespeichert melden, was nicht da ist */
      let now;
      try { now = (await DB.getMeta('packing')) || null; } catch (_) { return {r: 'fail', e}; }
      S.packing = now;
      if (e && e.code !== 'stale' && canon(now) === canon(rec)) return {r: 'ok', res};
      return {r: 'fail', e};
    }
  }
  return {r: 'conflict'};
}
/* Läuft schon eine Änderung, wartet die nächste nicht still: sie wird abgelehnt und so gemeldet */
async function run(change){
  if (busy) { toast('Einen Moment, die Packliste wird gerade gespeichert.'); return {r: 'busy'}; }
  busy = true; renderPacking();
  try { return await write(change); }
  finally { busy = false; R.renderAll(); }
}
const failText = o => o.r === 'conflict' ? 'Die Packliste ändert sich gerade laufend in einem anderen Fenster. Es wurde nichts geändert; versuch es gleich noch einmal.'
  : o.e && o.e.code === 'stale' ? 'Die Daten wurden inzwischen ersetzt (z. B. eine Sicherung eingespielt). Es wurde nichts geändert; hier steht jetzt der neue Stand.'
  : errText(o.e) + ' Es wurde nichts geändert.';
const gone = name => (name ? 'Der Eintrag „' + name + '“' : 'Dieser Eintrag') + ' steht nicht mehr in der Packliste; er wurde in einem anderen Fenster gelöscht. Hier steht jetzt der aktuelle Stand.';

async function setItem(id, done){
  const before = itemsNow().find(x => x.id === id);
  const o = await run(items => P.setDone(items, id, done));
  if (o.r === 'busy') { renderPacking(); return; }
  if (o.r === 'ok' || o.r === 'same') { msg = ''; renderPacking(); focusRow(id, 'input'); return; }
  msg = o.r === 'err' && o.res.err === 'gone' ? gone(before && before.name) : failText(o);
  renderPacking(); toast(msg);
}
async function delItem(id){
  const before = itemsNow().find(x => x.id === id), list = itemsNow(), at = list.findIndex(x => x.id === id);
  const o = await run(items => P.removeItem(items, id));
  if (o.r === 'busy') return;
  if (o.r === 'ok') {
    msg = ''; renderPacking(); toast('„' + o.res.item.name + '“ gelöscht.');
    /* Fokus auf den nächsten Eintrag (oder das Feld), damit es mit der Tastatur weitergeht */
    const rest = itemsNow(), next = rest[Math.min(at, rest.length - 1)];
    if (next) focusRow(next.id, '[data-packdel]'); else { const n = $('#packNew'); if (n) n.focus(); }
    return;
  }
  msg = o.r === 'err' && o.res.err === 'gone' ? gone(before && before.name) : failText(o);
  renderPacking(); toast(msg);
}
async function resetAll(){
  const shown = P.doneIds(itemsNow()).sort();
  if (!shown.length) { toast('Es ist nichts abgehakt.'); return; }
  const o = await run(items => canon(P.doneIds(items).sort()) !== canon(shown) ? {err: 'moved'} : P.resetDone(items));
  if (o.r === 'busy') return;
  if (o.r === 'ok' || o.r === 'same') { msg = ''; renderPacking(); toast('Alle Häkchen zurückgesetzt. Die Einträge bleiben in der Liste.'); return; }
  msg = o.r === 'err' && o.res.err === 'moved'
    ? 'In einem anderen Fenster wurde inzwischen etwas abgehakt oder abgewählt. Es wurde nichts zurückgesetzt; hier steht jetzt der aktuelle Stand. Tipp erneut auf „Alle Häkchen zurücksetzen“, wenn du alle zurücksetzen willst.'
    : failText(o);
  renderPacking(); toast(msg);
}
/* Ergebnis: true = hinzugefügt (oder nichts eingegeben), false = nicht gespeichert, Text bleibt im Feld */
export async function addFromForm(){
  const n = $('#packNew'); if (!n) return true;
  const text = n.value;
  if (!P.normName(text)) { n.value = ''; drafts.mark('packing'); if (text) toast('Gib einen Gegenstand ein.'); return true; }
  const o = await run(items => P.addItem(items, text, 'u' + uid()));
  if (o.r === 'busy') return false;
  if (o.r === 'ok') {
    msg = '';
    if (n.value === text) n.value = '';
    drafts.mark('packing'); renderPacking(); toast('„' + o.res.item.name + '“ hinzugefügt.');
    n.focus(); return true;
  }
  const e = o.r === 'err' ? o.res.err : '';
  msg = e === 'dup' ? '„' + o.res.item.name + '“ steht schon in der Packliste. Es wurde nichts doppelt angelegt.'
    : e === 'full' ? 'Die Packliste kann höchstens ' + P.PACK_MAX + ' Einträge haben. Lösch zuerst einen anderen; dein Text bleibt im Feld.'
    : e === 'long' ? 'Ein Eintrag kann höchstens ' + P.NAME_MAX + ' Zeichen haben.'
    : failText(o) + ' Dein Text bleibt im Feld.';
  renderPacking(); toast(msg); n.focus();
  return false;
}
function focusRow(id, sel){
  const row = document.querySelector('[data-packrow="' + CSS.escape(id) + '"]'), el = row && row.querySelector(sel);
  if (el && document.activeElement !== el && (document.activeElement === document.body || !document.activeElement || document.activeElement.closest('#packList'))) el.focus();
}

export async function onClick(t){
  if (!t.closest || !t.closest('#v-packing')) return false;
  if (t.dataset.packdel) { if (!arm(t)) return true; await delItem(t.dataset.packdel); return true; }
  if (t.id === 'packReset') { await resetAll(); return true; }
  return false;
}
export function onChange(t){
  if (!t.dataset || t.dataset.pack == null) return false;
  const want = !!t.checked;
  t.checked = !want;   /* Anzeige erst nach dem Speichern */
  setItem(t.dataset.pack, want);
  return true;
}
export function register(){
  drafts.register({key: 'packing', label: 'Packliste (eingegebener Gegenstand)', root: () => $('#packForm'),
    save: addFromForm, discard: () => { const n = $('#packNew'); if (n) n.value = ''; }, reveal: () => R.navigate({page: 'packing'})});
}
