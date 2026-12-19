/* Kurzansicht des Servicehefts. Alle Werte stammen aus der gewählten Fahrzeughistorie. */
import {esc,fmt,eur,todayISO,isISO} from './util.js';
import {S,U} from './state.js';
import {sortedItems,pillText,svcAtOf,bikeStatus} from './domain.js';
import {isCar,svcName,huState} from './vehicle.js';
import {workLabel} from './work.js';

const day = text => isISO(text) ? text.split('-').reverse().join('.') : '–';
const link = (b, section, label, style = 'link') =>
  `<a class="${style}" data-dashlink href="#/bike/${encodeURIComponent(b.id)}/${section}">${label}</a>`;
const measure = (b,value) => value == null ? '–' : fmt(value,2) + ' ' + U(b);
function due(b) {
  if (isCar(b)) {
    const over = huState(b,todayISO()) === 'over';
    return `<div class="paper-row"><b>Nächste HU</b><span class="${over?'t-bad':''}">${isISO(b.hu)? day(b.hu)+(over?' · überschritten':'') : 'Kein Termin'}</span></div>`;
  }
  const tasks = sortedItems(b).slice(0,2);
  return `<div class="paper-row paper-heading"><h2>Nächste Arbeiten</h2>${link(b,'maintenance','Alle ansehen')}</div>` +
    (tasks.map(({it,st})=>`<div class="paper-row"><span>${esc(it.name)}</span><strong class="t-${st.s}">${esc(pillText(b,st))}</strong></div>`).join('') || '<p class="paper-line hint">Noch keine Wartungsintervalle angelegt.</p>');
}
function proof(b,l) {
  if(!l) return `<div class="paper-row paper-heading"><h2>Letzter Service</h2>${link(b,'log','Historie')}</div><p class="paper-line hint">Für dieses Fahrzeug ist noch kein Service eingetragen.</p>`;
  const at = svcAtOf(l);
  const fields = [['Datum',day(l.date)], [U(b)==='km'?'Kilometer':'Stunden',measure(b,at.v)],['Kosten',eur(l.cost)]];
  const rows = [...(l.work||[]).map(w=>[workLabel(w),true]),...(l.skip||[]).map(w=>[workLabel(w),false])];
  // Freitext und frühere Intervallnamen sind keine bestätigten Ja/Nein-Angaben.
  const text = [...(!l.work?.length ? l.taskNames || [] : []),l.title,l.extra].filter(Boolean).join(' · ');
  const info = [at.src === 'auto'?'Stand aus dem Verlauf berechnet':'', at.tot!=null && at.v!=null && Math.abs(at.tot-at.v)>.001 ? 'Gesamt '+measure(b,at.tot):'',l.fix?'Stand berichtigt':''].filter(Boolean).join(' · ');
  const table = rows.length ? `<table class="book-work"><thead><tr><th>Arbeiten</th><th>Ja</th><th>Nein</th></tr></thead><tbody>${rows.slice(0,4).map(([name,ok])=>
    `<tr><td>${esc(name)}</td><td>${ok?'<span class="book-tick" aria-label="Ja" role="img"></span>':''}</td><td>${ok?'':'<span class="book-x" aria-label="Nein" role="img"></span>'}</td></tr>`).join('')}</tbody></table>` : '';
  return `<div class="paper-row paper-heading"><h2>${esc(svcName(l.svc)||'Letzter Service')}</h2>${l.no?'<b class="doc-num">Nr. '+esc(l.no)+'</b>':''}</div>
    <dl class="paper-fields">${fields.map(([name,value])=>`<div><dt>${name}</dt><dd class="inked">${esc(value)}</dd></div>`).join('')}</dl>
    ${info?'<p class="hint">'+esc(info)+'</p>':''}${table}
    ${rows.length>4 ? '<p class="hint">Weitere Arbeiten in der Historie · '+(rows.length-4)+'</p>':''}
    ${text?'<p class="paper-line">'+esc(text)+'</p>':''}
    ${l.note?'<div class="paper-memo"><span>Notiz</span><p class="ruled inked">'+esc(l.note)+'</p></div>':''}
    <div class="paper-row sign"><div>${l.by?'<span>Ausgeführt von</span> <b class="inked">'+esc(l.by)+'</b>':''}</div>${link(b,'log','Historie ›')}</div>`;
}

export function folio(bikes,label) {
  const b = bikes.find(x=>x.id===S.picked) || bikes[0];
  if (!b) return '';
  const st = bikeStatus(b);
  const last = S.log.find(l=>l.bike === b.id && l.kind === 'service' && !l._pending);
  const choice = bikes.map(v=>`<option value="${esc(v.id)}"${b.id===v.id?' selected':''}>${esc(label(v))}</option>`).join('');
  return `<section class="logbook" aria-label="Serviceheft des gewählten Fahrzeugs">
    <div class="paper-row book-id">
      <select class="inked" aria-label="Fahrzeug im Serviceheft" id="bookSelect" data-nodirty>${choice}</select>
      <b class="inked">${measure(b,st.cur)}</b>
    </div>
    ${st.off && st.tot!=null?'<p class="hint">Gesamt '+measure(b,st.tot)+'</p>':''}
    ${due(b)}${proof(b,last)}
    <div class="book-actions">
      <button class="btn primary" type="button" data-book-entry="${esc(b.id)}"><span aria-hidden="true">＋</span> Service eintragen</button>
      ${link(b,'status','Fahrzeug','btn')}
    </div>
  </section>`;
}
