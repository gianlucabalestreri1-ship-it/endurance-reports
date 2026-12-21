#!/usr/bin/env node
// Renovación — diseño RUDIMENTARIO (pedido coach 2026-11-26): por atleta solo
// nombre · formulario · tabla de ejecución (semanas×días) · análisis fino + próximo paso.
// Sin chips/pills/barras/colores de alerta. El análisis lo escribe el coach-asistente en
// report/renovacion-analisis.json (razonado y contrastado contra data/) y acá se inyecta.
// Uso: node generator/renovacion-simple.js  → report/Renovacion-Simple.html
const fs=require("fs"),path=require("path");
const DIR=path.join(__dirname,"..","report");
const esc=s=>String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9\s]/g," ").replace(/\s+/g," ").trim();
const toks=s=>norm(s).split(" ").filter(Boolean);
const FORMS=(()=>{try{return Object.values(JSON.parse(fs.readFileSync(DIR+"/form-responses.json","utf8")));}catch(e){return [];}})();
const ANA=(()=>{try{return JSON.parse(fs.readFileSync(DIR+"/renovacion-analisis.json","utf8"));}catch(e){return {};}})();
function matchForm(name){const nt=toks(name);let best=null,bo=0;for(const v of FORMS){const ft=toks(v.name);let sc=0;for(const a of ft)if(nt.some(b=>a===b||(a.length>=3&&b.length>=3&&(a.startsWith(b)||b.startsWith(a)))))sc++;if(sc>bo){bo=sc;best=v;}}return bo>=2?best:null;}
function lookupAna(name){const n=norm(name);if(ANA[n])return ANA[n];const hit=Object.keys(ANA).find(k=>{const kt=k.split(" ");return kt.length>=2&&kt.every(t=>n.includes(t));});return hit?ANA[hit]:null;}

const isDone=s=>!s.future&&!s.strength&&(s.executed||s.sRPE!=null||(s.comment&&s.comment.trim())||(Array.isArray(s.blocks)&&s.blocks.some(b=>(b.exec||[]).length)));
const fmtDM=d=>{const m=String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}`:esc(d);};
const DOW=["Do","Lu","Ma","Mi","Ju","Vi","Sa"], ORDER=[1,2,3,4,5,6,0];

function cellSessions(list){
  return list.map(s=>{
    if(s.strength) return `<div class="fz">Fuerza</div>`;
    let det="";
    const ws=(s.blocks||[]).filter(b=>b.kind==="work");
    if(s.future) det=`<span class="mut">(programada)</span>`;
    else if(!isDone(s)) det=`<span class="mut">— no reportada</span>`;
    else if(ws.length){
      let anyExec=false;
      det=ws.map(b=>{
        const z=b.zone!=null?` Z${b.zone}`:"";
        const obj=b.range?` (${esc(b.range)})`:"";
        let ex="";
        if((b.exec||[]).length){anyExec=true; ex=" = "+esc(b.exec.join(" "));}
        else if(b.noExec&&!s.hasFit) ex=" = —";
        return `<div class="bl">${esc(b.label||"")}${z}${obj}${ex}</div>`;
      }).join("");
      if(!anyExec&&s.realPace) det+=`<div class="bl">= ${esc(s.realPace)} <span class="mut">(medio)</span></div>`;
    } else if(s.realPace) det=`${s.targetPace?"("+esc(s.targetPace)+") ":""}= ${esc(s.realPace)}`;
    const sr=s.sRPE!=null?` <span class="mut">sRPE ${esc(s.sRPE)}</span>`:"";
    const pain=s.painClass==="active"?` <span class="pain">dolor</span>`:"";
    const mom=s.moment==="PM"?` <span class="mut">(PM)</span>`:"";
    return `<div class="sx"><span class="st">${esc(s.title||"")}</span>${mom}${sr}${pain}<div class="dt">${det}</div></div>`;
  }).join("");
}
function execTable(d){
  const micros=(d.micros||[]).filter(m=>!m.future);
  const colset=new Set();
  const rows=micros.map(m=>{
    const byDow={};
    for(const s of (m.sessions||[])){
      if(s.strength) continue;
      const dw=new Date(s.date+"T00:00:00").getDay();
      (byDow[dw]=byDow[dw]||[]).push(s); colset.add(dw);
    }
    return {m,byDow};
  });
  const cols=ORDER.filter(dw=>colset.has(dw));
  if(!cols.length) return `<p class="mut">Sin ejecución registrada en el período.</p>`;
  const head=`<tr><th class="wk"></th>${cols.map(dw=>`<th>${DOW[dw]}</th>`).join("")}</tr>`;
  const body=rows.map((r,i)=>{
    const tds=cols.map(dw=>`<td>${r.byDow[dw]?cellSessions(r.byDow[dw]):""}</td>`).join("");
    return `<tr><th class="wk">S${i+1}<div class="mut">${fmtDM(r.m.start)}</div></th>${tds}</tr>`;
  }).join("");
  return `<table class="ex"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}
