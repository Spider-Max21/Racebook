/* Racebook – Daten & Sicherung: Sicherung erstellen und einspielen, Sicherheitskopie, Übernahme der
   bisherigen Version, Speicherzustand, Darstellung, App-Version.
   Ab 1.10.0 (Issue #18): automatische Wiederherstellungspunkte auf diesem Gerät (points.js) getrennt von der Sicherung
   außerhalb der App; Einrichtung (dauerhaft speichern) in derselben Karte. */
import {esc, fmtDate, fmt} from '../util.js';
import {S, COLLS, allLoaded, lsGet, lsSet, bikeList} from '../state.js';
import * as DB from '../db.js';
import * as store from '../store.js';
import {buildBackup, markBackup, readBackupFile, readJsonBackup, applyDraft, restoreSnapshot, snapshotInfo,
  readV8Local, removeV8Local, countText, fmtWhen, APP_VERSION} from '../backup.js';
import {sweepOrphans, waitIdle, cleanupFiles, payloadFiles} from '../ops.js';
import {$, toast, errText, arm, fmtSize, icon} from '../ui.js';
import {R} from '../registry.js';
import * as ocr from '../ocr.js';
import {listPoints, restorePoint} from '../points.js';
import * as filebk from '../filebackup.js';

const SRC = {zip: 'ZIP-Sicherung von Racebook', v8: 'Sicherung aus der bisherigen Racebook-App (JSON)', 'v8-local': 'bisherige Racebook-Version auf diesem Gerät'};

/* Verwaltungsdaten neu lesen (Änderungszähler, letzte Sicherung, Sicherheitskopie, Übernahme) */
export async function refreshMeta(){
  if (!DB.isOpen()) return;
  try {
    const [info, backup, mig, last] = await Promise.all([DB.getMeta('info'), DB.getMeta('backup'), DB.getMeta('migration'), DB.getMeta('lastImport')]);
    S.changeSeq = info ? info.changeSeq || 0 : 0;
    /* Eine Sicherung zählt nur für den Bestand, aus dem sie stammt */
    const mine = !backup || !backup.epoch || backup.epoch === (S.epoch || '');
    S.backup = mine ? backup : null; S.backupForeign = !mine;
    S.migration = mig; S.lastImport = last;
    S.snapshot = await snapshotInfo();
    if (R.route && R.route.page === 'data') S.points = await listPoints();
  } catch (e) {}
}
/* ab 1.10.0: Wiederherstellungspunkte für die Anzeige neu lesen. Ergebnis: true, wenn sich gegenüber der zuletzt gezeigten
   Karte etwas geändert hat (nur dann neu zeichnen; ein Lauf ohne neuen Punkt ändert die Seite nicht) */
let pointsShown = '';
const pointsSig = () => JSON.stringify([S.points || null, S.pointRun || null, S.snapshot || null, S.epoch || '', S.changeSeq || 0, S.fileBk || null, S.backup || null]);
export const pointsDirty = () => pointsSig() !== pointsShown;
export async function refreshPoints(){
  if (!DB.isOpen()) return false;
  try { S.points = await listPoints(); } catch (e) {}
  return pointsDirty();
}
export async function refreshStorage(){
  try {
    S.estimate = await DB.estimate();
    S.persisted = await DB.persisted();
    const files = DB.isOpen() ? await DB.getAll('files') : [];
    S.fileStats = {count: files.length, size: files.reduce((a, f) => a + (f.blob ? f.blob.size : 0), 0)};
  } catch (e) {}
}

