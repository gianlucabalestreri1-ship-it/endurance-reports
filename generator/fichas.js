#!/usr/bin/env node
// fichas.js — Ficha de SEGUIMIENTO longitudinal por atleta (piloto, pedido coach 2026-12-15).
// Centraliza info DEPURADA (macro, no cada recovery run): ficha · objetivos · km mensual +
// referencia Roces · adherencia · lesiones (log) · formulario · análisis/decisión actual ·
// historial de renovaciones. Fuentes LOCALES (ya en report/): renewal-*, km-*, análisis, form.
// Escribe report/fichas/<pid>.json (perfil durable) + report/Fichas-Seguimiento.html (acceso acá).
// Uso: node generator/fichas.js [plan_id ...]   (sin args = todos los renewal-*-data.json presentes)
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'report');
const FDIR = path.join(DIR, 'fichas');
fs.mkdirSync(FDIR, { recursive: true });
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { return null; } };
const fmtDM = (d) => { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(d || ''); };
const TODAY = new Date().toISOString().slice(0, 10);

const ANA = read('renovacion-analisis.json') || {};
const FORMS = (() => { const f = read('form-responses.json') || {}; return Object.values(f); })();
function lookupAna(name) { const n = norm(name); if (ANA[n]) return ANA[n]; const hit = Object.keys(ANA).filter((k) => k !== '__grupos').find((k) => { const kt = k.split(' '); return kt.length >= 2 && kt.every((t) => n.includes(t)); }); return hit ? ANA[hit] : null; }
function matchForm(name) { const nt = norm(name).split(' ').filter(Boolean); let best = null, bo = 0; for (const v of FORMS) { const ft = norm(v.name).split(' ').filter(Boolean); let sc = 0; for (const a of ft) if (nt.some((b) => a === b || (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))))) sc++; if (sc > bo) { bo = sc; best = v; } } return bo >= 2 ? best : null; }

function buildProfile(pid) {
  const rd = read(`renewal-${pid}-data.json`); if (!rd) return null;
  const km = read(`km-${pid}.json`) || {};
  const a = lookupAna(rd.athlete) || {};
  const fr = matchForm(rd.athlete);
  const micros = (rd.micros || []).filter((m) => !m.future);
  // adherencia (solo runs, lo que trae renewal)
  const totP = micros.reduce((s, m) => s + (m.progSessions || 0), 0), totD = micros.reduce((s, m) => s + (m.doneSessions || 0), 0);
  const adh = totP ? Math.round(100 * totD / totP) : null;
  // lesiones: molestias activas reportadas (log corto, dedup por comentario)
  const lesiones = []; const seen = new Set();
  for (const m of micros) for (const s of (m.sessions || [])) {
    if (s.painClass === 'active') { const c = (s.comment || '').replace(/\s+/g, ' ').trim().slice(0, 140); const k = c.slice(0, 40); if (!seen.has(k)) { seen.add(k); lesiones.push({ date: s.date, nota: c }); } }
  }
  // última actividad
  let last = ''; for (const m of micros) for (const s of (m.sessions || [])) { const d = String(s.date || '').slice(0, 10); if (/^\d{4}-\d{2}-\d{2}$/.test(d) && d > last && (s.executed || s.sRPE != null)) last = d; }

  // ficha previa (seguimiento ACUMULA en el tiempo): conservar edad/sexo/notas cargadas antes
  const prev = (() => { try { return JSON.parse(fs.readFileSync(path.join(FDIR, `${pid}.json`), 'utf8')); } catch (_) { return null; } })();
  // lesiones: acumular con las previas, dedup por fecha+nota
  const prevLes = (prev && Array.isArray(prev.lesiones)) ? prev.lesiones : [];
  const lesAll = [...prevLes, ...lesiones]; const lesSeen = new Set(); const lesionesHist = lesAll.filter((l) => { const k = l.date + '|' + (l.nota || '').slice(0, 30); if (lesSeen.has(k)) return false; lesSeen.add(k); return true; }).sort((x, y) => (y.date || '').localeCompare(x.date || ''));
  // BITÁCORA = las notas de análisis que el COACH escribió al renovar (su decisión/comunicación real,
  // NO mi recomendación) + el bloque realmente programado en esa fecha (de historial_planes).
  const planAt = (d) => (km.historial_planes || []).filter((p) => p.start <= d && (!p.end || p.end >= d)).map((p) => p.title)[0] || '';
  const bitacora = (km.analisis_notas || []).map((n) => ({ fecha: n.date, bloque: planAt(n.date), nota: n.nota }));

  const profile = {
    planId: String(pid), athlete: rd.athlete, actualizado: TODAY,
    ficha: { disciplina: rd.discipline || '', por_tiempo: !!km.byTime,
      primer_plan_ET: km.firstPlanDate || null, anios_entrenamiento: km.trainingAgeY,
      edad: (prev && prev.ficha && prev.ficha.edad) || null, sexo: (prev && prev.ficha && prev.ficha.sexo) || null /* por completar: ET athlete_list / intake */ },
    objetivo: a.objetivo || (prev && prev.objetivo) || null,
    vol_historico: km.vol_historico || null,
    km_actual: km.recentTypicalKmWk ?? null,
    roces_ref: km.rocesRangeKmWk ? { bucket: km.rocesBucket, anio: km.rocesYear, km_sem: km.rocesRangeKmWk } : null,
    km_mensual: km.monthly || [],
    tests: km.tests || [],
    prs: km.prs || [],
    techos: km.techos || null,
    carreras: km.carreras || [],
    historial_planes: km.historial_planes || [],
    lesiones: lesionesHist,
    bitacora,
    notas_coach: (prev && prev.notas_coach) || null,
    ultima_actividad: last || null,
  };
  fs.writeFileSync(path.join(FDIR, `${pid}.json`), JSON.stringify(profile, null, 1));
  return profile;
}