function formB(fr){
  if(!fr) return `<p class="mut">Sin formulario en la ventana.</p>`;
  const map={}; for(const [q,a] of fr.qa) map[q]=a;
  const order=["Molestia","Carreras","Cambios","Sueño","Estrés","Energía","Motivación","Peso","Recup. pre-sesión","Nota"];
  const lines=order.filter(k=>map[k]&&map[k].trim()).map(k=>`<div><b>${esc(k)}:</b> ${esc(String(map[k]).replace(/\s+/g," ").slice(0,200))}</div>`);
  return `<div class="mut mb">Respondido ${fmtDM(fr.date)}</div>${lines.join("")}`;
}
const toMin=s=>{const m=String(s||"").match(/(?:(\d+)h\s*)?(\d+).(\d{2})/);return m?((m[1]?+m[1]*60:0)+ +m[2]+(+m[3])/60):0;};
function lastSessionDate(d){let mx="";for(const m of (d.micros||[]))for(const s of (m.sessions||[])){const dt=String(s.date||"").slice(0,10);if(/^\d{4}-\d{2}-\d{2}$/.test(dt)&&dt>mx)mx=dt;}return mx;}
function overdueDays(d){const e=lastSessionDate(d)||(d.plan&&d.plan.end)||"";const m=String(e).match(/(\d{4})-(\d{2})-(\d{2})/);if(!m)return -9999;const end=new Date(+m[1],+m[2]-1,+m[3]);const t=new Date();t.setHours(0,0,0,0);return Math.round((t-end)/86400000);}
function urgTag(d){const od=overdueDays(d);if(od===-9999)return"";if(od>0)return`<span class="urg ov">⚠ Vencido hace ${od} día${od!==1?"s":""}</span>`;if(od===0)return`<span class="urg ov">⚠ Vence hoy</span>`;return`<span class="urg">Vence en ${-od} día${-od!==1?"s":""}</span>`;}
function volMeta(d){
  let peak=0;
  for(const m of (d.micros||[])){ if(m.future)continue; let p=0; for(const s of (m.sessions||[])){ if(s.strength)continue; p+=toMin(s.progDur); } if(p>peak)peak=p; }
  const timeBased=(d.planPeakKm||0)<10; // plan por tiempo (CaCo/iniciante) → minutos, no km
  if(timeBased) return peak?`pico ~${Math.round(peak)}'/sem`:"";
  return d.planPeakKm?`pico ${d.planPeakKm} km`:"";
}
const MC_DAYS=["Lu","Ma","Mi","Ju","Vi","Sa","Do"];
function mcat(t){ t=String(t||"").toLowerCase();
  if(/recuperaci|descanso/.test(t)) return "c-rec";
  if(/hit|vo2|race pace|glucol|cuesta|neuro/.test(t)) return "c-hit";
  if(/tempo|umbral/.test(t)) return "c-tht";
  if(/base|trote|caminata|rodaje|progresiv|ladrillo|bici/.test(t)) return "c-lit";
  if(/fuerza/.test(t)) return "c-fz";
  return ""; }