function backupStatus(){
  const b = S.backup, n = (S.changeSeq || 0) - (b ? b.seq || 0 : 0);
  if (!b) return S.backupForeign
    ? '<p><b>Für den jetzigen Stand gibt es noch keine Sicherung.</b> Die letzte Sicherung stammt aus dem Stand vor dem letzten Einspielen oder Wiederherstellen.</p>'
    : '<p><b>Noch keine Sicherung erstellt.</b> Alle Daten liegen nur in diesem Browser auf diesem Gerät.</p>';
  const how = b.how === 'share' ? 'zum Teilen übergeben' : b.how === 'import' ? 'aus dieser Sicherung eingespielt' : b.how === 'file' ? 'automatisch in die gewählte Datei geschrieben und geprüft' : 'zum Herunterladen übergeben';
  return '<dl class="kv"><dt>Letzte Sicherung</dt><dd>' + esc(fmtWhen(b.at)) + '</dd><dt>Datei</dt><dd>' + esc(b.name || '–') + (b.size ? ' (' + fmtSize(b.size) + ')' : '') + '</dd><dt>Vorgang</dt><dd>' + how + '</dd>'
    + '<dt>Seitdem</dt><dd>' + (n > 0 ? '<b class="txt-warn">' + n + (n === 1 ? ' Änderung' : ' Änderungen') + '</b>' : 'keine Änderungen') + '</dd></dl>'
    + (b.how === 'file' ? '<p class="hint">Racebook hat die Datei nach dem Schreiben zurückgelesen und vollständig geprüft. Ob sie auch außerhalb dieses Geräts liegt, zum Beispiel in einem Cloud-Ordner, hängt von der gewählten Ablage ab.</p>'
      : '<p class="hint">Racebook weiß nur, dass die Datei erstellt wurde. Ob sie noch in deinen Downloads, deiner Cloud oder auf dem PC liegt, kann die App nicht prüfen.</p>');
}
/* ab 1.10.0 (Issue #18): automatische Wiederherstellungspunkte auf diesem Gerät */
const POINT_ERR = {quota_exceeded: 'Der Speicher auf diesem Gerät ist voll.', aborted: 'Der Schreibvorgang wurde unterbrochen.', closed: 'Der Speicher war gerade nicht erreichbar.'};
function pointsHTML(){
  const ps = S.points || [], ok = ps.filter(p => p.ok), last = ok[0], broken = ps.length - ok.length, run = S.pointRun;
  const cur = p => p.epoch === (S.epoch || '') && p.changeSeq === (S.changeSeq || 0);
  let h = '<div class="bk-part" id="pointsBox"><h3>Automatisch auf diesem Gerät</h3>';
  h += last ? '<p id="pointStatus">Letzter Wiederherstellungspunkt: <b>' + esc(fmtWhen(last.created)) + '</b>, geprüft' + (cur(last) ? ', entspricht dem jetzigen Stand' : '') + '. ' + (ok.length === 1 ? 'Ein Punkt' : ok.length + ' Punkte') + ' vorhanden.</p>'
    : '<p id="pointStatus">Noch kein Wiederherstellungspunkt. Racebook legt ihn nach der nächsten gespeicherten Änderung automatisch an.</p>';
  /* ab Prüfbefund PR #24: fehlten beim Anlegen schon Fotos oder PDFs, ist der Punkt unvollständig – offen sagen, den letzten vollständigen nennen */
  if (last && last.missing) {
    const full = ok.find(p => !p.missing);
    h += '<p class="warnbox" id="pointIncomplete"><b>Der letzte Punkt ist unvollständig:</b> ' + (last.missing === 1 ? 'Ein Foto oder PDF fehlte' : last.missing + ' Fotos oder PDFs fehlten') + ' beim Anlegen schon im Speicher und ' + (last.missing === 1 ? 'ist' : 'sind') + ' darin nicht enthalten. '
      + (full ? 'Letzter vollständiger Punkt: ' + esc(fmtWhen(full.created)) + '. Unvollständige Punkte verdrängen keine vollständigen.' : 'Es gibt keinen vollständigen Punkt.') + '</p>';
  }
  if (run && (run.result === 'error' || run.result === 'bad') && (!last || run.at > last.created))
    h += '<p class="warnbox" id="pointFail"><b>Der letzte automatische Punkt (' + esc(fmtWhen(run.at)) + ') wurde nicht angelegt:</b> ' + esc(run.result === 'bad' ? 'Beim Nachprüfen gab es eine Abweichung. ' + (run.reason || '') : (POINT_ERR[run.code] || errText({code: run.code})))
      + (last ? ' Der vorherige geprüfte Punkt bleibt erhalten.' : '') + ' Deine Daten selbst sind davon nicht betroffen.</p>';
  if (broken) h += '<p class="warnbox">' + (broken === 1 ? 'Ein Punkt ist beschädigt und wird' : broken + ' Punkte sind beschädigt und werden') + ' nicht verwendet.</p>';
  h += '<p class="hint">Hilft bei versehentlichem Löschen oder falschem Einspielen. Racebook behält die drei neuesten Punkte und je Tag der letzten 7 Tage den letzten. Die Punkte liegen im selben Browserspeicher wie deine Daten: Löschst du die Website-Daten, entfernst die App oder wechselst das Handy, sind sie mit weg. Dafür ist die Sicherung außerhalb der App da.</p>';
  if (ok.length) h += '<details id="pointDetails"' + (S.pointsOpen ? ' open' : '') + '><summary>Wiederherstellen …</summary><ul class="plist" id="pointList">'
    + ok.map(p => '<li><p><b>' + esc(fmtWhen(p.created)) + '</b>' + (cur(p) ? ' (jetziger Stand)' : p.epoch !== (S.epoch || '') ? ' (vor dem letzten Ersetzen)' : '') + '<br>' + esc(countText(p.counts)) + ', ' + p.files + (p.files === 1 ? ' Datei' : ' Dateien')
      + (p.bikes.length ? '<br>' + esc(p.bikes.join('; ')) : '') + (p.missing ? '<br><span class="txt-warn">Unvollständig: ' + (p.missing === 1 ? 'ein Foto oder PDF fehlte' : p.missing + ' Fotos oder PDFs fehlten') + ' schon beim Anlegen.</span>' : '') + '</p><div class="row"><button class="mini" type="button" data-pointrestore="' + esc(p.id) + '" data-arm="Alle Daten durch diesen Stand ersetzen?"' + (S.importBusy ? ' disabled' : '') + '>Diesen Stand wiederherstellen</button></div></li>').join('')
    + '</ul><p class="hint">Dabei werden alle Daten auf diesem Gerät durch den gewählten Stand ersetzt. Der jetzige Stand wird vorher zur Sicherheitskopie, du kannst also zurücktauschen.</p></details>';
  return h + '</div>';
}
/* ab 1.11.0 (Issue #18 Teil 2): Sicherungsdatei außerhalb des App-Speichers, nur wo der Browser selbst in eine gewählte Datei schreiben kann */
/* Sicherbarer Bestand: Motorräder, Lagerartikel oder persönliche Einstellungen (Menübelegung, Lieblingsstrecken, Auswahl der Startseite).
   Ab 1.14.0 überall gleich (Herunterladen, Sicherungsdatei, Einspielen), Prüfbefund P2 in PR #28. */
