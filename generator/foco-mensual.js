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
// duración "2h 0'00\"" / "107'48\"" / "45'" → minutos
const durMin = (t) => { const x = String(t || ''); if (!x.trim()) return 0; const h = x.match(/(\d+)\s*h/); const mm = x.match(/(\d+)\s*'/); const ss = x.match(/'(\d+)"/);
  return (h ? +h[1] * 60 : 0) + (mm ? +mm[1] : 0) + (ss ? +ss[1] / 60 : 0); };
const hFmt = (min) => { if (min < 59.5) return Math.round(min) + "'"; const h = Math.floor(min / 60), m = Math.round(min % 60); return m === 60 ? (h + 1) + 'h' : h + 'h' + (m ? String(m).padStart(2, '0') : ''); };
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
  const t = (s.targets || []).filter((x) => x.range && /\d/.test(x.range) && x.zone != null && x.zone <= 6).sort((a, b) => b.zone - a.zone)[0]; // Z7-Z8 = strides: no se leen por vueltas
  if (!t) return noRangeTarget(s); const [slow, fast] = String(t.range).split(/[–-]/).map(paceSec);
  const lm = String(t.label || '').match(/(\d+)\s*x\s*(\d+)/i); const reps = lm ? (+lm[1]) * (+lm[2]) : null;
  return { zone: t.zone, zoneName: t.zoneName, range: t.range, slow, fast, reps, dist: t.dist, dur: t.dur };
}
function noRangeTarget(s) {
  // sin rango de ritmo (zona por RPE/FC, típico de CaCo): los bloques de TROTE (zona ≥2, ≤6) con sus reps; los ritmos salen
  // del comentario (casos Bautista Pellegrino 2×10', Paola Sacramone 4×3'+4×2', piramidal). Sin rango no se filtra por zona.
  const wb0 = (s.blocks || []).filter((x) => x.kind === 'work' && x.zone != null && x.zone >= 2 && x.zone <= 6);
  if (!wb0.length) return null;
  // bloque principal = zona máxima (y la inmediata inferior si es ≥Z2: piramidal Z4+Z3, CaCo Z3+Z3); los previos más suaves
  // (2×1' progresivos en Z2 antes de un 4×1K Z4) quedan afuera; un bloque sin ritmos reportados cuenta solo si es el de zona máxima
  const zMax = Math.max(...wb0.map((b) => b.zone)), zThr = Math.max(2, zMax - 1);
  let wb = wb0.filter((b) => b.zone >= zThr && ((b.exec || []).length || b.zone === zMax));
  // si reportó ritmos, los bloques sin ritmos de su MISMA zona o menor no cuentan (CaCo 3: 2×1' previo + 8×3' → 8 de 8)
  const zEx = Math.max(0, ...wb.filter((b) => (b.exec || []).length).map((b) => b.zone));
  if (zEx) wb = wb.filter((b) => (b.exec || []).length || b.zone > zEx);
  const repsOf = (b) => { const m = String(b.label || '').match(/^\s*(\d+)\s*x/i); return m ? +m[1] : 1; };
  const lm = String(wb[0].label || '').match(/^\s*\d+\s*x\s*(\d+)\s*(['"])/);
  return { zone: Math.max(...wb.map((b) => b.zone)), zoneName: wb[0].zoneName, range: wb[0].range, slow: null, fast: null, noRange: true,
    reps: wb.reduce((a, b) => a + repsOf(b), 0), blocks: wb, dur: wb.length === 1 && lm ? (lm[2] === "'" ? +lm[1] : +lm[1] / 60) : null };
}

function workReps(s, t) { // laps de trabajo del bloque principal (sin pausas/recuperos/entrada en calor)
  if (!t) return null;
  if (t.noRange) { const ex = t.blocks.flatMap((b) => b.exec || []).filter((x) => { const p = paceSec(x); return p && p < 480; });
    const ps = ex.map(paceSec); const lbl = ex.map((x) => (String(x).match(/\(([^)]+)\)/) || [])[1] || ''); // "(1,61K)" = distancia de la rep
    return ps.length ? { src: s.hasFit ? 'FIT' : 'comentario', paces: ps, lbl, hrs: t.blocks.flatMap((b) => b.hrSeq || []), n: ps.length } : null; }
  if (t.slow == null || t.fast == null) return null;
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
  if (!best || !best.hm || !monthMaxHr || best.hm < 0.95 * monthMaxHr) return null;
  return best;
}

// fragmento centrado en la palabra de dolor (no el arranque del comentario, que suele ser 'RPE: 5 Piernas: …')
function painSnippet(c, n) { c = String(c || '').replace(/\s+/g, ' ').trim(); const m = c.match(/dolor|doler|dol[ií]|molest|duele|contractur|lesi[oó]n|sobrecarg|tir[oó]n|calambr|inflama|pincha/i);
  if (!m || m.index < n / 3) return snippet(c, n); const a = Math.max(0, m.index - Math.floor(n / 3)); const t = c.slice(a, a + n); return (a ? '…' : '') + t + (a + n < c.length ? '…' : ''); }
// texto COMPLETO (coach 2026-12-31: las respuestas cortadas con '…' no se entienden) — solo normaliza espacios
const full = (c) => String(c || '').replace(/\s+/g, ' ').replace(/(\s*-\s*){2,}/g, ' ').trim();
function snippet(c, n) { c = String(c || '').replace(/\s+/g, ' ').replace(/(\s*-\s*){2,}/g, ' ').trim(); return c.length > n ? c.slice(0, n - 1) + '…' : c; }

function buildFor(d, plan, form, props) {
  if (form && (!form.date || daysBetween(String(form.date).slice(0, 10), TODAY) > 7)) form = null; // form viejo (>7 días) = se descarta (regla coach 2026-12-28)
  const micros = (d.micros || []).filter((m) => m.start <= TODAY); // la semana EN CURSO entra a Sesiones de referencia (lo ya hecho); volumen/adherencia solo usan semanas cerradas (winC)
  const win = micros.filter((m) => daysBetween(m.start, TODAY) <= 31); // ~4 microciclos = el mes que se renueva
  if (!win.length) return null;
  const mid = new Date((new Date(win[0].start).getTime() + new Date(win[win.length - 1].end).getTime()) / 2).toISOString().slice(0, 10);
  const ym = ymOf(mid);
  const sess = win.flatMap((m) => m.sessions.map((s) => Object.assign({ _m: m }, s))).filter((s) => !s.strength && !s.future);
  const byTime = (d.planPeakKm || 0) < 10;
  const C = {}; // rowKey -> text

  // ---- Volumen ejecutado (COMPACTO, coach 2026-12-28: "con pocas palabras entender qué estoy viendo")
  // ADHERENCIA/VOLUMEN = solo semanas CERRADAS antes de la fecha de renovación (regla coach 2026-12-29): si se renueva
  // antes de que venza el plan, la semana en curso todavía no se pudo completar y contarla infla el "no ejecutado".
  const winC = win.filter((m) => m.end < TODAY).length ? win.filter((m) => m.end < TODAY) : win;
  const wk = []; let tp = 0, te = 0, ts = 0, td = 0;
  for (const m of winC) {
    const prog = km(m.progVol); let man = 0;
    for (const s of m.sessions) if (s.executed && !s.hasFit && !s.strength) man += km(s.realDist);
    const ej = km(m.realVol) + man; tp += prog; te += ej; ts += m.progSessions; td += m.doneSessions;
    wk.push(dm(m.start) + ' ' + Math.round(prog) + '→' + (ej ? Math.round(ej) : (m.doneSessions ? 's/d' : '0')));
  }
  const adh = ts ? Math.round(100 * td / ts) : null;
  // COMPACTO (estilo planilla del coach): promedio semanal ejecutado vs programado + las semanas
  const n = winC.length || 1;
  // CICLISMO (MTB/ruta): el plan se programa por TIEMPO → volumen en horas prog → ejec (los km de bici no se comparan con nada)
  const isBikePlan = /bike|cicl|mtb|ruta|xco|xcm|gravel/i.test(d.discipline || '') || sess.some((s) => (s.blocks || []).some((b) => b.bike));
  if (isBikePlan || byTime) { // bici y planes POR TIEMPO (CaCo): volumen en tiempo prog → ejec, no en km
    const hw = []; let hp = 0, he = 0;
    for (const m of winC) { let p = 0, e = 0; for (const s of m.sessions) { if (s.strength) continue; p += durMin(s.progDur);
      if (s.executed) e += (s.laps || []).reduce((a, l) => a + (l.timeSec || 0) / 60, 0) || durMin(s.realDur); }
      hp += p; he += e; hw.push(dm(m.start) + ' ' + hFmt(p) + '→' + (e ? hFmt(e) : (m.doneSessions ? 's/d' : '0'))); }
    C.volEjec = (he ? hFmt(he / n) + '/sem' : 's/d') + ' (prog ' + hFmt(hp / n) + ')' + (hp && he ? ' · ' + Math.round(100 * he / hp) + '%' : '')
      + (te ? ' · ' + Math.round(te / n) + ' km/sem' : '') + '\nSem: ' + hw.map((x) => x.split(' ').slice(1).join(' ')).join(' · ');
  } else
  C.volEjec = (te ? Math.round(te / n) + ' k/sem' : 's/d') + ' (prog ' + Math.round(tp / n) + ')' + (tp && te ? ' · ' + Math.round(100 * te / tp) + '%' : '') + (byTime ? ' · plan por tiempo' : '')
    + '\nSem: ' + wk.map((x) => x.split('→')[1]).join(' · ');

  // ---- Sesiones de referencia POR SEMANA (coach 2026-12-28): máx 3 por semana, las que valen la pena analizar
  // (★ esfuerzo a tope, ⚠, test/carrera, intensidad específica: umbral/HIIT/ritmo de carrera). Lo que salió bien sin más
  // → una línea "✓ OK: …"; lo no hecho → "✗ No hizo: …". Formato de sesión del coach: "A) Umbral corto (8×3') (8/8 · 4:11 · acelera · FC estable)".
  let oneLap = 0; // bici: sesiones de calidad con FIT de 1 vuelta (nota única al pie)
  const qual = sess.filter((s) => s.cat === 'HIT' || s.cat === 'THT' || s.cat === 'ThT' || s.key || QUAL_TITLE.test(s.title || ''));
  const inRefs = new Set();
  const PT = { 'se aceleró': 'acelera', 'cayó': 'cae', 'se mantuvo': 'parejo' }, HT = { ascendente: 'FC deriva', estable: 'FC estable', descendente: 'FC baja' };
  let mMax = 0; for (const s of sess) for (const l of s.laps || []) if (l.hrM > mMax) mMax = l.hrM;
  let z4fast = null; for (const s of sess) for (const t of s.targets || []) if (t.zone === 4 && t.range) { const f = paceSec(String(t.range).split(/[–-]/)[1]); if (f && (z4fast == null || f < z4fast)) z4fast = f; }
  const doseOf = (s, t) => { const ti = String(s.title || ''); if (/\d\s*[x×]\s*\d|\d+\/\d+/.test(ti) || !t || !t.reps || t.reps < 2) return '';
    const u = t.dur && t.dur >= 0.9 ? Math.round(t.dur) + "'" : t.dur ? Math.round(t.dur * 60) + '"' : t.dist ? Math.round(t.dist * 1000) + 'm' : ''; return u ? ' (' + t.reps + '×' + u + (t.zone ? ' Z' + t.zone : '') + ')' : ''; };
  const scoreOf = (s, t, warn) => (warn ? 8 : 0) + (TEST_TITLE.test(s.title || '') || /competici|carrera|race/i.test(s.title || '') ? 7 : 0) + (/\bRP\b|ritmo de carrera|race pace|10K pace|5K pace/i.test(s.title || '') ? 6 : 0)
    + (s.cat === 'HIT' ? 5 : 0) + (/umbral|threshold/i.test(s.title || '') || (t && t.zone >= 4) ? 5 : 0) + (s.key ? 3 : 0) + ((s.cat === 'THT' || s.cat === 'ThT') ? 2 : 0);
  const weeks = [];
  for (const m of win) {
    const inWk = (s) => { const d = s.execDate || s.date; return d >= m.start && d <= m.end; };
    const items = []; const ok = []; const no = [];
    for (const s of qual.filter(inWk)) {
      const title = String(s.title || '').replace(/\s+/g, ' ').trim();
      if (!s.executed) { if (String(s.date || '') < TODAY) no.push(title); continue; } // lo que todavía no venció no es "no hizo"
      inRefs.add(s);
      const t = workTarget(s); const w = workReps(s, t); const bits = []; const warn = [];
      if (w) {
        const med = w.paces.slice().sort((x, y) => x - y)[Math.floor(w.paces.length / 2)];
        if (t.reps && t.reps > 1 && w.n <= t.reps) bits.push(w.n + '/' + t.reps);
        if (t.reps && w.n <= t.reps * 0.8) warn.push('faltan ' + (t.reps - w.n) + ' reps en zona (¿no las hizo o salieron fuera de ritmo?)');
        // ≤4 reps → cada ritmo en orden (lo que el coach lee: "6:14 / 6:02"); más → la mediana
        bits.push((w.paces.length <= 4 ? w.paces.map(fmtP).join(' / ') : fmtP(med)) + (w.src !== 'FIT' ? ' (coment.)' : ''));
        const pt = trend(w.paces, 'pace'); if (pt) bits.push(PT[pt] || pt);
        const hv = (w.hrs || []).filter(Boolean); if (hv.length >= 3) bits.push(HT[trend(hv, 'hr')] || '');
        if (t.fast && med < t.fast - 5) warn.push('más rápido que Z' + t.zone + ' (techo ' + fmtP(t.fast) + ')');
      } else if (isBikePlan && s.hasFit) { // BICI — triangular potencia + FC + sRPE (CLAUDE.md §0.1)
        const L = s.laps || []; const Wf = (s.blocks || []).flatMap((b) => b.exec || []).map((x) => parseInt(x, 10));
        const LW = L.map((l, i) => ({ i, sec: l.timeSec || 0, w: Wf.length === L.length ? Wf[i] : null, hr: l.hrA || null }));
        const min = LW.reduce((a, l) => a + l.sec / 60, 0) || durMin(s.realDur);
        const wSec = LW.filter((l) => l.w > 0 && l.sec); const wAvg = wSec.length ? Math.round(wSec.reduce((a, l) => a + l.w * l.sec, 0) / wSec.reduce((a, l) => a + l.sec, 0)) : null;
        // bloque de reps de mayor zona ("6x15\"", "4x8'") → las vueltas de esa duración con más potencia = las reps
        const rb = (s.blocks || []).filter((b) => /^\d+\s*x\s*\d+\s*['"]/i.test(b.label || '')).sort((x, y) => (y.zone || 0) - (x.zone || 0))[0];
        let done = false;
        if (rb && L.length > 1 && wSec.length) { const mm = rb.label.match(/^(\d+)\s*x\s*(\d+)\s*(['"])/); const n = +mm[1], dur = +mm[2] * (mm[3] === "'" ? 60 : 1);
          const c0 = LW.filter((l) => l.w > 0 && l.sec >= dur - Math.max(5, 0.3 * dur) && l.sec <= dur + Math.max(5, 0.5 * dur) /* vuelta con pausa adentro: el tiempo total puede superar la dosis */);
          const cmx = Math.max(0, ...c0.map((l) => l.w)); const c = c0.filter((l) => l.w >= 0.6 * cmx).sort((x, y) => y.w - x.w).slice(0, n).sort((x, y) => x.i - y.i);
          if (c.length >= 2) { done = true; const ws = c.map((l) => l.w); const med = ws.slice().sort((x, y) => x - y)[Math.floor(ws.length / 2)];
            bits.push(c.length + ' de ' + n + ' reps'); bits.push(med + 'W');
            const h = Math.ceil(ws.length / 2), a1 = ws.slice(0, h).reduce((a, b) => a + b, 0) / h, a2 = ws.slice(ws.length - h).reduce((a, b) => a + b, 0) / h;
            bits.push(a2 > a1 * 1.04 ? 'potencia sube' : a2 < a1 * 0.96 ? 'potencia cae' : 'potencia pareja');
            const hv = c.map((l) => l.hr).filter(Boolean); if (hv.length >= 3) bits.push(HT[trend(hv, 'hr')] || '');
            if (c.length < n * 0.8) warn.push('faltan ' + (n - c.length) + ' reps de ' + rb.label.replace(/^\d+\s*x\s*/i, '')); } }
        if (!done) { if (min) bits.push(Math.round(min) + "'"); if (wAvg) bits.push(wAvg + 'W med');
          const hs = LW.filter((l) => l.hr && l.sec); if (hs.length) bits.push('FC ' + Math.round(hs.reduce((a, l) => a + l.hr * l.sec, 0) / hs.reduce((a, l) => a + l.sec, 0)));
          if (L.length <= 1) oneLap++; }
      } else if (s.hasFit && (s.laps || []).length <= 1) warn.push('FIT de 1 vuelta');
      else if (s.hasFit && t && !t.noRange) warn.push('FIT sin vueltas en Z' + t.zone + ' (¿mal vinculado?)');
      else if (!s.hasFit) { if (s.realPace) bits.push('medio ' + s.realPace); else if (!byTime) warn.push('sin datos de ritmo'); }
      { const pk = km(s.progDist), fk = km(s.realDist); if (s.hasFit && pk > 3 && fk && fk < 0.4 * pk) warn.push('FIT parcial (' + fk.toFixed(1) + ' de ' + Math.round(pk) + ' km)'); }
      if (s.sRPE != null && s.progRpe != null && s.sRPE !== s.progRpe) bits.push('sRPE ' + s.sRPE + '/' + s.progRpe);
      if (s.sRPE != null && s.progRpe != null && s.sRPE <= s.progRpe - 2 && (s.cat === 'HIT' || s.cat === 'THT' || s.cat === 'ThT')) warn.push('sRPE bajo: margen para progresar');
      if (isBikePlan && s.sRPE != null && s.progRpe != null && s.sRPE >= s.progRpe + 3) warn.push('sRPE alto: más duro de lo pautado');
      if (s.painClass === 'active') warn.push('DOLOR');
      if (TEST_TITLE.test(s.title || '')) { const L = (s.laps || []).map((l) => ({ d: l.distKm, p: paceSec(l.pace) })).filter((l) => l.p && l.p < 480 && l.d >= 0.3);
        if (L.length) bits.push('mejor ' + ((l) => l.d.toFixed(1) + 'K ' + fmtP(l.p))(L.sort((a, b) => a.p - b.p)[0]) + ' (confirmar)'); else if (!w) bits.push('sin splits (cargar)'); }
      const e = allOutSegment(s, mMax, z4fast); let star = '';
      if (e) { const V = vdotOf(e.dist * 1000, e.sec); star = '★ ' + Math.round(e.dist) + 'K a tope ' + fmtP(e.pace) + (e.hm ? ' · FC ' + e.hm : '') + ' (VDOT ' + Math.round(V) + ' ≈ 10K ' + fmtP(predSec(V, 10000) / 10) + ')'; }
      const sc = scoreOf(s, t, warn.length) + (star ? 10 : 0);
      const txt = (warn.length ? '⚠ ' : '') + (star ? star + ' [en ' + title + ']' : title + doseOf(s, t) + (bits.filter(Boolean).length ? ' (' + bits.filter(Boolean).join(' · ') + ')' : '')) + (warn.length ? ' — ' + warn.join(', ') : '');
      items.push({ sc, txt, title, d: s.execDate || s.date });
    }
    // esfuerzos a tope en sesiones que no son de calidad (base, sueltas)
    for (const s of sess.filter((x) => inWk(x) && !inRefs.has(x))) { const e = allOutSegment(s, mMax, z4fast); if (!e) continue; inRefs.add(s);
      const V = vdotOf(e.dist * 1000, e.sec); items.push({ sc: 20, d: s.execDate || s.date, title: s.title, txt: '★ ' + Math.round(e.dist) + 'K a tope ' + fmtP(e.pace) + (e.hm ? ' · FC ' + e.hm : '') + ' (VDOT ' + Math.round(V) + ' ≈ 10K ' + fmtP(predSec(V, 10000) / 10) + ') [en ' + s.title + ']' }); }
    const keep = items.filter((x) => x.sc >= 5).sort((a, b) => b.sc - a.sc).slice(0, 3).sort((a, b) => a.d.localeCompare(b.d));
    for (const x of items) if (!keep.includes(x)) ok.push(x);
    const L = ['Semana ' + (weeks.length + 1) + ' (' + dm(m.start) + '):'];
    keep.forEach((x, i) => L.push('Sesión ' + String.fromCharCode(65 + i) + ') ' + x.txt));
    if (ok.length) { const cnt = {}; ok.forEach((x) => { cnt[x.title] = (cnt[x.title] || 0) + 1; });
      L.push('✓ OK: ' + ok.sort((a, b) => a.d.localeCompare(b.d)).map((x) => cnt[x.title] > 1 ? x.title + ' ' + dm(x.d) : x.title).join(' · ')); }
    if (no.length) L.push('✗ No hizo: ' + no.join(' · '));
    if (L.length === 1) L.push('—');
    weeks.push(L.join('\n'));
  }
  let hmax = null; for (const s of sess) for (const l of s.laps || []) if (l.hrM && (!hmax || l.hrM > hmax.v)) hmax = { v: l.hrM, d: s.execDate || s.date };
  const lastTest = ((plan && plan.tests) || []).filter((t) => t.resultado).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0];
  const tail = [];
  if (oneLap) tail.push(oneLap + ' sesión(es) con FIT de 1 vuelta: la media no muestra los bloques → leer estructura + sRPE');
  if (hmax) tail.push('FC máx ' + hmax.v + ' → ¿FCmáx de zonas al día?');
  if (lastTest) tail.push('Último test: ' + lastTest.tipo.replace(/^Test\s*/i, '') + ' ' + lastTest.resultado + ' (' + String(lastTest.fecha).slice(5, 7) + '/' + String(lastTest.fecha).slice(2, 4) + ')');
  C.refs = [...weeks, ...(tail.length ? [tail.join('\n')] : [])].join(SEP);
  // adherencia baja → arriba del volumen (no hay fila de alertas aparte: cada aviso vive en la fila de su dato)
  if (adh != null && adh < 60) C.volEjec = '⚠ ' + td + '/' + ts + ' sesiones: ¿no cargó?' + SEP + C.volEjec;

  // ---- Comentarios del atleta: estado del form (semáforo) + sus comentarios + ⚠ molestia/dolor
  const cw = [];
  const painS = new Set(); for (const s of sess) if (s.painClass === 'active' && !inRefs.has(s) && painS.add(s)) cw.push('⚠ ' + dm(s.date) + ' "' + full(s.comment) + '"');
  const fr = form; const qa = fr ? Object.fromEntries(fr.qa || []) : {};
  const sem = (k, v) => { const n = parseFloat(v); const s = String(v || '').toLowerCase();
    if (k === 'Estrés') return /alto|much/.test(s) ? '🔴' : /medio|moder/.test(s) ? '🟡' : '🟢';
    if (k === 'Sueño') return /mal|poco|regular/.test(s) ? (/regular/.test(s) ? '🟡' : '🔴') : '🟢';
    if (isFinite(n)) return n <= 5 ? '🔴' : n <= 7 ? '🟡' : '🟢'; return ''; };
  const com = [];
  if (fr) {
    const est = ['Energía', 'Motivación', 'Sueño', 'Estrés'].filter((k) => qa[k]).map((k) => sem(k, qa[k]) + ' ' + k + ' ' + full(qa[k]).replace(/\.$/, '')).join(' · ') + ' (form ' + dm(fr.date) + ')';
    com.push((/🔴/.test(est) ? '⚠ ' : '') + est + (/🔴/.test(est) ? ' — no sumar densidad' : ''));
    const triv = (v) => !v || /^(no|nada|ninguno|ninguna|sin|-|ok)\b\.?$/i.test(String(v).trim());
    if (qa.Molestia && !triv(qa.Molestia) && !/^(no|nada|ning|sin)/i.test(String(qa.Molestia).trim())) cw.push('⚠ Molestia: ' + full(qa.Molestia));
    for (const [k, l] of [['Cambios', 'Cambios'], ['Carreras', 'Carreras'], ['Sensación', 'Sensación'], ['Nota', 'Nota']]) if (qa[k] && !triv(qa[k])) com.push(l + ': ' + full(qa[k]));
  } else com.push('Sin formulario');
  // feedback que vale la pena remarcar: sensaciones, fatiga, contexto (no volcados de vueltas)
  const NOTE = /cansad|pesad|fatig|agotad|dur[oa]|cost[oó]|fácil|facil|bien|excelente|mal\b|sueñ|estr[eé]s|viaj|trabaj|enferm|resfr|calor|ánimo|animo|motiv|molest|dolor|pierna|gemel|rodill|tobill/i;
  const sc = sess.filter((s) => !painS.has(s) && s.executed && s.comment && NOTE.test(s.comment) && snippet(s.comment, 400).length > 25).slice(-2);
  for (const s of sc) com.push(dm(s.execDate || s.date) + ' "' + full(s.comment) + '"');
  const comAll = [...cw, ...com.filter((x) => x !== 'Sin formulario' || (!cw.length && com.length === 1))];
  C.comentarios = comAll.join(SEP);

  // ---- Plantilla de librería en curso (dato) — la de próximo mes la propone el asistente
  const lib = d.libMeso;
  // (la plantilla que venía la menciona el análisis en Observaciones; Plantilla ET a cargar es solo la propuesta)
  return { ym, cells: C };
}

// Competencias por mes: comp[] de la ficha + fechas en Objetivos ("sáb 23/01/2027", "27/02")
function compsByMonth(plan) {
  const out = {}; const add = (iso, txt) => { const k = iso.slice(0, 7); (out[k] = out[k] || []).push(dm(iso) + ' ' + txt); };
  for (const c of (plan && plan.comp) || []) if (/^\d{4}-\d{2}-\d{2}/.test(c.fecha || '') && c.fecha >= TODAY) add(c.fecha, [c.carrera, c.dist].filter(Boolean).join(' '));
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
  const put = (ym, k, v, flag) => { const cur = (pCells[ym] || {})[k]; if (cur && !pAuto[ym + '|' + k]) return; // celda del coach: nunca se toca
    if (!v) { if (cur && pAuto[ym + '|' + k]) { (cells[ym] = cells[ym] || {})[k] = { __delete__: true }; auto[ym + '|' + k] = { __delete__: true }; } return; } // dato que ya no aplica
    (cells[ym] = cells[ym] || {})[k] = v; auto[ym + '|' + k] = flag; };
  // Cada COLUMNA = una renovación completa (coach 2026-12-28): en la columna del mesociclo que se planifica (mes siguiente al
  // ejecutado) va la EJECUCIÓN ANTERIOR + el análisis + la propuesta. Las celdas viejas en la columna del mes ejecutado se borran.
  const tgt = ymAdd(r.ym, 1);
  for (const [k, v] of Object.entries(r.cells)) { put(tgt, k, v, 'auto'); put(r.ym, k, '', null); }
  put(r.ym, 'plantilla', '', null);
  const OBSOLETE = ['alertas', 'estado', 'valoraciones', 'meso', 'ritmo', 'intensidad', 'taper'];
  for (const ym of Object.keys(pCells)) for (const k of OBSOLETE) put(ym, k, '', null);
  const next = ymAdd(r.ym, 1);
  const cbm = compsByMonth(plan);
  const pr = Object.entries(props).map(([k, v]) => ({ v, s: tokMatch(k, name) })).sort((x, y) => y.s - x.s)[0];
  const P = pr && pr.s >= 2 ? pr.v : null;
  const propMonths = P ? (P.meses ? Object.keys(P.meses) : [P.ym || next]) : [];
  let meses = [...new Set([...(prev.meses || []), next, ...propMonths, ...Object.keys(cbm).filter((k) => k <= ymAdd(r.ym, 3))])].sort();
  // la columna del mes ejecutado queda vacía si todo lo que tenía era del asistente → se quita
  { const own = Object.entries(pCells[r.ym] || {}).filter(([k, v]) => v && !pAuto[r.ym + '|' + k]); const hasProp = P && (P.meses || {})[r.ym];
    if (!own.length && !hasProp && !cbm[r.ym]) meses = meses.filter((m) => m !== r.ym); }
  for (const ym of meses) if (cbm[ym]) put(ym, 'competencias', cbm[ym].join(SEP), 'auto');
  // Mesociclo siguiente = lo diseña el COACH (2026-12-28): mis propuestas van a foco.rec (se ven en gris dentro de la celda vacía,
  // con botón 'usar'); solo Observaciones (mi análisis) va como celda. Tipo de mesociclo = del coach, sin sugerencia.
  const DEC = ['objetivo', 'volObj', 'micro', 'tipos', 'plantilla'];
  for (const ym of Object.keys(pCells)) for (const k of [...DEC, 'tipo']) put(ym, k, '', null); // borra mis celdas viejas (prop) de esas filas
  if (P) { const list = P.meses || { [P.ym || next]: P.cells || {} }; for (const [ym, cs] of Object.entries(list)) for (const [k, v] of Object.entries(cs)) {
    if (!v) continue; if (k === 'obs') put(ym, k, v, 'prop'); }
    // SUGERENCIAS (una fila, coach 2026-12-28): todo lo del mesociclo siguiente en un casillero; las filas de diseño quedan vacías para el coach
    for (const [ym, cs] of Object.entries(list)) { const part = [];
      if (cs.objetivo) part.push('OBJETIVO: ' + cs.objetivo);
      if (cs.volObj) part.push('VOLUMEN: ' + cs.volObj);
      if (cs.micro) part.push('MICROCICLO: ' + cs.micro.split('\n').filter(Boolean).join(' · '));
      if (cs.tipos) part.push('PROGRESIONES:\n' + cs.tipos);
      if (cs.plantilla) part.push('PLANTILLA ET: ' + cs.plantilla);
      put(ym, 'sug', part.join(SEP), 'prop'); } }
  const body = { foco: { meses, cells, auto, rec: { __delete__: true }, updated: new Date().toISOString() } };
  const out = path.join(REPORT, 'foco-' + key + '.json'); fs.writeFileSync(out, JSON.stringify(body, null, 1));
  console.log(name, '→', key, '· mes ejecutado', r.ym, '· meses', meses.join(','), '· celdas', Object.values(cells).reduce((a, o) => a + Object.keys(o).length, 0), '→', path.relative(ROOT, out));
  n++;
}
console.log(n + ' atleta(s).');
