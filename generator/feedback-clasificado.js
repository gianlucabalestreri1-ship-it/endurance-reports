#!/usr/bin/env node
/* Feedback clasificado en 4 pestañas:
   1) Base (sin devolución)  2) Específicos a controlar (merece feedback)
   3) Competencias           4) Dolores
   Lee report/feedback-data.json (generado por feedback-table.js).
   Criterio: ver objeto CRITERIO abajo. Entregable sensible -> SendUserFile. */
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'report', 'feedback-data.json');
const OUT  = path.join(__dirname, '..', 'report', 'Feedback-Clasificado.html');
const d = JSON.parse(fs.readFileSync(DATA, 'utf8'));
const rows = d.sessionRows || [];

const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const norm = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();

// ---- CRITERIO ----
const CAT_COLOR = { LIT:'#2f6fb0', ThT:'#c99a1e', HIT:'#c0392b', TEST:'#5b6b7a', FZA:'#6b5b95', OTRO:'#7a7a7a' };
const CAT_LABEL = { LIT:'LIT', ThT:'ThT', HIT:'HIT', TEST:'Test', FZA:'Fuerza', OTRO:'—' };
const FONDO_RE = /fondo|long\s?run|larg|tirada/i;

function esQuality(x){ const c=x.intensity&&x.intensity.cat; return c==='ThT'||c==='HIT'||c==='TEST'; }
function esKey(x){ return (x.types||[]).some(t=>/key_/.test(t)); }
function esFondo(x){ return FONDO_RE.test((x.sessionType||'')+' '+(x.session||'')); }
function painActive(x){ return x.painClass==='active'; }

// sRPE elevado respecto a lo esperado para la intensidad (se fue de zona / muy duro)
function srpeAlto(x){
  const c=x.intensity&&x.intensity.cat; const r=x.rpe||0;
  if(c==='LIT') return r>=6;   // facil: 6+ ya es alto
  if(c==='ThT') return r>=7;   // tempo/umbral esperado 5-6
  if(c==='HIT') return r>=9;   // VO2/supra esperado 7-8
  return false;
}
function desvio(x){ return Array.isArray(x.blocks) && x.blocks.some(b=>/no ejecutad/i.test(b.text)); }

// CRITERIO B: la calidad ejecutada limpia y en zona pasa a Base.
// Merece feedback (especifico a controlar) solo si hay algo para mirar.
function merece(x){
  const cat = x.intensity && x.intensity.cat;
  if (esKey(x)) return true;        // sesion clave -> se controla
  if (cat==='TEST') return true;    // resultado de test
  if (painActive(x)) return true;   // dolor activo
  if (desvio(x)) return true;       // bloque no ejecutado / desvio
  if (srpeAlto(x)) return true;     // esfuerzo mayor al esperado para la zona
  return false;                     // resto (incl. calidad limpia en zona) -> base
}

// alerta ROJA (prioridad, §0 lo urgente primero): algo salio distinto
function alerta(x){
  const cat=x.intensity&&x.intensity.cat;
  if (painActive(x)) return 'Dolor activo';
  if (desvio(x)) return 'Bloque no ejecutado';
  if (srpeAlto(x)){
    if(cat==='LIT') return 'Esfuerzo alto en sesión fácil (se fue de zona)';
    if(cat==='ThT') return 'sRPE alto en umbral — ¿se fue de zona?';
    if(cat==='HIT') return 'sRPE muy alto';
    return 'sRPE alto';
  }
  return null; // key/test entran a especificos pero no son alerta roja
}
// etiqueta del card de especificos (roja si alerta; azul para test/clave)
function motivo(x){
  const a=alerta(x); if(a) return {t:a,red:true};
  if((x.intensity&&x.intensity.cat)==='TEST') return {t:'Resultado de test',red:false};
  if(esKey(x)) return {t:'Sesión clave ★',red:false};
  return null;
}

// ---- clasificacion ----
const base=[], espec=[], dolores=[], mejoras=[];
for (const x of rows){
  if (painActive(x)) dolores.push(x);
  else if (x.painClass==='improving') mejoras.push(x);
  (merece(x) ? espec : base).push(x);
}
const comps = d.competitions||[];
const counts = d.countdowns||[];