const hasData = () => bikeList().length > 0 || S.parts.length > 0 || !!S.navigation || !!S.tracks || !!S.dashboard || !!S.packing;   /* ab 1.16.0: Packliste */
const emptyDraft = d => !d.counts.bikes && !d.counts.parts && !d.navigation && !d.tracks && !d.dashboard && !d.packing;
function fileHTML(){
  const f = S.fileBk || {state: filebk.supported() ? 'loading' : 'unsupported'};
  const has = hasData();
  let h = '<div class="bk-file" id="fileBox"><h3>Automatisch in eine Datei</h3>';
  if (f.state === 'unsupported')
    return h + '<p id="fileStatus">Dieser Browser kann nicht selbst in eine Datei schreiben (zum Beispiel Safari auf iPhone und iPad oder Firefox). Nutze „Sicherung herunterladen“ oder „Teilen“ und lege die Datei in deine Cloud oder auf den PC.</p></div>';
  if (f.state === 'loading') return h + '<p class="hint thinking" id="fileStatus">Wird geladen …</p></div>';
  if (f.state === 'off')
    return h + '<p id="fileStatus">Noch nicht eingerichtet.</p><p class="hint">Du wählst einmal, wo die Datei liegen soll, am besten in einem Ordner, der mit deiner Cloud abgeglichen wird. Danach schreibt Racebook nach gespeicherten Änderungen selbst hinein und prüft sie, solange die App offen ist.</p>'
      + '<div class="row"><button class="btn" type="button" id="fileSetup"' + (has ? '' : ' disabled') + '>Datei für automatische Sicherung wählen</button></div></div>';
  const last = f.last, n = last ? (S.changeSeq || 0) - (last.seq || 0) : 0, cur = last && last.epoch === (S.epoch || '');
  const lastTxt = last ? 'Zuletzt geschrieben und geprüft: <b>' + esc(fmtWhen(last.at)) + '</b>' + (last.size ? ' (' + fmtSize(last.size) + ')' : '') + '.' : '';
  if (f.state === 'needs') h += '<p class="warnbox" id="fileStatus"><b>Freigabe nötig:</b> Der Browser hat den Zugriff auf „' + esc(f.name) + '“ zurückgenommen (das tut er meist nach dem Neuladen oder einem Neustart). Bis du ihn wieder freigibst, schreibt Racebook nichts in die Datei. ' + lastTxt + '</p>'
    + '<div class="row"><button class="btn primary" type="button" id="fileRegrant">Wieder freigeben</button></div>';
  else if (f.state === 'denied') h += '<p class="warnbox" id="fileStatus"><b>Zugriff abgelehnt:</b> Racebook darf nicht in „' + esc(f.name) + '“ schreiben. ' + lastTxt + ' Wähle eine andere Datei oder nutze „Sicherung herunterladen“.</p>';
  else if (f.state === 'error' && f.err.code === 'fehlend') h += '<p class="warnbox" id="fileStatus"><b>Nicht in die Datei geschrieben (' + esc(fmtWhen(f.err.at)) + '):</b> Im App-Speicher '
    + (f.err.n === 1 ? 'fehlt ein Foto oder PDF' : 'fehlen ' + esc(String(f.err.n || '')) + ' Fotos oder PDFs') + ', auf die Einträge verweisen. Damit die vollständige Sicherung in „' + esc(f.name) + '“'
    + (last ? ' vom ' + esc(fmtWhen(last.at)) : '') + ' erhalten bleibt, ersetzt Racebook sie nicht durch eine unvollständige. Hol die fehlenden Dateien über eine Sicherung oder einen Wiederherstellungspunkt zurück; '
    + 'für eine unvollständige Sicherung des jetzigen Stands wähle eine andere Datei oder nutze „Sicherung herunterladen“. Es wurde nichts als gesichert vermerkt.</p>';
  else if (f.state === 'error') h += '<p class="warnbox" id="fileStatus"><b>Der letzte Versuch (' + esc(fmtWhen(f.err.at)) + ') hat nicht geklappt:</b> ' + esc(filebk.errText(f.err.code)) + ' '
    + (f.err.code === 'pruefung' ? 'Die Datei ist möglicherweise beschädigt' + (last ? '; die letzte geprüfte Sicherung darin war vom ' + esc(fmtWhen(last.at)) : '') + '. Racebook schreibt sie bei der nächsten Gelegenheit neu. '
      : last ? 'In der Datei steht weiter der Stand vom ' + esc(fmtWhen(last.at)) + '. ' : '') + 'Es wurde nichts als gesichert vermerkt.</p>';
  else if (f.state === 'lost') h += '<p class="warnbox" id="fileStatus"><b>Datei neu wählen:</b> ' + esc(filebk.errText('kennung')) + ' ' + lastTxt + ' Bis dahin schreibt Racebook nichts in eine Datei.</p>';
  else if (f.state === 'partial') h += '<p class="warnbox" id="fileStatus"><b>Unvollständig:</b> In „' + esc(f.name) + '“. ' + lastTxt + ' '
    + (last.missing === 1 ? 'Ein Foto oder PDF fehlte' : esc(String(last.missing)) + ' Fotos oder PDFs fehlten') + ' schon im App-Speicher und ' + (last.missing === 1 ? 'ist' : 'sind') + ' nicht in der Datei. Diese Sicherung gilt nicht als vollständig.</p>';
  else if (f.state === 'pending') h += '<p id="fileStatus">Eingerichtet: „' + esc(f.name) + '“. Die erste Sicherung folgt nach der nächsten gespeicherten Änderung.</p>';
  else h += '<p id="fileStatus">In „' + esc(f.name) + '“. ' + lastTxt + (cur && n > 0 ? ' Seitdem ' + (n === 1 ? 'eine Änderung' : n + ' Änderungen') + '; die Datei wird bald automatisch aktualisiert.' : cur ? ' Entspricht dem jetzigen Stand.' : '') + '</p>';
  h += '<p class="hint">Racebook schreibt nur, solange die App offen ist (nach Änderungen gebündelt, höchstens alle 10 Minuten, und beim Wechsel in den Hintergrund).</p>'
    + '<div class="row">' + (f.state === 'ok' || f.state === 'partial' || f.state === 'error' || f.state === 'pending' ? '<button class="btn" type="button" id="fileNow"' + (has ? '' : ' disabled') + '>Jetzt in die Datei schreiben</button>' : '')
    + '<button class="btn ghost" type="button" id="fileChoose">Andere Datei wählen</button><button class="btn ghost" type="button" id="fileStop" data-arm="Automatische Datei-Sicherung beenden?">Beenden</button></div>';
  return h + '</div>';
}
function setupHTML(){
  const pers = S.persisted === true ? '<b>Dauerhaft speichern:</b> eingerichtet. Der Browser löscht die Daten nicht von selbst.'
    : S.persisted === false ? '<b>Dauerhaft speichern:</b> noch nicht eingerichtet. Bei sehr knappem Speicher darf der Browser die Daten sonst löschen.'
    : '<b>Dauerhaft speichern:</b> wird von diesem Browser nicht unterstützt.';
  return '<div class="bk-part" id="setupBox"><h3>Einrichtung</h3><p id="persistState">' + pers + '</p>'
    + (S.persisted === false ? '<div class="row"><button class="btn" type="button" id="persistBtn">Dauerhaft speichern</button></div><p class="hint">Ob der Browser zustimmt, entscheidet er selbst. Chrome stimmt meist zu, wenn Racebook auf dem Startbildschirm installiert ist.</p>' : '')
    + '<p class="hint">Weitere Freigaben braucht Racebook nicht: Fotos nimmst du über die Kamera- oder Bildauswahl des Geräts auf, ein Mikrofon nutzt Racebook nicht.</p></div>';
}
function previewHTML(d){
  const cur = {}; COLLS.forEach(k => { cur[k] = k === 'bikes' ? bikeList().length : S[k].length; });
  const fileSize = (d.files || []).reduce((a, f) => a + (f.size || 0), 0);
  const empty = emptyDraft(d);
  return '<div class="preview" id="importPreview"><h3>Sicherung prüfen</h3><dl class="kv">'
    + '<dt>Quelle</dt><dd>' + esc(SRC[d.source] || 'Sicherung') + '</dd>'
    + (d.fileName ? '<dt>Datei</dt><dd>' + esc(d.fileName) + '</dd>' : '')
    + (d.exported ? '<dt>Erstellt</dt><dd>' + esc(fmtWhen(Date.parse(d.exported))) + '</dd>' : '')
    + '<dt>Inhalt</dt><dd>' + esc(countText(d.counts)) + '</dd>'
    + '<dt>Motorräder</dt><dd>' + (d.bikes.length ? esc(d.bikes.join('; ')) : '–') + '</dd>'
    + '<dt>Menü</dt><dd>' + (d.navigation ? 'Persönliche Belegung wird übernommen' : 'Standardbelegung') + '</dd>'
    + (d.tracks ? '<dt>Lieblingsstrecken</dt><dd>' + esc(d.tracks.fav.length === 1 ? '1 markierte Strecke' : d.tracks.fav.length + ' markierte Strecken') + '</dd>' : '')   /* ab 1.13.0 */
    + (d.dashboard ? '<dt>Startseite</dt><dd>Persönliche Auswahl wird übernommen</dd>' : '')   /* ab 1.14.0 */
    + (d.packing ? '<dt>Packliste</dt><dd>' + esc(d.packing.items.length === 1 ? '1 Eintrag' : d.packing.items.length + ' Einträge') + ', ' + esc(d.packing.items.filter(x => x.done).length + ' abgehakt') + '</dd>' : '')   /* ab 1.16.0 */
    + '<dt>Dateien</dt><dd>' + (d.files || []).length + (fileSize ? ' (' + fmtSize(fileSize) + ')' : '') + '</dd></dl>'
    + (d.orphanCount ? '<p class="warnbox"><b>' + (d.orphanCount === 1 ? 'Ein Eintrag gehört' : d.orphanCount + ' Einträge gehören') + ' zu keinem Motorrad</b> (aus einer früheren Version). Sie werden ohne Motorrad übernommen und danach hier unter „Einträge ohne Motorrad“ zum Zuordnen oder Löschen angezeigt.</p>' : '')
    + (d.missing && d.missing.length ? '<div class="warnbox"><b>Nicht übernommen werden ' + d.missing.length + ' Anhänge:</b><ul class="miss">' + d.missing.map(m => '<li>' + esc(typeof m === 'string' ? m : m.where + ': ' + m.what) + '</li>').join('') + '</ul>'
      + (d.source === 'zip' ? 'Sie fehlten schon beim Erstellen der Sicherung.' : 'Diese Dateien liegen im Speicher der Claude-App und sind nicht in der Sicherung enthalten. Lade sie bei Bedarf hier neu hoch (Fahrzeugdaten → Foto, Handbuch → PDF).') + '</div>' : '')
    + (empty ? '<p class="warnbox"><b>Diese Sicherung enthält keine Motorräder, Lagerartikel oder persönlichen Einstellungen (Menü, Lieblingsstrecken, Startseite, Packliste).</b> Sie wird nicht eingespielt, damit deine Garage nicht geleert wird.</p>'
      : '<p class="warnbox">Die Sicherung ersetzt alle Daten auf diesem Gerät (jetzt: ' + esc(countText(cur)) + '). ' + (cur.bikes ? 'Der jetzige Stand wird vorher als Sicherheitskopie aufbewahrt und lässt sich wiederherstellen.' : 'Die Garage auf diesem Gerät ist leer.') + '</p>')
    + '<div class="row">' + (cur.bikes && !empty ? '<button class="btn" type="button" id="exportBefore">' + icon('save') + 'Aktuellen Stand vorher herunterladen</button>' : '')
    + (empty ? '' : '<button class="btn primary" type="button" id="importDo"' + (S.importBusy ? ' disabled' : '') + '>' + (S.importBusy ? 'Wird eingespielt …' : (d.source === 'v8-local' ? 'Übernehmen' : 'Alle Daten ersetzen')) + '</button>')
    + '<button class="btn ghost" type="button" id="importCancel"' + (S.importBusy ? ' disabled' : '') + '>Abbrechen</button></div></div>';
}
function migrationHTML(){
  const v = S.v8, m = S.migration;
  if (!v) return '';
  if (v.error) return '<section class="card"><h2>Bisherige Version</h2><p class="warnbox">' + esc(v.error) + ' Es wurde nichts übernommen und nichts verändert.</p><div class="row"><button class="btn" type="button" id="v8Raw">Alte Daten als Datei speichern</button></div></section>';
  if (v.empty) return '';
  if (m && m.verified) return '<section class="card"><h2>Bisherige Version</h2><p>Übernommen und geprüft am ' + esc(fmtWhen(m.at)) + ': ' + esc(countText(m.counts || {})) + '.</p><p class="hint">Die alten Daten liegen weiterhin unverändert in diesem Browser. Entferne sie erst, wenn hier alles stimmt. Die bisherige Einzeldatei-Version zeigt danach eine leere Garage.</p><div class="row"><button class="btn" type="button" id="v8Remove" data-arm="Alte Daten wirklich entfernen?">Alte Daten entfernen</button></div></section>';
  return '<section class="card"><h2>Bisherige Version gefunden</h2><p>In diesem Browser liegen Daten der bisherigen Racebook-Version: ' + esc(countText(v.draft.counts)) + '.</p><p class="hint">Sie werden geprüft, als Vorschau gezeigt und erst nach deiner Bestätigung übernommen. Die alten Daten bleiben unverändert erhalten.</p><div class="row"><button class="btn primary" type="button" id="migrateStart2">Prüfen und übernehmen</button></div></section>';
}
/* ---------- Einträge ohne Motorrad (nur aus früheren Versionen) ---------- */
const OC = ['log', 'rides', 'setups', 'defects', 'parts'];
const OC_NAME = {log: 'Logbuch', rides: 'Fahrt', setups: 'Setup', defects: 'Mangel', parts: 'Teil'};
export function orphanList(){
  const has = id => !!S.bikes[id];
  const out = [];
  OC.forEach(c => S[c].forEach(x => { if (c === 'parts' ? (x.bike !== 'both' && x.bike !== 'some' && !has(x.bike)) : !has(x.bike)) out.push({coll: c, doc: x}); }));
  return out;
}
function orphanText(c, d){
  if (c === 'log') return (d.kind === 'reading' ? 'Stand' : d.kind === 'meter' ? 'Zählerwechsel' : d.kind === 'note' ? 'Notiz' : 'Wartung') + ' vom ' + fmtDate(d.date) + (d.at != null ? ', Stand ' + fmt(d.at, 2) : '') + (d.taskNames && d.taskNames.length ? ', ' + d.taskNames.join(', ') : '') + (d.extra ? ', ' + d.extra : '') + (d.title ? ', ' + d.title : '');
  if (c === 'rides') return 'Fahrt vom ' + fmtDate(d.date) + (d.amount != null ? ', Dauer bzw. Strecke ' + fmt(d.amount, 2) + ' (Einheit des früheren Motorrads)' : '') + (d.track ? ', ' + d.track : '') + (d.note ? ', ' + d.note : '');
  if (c === 'setups') return 'Setup ' + (d.track || '');
  if (c === 'defects') return 'Mangel „' + d.title + '“ vom ' + fmtDate(d.date);
  return 'Teil ' + (d.name || '');
}
function orphanHTML(){
  const list = orphanList(); if (!list.length) return '';
  const bikes = bikeList();
  const opts = bikes.map(b => '<option value="' + esc(b.id) + '">' + esc(((b.nickname ? b.nickname + ' – ' : '') + b.brand + ' ' + (b.model || '')).trim() + ' (' + (b.unit === 'km' ? 'km' : 'h') + ')') + '</option>').join('');
  return '<section class="card" id="orphanCard"><h2>Einträge ohne Motorrad</h2><p>' + (list.length === 1 ? 'Ein Eintrag gehört' : list.length + ' Einträge gehören') + ' zu keinem Motorrad mehr. Das kann aus einer früheren Version stammen, in der ein Motorrad entfernt wurde, während ein anderes Fenster noch speicherte. Sie bleiben erhalten und sind in jeder Sicherung, bis du entscheidest.</p>'
    + '<p class="hint">Zahlen werden beim Zuordnen nicht umgerechnet. Ordne Einträge nur einem Motorrad mit derselben Einheit (h oder km) zu.</p>'
    + list.map(({coll, doc}) => { const k = coll + '/' + doc.id, sid = 'ob-' + coll + '-' + doc.id;
      return '<div class="orow"><p><b>' + esc(OC_NAME[coll]) + ':</b> ' + esc(orphanText(coll, doc)) + '</p><div class="row">'
        + (bikes.length ? '<label class="sr" for="' + esc(sid) + '">Motorrad für diesen Eintrag</label><select id="' + esc(sid) + '" data-orphanbike="' + esc(k) + '">' + opts + '</select><button class="mini" type="button" data-orphanmove="' + esc(k) + '">Zuordnen</button>' : '')
        + '<button class="mini" type="button" data-orphandel="' + esc(k) + '" data-arm="Endgültig löschen?">Löschen</button></div></div>'; }).join('')
    + '</section>';
}