function microTable(mc){
  if(!mc||!Array.isArray(mc.semanas)||!mc.semanas.length) return "";
  const days=MC_DAYS.filter(dd=>mc.semanas.some(w=>w.dias&&w.dias[dd]));
  if(!days.length) return "";
  const head=`<tr><th class="mw"></th>${days.map(dd=>`<th>${dd}</th>`).join("")}</tr>`;
  const body=mc.semanas.map(w=>`<tr><th class="mw">${esc(w.sem||"")}</th>${days.map(dd=>{const v=w.dias&&w.dias[dd];return v?`<td class="${mcat(v)}">${esc(v)}</td>`:`<td class="c-off"></td>`;}).join("")}</tr>`).join("");
  return `<div class="micro"><div class="microt">Microciclo recomendado${mc.titulo?` · ${esc(mc.titulo)}`:""}</div>`
    +`<table class="mc"><thead>${head}</thead><tbody>${body}</tbody></table>`
    +(mc.nota?`<div class="micron">${esc(mc.nota)}</div>`:"")+`</div>`;
}
function anaB(d){
  const a=lookupAna(d.athlete);
  if(!a) return `<p class="mut">Análisis pendiente (lo completo si el formato te cierra).</p>`;
  const join=(...xs)=>xs.filter(Boolean).join("\n");
  const rows=[];
  const R=(lab,v,raw)=>{if(!v)return;const cell=raw?v:esc(v).replace(/\n/g,"<br>");rows.push(`<tr><th>${lab}</th><td>${cell}</td></tr>`);};
  R("Objetivo / carreras",a.objetivo);
  R("Qué hizo este mes",join(a.km,a.mes));
  R("Próximo paso",join(a.paso,a.estimulos));
  if(a.microciclo)R("Microciclo recomendado",microTable(a.microciclo),true);
  else R("Microciclo recomendado",a.micro);
  R("Qué comunicarle",a.comunicar);
  return `<table class="ana"><tbody>${rows.join("")}</tbody></table>`;
}
function groupBlock(u){
  const G=(ANA.__grupos||{})[u.title]||{};
  const nombre=G.nombre||u.titleRaw||"Grupo";
  const line=(lab,v)=>v?`<div class="gr"><b>${lab}:</b> ${esc(v)}</div>`:"";
  const banner=`<div class="gh"><h2>👥 Grupo — ${esc(nombre)} <span class="gn">${u.members.length} atletas</span></h2>`
    +`<div class="gmeta">${u.members.map(m=>esc(String(m.athlete).trim())).join(" · ")}</div></div>`
    +line("Objetivo del grupo",G.objetivo)+line("Estado",G.estado)
    +(G.decision?`<div class="gr gd"><b>Decisión de grupo:</b> ${esc(G.decision)}</div>`:"");
  return `<div class="gwrap">${banner}${u.members.map(block).join("")}</div>`;
}
const KM=(()=>{const m={};try{for(const f of fs.readdirSync(DIR).filter(f=>/^km-\d+\.json$/.test(f))){const p=JSON.parse(fs.readFileSync(path.join(DIR,f),"utf8"));m[String(p.planId)]=p;}}catch(e){}return m;})();
function volB(d){
  const p=KM[String(d._pid)];
  if(!p||p.byTime) return ""; // por tiempo (CaCo) o sin dato → sin bloque km
  const ms=(p.monthly||[]).slice(-4);
  if(!ms.length) return "";
  const head=`<tr><th class="vk"></th>${ms.map(m=>`<th>${esc(m.month.slice(5)+"/"+m.month.slice(2,4))}</th>`).join("")}</tr>`;
  const rowK=`<tr><th class="vk">km/sem ejec</th>${ms.map(m=>`<td>${m.kmwk}</td>`).join("")}</tr>`;
  const ref=p.rocesRangeKmWk?` · <b>Referencia Roces</b> (${esc(p.rocesBucket)}, año ${p.rocesYear}): <b>${esc(p.rocesRangeKmWk)} k/sem</b>`:"";
  const z=p.recentZeroWeeks?` <span class="mut">(${p.recentZeroWeeks} sem sin reporte)</span>`:"";
  return `<div class="vol"><table class="vt"><thead>${head}</thead><tbody>${rowK}</tbody></table>`
    +`<div class="volnote">Reciente típico: <b>${p.recentTypicalKmWk} k/sem</b>${z} · 1er plan ET ${esc(p.firstPlanDate||"?")} (≈${p.trainingAgeY==null?"?":p.trainingAgeY} años)${ref}</div></div>`;
}
function block(d){
  const fr=matchForm(d.athlete);
  const vol=volB(d);
  return `<section class="at">
    <div class="athead"><h2>${esc(d.athlete)} ${urgTag(d)}</h2>
    <div class="meta">${esc(d.plan.title)} · ${esc(d.discipline||"")}${(()=>{const v=volMeta(d);return v?` · ${v}`:"";})()} · plan ${esc(d.plan.start)}→${esc(d.plan.end)}</div></div>
    <h3>Formulario</h3>${formB(fr)}
    <h3>Ejecución del mes</h3>${execTable(d)}
    ${vol?`<h3>Volumen (3 meses) + referencia</h3>${vol}`:""}
    <h3>Análisis y próximo paso</h3>${anaB(d)}
  </section>`;
}