// ---------- HTML ----------
function volHist(p) {
  const v = p.vol_historico;
  if (!p.vol_historico && p.ficha.por_tiempo) return '<span class="mut">Plan por tiempo (km n/a).</span>';
  if (!v || !(v.por_anio || []).length) return '<span class="mut">Sin historial de km.</span>';
  const head = `<tr><th class="lh">Año</th>${v.por_anio.map((y) => `<th>${esc(y.anio)}</th>`).join('')}</tr>`;
  const row = `<tr><th class="lh">km/sem prom.</th>${v.por_anio.map((y) => `<td>${y.km_sem}</td>`).join('')}</tr>`;
  const ref = p.roces_ref ? ` · <b>ref. Roces</b> (año ${p.roces_ref.anio}): ${esc(p.roces_ref.km_sem)}` : '';
  return `<table class="kt"><thead>${head}</thead><tbody>${row}</tbody></table>`
    + `<div class="note"><b>Actual:</b> ${p.km_actual ?? '?'} k/sem · <b>Pico histórico:</b> ${v.pico_semana_km ?? '?'} k/sem${ref}</div>`;
}
function prsHtml(prs) {
  const WANT = [5, 8, 10, 15, 21, 42];
  const by = {}; for (const r of (prs || [])) by[r.dist] = r;
  const cols = WANT.filter((d) => by[d]).concat((prs || []).map((r) => r.dist).filter((d) => !WANT.includes(d)));
  if (!cols.length) return '<span class="pend">sin PR por distancia (de carreras con tiempo)</span>';
  const head = `<tr>${cols.map((d) => `<th>${d}K</th>`).join('')}</tr>`;
  const row = `<tr>${cols.map((d) => `<td><b>${esc(by[d].tiempo)}</b><div class="mut">${fmtDM(by[d].date)}</div></td>`).join('')}</tr>`;
  return `<table class="kt"><thead>${head}</thead><tbody>${row}</tbody></table>`;
}
function carrerasHtml(cs) {
  if (!cs || !cs.length) return '<span class="mut">Sin competencias en ET.</span>';
  const done = cs.filter((c) => c.tiempo), pend = cs.filter((c) => !c.tiempo && c.date >= TODAY);
  const d = done.slice().reverse().map((c) => `<div class="race"><b>${fmtDM(c.date)}</b> · ${esc(c.name)} ${c.priority ? `<span class="mut">[${esc(c.priority)}]</span>` : ''} → <b>${esc(c.tiempo)}</b>${c.rpe !== '' ? ` <span class="mut">sRPE ${esc(c.rpe)}</span>` : ''}${c.comentario ? `<div class="mut">${esc(c.comentario.slice(0, 180))}</div>` : ''}</div>`).join('');
  const u = pend.length ? `<div class="sub">Próximas</div>` + pend.map((c) => `<div><b>${fmtDM(c.date)}</b> · ${esc(c.name)} ${c.priority ? `<span class="mut">[${esc(c.priority)}]</span>` : ''}</div>`).join('') : '';
  return (d || '<span class="mut">Sin resultados cargados.</span>') + u;
}
function testsHtml(ts) {
  if (!ts || !ts.length) return '<span class="pend">sin tests registrados en ET</span>';
  return ts.slice(0, 8).map((t) => `<div><b>${fmtDM(t.date)}</b> · ${esc(t.title || 'Test')}${t.fit ? ' <span class="mut">(FIT)</span>' : ''}${t.nota ? `<div class="mut">${esc(t.nota.slice(0, 160))}</div>` : ''}</div>`).join('');
}
function planesHtml(ps) {
  if (!ps || !ps.length) return '<span class="mut">—</span>';
  return ps.slice(-12).reverse().map((p) => `<div><span class="mut">${fmtDM(p.start)}${p.end ? '→' + fmtDM(p.end) : ''}</span> ${esc(p.title || '(sin título)')}</div>`).join('');
}
function techosHtml(tc) {
  if (!tc) return '<span class="mut">—</span>';
  const row = (lab, o) => o ? `<div><b>${lab}:</b> ${o.min}'${o.format ? ` <span class="mut">(${esc(o.format)})</span>` : ''} · ${fmtDM(o.date)}</div>` : '';
  const out = row('Tirada más larga', tc.tirada_larga) + row('Máx HIT (Z5-6)', tc.max_hit) + row('Máx umbral/tempo (ThT)', tc.max_tht);
  return (out || '<span class="mut">Sin sesiones de calidad ejecutadas.</span>') + `<div class="mut" style="font-size:11px;margin-top:3px">El formato es el título de la sesión; el tiempo por intensidad sale del split LIT/ThT/HIT. Pausa/zona exacta (Z5 vs Z6): ver sesión.</div>`;
}
function bitacoraHtml(bit) {
  if (!bit || !bit.length) return '<span class="mut">Sin notas de análisis en ET.</span>';
  return bit.map((b) => `<div class="bit"><b>${fmtDM(b.fecha)}</b>${b.bloque ? ` · <span class="mut">${esc(b.bloque)}</span>` : ''}<div>${esc(b.nota)}</div></div>`).join('');
}
// notas de seguimiento del asistente/coach (decisiones + puntos a revisar); acumulan en el tiempo
function notasCoachHtml(nc) {
  if (!nc) return '';
  const arr = Array.isArray(nc) ? nc : [nc];
  if (!arr.length) return '';
  const items = arr.slice().sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || ''))).map((n) =>
    `<div class="scnote"><b>${n.fecha ? fmtDM(n.fecha) : ''}${n.titulo ? ` · ${esc(n.titulo)}` : ''}</b><div>${esc(n.texto || '').replace(/\n/g, '<br>')}</div></div>`).join('');
  return `<div class="sec scbox"><div class="h">Seguimiento del coach</div>${items}</div>`;
}
function card(p) {
  const f = p.ficha;
  const edad = (f.edad ? `${f.edad} años` : '<span class="pend">edad: por completar</span>') + (f.sexo ? ` · ${esc(f.sexo)}` : '');
  const pico = (p.vol_historico && p.vol_historico.pico_semana_km) ? `pico ${p.vol_historico.pico_semana_km} k/sem` : '';
  const act = p.km_actual != null ? `actual ${p.km_actual} k/sem` : '';
  const headline = [esc(f.disciplina) + (f.por_tiempo ? ' · por tiempo' : ''), `≈${f.anios_entrenamiento ?? '?'} años en ET`, edad, pico, act].filter(Boolean).join(' · ');
  const les = p.lesiones.length ? p.lesiones.map((l) => `<div><b>${fmtDM(l.date)}:</b> ${esc(l.nota)}</div>`).join('') : '<span class="mut">Sin molestias registradas.</span>';
  return `<details class="at"><summary><b>${esc(p.athlete)}</b> <span class="mut">· ${headline}</span></summary>
  <div class="body">
    <div class="sec"><div class="h">Objetivo / horizonte</div><div>${p.objetivo ? esc(p.objetivo) : '<span class="pend">por definir</span>'}</div></div>
    ${notasCoachHtml(p.notas_coach)}
    <div class="sec"><div class="h">Volumen histórico</div>${volHist(p)}</div>
    <div class="sec"><div class="h">Capacidad demostrada (techos por estímulo)</div>${techosHtml(p.techos)}</div>
    <div class="sec"><div class="h">PRs por distancia</div>${prsHtml(p.prs)}</div>
    <div class="sec"><div class="h">Tests (evolución)</div>${testsHtml(p.tests)}</div>
    <div class="sec"><div class="h">Carreras / resultados</div>${carrerasHtml(p.carreras)}</div>
    <div class="sec"><div class="h">Historial de lesiones</div>${les}</div>
    <div class="sec"><div class="h">Historial de bloques (planes ET)</div>${planesHtml(p.historial_planes)}</div>
    <div class="sec"><div class="h">Bitácora — notas del coach al renovar</div>${bitacoraHtml(p.bitacora)}</div>
  </div></details>`;
}