function storageHTML(){
  const e = S.estimate, fs = S.fileStats || {count: 0, size: 0};
  const pers = S.persisted === true ? 'Ja. Der Browser löscht die Daten nicht von selbst, auch wenn der Speicher knapp wird.'
    : S.persisted === false ? 'Nein. Bei sehr knappem Speicher darf der Browser die Daten löschen. Installiere die App oder tippe oben unter „Einrichtung“ auf „Dauerhaft speichern“.'
    : 'Unbekannt (vom Browser nicht unterstützt).';
  const pct = e && e.quota ? Math.round(e.usage / e.quota * 1000) / 10 : null;
  return '<section class="card"><h2>Speicher auf diesem Gerät</h2><dl class="kv">'
    + '<dt>Belegt</dt><dd>' + (e ? fmtSize(e.usage) + ' von etwa ' + fmtSize(e.quota) + (pct != null ? ' (' + String(pct).replace('.', ',') + ' %)' : '') : 'unbekannt') + '</dd>'
    + '<dt>Fotos & PDFs</dt><dd>' + fs.count + ' Dateien, ' + fmtSize(fs.size) + '</dd>'
    + '<dt>Dauerhaft</dt><dd>' + pers + '</dd></dl>'
    + '<div class="row"><button class="btn ghost" type="button" id="sweepBtn">Speicher aufräumen</button></div>'
    + '<p class="warnbox"><b>Wichtig:</b> Racebook speichert alles nur in diesem Browser auf diesem Gerät. Wenn du die Website-Daten löschst (auch über „Browserverlauf löschen“ samt Website-Daten), die App samt Daten entfernst oder das Handy wechselst, sind die Daten weg, außer in einer Sicherung.</p></section>';
}

