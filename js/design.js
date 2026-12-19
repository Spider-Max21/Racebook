/* Lokale Darstellung. Schreibt nur Gestaltungsvorlieben, keine Fahrzeug- oder Sicherungsdaten. */
import {lum} from './util.js';
import {lsGet, lsSet} from './state.js';

const schemes = [
  ['system','Wie das Gerät'], ['dark','Modern Dark'], ['light','Clean Light'],
  ['racing','Racing'], ['garage','Garage'], ['heft','Serviceheft'],
  ['industrial','Industrial'], ['vintage','Vintage Garage']
];
const accents = [['neutral','Zum Design'],['brand','Fahrzeugfarbe am Zähler'],['own','Eigene Akzentfarbe']];
const isScheme = id => schemes.some(([k]) => k === id);
const media = window.matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
const useColor = c => /^#[0-9a-f]{6}$/i.test(c||'') ? c : '#54759b';
let style = isScheme(lsGet('theme')) ? lsGet('theme') : 'system';
let pen = lsGet('heft-type') !== 'print';
let accent = accents.some(([v]) => lsGet('accent-mode') === v) ? lsGet('accent-mode') : 'neutral';
let color = useColor(lsGet('accent-value'));

/* Ein geteiltes Design öffnet eine Ansicht, ohne die gespeicherte Wahl zu ändern. */
const url = new URL(location.href);
const preview = url.searchParams.get('design');
if (isScheme(preview)) {
  style = preview;
  url.searchParams.delete('design');
  try { history.replaceState(history.state, '', url.pathname + url.search + url.hash); } catch {}
}
const opts = (list, now) => list.map(([k,label]) =>
  '<option value="' + k + '"' + (k === now ? ' selected' : '') + '>' + label + '</option>').join('');
export function applyTheme() {
  const name = style === 'system' ? (media.matches ? 'dark' : 'light') : style;
  const light = ['light','heft','vintage'].includes(name);
  if(style === 'system') delete root.dataset.theme;
  else root.dataset.theme = light ? 'light' : 'dark';
  root.dataset.design = name;
  root.dataset.ink = pen ? 'hand' : 'print';
  root.dataset.accent = accent;
  root.style.setProperty('--chosen', color);
  root.style.setProperty('--on-chosen', lum(color) > .179 ? '#000000' : '#ffffff');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = {heft:'#fffdf5',light:'#ffffff',vintage:'#f7f1e7',industrial:'#22272b'}[name] || '#101113';
  const sw = document.getElementById('garageDesign');
  if (sw) {
    if (!sw.options.length) sw.innerHTML = opts(schemes,style);
    sw.value = style;
  }
  const main = document.getElementById('themeSel');
  if (main) main.value = style;
  for (const id of ['penSwitch','inkChoice']) {
    const b = document.getElementById(id);
    if (!b) continue;
    if (b.tagName === 'INPUT') b.checked = pen;
    else {
      b.setAttribute('aria-pressed',String(pen));
      b.title = pen ? 'Druckschrift anzeigen' : 'Handschrift anzeigen';
    }
  }
  const userColor = document.getElementById('ownColor');
  if (userColor) userColor.hidden = accent !== 'own';
}
media.addEventListener?.('change', () => { if(style === 'system') applyTheme(); });

export function appearance() {
  return `<section class="card" id="appearanceCard">
    <h2>Darstellung</h2>
    <div class="grid">
      <div class="f"><label for="themeSel">Design</label>
        <select id="themeSel" data-nodirty>${opts(schemes, style)}</select></div>
      <div class="f"><label for="accentMode">Akzent</label>
        <select id="accentMode" data-nodirty>${opts(accents, accent)}</select></div>
      <div id="ownColor" class="f full" ${accent === 'own' ? '' : 'hidden'}><label for="accentValue">Farbe wählen</label>
        <input type="color" id="accentValue" value="${color}" data-nodirty></div>
    </div>
    <label class="check ink-option"><input id="inkChoice" type="checkbox" data-nodirty ${pen ? 'checked' : ''}>
      <span>Blaue Handschrift im Serviceheft</span></label>
    <p class="hint">Die Darstellung gilt für dieses Gerät. Warnfarben für fällige Arbeiten bleiben erhalten.</p>
  </section>`;
}
export function changeDesign(t, notify) {
  let ok;
  if (t.id === 'themeSel' || t.id === 'garageDesign') {
    if(!isScheme(t.value)) return false;
    style = t.value;
    ok = lsSet('theme',style);
  } else if (t.id === 'inkChoice' || t.id === 'penSwitch') {
    pen = t.id === 'inkChoice' ? t.checked : !pen;
    ok = lsSet('heft-type',pen?'hand':'print');
  } else if (t.id === 'accentMode' && accents.some(([v])=>v === t.value)) {
    accent = t.value;
    ok = lsSet('accent-mode',accent);
  } else if (t.id === 'accentValue') {
    color = useColor(t.value);
    ok = lsSet('accent-value',color);
  } else return false;
  applyTheme();
  if (!ok) notify('Die Darstellung gilt nur für dieses Fenster. Speichern war nicht möglich.');
  return true;
}

export function syncDesign() {
  const saved = lsGet('theme');
  style = isScheme(saved) ? saved : 'system';
  applyTheme();
}
