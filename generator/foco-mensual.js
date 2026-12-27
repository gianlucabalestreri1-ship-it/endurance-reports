#!/usr/bin/env node
/* Foco mensual — autocompleta las filas RETROSPECTIVAS del mes ejecutado (y las Competencias de cada mes)
 * para la vista "Foco mensual" de la app de Planificación.
 *
 * Entradas (no se consulta ET acá: correr antes `node renewal.js <ids>`):
 *   report/renewal-<planId>-data.json   ejecución del mes (micros/sesiones/laps/bloques)
 *   report/form-responses.json          formulario de renovación (build-form-responses.js, ventana ~35 días)
 *   --plans-dir <dir>                   volcado de la app (ArtifactData get out_dir) → <dir>/plans/<key>.json
 *   --roster <file>                     meta/roster de la app ({athletes:[{key,name}]}) para nombre → key
 *   --props <file>                      propuestas escritas por el asistente (default report/foco-propuestas.json):
 *                                       { <nombre_norm>: { ym?:"YYYY-MM", cells:{meso,tipo,ritmo,volObj,...} } }
 *   --today YYYY-MM-DD                  (opcional) fecha de corte
 * Salida: report/foco-<key>.json = cuerpo para ArtifactData "update" del doc plans/<key> ({foco:{...}}).
 *
 * Reglas: NO pisa celdas del coach (con texto y sin marca auto/prop). Filas auto = "dato extraído";
 * propuestas = "prop". Ritmo de lap = avg_speed (renewal.js ya lo trae así), nunca elapsed. Pausas (>8'/km) fuera.
 * Las decisiones (meso, tipo, ritmo meta, volumen objetivo, intensidad, tipos, taper, plantilla) NO las inventa
 * el script: salen de --props (las escribe el asistente razonando, citando fuentes) o quedan vacías.
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.join(__dirname, '..');
const REPORT = path.join(ROOT, 'report');
const TODAY = opt('--today', new Date().toISOString().slice(0, 10));
const plansDir = opt('--plans-dir', null);
const rosterF = opt('--roster', null);
const propsF = opt('--props', path.join(REPORT, 'foco-propuestas.json'));
const ids = args.filter((a, i) => /^\d+$/.test(a) && !['--today'].includes(args[i - 1]));

const SEP = '\n\n'; // una línea en blanco entre ítems (alertas, sesiones, semanas…): leer por bloques
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim().replace(/\s+/g, ' ');
const tokMatch = (a, b) => { const A = norm(a).split(' ').filter((t) => t.length > 1), B = norm(b).split(' ').filter((t) => t.length > 1);
  return A.filter((t) => B.some((u) => u === t || (t.length >= 3 && u.startsWith(t)) || (u.length >= 3 && t.startsWith(u)))).length; };
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const dm = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';
const ymOf = (iso) => iso.slice(0, 7);
const ymAdd = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

// ritmo "4'06" | 4:06 | 4'06" / km → segundos
function paceSec(p) { if (p == null) return null; const m = String(p).match(/(\d{1,2})\s*[:'´.]\s*(\d{2})/); if (!m) return null; const h = String(p).match(/(\d+)h/); return (h ? +h[1] * 3600 : 0) + (+m[1]) * 60 + (+m[2]); }
const fmtP = (s) => s == null ? '' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
const avg = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const km = (m) => { const v = parseFloat(String(m || '').replace(',', '.')); if (!isFinite(v)) return 0; return /km/i.test(String(m)) ? v : v / 1000; };

function trend(vals, kind) { // kind 'pace' (seg/km, menor = más rápido) | 'hr'
  const v = vals.filter((x) => x != null); if (v.length < 3) return '';
  const k = Math.max(1, Math.floor(v.length / 3)); const a = avg(v.slice(0, k)), b = avg(v.slice(-k)); const d = b - a;
  if (kind === 'pace') return d <= -3 ? 'se aceleró' : d >= 3 ? 'cayó' : 'se mantuvo';
  return d >= 5 ? 'ascendente' : d <= -3 ? 'descendente' : 'estable';
}

const QUAL_TITLE = /fondo|long|largo|tirada|test|valoraci|evaluaci|competici|carrera|race/i;
const TEST_TITLE = /test|valoraci|evaluaci/i;

function workTarget(s) { // el bloque de mayor zona con rango de ritmo
  const t = (s.targets || []).filter((x) => x.range && /\d/.test(x.range) && x.zone != null).sort((a, b) => b.zone - a.zone)[0];
  if (!t) return null; const [slow, fast] = String(t.range).split(/[–-]/).map(paceSec);
  const lm = String(t.label || '').match(/(\d+)\s*x\s*(\d+)/i); const reps = lm ? (+lm[1]) * (+lm[2]) : null;
  return { zone: t.zone, zoneName: t.zoneName, range: t.range, slow, fast, reps, dist: t.dist, dur: t.dur };
}

function workReps(s, t) { // laps de trabajo del bloque principal (sin pausas/recuperos/entrada en calor)
  if (!t || t.slow == null || t.fast == null) return null;
  let laps = (s.laps || []).map((l) => ({ p: paceSec(l.pace), hr: l.hrA || null, d: l.distKm || 0, hm: l.hrM || null }))
    .filter((l) => l.p && l.p < 480 && l.d >= 0.08);
  if (laps.length >= 2) {
    const w = laps.filter((l) => l.p >= t.fast - 25 && l.p <= t.slow + 15);
    if (w.length) return { src: 'FIT', paces: w.map((l) => l.p), hrs: w.map((l) => l.hr), n: w.length };
  }
  // sin FIT con splits: ritmos del bloque (feedback/comentario)
  const b = (s.blocks || []).filter((x) => x.kind === 'work' && x.zone === t.zone && (x.exec || []).length)[0];
  if (b) { const ps = b.exec.map(paceSec).filter((p) => p && p < 480); if (ps.length) return { src: s.hasFit ? 'FIT' : 'comentario', paces: ps, hrs: b.hrSeq || [], n: ps.length }; }
  return null;
}

// VDOT de Daniels (data/daniels-sistema): equivalencias de marca desde un esfuerzo máximo.
function vdotOf(m, sec) { const t = sec / 60, v = m / t; const vo2 = -4.6 + 0.182258 * v + 0.000104 * v * v;
  const pc = 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t); return vo2 / pc; }
function predSec(V, m) { let lo = 5, hi = 400; for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (vdotOf(m, mid * 60) > V) lo = mid; else hi = mid; } return (lo + hi) / 2 * 60; }
const fmtT = (sec) => { sec = Math.round(sec); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), x = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };

// Esfuerzo A TOPE no programado (carrera/test "encubierto" dentro de una sesión de base o suelta — caso Gianluca 4K 19/12):
// tramo continuo ≥2 km de vueltas ≥0,4 km, ≥20"/km más rápido que el techo de la zona programada, y FC máx del tramo
// ≥95% de la FC máx del mes. Devuelve {dist, sec, pace, paces, hm} o null.
function allOutSegment(s, monthMaxHr, z4fast) {
  if (!s.executed || !s.hasFit || TEST_TITLE.test(s.title || '')) return null;
  const t = workTarget(s);
  // umbral de "a tope": sesión con zona programada → ≥20"/km más rápido que su techo; sin zona (actividad suelta) → más rápido
  // que el techo de Z4 (umbral) del mes
  const thr = t && t.fast != null ? t.fast - 20 : z4fast; if (thr == null) return null;
  const laps = (s.laps || []).filter((l) => (l.distKm || 0) >= 0.05).map((l) => ({ p: paceSec(l.pace), d: l.distKm || 0, hm: l.hrM || null }));
  let best = null, cur = [];
  const close = () => { const d = cur.reduce((a, l) => a + l.d, 0); if (d >= 2 && (!best || d > best.dist)) { const sec = cur.reduce((a, l) => a + l.p * l.d, 0);
    best = { dist: d, sec, pace: sec / d, paces: cur.map((l) => l.p), hm: Math.max(0, ...cur.map((l) => l.hm || 0)) || null }; } cur = []; };
  for (const l of laps) { if (l.p && l.p < 480 && l.d >= 0.4 && l.p <= thr) cur.push(l); else close(); } close();
  if (!best) return null; if (best.hm && monthMaxHr && best.hm < 0.95 * monthMaxHr) return null;
  return best;
}

function snippet(c, n) { c = String(c || '').replace(/\s+/g, ' ').replace(/(\s*-\s*){2,}/g, ' ').trim(); return c.length > n ? c.slice(0, n - 1) + '…' : c; }

function buildFor(d, plan, form, props) {
  const micros = (d.micros || []).filter((m) => m.end <= TODAY || (m.start <= TODAY && !m.future));
  const win = micros.filter((m) => daysBetween(m.start, TODAY) <= 31); // ~4 microciclos = el mes que se renueva
  if (!win.length) return null;
  const mid = new Date((new Date(win[0].start).getTime() + new Date(win[win.length - 1].end).getTime()) / 2).toISOString().slice(0, 10);
  const ym = ymOf(mid);
  const sess = win.flatMap((m) => m.sessions.map((s) => Object.assign({ _m: m }, s))).filter((s) => !s.strength && !s.future);
  const byTime = (d.planPeakKm || 0) < 10;
  const C = {}; // rowKey -> text
  const alerts = [];

  // ---- Volumen ejecutado por semana
  const vol = []; let tp = 0, te = 0, ts = 0, td = 0; let anyManual = false;
  for (const m of win) {
    const prog = km(m.progVol); let dev = km(m.realVol); let man = 0;
    for (const s of m.sessions) if (s.executed && !s.hasFit && !s.strength) { const v = km(s.realDist); if (v) { man += v; anyManual = true; } }
    const ej = dev + man; tp += prog; te += ej; ts += m.progSessions; td += m.doneSessions;
    const ejTxt = ej ? ej.toFixed(1) : (m.doneSessions ? 's/d' : '0');
    vol.push(dm(m.start) + ': ' + (prog ? prog.toFixed(1) : '0') + ' → ' + ejTxt + ' km (' + m.doneSessions + '/' + m.progSessions + ' ses.)');
  }
  const adh = ts ? Math.round(100 * td / ts) : null;
  C.volEjec = (byTime ? '(plan por tiempo: km orientativos)' + SEP : '') + vol.join(SEP) + SEP + 'Mes: ' + tp.toFixed(0) + ' → ' + (te ? te.toFixed(0) : 's/d') + ' km · prom ' + (te ? (te / win.length).toFixed(1) : 's/d') + ' km/sem · adherencia ' + (adh == null ? 's/d' : adh + '% (' + td + '/' + ts + ')')
    + (anyManual ? SEP + '(incluye km cargados a mano sin reloj)' : '');
  if (adh != null && adh < 60) alerts.push('Adherencia ' + adh + '% — confirmar si es falta de REGISTRO antes de leerlo como "no entrenó"');

  // ---- Sesiones de referencia
  const qual = sess.filter((s) => s.cat === 'HIT' || s.cat === 'THT' || s.cat === 'ThT' || s.key || QUAL_TITLE.test(s.title || ''));
  const rank = (s) => (s.key ? 0 : 1) + (s.cat === 'HIT' ? 0 : s.cat === 'LIT' ? 2 : 1);
  const lines = []; let missing = 0; let oneLap = 0;
  qual.sort((a, b) => (a.execDate || a.date).localeCompare(b.execDate || b.date));
  for (const s of qual) {
    const head = dm(s.execDate || s.date) + ' ' + (s.key ? '★ ' : '') + s.title;
    if (!s.executed) { lines.push(head + ' — no ejecutada'); continue; }
    const t = workTarget(s); const w = workReps(s, t); const bits = [];
    if (t) bits.push('Z' + t.zone + ' ' + t.range.replace(/'/g, ':'));
    if (w) {
      const med = w.paces.slice().sort((a, b) => a - b)[Math.floor(w.paces.length / 2)];
      let dose = '';
      if (t.reps && t.reps > 1) dose = w.n > t.reps * 1.3 ? t.reps + ' reps prog · ' + w.n + ' vueltas de trabajo (autolap) · ' : t.reps + ' prog → ' + w.n + ' ejec · ';
      if (t.reps && w.n <= t.reps * 0.8) alerts.push(dm(s.date) + ' ' + s.title + ': ' + w.n + '/' + t.reps + ' reps → no completó (no progresar la dosis)');
      const pl = w.paces.length > 12 ? w.paces.slice(0, 4).map(fmtP).join(' ') + ' … ' + w.paces.slice(-4).map(fmtP).join(' ') + ' (media ' + fmtP(avg(w.paces)) + ')' : w.paces.map(fmtP).join(' ');
      bits.push(dose + pl + (w.src !== 'FIT' ? ' (' + w.src + ')' : ''));
      const pt = trend(w.paces, 'pace'); if (pt) bits.push('ritmo ' + pt);
      const hv = (w.hrs || []).filter(Boolean); if (hv.length >= 3) bits.push('FC ' + hv[0] + '→' + hv[hv.length - 1] + ' ' + trend(hv, 'hr'));
      if (t.fast && med < t.fast - 5) alerts.push(dm(s.date) + ' ' + s.title + ': corrió POR ENCIMA de la zona (mediana ' + fmtP(med) + ' vs Z' + t.zone + ' ' + t.range.replace(/'/g, ':') + ')');
    } else if (s.hasFit && (s.laps || []).length <= 1) { bits.push('FIT de 1 vuelta (sin splits)'); oneLap++; }
    else if (s.hasFit && t) { const L = (s.laps || []).map((l) => ({ p: paceSec(l.pace), d: l.distKm || 0 })).filter((l) => l.p && l.p < 480 && l.d > 0); const dd = L.reduce((x, l) => x + l.d, 0); const mp = dd ? L.reduce((x, l) => x + l.p * l.d, 0) / dd : null;
      bits.push('ninguna vuelta en Z' + t.zone + (mp ? ' (' + dd.toFixed(1) + ' km a ' + fmtP(mp) + ' medio)' : '')); alerts.push(dm(s.execDate || s.date) + ' ' + s.title + ': el FIT no tiene vueltas en Z' + t.zone + ' → ¿FIT mal vinculado (rodaje) o no hizo el estímulo? revisar en ET'); }
    else if (!s.hasFit) { bits.push(s.realPace ? 'medio ' + s.realPace : 'sin datos de ritmo'); if (!s.realPace) missing++; }
    else if (s.realPace) bits.push('medio ' + s.realPace);
    if (s.sRPE != null) bits.push('sRPE ' + s.sRPE + (s.progRpe != null ? '/' + s.progRpe + ' prog' : ''));
    if (s.painClass === 'active') bits.push('DOLOR');
    const cm = snippet(s.comment, 90); if (cm && !/^[\d\s.,:'"\/-]+$/.test(cm)) bits.push('"' + cm + '"');
    lines.push(head + ' · ' + bits.join(' · '));
    if (s.sRPE != null && s.progRpe != null && s.sRPE <= s.progRpe - 2 && (s.cat === 'HIT' || s.cat === 'THT' || s.cat === 'ThT')) alerts.push(dm(s.date) + ' ' + s.title + ': sRPE ' + s.sRPE + ' vs ' + s.progRpe + ' prog → posible margen para progresar (quedó corto)');
  }
  C.refs = lines.length ? lines.join(SEP) : 'Sin sesiones de calidad registradas en el mes';
  if (missing) alerts.push(missing + ' sesión(es) de calidad sin FIT ni ritmos en el feedback');
  if (oneLap) alerts.push(oneLap + ' FIT de una sola vuelta: la media NO refleja los bloques (leer estructura + sRPE)');

  // ---- Esfuerzos a tope no programados → referencia (alerta + sesiones de referencia + valoraciones)
  let mMax = 0; for (const s of sess) for (const l of s.laps || []) if (l.hrM > mMax) mMax = l.hrM;
  const tops = [];
  let z4fast = null; for (const s of sess) for (const t of s.targets || []) if (t.zone === 4 && t.range) { const f = paceSec(String(t.range).split(/[–-]/)[1]); if (f && (z4fast == null || f < z4fast)) z4fast = f; }
  for (const s of sess) { const e = allOutSegment(s, mMax, z4fast); if (!e) continue;
    const V = vdotOf(e.dist * 1000, e.sec); const p5 = predSec(V, 5000), p10 = predSec(V, 10000);
    const txt = dm(s.execDate || s.date) + ' ESFUERZO A TOPE no programado (en "' + s.title + '"): ' + e.dist.toFixed(1) + ' km en ' + fmtT(e.sec) + ' a ' + fmtP(e.pace) + '/km · vueltas ' + e.paces.map(fmtP).join(' ') + (e.hm ? ' · FC máx ' + e.hm : '')
      + ' → equivale (VDOT ' + V.toFixed(1) + ', Daniels) a 5K ' + fmtT(p5) + ' (' + fmtP(p5 / 5) + ') · 10K ' + fmtT(p10) + ' (' + fmtP(p10 / 10) + ')';
    tops.push(txt); alerts.unshift('★ ' + txt + ' — MARCA DE REFERENCIA: confirmar si fue carrera/test y cargarla en la ficha'); }
  if (tops.length) { C.refs = tops.map((x) => '★ ' + x).join(SEP) + SEP + C.refs; }

  // ---- Dolor
  for (const s of sess) if (s.painClass === 'active') alerts.push('Dolor ' + dm(s.date) + ' ' + s.title + ': "' + snippet(s.comment, 80) + '"');

  // ---- Valoraciones + FC máx registrada
  const val = [];
  for (const s of sess.filter((x) => TEST_TITLE.test(x.title || ''))) {
    if (!s.executed) { val.push(dm(s.date) + ' ' + s.title + ' — no ejecutado'); continue; }
    const laps = (s.laps || []).map((l) => ({ d: l.distKm, p: paceSec(l.pace), hm: l.hrM })).filter((l) => l.p && l.p < 480 && l.d >= 0.3);
    if (laps.length) { const best = laps.slice().sort((a, b) => a.p - b.p).slice(0, 3);
      val.push(dm(s.date) + ' ' + s.title + ' → laps más rápidas: ' + best.map((l) => l.d.toFixed(2) + 'km ' + fmtP(l.p) + (l.hm ? ' (FCmáx ' + l.hm + ')' : '')).join(' · ') + ' — confirmar cuál es el test'); }
    else val.push(dm(s.date) + ' ' + s.title + ' — sin splits (resultado a cargar)');
  }
  let hmax = null;
  for (const s of sess) for (const l of s.laps || []) if (l.hrM && (!hmax || l.hrM > hmax.v)) hmax = { v: l.hrM, d: s.execDate || s.date, t: s.title };
  if (hmax) val.push('FC máx registrada en el mes: ' + hmax.v + ' (' + dm(hmax.d) + ' ' + hmax.t + ') → comparar con la FCmáx de sus zonas');
  const lastTest = ((plan && plan.tests) || []).filter((t) => t.resultado).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  if (lastTest) val.push('Último test con resultado: ' + lastTest.tipo + ' ' + lastTest.resultado + ' (' + lastTest.fecha + ')');
  if (tops.length) val.unshift(...tops.map((x) => '★ ' + x));
  C.valoraciones = val.join(SEP);

  // ---- Formulario: estado + comentarios
  const fr = form; const qa = fr ? Object.fromEntries(fr.qa || []) : {};
  const sem = (k, v) => { const n = parseFloat(v); const s = String(v || '').toLowerCase();
    if (k === 'Estrés') return /alto|much/.test(s) ? '🔴' : /medio|moder/.test(s) ? '🟡' : '🟢';
    if (k === 'Sueño') return /mal|poco|regular/.test(s) ? (/regular/.test(s) ? '🟡' : '🔴') : '🟢';
    if (isFinite(n)) return n <= 5 ? '🔴' : n <= 7 ? '🟡' : '🟢'; return ''; };
  if (fr) {
    C.estado = ['Energía', 'Motivación', 'Sueño', 'Estrés'].filter((k) => qa[k]).map((k) => sem(k, qa[k]) + ' ' + k + ' ' + snippet(qa[k], 30)).join(' · ') + '\n(form ' + dm(fr.date) + ')';
    if (/🔴/.test(C.estado)) alerts.push('Carga alostática / estado en rojo en el formulario → no sumar densidad');
    const triv = (v) => !v || /^(no|nada|ninguno|ninguna|sin|-|ok)\b\.?$/i.test(String(v).trim());
    const cm = [['Cambios', 'Cambios'], ['Molestia', 'Molestias'], ['Carreras', 'Carreras'], ['Motivación', 'Motivación'], ['Sensación', 'Sensación'], ['Nota', 'Nota']]
      .filter(([k]) => qa[k] && !(k !== 'Motivación' && triv(qa[k]))).map(([k, l]) => l + ': ' + snippet(qa[k], 160));
    C.comentarios = cm.join(SEP);
    if (qa.Molestia && !triv(qa.Molestia) && !/^(no|nada|ning|sin)/i.test(String(qa.Molestia).trim())) alerts.push('Formulario — molestia: "' + snippet(qa.Molestia, 80) + '"');
  } else {
    C.estado = 'Sin formulario de renovación en la ventana';
  }
  const sc = sess.filter((s) => s.executed && s.comment && snippet(s.comment, 400).length > 40 && !QUAL_TITLE.test(s.title) && s.cat === 'LIT').slice(-2);
  if (sc.length) C.comentarios = (C.comentarios ? C.comentarios + SEP : '') + sc.map((s) => dm(s.date) + ' ' + s.title + ': "' + snippet(s.comment, 110) + '"').join(SEP);

  C.alertas = [...new Set(alerts)].map((a) => '• ' + a).join(SEP);

  // ---- Plantilla de librería en curso (dato) — la de próximo mes la propone el asistente
  const lib = d.libMeso;
  if (lib && lib.name) C.plantilla = 'Venía: ' + lib.name + (lib.next ? SEP + 'Siguiente en la carpeta: ' + lib.next : '');
  return { ym, cells: C };
}

// Competencias por mes: comp[] de la ficha + fechas en Objetivos ("sáb 23/01/2027", "27/02")
function compsByMonth(plan) {
  const out = {}; const add = (iso, txt) => { const k = iso.slice(0, 7); (out[k] = out[k] || []).push(dm(iso) + ' ' + txt); };
  for (const c of (plan && plan.comp) || []) if (/^\d{4}-\d{2}-\d{2}/.test(c.fecha || '') && c.fecha >= TODAY.slice(0, 7)) add(c.fecha, [c.carrera, c.dist].filter(Boolean).join(' '));
  const ob = (plan && plan.obj && plan.obj.carrera) || '';
  for (const part of ob.split(/\+|;|\n/)) {
    const m = part.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/); if (!m) continue;
    let y = m[3] ? (m[3].length === 2 ? '20' + m[3] : m[3]) : null; const mo = String(m[2]).padStart(2, '0'), da = String(m[1]).padStart(2, '0');
    if (!y) { y = TODAY.slice(0, 4); if (`${y}-${mo}-${da}` < TODAY) y = String(+y + 1); }
    const iso = `${y}-${mo}-${da}`; if (iso < TODAY) continue;
    const name = part.replace(/—.*$/, '').replace(/\b(lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\b\.?/ig, '').replace(m[0], '').trim();
    const k = iso.slice(0, 7); const txt = dm(iso) + ' ' + name;
    if (!(out[k] || []).some((x) => x.slice(0, 5) === txt.slice(0, 5))) (out[k] = out[k] || []).push(txt);
  }
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].sort();
  return out;
}

// ---------- main
const files = (ids.length ? ids.map((i) => path.join(REPORT, 'renewal-' + i + '-data.json')) : fs.readdirSync(REPORT).filter((f) => /^renewal-\d+-data\.json$/.test(f)).map((f) => path.join(REPORT, f)));
const forms = readJ(path.join(REPORT, 'form-responses.json'), {});
const roster = readJ(rosterF, { athletes: [] }); const ath = roster.athletes || roster.list || [];
const props = readJ(propsF, {});
let n = 0;
for (const f of files) {
  const d = readJ(f, null); if (!d) { console.error('no se pudo leer', f); continue; }
  const name = d.athlete; const cand = ath.map((a) => ({ a, s: tokMatch(name, a.name) })).sort((x, y) => y.s - x.s)[0];
  if (!cand || cand.s < 2) { console.error('⚠ sin key en roster para', name); continue; }
  const key = cand.a.key;
  const dump = plansDir ? readJ(path.join(plansDir, 'plans', key + '.json'), null) : null; const plan = dump ? (dump.data || dump) : null;
  const fk = Object.keys(forms).map((k) => ({ k, s: tokMatch(forms[k].name || k, name) })).sort((x, y) => y.s - x.s)[0];
  const form = fk && fk.s >= 2 ? forms[fk.k] : null;
  const r = buildFor(d, plan, form, props); if (!r) { console.error('sin microciclos en ventana para', name); continue; }
  const prev = (plan && plan.foco) || {}; const cells = {}; const auto = {}; const pCells = prev.cells || {}; const pAuto = prev.auto || {};
  const put = (ym, k, v, flag) => { if (!v) return; const cur = (pCells[ym] || {})[k]; if (cur && !pAuto[ym + '|' + k]) return; // celda del coach
    (cells[ym] = cells[ym] || {})[k] = v; auto[ym + '|' + k] = flag; };
  for (const [k, v] of Object.entries(r.cells)) put(r.ym, k, v, 'auto');
  const next = ymAdd(r.ym, 1);
  const cbm = compsByMonth(plan);
  const pr = Object.entries(props).map(([k, v]) => ({ v, s: tokMatch(k, name) })).sort((x, y) => y.s - x.s)[0];
  const P = pr && pr.s >= 2 ? pr.v : null;
  const propMonths = P ? (P.meses ? Object.keys(P.meses) : [P.ym || next]) : [];
  const meses = [...new Set([...(prev.meses || []), r.ym, next, ...propMonths, ...Object.keys(cbm).filter((k) => k <= ymAdd(r.ym, 3))])].sort();
  for (const ym of meses) if (cbm[ym]) put(ym, 'competencias', cbm[ym].join(SEP), 'auto');
  if (P) { const list = P.meses || { [P.ym || next]: P.cells || {} }; for (const [ym, cs] of Object.entries(list)) for (const [k, v] of Object.entries(cs)) put(ym, k, v, 'prop'); }
  const body = { foco: { meses, cells, auto, updated: new Date().toISOString() } };
  const out = path.join(REPORT, 'foco-' + key + '.json'); fs.writeFileSync(out, JSON.stringify(body, null, 1));
  console.log(name, '→', key, '· mes ejecutado', r.ym, '· meses', meses.join(','), '· celdas', Object.values(cells).reduce((a, o) => a + Object.keys(o).length, 0), '→', path.relative(ROOT, out));
  n++;
}
console.log(n + ' atleta(s).');
