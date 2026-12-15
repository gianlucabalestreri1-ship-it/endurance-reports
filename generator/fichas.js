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

  const profile = {
    planId: String(pid), athlete: rd.athlete, actualizado: TODAY,
    ficha: { disciplina: rd.discipline || '', pico_km: rd.planPeakKm, por_tiempo: !!km.byTime,
      primer_plan_ET: km.firstPlanDate || null, anios_entrenamiento: km.trainingAgeY,
      edad: null, sexo: null /* por completar: ET athlete_list / intake */ },
    objetivos: a.objetivo || null,
    tests_prs: [] /* por completar: ET + coach */,
    km: { mensual: km.monthly || [], reciente_tipico_km_sem: km.recentTypicalKmWk ?? null,
      roces_ref: km.rocesRangeKmWk ? { bucket: km.rocesBucket, anio: km.rocesYear, km_sem: km.rocesRangeKmWk } : null,
      lectura: a.km || null },
    lesiones,
    formulario: fr ? { fecha: fr.date, qa: fr.qa } : null,
    analisis_actual: { mes: a.mes || null, paso: a.paso || null, estimulos: a.estimulos || null, microciclo: a.microciclo || null, comunicar: a.comunicar || null },
    renovaciones: [{ fecha: TODAY, plan: rd.plan && rd.plan.title, fase: (rd.periodMesos || []).join(' + '), adherencia: adh, ultima_actividad: last || null, decision: (a.paso || '').slice(0, 220) }],
    resultados_carrera: [] /* por completar: ET competitions */,
  };
  fs.writeFileSync(path.join(FDIR, `${pid}.json`), JSON.stringify(profile, null, 1));
  return profile;
}

// ---------- HTML ----------
function kmTable(km) {
  const ms = (km.mensual || []).slice(-6); if (!ms.length) return '<p class="mut">Sin km (plan por tiempo).</p>';
  const head = `<tr><th></th>${ms.map((m) => `<th>${esc(m.month.slice(5) + '/' + m.month.slice(2, 4))}</th>`).join('')}</tr>`;
  const r = `<tr><th class="lh">km/sem</th>${ms.map((m) => `<td>${m.kmwk}</td>`).join('')}</tr>`;
  const ref = km.roces_ref ? ` · <b>Roces</b> (${esc(km.roces_ref.bucket)}, año ${km.roces_ref.anio}): <b>${esc(km.roces_ref.km_sem)} k/sem</b>` : '';
  return `<table class="kt"><thead>${head}</thead><tbody>${r}</tbody></table><div class="note">Reciente típico: <b>${km.reciente_tipico_km_sem ?? '?'} k/sem</b>${ref}</div>` + (km.lectura ? `<div class="rd">${esc(km.lectura)}</div>` : '');
}
function micro(mc) {
  if (!mc || !Array.isArray(mc.semanas) || !mc.semanas.length) return '';
  const DD = ['Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa', 'Do'];
  const days = DD.filter((d) => mc.semanas.some((w) => w.dias && w.dias[d]));
  const head = `<tr><th></th>${days.map((d) => `<th>${d}</th>`).join('')}</tr>`;
  const body = mc.semanas.map((w) => `<tr><th class="lh">${esc(w.sem || '')}</th>${days.map((d) => `<td>${esc((w.dias && w.dias[d]) || '')}</td>`).join('')}</tr>`).join('');
  return `<div class="sub">Microciclo${mc.titulo ? ' · ' + esc(mc.titulo) : ''}</div><table class="kt"><thead>${head}</thead><tbody>${body}</tbody></table>`;
}
function formHtml(fr) {
  if (!fr) return '<p class="mut">Sin formulario reciente.</p>';
  const map = {}; for (const [q, v] of fr.qa) map[q] = v;
  const order = ['Molestia', 'Carreras', 'Cambios', 'Sueño', 'Estrés', 'Energía', 'Motivación', 'Peso', 'Nota'];
  const lines = order.filter((k) => map[k] && String(map[k]).trim()).map((k) => `<div><b>${esc(k)}:</b> ${esc(String(map[k]).replace(/\s+/g, ' ').slice(0, 160))}</div>`);
  return `<div class="mut mb">Respondido ${fmtDM(fr.fecha)}</div>${lines.join('') || '<span class="mut">—</span>'}`;
}
function card(p) {
  const f = p.ficha;
  const edad = f.edad ? `${f.edad} años` : '<span class="pend">edad: por completar</span>';
  const les = p.lesiones.length ? p.lesiones.map((l) => `<div><b>${fmtDM(l.date)}:</b> ${esc(l.nota)}</div>`).join('') : '<span class="mut">Sin molestias activas en el período.</span>';
  const rv = p.renovaciones.map((r) => `<div><b>${fmtDM(r.fecha)}</b> — ${esc(r.fase || '')} · adh ${r.adherencia == null ? '?' : r.adherencia + '%'}${r.ultima_actividad ? ' · últ. act. ' + fmtDM(r.ultima_actividad) : ''}<div class="mut">${esc(r.decision)}</div></div>`).join('');
  const aa = p.analisis_actual;
  return `<details class="at"${''}><summary><b>${esc(p.athlete)}</b> <span class="mut">· ${esc(f.disciplina)}${f.por_tiempo ? ' · por tiempo' : ''} · 1er plan ET ${esc(f.primer_plan_ET || '?')} (≈${f.anios_entrenamiento ?? '?'} años) · ${edad}</span></summary>
  <div class="body">
    <div class="sec"><div class="h">Objetivo</div><div>${p.objetivos ? esc(p.objetivos) : '<span class="pend">por definir</span>'}</div></div>
    <div class="sec"><div class="h">Kilometraje</div>${kmTable(p.km)}</div>
    <div class="sec"><div class="h">Tests / PRs</div><div class="pend">por completar (ET + coach)</div></div>
    <div class="sec"><div class="h">Lesiones / molestias</div>${les}</div>
    <div class="sec"><div class="h">Análisis y próximo paso</div><div>${aa.paso ? esc(aa.paso) : '<span class="mut">—</span>'}</div>${micro(aa.microciclo)}${aa.comunicar ? `<div class="rd"><b>Comunicar:</b> ${esc(aa.comunicar)}</div>` : ''}</div>
    <div class="sec"><div class="h">Formulario de renovación</div>${formHtml(p.formulario)}</div>
    <div class="sec"><div class="h">Resultados de carrera</div><div class="pend">por completar (ET)</div></div>
    <div class="sec"><div class="h">Historial de renovaciones</div>${rv}</div>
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
  .note{font-size:12px;margin-top:3px}.rd{font-size:13px;margin-top:5px;color:#222}.sub{font-weight:700;color:#1f3a5f;font-size:12px;margin:7px 0 3px}`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fichas de seguimiento</title><style>${css}</style></head><body><div class="wrap">
  <h1>Fichas de seguimiento</h1><div class="top">Piloto · ${profiles.length} atletas · actualizado ${TODAY} · (desplegá cada atleta)</div>
  ${profiles.map(card).join('\n')}
  </div></body></html>`;
  fs.writeFileSync(path.join(DIR, 'Fichas-Seguimiento.html'), html);
  console.log(`OK -> report/Fichas-Seguimiento.html | ${profiles.length} fichas | perfiles en report/fichas/`);
}
main();