const files=fs.readdirSync(DIR).filter(f=>/^renewal-\d+-data\.json$/.test(f)).map(f=>{const o=JSON.parse(fs.readFileSync(path.join(DIR,f),"utf8"));o._pid=(f.match(/renewal-(\d+)-data/)||[])[1];return o;});
// agrupar por PLAN (mismo título, ≥3 = grupo); grupos juntos (macro + individuales), ubicados por su atleta más urgente
const byTitle={}; for(const f of files){const t=norm(f.plan&&f.plan.title);(byTitle[t]=byTitle[t]||[]).push(f);}
const units=[];
for(const t of Object.keys(byTitle)){const members=byTitle[t];
  if(members.length>=3){members.sort((a,b)=>overdueDays(b)-overdueDays(a)||String(a.athlete).localeCompare(String(b.athlete),"es"));
    units.push({type:"group",title:t,titleRaw:members[0].plan.title,members,urg:Math.max(...members.map(overdueDays))});}
  else members.forEach(f=>units.push({type:"single",f,urg:overdueDays(f)}));}
// orden por URGENCIA: vencidos primero (más vencido arriba), luego por vencer (más cercano arriba)
units.sort((a,b)=>b.urg-a.urg || String((a.f||a.members[0]).athlete).localeCompare(String((b.f||b.members[0]).athlete),"es"));

// ---- shell: índice de triage + panel de UN atleta + modo foco ----
function statsOf(d){let due=0,exec=0,pain=false;for(const m of (d.micros||[]))for(const s of (m.sessions||[])){if(s.strength)continue;if(s.painClass==="active")pain=true;if(s.due&&!s.future){due++;if(s.executed)exec++;}}return{adh:due?Math.round(exec/due*100):null,pain};}
units.forEach((u,i)=>{u.id="u"+i;});
const indexItems=units.map(u=>{
  const g=u.type==="group";
  const f=u.f||u.members[0];
  const name=g?(u.titleRaw||"Grupo"):String(f.athlete).trim();
  const od=u.urg;
  const urg=od<=-9999?"":(od>0?`<span class="ic ov">venc ${od}d</span>`:od===0?`<span class="ic ov">hoy</span>`:`<span class="ic">en ${-od}d</span>`);
  const st=g?null:statsOf(f);
  let adhChip="";if(st&&st.adh!=null){const cl=st.adh>=80?"a-hi":st.adh>=50?"a-mid":"a-lo";adhChip=`<span class="ic ${cl}">${st.adh}%</span>`;}
  const painChip=(st&&st.pain)?'<span class="ic pn">molestia</span>':"";
  const cnt=g?`<span class="ic">${u.members.length} atl</span>`:"";
  const key=g?("grp:"+name):name;
  return `<li class="ixli" data-ov="${od>0?1:0}" data-pain="${(st&&st.pain)?1:0}"><button class="ix" data-tgt="${u.id}"><span class="ixn">${g?"👥 ":""}${esc(name)}</span><span class="ixc">${urg}${adhChip}${cnt}${painChip}</span></button><input type="checkbox" class="dn" data-key="${esc(key)}" title="marcar decidido"></li>`;
}).join("");
const panelHtml=units.map(u=>`<article class="unit" id="${u.id}">`+(u.type==="group"?groupBlock(u):block(u.f))+`</article>`).join("\n");