export function renderData(){
  const el = $('#dataBody'); if (!el) return;
  const pd = document.getElementById('pointDetails'); if (pd) S.pointsOpen = pd.open;
  /* ab 1.10.0: eingefügter, noch nicht geprüfter Sicherungstext bleibt beim Neuzeichnen erhalten */
  const pasteEl = document.getElementById('importPaste'), paste = pasteEl ? pasteEl.value : '';
  if (S.mode !== 'ready') { el.innerHTML = '<p class="hint thinking">Speicher wird geladen …</p>'; return; }
  const has = hasData();
  const parts = [];
  parts.push('<section class="card"><h2>Einstellungen</h2><p class="hint">Darstellung, Menü, Startseite und Sicherung für die ganze App.</p><div class="row"><button class="btn" type="button" data-nav="navigation">Menü anpassen</button><button class="btn" type="button" data-nav="dashboard">Startseite anpassen</button><button class="btn ghost" type="button" data-settingsjump="appearanceCard">Darstellung</button><button class="btn ghost" type="button" data-settingsjump="bkCard">Daten &amp; Sicherung</button></div></section>');
  const th = lsGet('theme') || 'system';
  parts.push('<section class="card" id="appearanceCard"><h2>Darstellung</h2><div class="f"><label for="themeSel">Farbschema</label><select id="themeSel"><option value="system"' + (th === 'system' ? ' selected' : '') + '>wie das Gerät</option><option value="dark"' + (th === 'dark' ? ' selected' : '') + '>dunkel</option><option value="light"' + (th === 'light' ? ' selected' : '') + '>hell</option></select></div></section>');
  parts.push('<section class="card" id="bkCard"><h2>Sicherung</h2>' + pointsHTML() + '<div class="bk-part" id="outsideBox"><h3>Außerhalb der App</h3>' + backupStatus()
    + '<div class="row"><button class="btn primary" type="button" id="exportBtn"' + (allLoaded() && has && !S.exporting ? '' : ' disabled') + '>' + icon('save') + (S.exporting ? 'Wird erstellt …' : 'Sicherung herunterladen') + '</button>'
    + (navigator.canShare ? '<button class="btn" type="button" id="shareBtn"' + (allLoaded() && has && !S.exporting ? '' : ' disabled') + '>' + icon('share') + 'Sicherung teilen …</button>' : '') + '</div>'
    + '<div id="exportOut">' + (S.shareReady ? '<p class="hint">Sicherung ist bereit: ' + esc(S.shareReady.name) + ' (' + fmtSize(S.shareReady.blob.size) + ').</p><div class="row"><button class="btn primary" type="button" id="shareNow">Jetzt teilen</button></div>' : '') + '</div>'
    + '<p class="hint">Die Sicherung ist eine ZIP-Datei mit allen Einträgen, Fotos und PDFs. Bewahre eine Kopie außerhalb des Handys auf, zum Beispiel in deiner Cloud oder auf dem PC. Nur sie schützt, wenn die Website-Daten gelöscht werden oder das Handy verloren geht.</p>' + fileHTML() + '</div>' + setupHTML() + '</section>');
  parts.push('<section class="card" id="importCard"><h2>Sicherung einspielen</h2>'
    + (S.importDraft ? previewHTML(S.importDraft)
      : '<p class="hint">ZIP-Sicherung von Racebook oder JSON-Sicherung aus der bisherigen Racebook-App in Claude. Vor dem Einspielen siehst du, was drin ist.</p>'
        + '<div class="f"><label for="importFile">Datei wählen</label><input type="file" id="importFile" accept=".zip,application/zip,application/x-zip-compressed,.json,application/json,text/plain"' + (S.importBusy ? ' disabled' : '') + '></div>'
        + '<div class="f"><label for="importPaste">Oder kopierte Sicherung hier einfügen</label><textarea id="importPaste" class="paste" rows="3" placeholder="{&quot;format&quot;:&quot;racebook&quot; …"></textarea></div>'
        + '<div class="row"><button class="btn" type="button" id="importPasteBtn">Eingefügten Text prüfen</button></div>'
        + (S.importBusy ? '<p class="hint thinking">Sicherung wird geprüft …</p>' : ''))
    + '</section>');
  if (S.snapshot) {
    const sn = S.snapshot;
    parts.push('<section class="card"><h2>Sicherheitskopie</h2><p>Vor dem letzten Ersetzen am ' + esc(fmtWhen(sn.created)) + ' wurde der damalige Stand aufbewahrt: ' + esc(countText(sn.counts)) + ', ' + sn.files + ' Dateien.</p>'
      + '<div class="row"><button class="btn" type="button" id="snapRestore" data-arm="Jetzigen Stand gegen die Kopie tauschen?">Wiederherstellen</button><button class="btn ghost" type="button" id="snapDrop" data-arm="Kopie endgültig löschen?">Kopie löschen</button></div>'
      + '<p class="hint">Beim Wiederherstellen wird der jetzige Stand selbst zur Sicherheitskopie, du kannst also zurücktauschen.</p></section>');
  }
  parts.push(orphanHTML());
  parts.push(migrationHTML());
  parts.push(storageHTML());
  const sw = 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'bereit, die App funktioniert auch ohne Netz' : 'noch nicht bereit, einmal neu laden') : 'nicht unterstützt';
  parts.push('<section class="card"><h2>App</h2><dl class="kv"><dt>Version</dt><dd>' + APP_VERSION + '</dd><dt>Offline</dt><dd>' + sw + '</dd></dl><div class="row"><button class="btn ghost" type="button" id="updateCheck">Nach Aktualisierung suchen</button><a class="btn ghost" href="#/hilfe" data-nav="help">Hilfe</a></div></section>');
  parts.push(ocrHTML());
  el.innerHTML = parts.join('');
  pointsShown = pointsSig();
  if (paste) { const n = document.getElementById('importPaste'); if (n && !n.value) n.value = paste; }
  if (S.ocrReady == null) ocr.offlineReady().then(v => { S.ocrReady = v; if (v) renderData(); });
}
/* Texterkennung für „Artikel aus einem Foto“ (ab 1.4.0): läuft auf dem Gerät; einmal laden, dann auch offline */
function ocrHTML(){
  const st = S.ocrLoading ? '<p class="hint thinking" role="status">Wird geladen …</p>' : S.ocrReady ? '<p>Bereit, auch ohne Netz.</p>' : '<p>Noch nicht auf diesem Gerät. Sie wird beim ersten Erkennen geladen (etwa 4,5 MB, einmalig) oder hier vorab.</p>';
  return '<section class="card" id="ocrCard"><h2>Texterkennung im Lager</h2>' + st
    + '<p class="hint">Liest beim Erfassen eines Artikels aus einem Foto den Text auf dem Etikett, direkt auf diesem Gerät. Bilder und Texte werden dabei an keinen Dienst geschickt.</p>'
    + (S.ocrReady || S.ocrLoading ? '' : '<div class="row"><button class="btn" type="button" id="ocrPrefetch">Für offline laden</button></div>') + '</section>';
}