// agrupar por atleta (alfabetico sin acentos)
function groupByAthlete(list){
  const m=new Map();
  for (const x of list){ const a=x.athlete||'—'; if(!m.has(a)) m.set(a,[]); m.get(a).push(x); }
  return [...m.entries()].sort((a,b)=>norm(a[0]).localeCompare(norm(b[0])));
}

// ---- render helpers ----
function pill(cat){ const c=CAT_COLOR[cat]||CAT_COLOR.OTRO; return `<span class="pill" style="background:${c}">${CAT_LABEL[cat]||cat||'—'}</span>`; }
function bike(x){ return x.bike?' <span class="bk">🚲</span>':''; }
function srpe(x){ if(x.rpe==null) return ''; const hi=x.rpe>=6?' hi':''; return `<span class="srpe${hi}">sRPE ${x.rpe}</span>`; }
function blocksHtml(x){
  if(!Array.isArray(x.blocks)||!x.blocks.length) return '';
  const work=x.blocks.filter(b=>b.kind==='work'||/no ejecutad/i.test(b.text));
  if(!work.length) return '';
  return `<div class="blk">${work.map(b=>`<div class="bl">${esc(b.text)}</div>`).join('')}</div>`;
}
function comment(x){ const c=(x.comment||'').trim(); return c?`<div class="cm">${esc(c)}</div>`:''; }

function cardEspec(x){
  const m=motivo(x);
  const tag = m?`<span class="${m.red?'warn':'tagb'}">${m.red?'⚠ ':''}${esc(m.t)}</span>`:'';
  return `<div class="card${m&&m.red?' alert':''}">
    <div class="hd">${pill(x.intensity&&x.intensity.cat)}${bike(x)} <b>${esc(x.session||x.sessionType||'—')}</b>
      <span class="meta">${esc(x.date)}${x.moment?' '+esc(x.moment):''} · ${esc(x.sport||'')}</span> ${srpe(x)} ${tag}</div>
    ${blocksHtml(x)}${comment(x)}</div>`;
}
function cardBase(x){
  return `<div class="row">${pill(x.intensity&&x.intensity.cat)}${bike(x)} <b>${esc(x.session||x.sessionType||'—')}</b>
    <span class="meta">${esc(x.date)}${x.moment?' '+esc(x.moment):''}</span>
    ${x.duration?`<span class="meta">${esc(x.duration)}</span>`:''} ${srpe(x)}
    <span class="ok">✓ sin novedad</span></div>`;
}
function cardDolor(x){
  return `<div class="card alert">
    <div class="hd">${pill(x.intensity&&x.intensity.cat)}${bike(x)} <b>${esc(x.session||x.sessionType||'—')}</b>
      <span class="meta">${esc(x.date)}${x.moment?' '+esc(x.moment):''}</span> ${srpe(x)} <span class="warn">⚠ Molestia activa</span></div>
    ${comment(x)}</div>`;
}
function cardMejora(x){
  return `<div class="card mejora">
    <div class="hd">${pill(x.intensity&&x.intensity.cat)}${bike(x)} <b>${esc(x.session||x.sessionType||'—')}</b>
      <span class="meta">${esc(x.date)}${x.moment?' '+esc(x.moment):''}</span> ${srpe(x)} <span class="mej">🟣 Mejora</span></div>
    ${comment(x)}</div>`;
}

function section(list, cardFn, sortAlert){
  const groups=groupByAthlete(list);
  if(!groups.length) return `<p class="empty">Sin registros.</p>`;
  return groups.map(([a,xs])=>{
    let arr=xs.slice();
    if(sortAlert) arr.sort((p,q)=>(alerta(q)?1:0)-(alerta(p)?1:0) || norm(p.date).localeCompare(norm(q.date)));
    return `<div class="ath"><div class="athname">${esc(a)}${xs[0]&&xs[0].bike?' 🚲':''}</div>${arr.map(cardFn).join('')}</div>`;
  }).join('');
}

// competencias
function compSection(){
  const items=[...comps.map(c=>({...c,_k:'comp'})), ...counts.map(c=>({...c,_k:'cd'}))];
  if(!items.length) return `<p class="empty">Sin competencias ni cuentas regresivas.</p>`;
  return items.map(c=>`<div class="card comp">
    <div class="hd"><b>${esc(c.title||c.competition||'Competencia')}</b>
      <span class="meta">${esc(c.athlete||'')}${c.date?' · '+esc(c.date):''}${c.priority?' · Prioridad '+esc(c.priority):''}</span>
      ${c.rpe!=null?srpe(c):''}</div>
    ${c.plan?`<div class="meta2">${esc(c.plan)}</div>`:''}${comment(c)}</div>`).join('');
}