function main() {
  let ids = process.argv.slice(2);
  if (!ids.length) ids = fs.readdirSync(DIR).filter((f) => /^renewal-\d+-data\.json$/.test(f)).map((f) => f.match(/renewal-(\d+)-data/)[1]);
  const profiles = ids.map(buildProfile).filter(Boolean).sort((a, b) => a.athlete.localeCompare(b.athlete, 'es'));
  const css = `*{box-sizing:border-box}body{margin:0;background:#f4f6f8;color:#111;font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif}
  .wrap{max-width:960px;margin:0 auto;padding:20px 16px 60px}h1{font-size:19px;margin:0 0 4px}.top{color:#666;font-size:12px;margin:0 0 16px}
  details.at{background:#fff;border:1px solid #d7dde3;border-radius:9px;margin:0 0 10px;overflow:hidden}
  summary{cursor:pointer;padding:11px 14px;font-size:15px;list-style:none;background:#1f3a5f;color:#fff;border-radius:8px}
  summary .mut{color:#cfe0f0;font-weight:400;font-size:12px}summary::-webkit-details-marker{display:none}
  .body{padding:6px 14px 12px}.sec{margin:10px 0;padding-top:8px;border-top:1px solid #eee}.sec:first-child{border-top:none}
  .h{font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:#1f3a5f;font-weight:700;margin-bottom:4px}
  .mut{color:#888}.pend{color:#b07d00;background:#fff6e0;border-radius:4px;padding:0 5px;font-size:12px}.mb{margin-bottom:4px}
  table.kt{border-collapse:collapse;font-size:12px;margin:2px 0}table.kt th,table.kt td{border:1px solid #cbd3dc;padding:3px 9px;text-align:center}
  table.kt thead th{background:#eef2f7;color:#1f3a5f}th.lh{background:#f8f8f8;text-align:left}
  .note{font-size:12px;margin-top:3px}.rd{font-size:13px;margin-top:5px;color:#222}.sub{font-weight:700;color:#1f3a5f;font-size:12px;margin:7px 0 3px}
  .bit{margin:0 0 6px;padding-left:9px;border-left:2px solid #d7dde3}.sec>div{font-size:13px}
  .scbox{background:#fff6e0;border:1px solid #f0d98a;border-top:1px solid #f0d98a;border-radius:7px;padding:8px 11px}.scbox .h{color:#8a6400}
  .scnote{margin:0 0 7px}.scnote:last-child{margin-bottom:0}.scnote>b{color:#8a6400}`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fichas de seguimiento</title><style>${css}</style></head><body><div class="wrap">
  <h1>Fichas de seguimiento</h1><div class="top">Piloto · ${profiles.length} atletas · actualizado ${TODAY} · (desplegá cada atleta)</div>
  ${profiles.map(card).join('\n')}
  </div></body></html>`;
  fs.writeFileSync(path.join(DIR, 'Fichas-Seguimiento.html'), html);
  console.log(`OK -> report/Fichas-Seguimiento.html | ${profiles.length} fichas | perfiles en report/fichas/`);
}
main();