/* ---------- Sicherung erstellen ---------- */
function download(blob, name){
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 60000);
}
async function doExport(how){
  if (!allLoaded()) { toast('Einen Moment, es sind noch nicht alle Daten geladen.'); return; }
  if (S.exporting) return;
  S.exporting = true; S.shareReady = null; renderData();
  let b;
  try { b = await buildBackup(); }
  catch (e) { toast('Die Sicherung konnte nicht erstellt werden: ' + (e && e.message || errText(e))); return; }
  finally { S.exporting = false; renderData(); }
  if (how === 'share') { S.shareReady = b; renderData(); const s = $('#shareNow'); if (s) s.focus(); return; }
  download(b.blob, b.name);
  try { await markBackup(b, 'download'); } catch (e) {}
  await refreshMeta();
  toast('Sicherung erstellt (' + fmtSize(b.blob.size) + ', ' + b.fileCount + ' Dateien) und zum Herunterladen übergeben. Prüf, ob sie in deinen Downloads angekommen ist.' + (b.missing.length ? ' ' + b.missing.length + ' Anhänge fehlten im Speicher.' : ''));
  R.renderAll();
}
async function shareNow(){
  const b = S.shareReady; if (!b) return;
  const file = new File([b.blob], b.name, {type: 'application/zip'});
  if (!navigator.canShare || !navigator.canShare({files: [file]})) { toast('Teilen von Dateien geht auf diesem Gerät nicht. Nutz „Sicherung herunterladen“.'); return; }
  try { await navigator.share({files: [file], title: 'Racebook-Sicherung'}); }
  catch (e) { toast(e && e.name === 'AbortError' ? 'Teilen abgebrochen. Es wurde keine Sicherung vermerkt.' : 'Teilen hat nicht geklappt.'); return; }
  S.shareReady = null;
  try { await markBackup(b, 'share'); } catch (e) {}
  await refreshMeta();
  toast('Sicherung zum Teilen übergeben.');
  R.renderAll();
}