// prioridad (alertas) al tope de especificos
const alertas = espec.filter(alerta);
function prioHtml(){
  if(!alertas.length) return '';
  const items=alertas.sort((a,b)=>norm(a.athlete).localeCompare(norm(b.athlete)))
    .map(x=>`<li><b>${esc(x.athlete)}</b> — ${esc(x.session||x.sessionType)} <span class="meta">(${esc(x.date)})</span> → <span class="warn2">${esc(alerta(x))}</span></li>`).join('');
  return `<div class="prio"><div class="priot">⚠ Prioridad — revisar primero (${alertas.length})</div><ul>${items}</ul></div>`;
}

const gen = new Date(d.generatedAt||Date.now());
const fecha = gen.toLocaleString('es-AR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});

const CRIT = `
<div class="crit">
  <div class="critt">Criterio de clasificación</div>
  <div class="critg">
    <div><b>Merece feedback (Específicos a controlar):</b> solo las sesiones con <i>algo para decidir</i> → sesión clave · test/valoración · dolor activo · desvío (bloque no ejecutado) · <b>sRPE por encima de lo esperado para la zona</b> (fácil ≥6 · umbral ≥7 · VO2/supra ≥9 = se fue de zona / muy duro).</div>
    <div><b>Base (sin devolución):</b> todo lo ejecutado <i>limpio y en zona</i> — incluida la calidad (tempo/umbral/VO2) cuando el sRPE fue acorde, sin desvío ni dolor y no es clave. Solo confirma que entrenó bien; no requiere tu decisión.</div>
    <div><b>Dolores:</b> toda molestia <i>activa</i> (va a su pestaña aunque la sesión sea base). Las "Mejora 🟣" son progresión buena de una molestia.</div>
    <div><b>Competencias:</b> feedback de carrera + cuentas regresivas (prioridad A).</div>
  </div>
</div>`;

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Feedback clasificado — GB Running Team</title>
<style>
:root{--bg:#f4f6f8;--card:#fff;--ink:#1a2230;--mut:#6a7686;--line:#e3e8ee;--accent:#1f3a5f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 -apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;padding:16px}
.wrap{max-width:1000px;margin:0 auto}
h1{font-size:20px;margin:0 0 2px}
.sub{color:var(--mut);font-size:12px;margin-bottom:12px}
.crit{background:#eef3f8;border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:14px}
.critt{font-weight:700;color:var(--accent);margin-bottom:6px;font-size:13px}
.critg{display:grid;gap:5px;font-size:12px;color:#33414f}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px;position:sticky;top:0;background:var(--bg);padding:6px 0;z-index:5}
.tab{border:1px solid var(--line);background:var(--card);border-radius:20px;padding:7px 14px;cursor:pointer;font-weight:600;font-size:13px;color:var(--ink)}
.tab .n{display:inline-block;min-width:20px;text-align:center;background:#dde4ec;border-radius:10px;padding:0 6px;margin-left:5px;font-size:11px}
.tab.active{background:var(--accent);color:#fff;border-color:var(--accent)}
.tab.active .n{background:rgba(255,255,255,.25);color:#fff}
.panel{display:none}.panel.active{display:block}
.ath{margin-bottom:14px}
.athname{font-weight:700;background:#dbe6f2;color:#13263d;padding:5px 10px;border-radius:7px;margin-bottom:6px}
.card{background:var(--card);border:1px solid var(--line);border-left:4px solid #cdd6e0;border-radius:8px;padding:9px 11px;margin:6px 0}
.card.alert{border-left-color:#c0392b;background:#fff7f6}
.card.mejora{border-left-color:#8e44ad;background:#faf6fc}
.card.comp{border-left-color:#c27bA0}
.hd{display:flex;flex-wrap:wrap;align-items:center;gap:7px}
.meta{color:var(--mut);font-size:12px}.meta2{color:var(--mut);font-size:12px;margin-top:3px}
.pill{color:#fff;border-radius:5px;padding:1px 7px;font-size:11px;font-weight:700}
.srpe{background:#eef1f5;border-radius:5px;padding:1px 7px;font-size:11px;color:#45515f}
.srpe.hi{background:#f6e0dd;color:#8c2d22;font-weight:700}
.warn{background:#c0392b;color:#fff;border-radius:5px;padding:1px 7px;font-size:11px;font-weight:700}
.warn2{color:#c0392b;font-weight:700}
.tagb{background:#2f6fb0;color:#fff;border-radius:5px;padding:1px 7px;font-size:11px;font-weight:700}
.mej{background:#8e44ad;color:#fff;border-radius:5px;padding:1px 7px;font-size:11px;font-weight:700}
.ok{color:#2e7d4f;font-size:11px;font-weight:700}
.fit{color:#2f6fb0;font-size:11px}
.blk{margin:6px 0 2px;display:grid;gap:2px}
.bl{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;background:#f7f9fb;border-radius:4px;padding:3px 7px;color:#2b3542}
.cm{margin-top:6px;font-size:13px;color:#2b3542;white-space:pre-wrap}
.bk{font-size:12px}
.prio{background:#fff3f1;border:1px solid #f0c9c3;border-radius:9px;padding:10px 12px;margin-bottom:12px}
.priot{font-weight:700;color:#c0392b;margin-bottom:5px}
.prio ul{margin:0;padding-left:18px}.prio li{margin:2px 0;font-size:13px}
.empty{color:var(--mut);font-style:italic;padding:14px}
@media(prefers-color-scheme:dark){
 :root{--bg:#10151c;--card:#19212c;--ink:#e6ecf3;--mut:#93a1b2;--line:#2a3542;--accent:#3d5a80}
 .crit{background:#16202c}.critg{color:#b8c4d2}.tab{background:#19212c}.tab .n{background:#2a3542;color:#cdd8e4}
 .athname{background:#22323f;color:#dce8f4}.card{border-left-color:#33404f}
 .card.alert{background:#241717}.card.mejora{background:#211826}.srpe{background:#24303c;color:#aeb9c6}
 .srpe.hi{background:#3a211d;color:#f0a79b}.bl{background:#131a22;color:#c3cedb}.cm{color:#c3cedb}
 .prio{background:#241717;border-color:#5a2b24}}
</style></head><body><div class="wrap">
<h1>Feedback clasificado — GB Running Team</h1>
<div class="sub">${esc(fecha)} · ${rows.length} sesiones con feedback · ${d.coach||''}</div>
${CRIT}
<div class="tabs">
  <button class="tab active" data-p="base">🔵 Base <span class="n">${base.length}</span></button>
  <button class="tab" data-p="espec">🎯 Específicos a controlar <span class="n">${espec.length}</span></button>
  <button class="tab" data-p="comp">🏁 Competencias <span class="n">${comps.length+counts.length}</span></button>
  <button class="tab" data-p="dol">🩹 Dolores <span class="n">${dolores.length}</span></button>
</div>
<div class="panel active" id="base">
  <p class="sub">Ejecutado limpio y en zona (base aeróbica, fuerza y también calidad con sRPE acorde): confirman adherencia, no requieren devolución.</p>
  ${section(base, cardBase, false)}
</div>
<div class="panel" id="espec">
  ${prioHtml()}
  ${section(espec, cardEspec, true)}
</div>
<div class="panel" id="comp">${compSection()}</div>
<div class="panel" id="dol">
  ${dolores.length?section(dolores, cardDolor, false):'<p class="empty">Sin molestias activas reportadas. 👍</p>'}
  ${mejoras.length?`<div style="margin-top:14px"><div class="athname" style="background:#ece0f3;color:#4a235a">🟣 Mejoras (progresión buena de una molestia)</div>${mejoras.map(cardMejora).join('')}</div>`:''}
</div>
<script>
document.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{
  document.querySelectorAll('.tab').forEach(x=>x.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(x=>x.classList.remove('active'));
  t.classList.add('active'); document.getElementById(t.dataset.p).classList.add('active');
  window.scrollTo(0,0);
});
</script>
</div></body></html>`;

fs.writeFileSync(OUT, html);
console.log(`OK -> ${OUT}`);
console.log(`Base: ${base.length} · Específicos: ${espec.length} (alertas: ${alertas.length}) · Competencias: ${comps.length+counts.length} · Dolores: ${dolores.length} (mejoras: ${mejoras.length})`);