const css=`*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif}
.wrap{max-width:1000px;margin:0 auto;padding:20px 16px 60px}
h1{font-size:19px;margin:0 0 16px;border-bottom:2px solid #111;padding-bottom:6px}
.at{margin:0 0 30px;padding-bottom:22px;border-bottom:1px solid #ddd}
.athead{background:#1f3a5f;color:#fff;border-radius:8px;padding:9px 13px;margin:28px 0 8px}
.athead h2{font-size:17px;margin:0;color:#fff}
.urg{font-size:11px;font-weight:700;background:rgba(255,255,255,.22);color:#fff;border-radius:5px;padding:1px 8px;vertical-align:middle;white-space:nowrap}
.urg.ov{background:#c0392b}
.meta{color:#cfe0f0;font-size:12px;margin:2px 0 0}
.at h3{font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:#333;margin:14px 0 5px;border-left:3px solid #111;padding-left:7px}
.mut{color:#888}.mb{margin-bottom:4px}.pain{color:#b00;font-weight:600}.fz{color:#888;font-size:12px}
table.ex{border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed}
table.ex th,table.ex td{border:1px solid #ccc;padding:5px 6px;vertical-align:top;text-align:left}
table.ex thead th{background:#f2f2f2;font-weight:700;text-align:center}
th.wk{width:58px;background:#f8f8f8;font-weight:700;color:#333;text-align:center;font-size:12px}
.sx{margin:0 0 6px}.sx:last-child{margin:0}.st{font-weight:600}.dt{color:#222}.bl{margin:1px 0}
.ar{display:flex;gap:10px;margin:0 0 7px}.al{flex:0 0 150px;font-weight:700;color:#333;font-size:12px}.av{flex:1}
table.ana{border-collapse:collapse;width:100%;font-size:13px;margin:2px 0}
table.ana th{width:158px;text-align:left;vertical-align:top;background:#eef2f7;color:#1f3a5f;font-weight:700;font-size:12px;border:1px solid #cbd3dc;padding:7px 9px;line-height:1.35}
table.ana td{vertical-align:top;border:1px solid #cbd3dc;padding:7px 10px;color:#1a2430}
table.ana td .micro{margin:0}
@media(max-width:640px){table.ana th{width:110px}}
.micro{margin:9px 0 2px}
.microt{font-weight:700;color:#1f3a5f;font-size:12.5px;margin-bottom:4px}
table.mc{border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed}
table.mc th,table.mc td{border:1px solid #cbd3dc;padding:5px 6px;text-align:center;vertical-align:middle}
table.mc thead th{background:#1f3a5f;color:#fff;font-weight:700}
th.mw{background:#eef2f7;color:#1f3a5f;font-weight:700;width:70px}
td.c-lit{background:#eaf2fb}td.c-tht{background:#fff3da}td.c-hit{background:#fde7e4}
td.c-rec{background:#eef0f2;color:#555}td.c-fz{background:#f4f4f4;color:#777}td.c-off{background:#fafafa}
.micron{color:#555;font-size:12px;margin-top:4px;font-style:italic}
.gwrap{border:2px solid #2e7d4f;border-radius:10px;padding:0 12px 10px;margin:30px 0;background:#f6faf7}
.gh{background:#2e7d4f;color:#fff;border-radius:0 0 8px 8px;padding:11px 14px;margin:0 -12px 6px}
.gh h2{margin:0;font-size:17px;color:#fff}
.gh .gn{font-size:12px;font-weight:600;background:rgba(255,255,255,.22);border-radius:10px;padding:1px 8px;margin-left:6px;vertical-align:middle}
.gmeta{color:#d6ede0;font-size:12px;margin-top:4px}
.gr{font-size:13px;margin:7px 2px 0;color:#2b3542}
.gd{background:#eaf5ee;border:1px solid #bfe0cb;border-radius:6px;padding:8px 10px;margin-top:9px}
.gwrap .at:last-child{border-bottom:none;padding-bottom:4px}
.vol{margin:2px 0}table.vt{border-collapse:collapse;font-size:12px}
table.vt th,table.vt td{border:1px solid #cbd3dc;padding:3px 10px;text-align:center}
table.vt thead th{background:#eef2f7;color:#1f3a5f;font-weight:700}
th.vk{background:#f8f8f8;text-align:left;font-weight:700;color:#333}
.volnote{color:#333;font-size:12px;margin-top:4px}
@media(max-width:640px){.ar{flex-direction:column;gap:1px}.al{flex-basis:auto}table.ex,table.mc{font-size:11px}}
#app{display:flex;max-width:1280px;margin:0 auto;align-items:flex-start}
#index{flex:0 0 274px;position:sticky;top:0;max-height:100vh;overflow:auto;border-right:1px solid #e3e3e3;padding:14px 10px 50px;background:#fafbfc}
#panel{flex:1;min-width:0;max-width:1000px;padding:14px 24px 80px}
body.focus #index{display:none}
.ihead{font-size:16px;font-weight:800;color:#1f3a5f;padding:0 4px 8px;border-bottom:2px solid #1f3a5f;margin-bottom:8px}
.ihead .icount{font-size:11px;font-weight:600;color:#777;margin-left:6px}
.filters{display:flex;gap:4px;margin:0 2px 8px}
.flt{font:600 11px sans-serif;border:1px solid #cdd5de;background:#fff;color:#44525f;border-radius:12px;padding:3px 9px;cursor:pointer}
.flt.on{background:#1f3a5f;color:#fff;border-color:#1f3a5f}
.ixul{list-style:none;margin:0;padding:0}
.ixli{display:flex;align-items:center;gap:4px;border-bottom:1px solid #eef0f2}
.ixli.sel{background:#e9f0f8}
.ixli.done .ixn{text-decoration:line-through;color:#aab}
.ix{flex:1;min-width:0;text-align:left;background:none;border:0;cursor:pointer;padding:7px 5px;font:inherit;color:#1a2430}
.ixn{display:block;font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ixc{display:flex;flex-wrap:wrap;gap:3px;margin-top:3px}
.ic{font-size:10px;font-weight:700;color:#55606c;background:#eceff2;border-radius:4px;padding:1px 5px}
.ic.ov{background:#c0392b;color:#fff}
.ic.a-hi{background:#e3f3e8;color:#1f7a3d}.ic.a-mid{background:#fff3da;color:#8a6500}.ic.a-lo{background:#fde3df;color:#b23}
.ic.pn{background:#f3e3fb;color:#7b2fb0}
.dn{flex:0 0 auto;margin:0 4px;width:15px;height:15px;cursor:pointer}
.pbar{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:12px;background:#fff;border-bottom:1px solid #e3e3e3;margin:-14px -24px 12px;padding:8px 24px}
#cnt{font-weight:800;color:#1f3a5f;font-size:14px}
.pbar .hint{color:#99a2ab;font-size:11px}
#focusBtn{margin-left:auto;font:600 12px sans-serif;border:1px solid #1f3a5f;background:#fff;color:#1f3a5f;border-radius:6px;padding:4px 12px;cursor:pointer}
body.focus #focusBtn{background:#1f3a5f;color:#fff}
.unit{display:none}.unit.active{display:block}
.unit .at{margin:0;border-bottom:none}
.unit .athead{margin-top:4px}
@media print{#index{display:none}.pbar{display:none}.unit{display:block!important;page-break-after:always}#panel{max-width:none}}
@media(max-width:820px){#app{flex-direction:column}#index{flex-basis:auto;position:static;max-height:260px;width:100%;border-right:0;border-bottom:1px solid #e3e3e3}}`;