/* ---------- Einspielen ---------- */
async function prepareFile(file){
  S.importBusy = true; renderData();
  try { S.importDraft = await readBackupFile(file); }
  catch (e) { toast((e && e.message || 'Die Datei ist keine gültige Sicherung.') + ' Deine Daten bleiben unverändert.'); }
  finally { S.importBusy = false; renderData(); }
  const p = $('#importPreview'); if (p) p.scrollIntoView({block: 'start', behavior: 'smooth'});
}
function preparePaste(text){
  try { S.importDraft = readJsonBackup(text, 'eingefügter Text'); }
  catch (e) { toast(e.message + ' Deine Daten bleiben unverändert.'); }
  renderData();
}
export function startMigration(){
  S.v8 = readV8Local();
  if (S.v8 && S.v8.draft) S.importDraft = S.v8.draft;
  else if (S.v8 && S.v8.error) toast(S.v8.error);
  else toast('Es wurden keine Daten der bisherigen Version gefunden.');
  R.navigate({page: 'data'});
  setTimeout(() => { const p = $('#importPreview'); if (p) p.scrollIntoView({block: 'start'}); }, 50);
}
/* Bestand ersetzen (Einspielen, Wiederherstellen). Zuerst warten, bis in diesem Fenster nichts mehr
   gespeichert wird: was schon läuft, landet so noch im bisherigen Bestand (und damit in der Sicherheitskopie).
   Was danach noch aus einem älteren Vorgang ankommt, aus diesem oder einem anderen Fenster, weist der
   Speicher ab, weil die Bestandskennung nicht mehr stimmt. */
async function replaceGuarded(kind, fn){
  if (!(await waitIdle(30000))) { const e = new Error('Es wird gerade noch gespeichert. Versuch es in einem Moment noch einmal.'); e.user = true; throw e; }
  S.replacing = kind;
  try { return await fn(); }
  finally {
    /* Neu lesen, solange „dieses Fenster ersetzt“ gilt: die Oberfläche schließt alte Entwürfe ohne Fremdhinweis */
    try { await store.reloadAll(); } catch (e) {}
    S.replacing = null;
  }
}
const resetNote = () => (S.lastReset && S.lastReset.drafts ? ' Offene Eingaben wurden geschlossen, weil sie zum vorherigen Stand gehörten.' : '')
  + (S.lastReset && S.lastReset.unres ? ' Ungeklärte Speicherversuche des vorherigen Stands sind damit hinfällig.' : '');
async function doImport(){
  const d = S.importDraft; if (!d || S.importBusy) return;
  if (emptyDraft(d)) { toast('Diese Sicherung enthält keine Motorräder, Lagerartikel oder persönlichen Einstellungen und wird nicht eingespielt.'); return; }
  S.importBusy = true; S.lastReset = null; renderData();
  try { await replaceGuarded('import', () => applyDraft(d, d.source === 'v8-local' ? 'Übernahme der bisherigen Version' : 'Sicherung eingespielt')); }
  catch (e) {
    S.importBusy = false;
    toast((e && e.user ? e.message : errText(e)) + (e && e.committed ? resetNote() : ' Deine bisherigen Daten sind unverändert.'));
    await refreshMeta(); R.renderAll();
    return;
  }
  S.importDraft = null; S.importBusy = false;
  await refreshMeta();
  sweepOrphans(0);
  toast((d.source === 'v8-local' ? 'Übernommen und geprüft: ' : 'Sicherung eingespielt und geprüft: ') + countText(d.counts) + '.' + (d.orphanCount ? ' Dazu ' + d.orphanCount + ' Einträge ohne Motorrad, siehe „Daten & Sicherung“.' : '') + (d.missing && d.missing.length ? ' ' + d.missing.length + ' Anhänge fehlen, siehe Liste.' : '') + resetNote());
  R.navigate({page: 'home'}, {replace: true});
}

export async function onClick(t){
  if (t.id === 'ocrPrefetch') {
    S.ocrLoading = true; renderData();
    try { await ocr.prefetch(); S.ocrReady = await ocr.offlineReady(); toast(S.ocrReady ? 'Texterkennung geladen, sie funktioniert jetzt auch ohne Netz.' : 'Geladen. Ohne Netz steht sie bereit, sobald die App offline bereit ist (einmal neu laden).'); }
    catch (e) { toast('Die Texterkennung konnte nicht geladen werden. Bitte mit Internetverbindung erneut versuchen.'); }
    S.ocrLoading = false; renderData(); return true;
  }
  if (t.id === 'exportBtn' || t.id === 'exportBefore') { await doExport('download'); return true; }
  if (t.id === 'shareBtn') { await doExport('share'); return true; }
  if (t.id === 'shareNow') { await shareNow(); return true; }
  if (t.id === 'importDo') { await doImport(); return true; }
  if (t.id === 'importCancel') { S.importDraft = null; renderData(); return true; }
  if (t.id === 'importPasteBtn') { const v = $('#importPaste').value.trim(); if (v) preparePaste(v); return true; }
  if (t.id === 'migrateStart2') { startMigration(); return true; }
  if (t.id === 'snapRestore') {
    if (!arm(t)) return true;
    if (S.importBusy) return true;
    S.importBusy = true; S.lastReset = null; renderData();
    try { await replaceGuarded('restore', () => restoreSnapshot()); toast('Sicherheitskopie wiederhergestellt. Der vorherige Stand ist jetzt die Kopie.' + resetNote()); }
    catch (e) { toast((e && e.user ? e.message : errText(e)) + (e && e.committed ? resetNote() : ' Es wurde nichts verändert.')); }
    S.importBusy = false;
    await refreshMeta(); R.renderAll();
    return true;
  }
  /* ab 1.11.0: Sicherungsdatei außerhalb des App-Speichers */
  if (t.id === 'fileSetup' || t.id === 'fileChoose' || t.id === 'fileRegrant' || t.id === 'fileNow') {
    if (S.fileBusy) return true;
    S.fileBusy = true; t.disabled = true;
    let r;
    try { r = t.id === 'fileRegrant' ? await filebk.regrant() : t.id === 'fileNow' ? await filebk.write(true) : await filebk.choose(); }
    catch (e) { r = {result: 'error', code: (e && e.name) || 'unknown'}; }
    S.fileBusy = false;
    await refreshMeta(); await filebk.refresh();
    toast(r.result === 'ok' ? 'Sicherung in die Datei geschrieben und geprüft.'
      : r.result === 'partial' ? 'In die Datei geschrieben und geprüft, aber unvollständig: ' + (r.n === 1 ? 'ein Foto oder PDF fehlt' : r.n + ' Fotos oder PDFs fehlen') + ' im App-Speicher. Nicht als Sicherung vermerkt.'
      : r.result === 'error' && r.code === 'fehlend' ? 'Nicht in die Datei geschrieben: Im App-Speicher ' + (r.n === 1 ? 'fehlt ein Foto oder PDF' : 'fehlen ' + r.n + ' Fotos oder PDFs') + '. Die vollständige Sicherung in der Datei bleibt erhalten.'
      : r.result === 'cancel' ? 'Keine Datei gewählt. Es wurde nichts geändert.'
      : r.result === 'needs' || r.result === 'denied' ? 'Ohne Freigabe kann Racebook nicht in die Datei schreiben.' : r.result === 'empty' ? 'Es gibt noch nichts zu sichern.'
      : r.result === 'same' ? 'Die Datei enthält schon den jetzigen Stand.' : r.result === 'off' ? 'Die automatische Datei-Sicherung ist nicht eingerichtet.' : r.result === 'lost' ? filebk.errText('kennung')
      : 'Nicht gesichert: ' + filebk.errText(r.code));
    R.renderAll(); return true;
  }
  if (t.id === 'fileStop') {
    if (!arm(t)) return true;
    await filebk.stop(); toast('Automatische Datei-Sicherung beendet. Die Datei selbst bleibt, wo sie ist.'); R.renderAll(); return true;
  }
  if (t.dataset.pointrestore) {
    if (!arm(t)) return true;
    if (S.importBusy) return true;
    const id = t.dataset.pointrestore;
    S.importBusy = true; S.lastReset = null; S.pointsOpen = true; renderData();
    try {
      const r = await replaceGuarded('restore', () => restorePoint(id));
      toast('Wiederherstellungspunkt vom ' + fmtWhen(r.created) + ' zurückgeholt und geprüft: ' + countText(r.counts) + '.' + (r.missing ? ' Unvollständig: ' + (r.missing === 1 ? 'ein Foto oder PDF fehlte' : r.missing + ' Fotos oder PDFs fehlten') + ' schon beim Anlegen des Punkts und ' + (r.missing === 1 ? 'fehlt' : 'fehlen') + ' weiterhin.' : '') + ' Der vorherige Stand ist jetzt die Sicherheitskopie.' + resetNote());
    } catch (e) { toast((e && e.user ? e.message : errText(e) + ' Es wurde nichts verändert.') + (e && e.committed ? resetNote() : '')); }
    S.importBusy = false;
    await refreshMeta(); await refreshPoints(); R.renderAll();
    return true;
  }
  if (t.dataset.orphanmove) {
    const [coll, id] = t.dataset.orphanmove.split('/'), sel = document.querySelector('[data-orphanbike="' + coll + '/' + id + '"]');
    const bid = sel && sel.value; if (!bid || !S.bikes[bid]) return true;
    /* Zuordnen: Motorrad wird in der Transaktion geprüft */
    const r = await store.commitR([{coll, id, patch: {bike: bid}}], null, 'orphan-move');
    toast(r === 'ok' ? 'Eintrag zugeordnet.' : r === 'unclear' ? 'Unklar, ob gespeichert wurde. Prüf es gleich nochmal.' : errText(S.lastErr) + ' Es wurde nichts geändert.');
    R.renderAll();
    return true;
  }
  if (t.dataset.orphandel) {
    if (!arm(t)) return true;
    const [coll, id] = t.dataset.orphandel.split('/'), doc = (S[coll] || []).find(x => x.id === id);
    const r = await store.sDelR(coll, id);
    if (r === 'ok') { if (doc) cleanupFiles(payloadFiles(doc)); toast('Eintrag gelöscht.'); }
    else toast(r === 'unclear' ? 'Unklar, ob gelöscht wurde. Prüf es gleich nochmal.' : errText(S.lastErr));
    R.renderAll();
    return true;
  }
  if (t.id === 'snapDrop') {
    if (!arm(t)) return true;
    try { await DB.dropSnapshot(); await sweepOrphans(0); toast('Sicherheitskopie gelöscht.'); } catch (e) { toast(errText(e)); }
    await refreshMeta(); await refreshStorage(); renderData();
    return true;
  }
  if (t.id === 'v8Remove') {
    if (!arm(t)) return true;
    if (!(S.migration && S.migration.verified)) { toast('Erst nach bestätigter Übernahme möglich.'); return true; }
    if (removeV8Local()) { S.v8 = null; toast('Alte Daten entfernt.'); } else toast('Die alten Daten konnten nicht entfernt werden.');
    renderData();
    return true;
  }
  if (t.id === 'v8Raw') { const v = S.v8; if (v && v.raw) download(new Blob([v.raw], {type: 'application/json'}), 'racebook-alte-daten.json'); return true; }
  if (t.id === 'persistBtn') { const r = await DB.persist(); await refreshStorage(); toast(r ? 'Der Browser speichert die Daten jetzt dauerhaft.' : 'Der Browser hat abgelehnt. Installiere die App auf dem Startbildschirm und versuch es dann noch einmal.'); renderData(); return true; }
  if (t.id === 'sweepBtn') { const del = await sweepOrphans(0); await refreshStorage(); toast(del.length ? del.length + ' nicht mehr verwendete Dateien entfernt.' : 'Nichts aufzuräumen.'); renderData(); return true; }
  if (t.id === 'updateCheck') { R.checkUpdate(); return true; }
  return false;
}
export function onChange(t){
  if (t.id === 'importFile' && t.files && t.files[0]) { const f = t.files[0]; t.value = ''; prepareFile(f); return true; }
  if (t.id === 'themeSel') { lsSet('theme', t.value); R.applyTheme(); return true; }
  return false;
}