const script=`<script>(function(){
var pu=[].slice.call(document.querySelectorAll('#panel .unit'));
var items=[].slice.call(document.querySelectorAll('#index .ixli'));
function idxOf(id){for(var k=0;k<pu.length;k++)if(pu[k].id===id)return k;return 0;}
var cur=0;
function show(i){i=Math.max(0,Math.min(pu.length-1,i));pu.forEach(function(u,k){u.classList.toggle('active',k===i);});items.forEach(function(it,k){it.classList.toggle('sel',k===i);});cur=i;var pc=document.getElementById('cnt');if(pc)pc.textContent=(i+1)+' / '+pu.length;if(items[i])items[i].scrollIntoView({block:'nearest'});var p=document.getElementById('panel');if(p)p.scrollTop=0;window.scrollTo(0,0);}
document.querySelectorAll('#index .ix').forEach(function(b){b.addEventListener('click',function(){show(idxOf(b.getAttribute('data-tgt')));});});
document.addEventListener('keydown',function(e){if(e.target&&/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if(e.key==='ArrowRight'||e.key==='ArrowDown'||e.key==='j'){show(cur+1);e.preventDefault();}else if(e.key==='ArrowLeft'||e.key==='ArrowUp'||e.key==='k'){show(cur-1);e.preventDefault();}else if(e.key==='f'){document.body.classList.toggle('focus');}});
var fb=document.getElementById('focusBtn');if(fb)fb.addEventListener('click',function(){document.body.classList.toggle('focus');});
document.querySelectorAll('.flt').forEach(function(b){b.addEventListener('click',function(){document.querySelectorAll('.flt').forEach(function(x){x.classList.remove('on');});b.classList.add('on');var f=b.getAttribute('data-f');items.forEach(function(it){var ok=f==='all'||(f==='ov'&&it.getAttribute('data-ov')==='1')||(f==='pain'&&it.getAttribute('data-pain')==='1');it.style.display=ok?'':'none';});});});
try{document.querySelectorAll('.dn').forEach(function(c){var k='renov-done:'+c.getAttribute('data-key');if(localStorage.getItem(k)==='1'){c.checked=true;c.closest('.ixli').classList.add('done');}c.addEventListener('change',function(){try{localStorage.setItem(k,c.checked?'1':'0');}catch(e){}c.closest('.ixli').classList.toggle('done',c.checked);});});}catch(e){}
show(0);
})();</script>`;
const html=`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Renovación (simple)</title><style>${css}</style></head><body>
<div id="app">
<aside id="index"><div class="ihead">Renovación<span class="icount">${files.length} atletas</span></div>
<div class="filters"><button class="flt on" data-f="all">Todos</button><button class="flt" data-f="ov">Vencidos</button><button class="flt" data-f="pain">Molestia</button></div>
<ul class="ixul">${indexItems}</ul></aside>
<main id="panel"><div class="pbar"><span id="cnt"></span><span class="hint">← → cambia de atleta · f = foco</span><button id="focusBtn">Foco</button></div>
${panelHtml}</main>
</div>${script}</body></html>`;
fs.writeFileSync(DIR+"/Renovacion-Simple.html",html);
console.log("OK -> report/Renovacion-Simple.html |",files.length,"atletas |",html.length,"bytes");
