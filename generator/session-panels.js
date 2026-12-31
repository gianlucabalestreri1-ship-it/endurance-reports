#!/usr/bin/env node
/**
 * PANEL DE SESIÓN (pedido coach 2026-12-29): por cada sesión de calidad del mes que se renueva, un panel con
 *   - programado vs ejecutado (series en zona, tiempo, TSS) y cómo lo sintió (sRPE vs RPE programado + comentario)
 *   - una barra por repetición/vuelta: ritmo (running) o potencia (ciclismo; sin potenciómetro, velocidad) + FC, marcada
 *     dentro/fuera de la zona programada; pausas fuera (regla de triangulación §0.1)
 *   - cómo llegó: sueño, estrés y FC de reposo del día + los 7 días previos (métricas diarias de Garmin en ET:
 *     get_micro → metrics_micro)
 *   - su semana: programado vs ejecutado día por día (TSS si ET lo trae, si no km)
 * Fuentes: report/renewal-<planId>-data.json (renewal.js: bloques, laps por avg_speed, sRPE, comentario) +
 *          ET training_plan (TSS por sesión, ids de micro) + get_micro (métricas, FITs de bici) + session_resume (laps de bici).
 *
 * Uso:  node generator/session-panels.js <planIds...> --roster <roster.json> [--account bike] [--today YYYY-MM-DD]
 * Sale: report/panels-<key>.json = {cols:{<ym>: [panel...]}, updated}  → ArtifactData update de panels/<key>.
 * La columna (ym) es la MISMA que usa foco-mensual.js para "Sesiones de referencia" (mes ejecutado + 1).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ET = require('../lib/endurance');

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const ids = argv.filter((a, i) => /^\d+$/.test(a) && !/^--/.test(argv[i - 1] || ''));
const TODAY = opt('--today', new Date().toISOString().slice(0, 10));
const rosterF = opt('--roster', null);
const BIKE = opt('--account', 'run') === 'bike';
const REPORT = path.join(__dirname, '..', 'report');

const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').trim().replace(/\s+/g, ' ');
const tokMatch = (a, b) => { const A = norm(a).split(' ').filter((t) => t.length > 1), B = norm(b).split(' ').filter((t) => t.length > 1);
  return A.filter((t) => B.some((u) => u === t || (t.length >= 3 && u.startsWith(t)) || (u.length >= 3 && t.startsWith(u)))).length; };
const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const dm = (iso) => iso ? iso.slice(8, 10) + '/' + iso.slice(5, 7) : '';
const ymOf = (iso) => iso.slice(0, 7);
const ymAdd = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
const addDays = (iso, k) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + k); return d.toISOString().slice(0, 10); };
function paceSec(p) { if (p == null) return null; const m = String(p).match(/(\d{1,2})\s*[:'´.]\s*(\d{2})/); if (!m) return null; const h = String(p).match(/(\d+)h/); return (h ? +h[1] * 3600 : 0) + (+m[1]) * 60 + (+m[2]); }
const fmtP = (s) => s == null ? '' : Math.floor(s / 60) + ':' + String(Math.round(s % 60)).padStart(2, '0');
const km = (m) => { const v = parseFloat(String(m || '').replace(',', '.')); if (!isFinite(v)) return 0; return /km/i.test(String(m)) ? v : v / 1000; };
// "1h 40'00\"" / "100'53\"" / "45'" → minutos
function mins(s) { s = String(s || ''); const h = s.match(/(\d+)\s*h/); const m = s.match(/(\d+)\s*'/); const sec = s.match(/'(\d{1,2})"/);
  if (!h && !m) return null; return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0) + (sec ? +sec[1] / 60 : 0); }
const STRESS = { very_stressed: 'muy alto', stressed: 'alto', '3stressed': 'medio', '4stressed': 'bajo', stress_free: 'sin estrés' };
const STRESS_N = { 1: 'muy alto', 2: 'alto', 3: 'medio', 4: 'bajo', 5: 'sin estrés' };
const isWork = (b) => b && b.kind !== 'rec' && !/pausa|recup/i.test(b.label || '');
const QUAL = /tempo|umbral|threshold|hiit|hit\b|vo2|supra|fartlek|cuesta|progres|test|carrera|competi|race|ritmo|interval|series|pasadas|fondo|largo|long/i;

// rango de zona "5:49–4:59" (lento–rápido) → {slow, fast} en s/km
function zr(range) { const p = String(range || '').split(/[–-]/).map(paceSec); if (p.length < 2 || p[0] == null || p[1] == null) return null; return { slow: Math.max(p[0], p[1]), fast: Math.min(p[0], p[1]) }; }
const inZone = (v, z) => (!z || v == null) ? '' : v < z.fast - 5 ? 'fast' : v > z.slow + 8 ? 'slow' : 'in';
// reps programadas de un target "SxR" (1x6 → 6) o del rótulo del bloque "6x3'" / "16×45/15"
function repsOf(t, b) { const l = String((t && t.label) || ''); const m = l.match(/(\d+)\s*x\s*(\d+)/i); if (m && +m[1] * +m[2] > 1) return +m[1] * +m[2];
  const bl = String((b && b.label) || ''); const n = bl.match(/^(\d+)\s*[x×]/i); return n ? +n[1] : 1; }

function workTarget(s) { // el bloque de mayor zona con rango de ritmo (igual que foco-mensual)
  const t = (s.targets || []).filter((x) => x.range && /\d/.test(x.range) && x.zone != null && x.zone <= 6).sort((a, b) => b.zone - a.zone)[0];
  if (!t) return noRangeTarget(s); const [slow, fast] = String(t.range).split(/[–-]/).map(paceSec);
  const lm = String(t.label || '').match(/(\d+)\s*x\s*(\d+)/i); const reps = lm ? (+lm[1]) * (+lm[2]) : null;
  return { zone: t.zone, zoneName: t.zoneName, range: t.range, slow, fast, reps };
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
function workReps(s, t) { // igual que foco-mensual
  if (!t) return null;
  if (t.noRange) { const ex = t.blocks.flatMap((b) => b.exec || []).filter((x) => { const p = paceSec(x); return p && p < 480; });
    const ps = ex.map(paceSec); const lbl = ex.map((x) => (String(x).match(/\(([^)]+)\)/) || [])[1] || ''); // "(1,61K)" = distancia de la rep
    return ps.length ? { src: s.hasFit ? 'FIT' : 'comentario', paces: ps, lbl, hrs: t.blocks.flatMap((b) => b.hrSeq || []), n: ps.length } : null; }
  if (t.slow == null || t.fast == null) return null;
  const laps = (s.laps || []).map((l) => ({ p: paceSec(l.pace), hr: l.hrA || null, d: l.distKm || 0 })).filter((l) => l.p && l.p < 480 && l.d >= 0.08);
  if (laps.length >= 2) { const w = laps.filter((l) => l.p >= t.fast - 25 && l.p <= t.slow + 15); if (w.length) return { src: 'FIT', paces: w.map((l) => l.p), hrs: w.map((l) => l.hr), n: w.length }; }
  const b = (s.blocks || []).filter((x) => x.kind === 'work' && x.zone === t.zone && (x.exec || []).length)[0];
  if (b) { const ps = b.exec.map(paceSec).filter((p) => p && p < 480); if (ps.length) return { src: s.hasFit ? 'FIT' : 'comentario', paces: ps, hrs: b.hrSeq || [], n: ps.length }; }
  return null;
}

async function main() {
  const roster = readJ(rosterF, { athletes: [] }); const ath = roster.athletes || roster.list || [];
  const files = ids.map((i) => path.join(REPORT, 'renewal-' + i + '-data.json'));
  const email = BIKE ? process.env.ET_EMAIL2 : process.env.ET_EMAIL, pass = BIKE ? process.env.ET_PASSWORD2 : process.env.ET_PASSWORD;
  let SESSION = (await ET.login(email, pass)).session;
  const call = async (m, a) => { for (let i = 0; i < 3; i++) { try { return await ET.call(m, a, SESSION); } catch (e) { if (/expir|sess?ion/i.test(e.message)) SESSION = (await ET.login(email, pass)).session; else if (i === 2) throw e; } } };
  let n = 0;
  for (const f of files) {
    const d = readJ(f, null); if (!d) { console.error('sin datos', f); continue; }
    const cand = ath.map((a) => ({ a, s: tokMatch(d.athlete, a.name) })).sort((x, y) => y.s - x.s)[0];
    if (!cand || cand.s < 2) { console.error('⚠ sin key en roster para', d.athlete); continue; }
    const key = cand.a.key;
    // ventana = la misma de foco-mensual (microciclos que arrancaron ≤31 días atrás) → columna = mes ejecutado + 1
    const micros = (d.micros || []).filter((m) => m.start <= TODAY); // la semana EN CURSO entra a Sesiones de referencia (lo ya hecho); volumen/adherencia solo usan semanas cerradas (winC)
    const win = micros.filter((m) => daysBetween(m.start, TODAY) <= 31); if (!win.length) { console.error('sin ventana', d.athlete); continue; }
    const mid = new Date((new Date(win[0].start).getTime() + new Date(win[win.length - 1].end).getTime()) / 2).toISOString().slice(0, 10);
    const ym = ymAdd(ymOf(mid), 1);
    // ET: plan (TSS por sesión + ids de micro) y get_micro (métricas diarias + FITs)
    let plan = null; try { const r = await call('training_plan', { training_plan_id: String(d.plan.id), full: true, athlete: true }); plan = r.plan || r; } catch (e) { console.error('plan', d.athlete, e.message); }
    const etMicros = plan ? plan.macro.mesos.flatMap((m) => m.micros) : [];
    const etSess = etMicros.flatMap((mi) => Object.values(mi.sessions || {}).flat().filter(Boolean).map((s) => Object.assign({ _mid: mi.id }, s)));
    const metr = {}; const fitsByDate = {};
    const firstDay = addDays(win[0].start, -7);
    for (const mi of etMicros.filter((m) => String(m.end_date) >= firstDay && String(m.start_date) <= TODAY)) {
      let M = null; try { const g = await call('get_micro', { micro_id: String(mi.id) }); M = g.micro || g; } catch (e) { continue; }
      for (const day of M.metrics_micro || []) for (const q of day || []) {
        const dt = String(q.date || '').slice(0, 10); if (!dt) continue; const o = metr[dt] = metr[dt] || {}; const lab = (q.question && q.question.label) || '';
        if (/dormiste/i.test(lab)) o.sleep = parseFloat(q.answer); else if (/reposo/i.test(lab)) { const r = parseInt(q.answer, 10); if (r >= 30 && r <= 100) o.rhr = r; else if (r) o.rhrOdd = r; }
        else if (/estresad/i.test(lab)) { const c = ((q.question.choices || []).find((x) => x.choice === q.answer) || {}).code; const nn = parseInt(String(q.answer), 10); o.stress = STRESS[c] || STRESS_N[nn] || String(q.answer); }
      }
      for (const fit of (M.fits || []).flat().filter(Boolean)) { const dt = (ET.localDay ? null : null) || String(fit.session_date || '').slice(0, 10); (fitsByDate[dt] = fitsByDate[dt] || []).push(fit); }
    }
    const nightOf = (date) => { const o = metr[date] || {}; const days = []; for (let i = 6; i >= 0; i--) { const dt = addDays(date, -i); const x = metr[dt] || {}; days.push({ d: dt, s: x.sleep != null && isFinite(x.sleep) ? +x.sleep.toFixed(2) : null, r: x.rhr || null }); }
      const sl = days.map((x) => x.s).filter((x) => x != null); const rh = days.map((x) => x.r).filter((x) => x != null);
      if (!sl.length && !rh.length && o.stress == null) return null;
      return { d: date, rhrOdd: o.rhrOdd || null, sleep: o.sleep != null && isFinite(o.sleep) ? +o.sleep.toFixed(2) : null, stress: o.stress || null, rhr: o.rhr || null, days,
        hab: sl.length ? +(sl.reduce((a, b) => a + b, 0) / sl.length).toFixed(2) : null, rhrHab: rh.length ? Math.round(rh.reduce((a, b) => a + b, 0) / rh.length) : null }; };
    const etOf = (s) => etSess.find((x) => x.date === s.date && norm(x.title) === norm(s.title)) || etSess.find((x) => x.date === s.date && (x.get_time_display || 'AM') === (s.moment || 'AM'));
    // esfuerzos ★ "a tope" que foco-mensual detectó en sesiones de base/sueltas → también llevan panel
    const stars = []; // [{ws, txt}]
    try { const F = JSON.parse(fs.readFileSync(path.join(REPORT, 'foco-' + key + '.json'), 'utf8')); const C = (F.foco || F).cells || {};
      for (const c of Object.values(C)) { let ws = ''; for (const l of String(c.refs || '').split('\n')) { const w = l.match(/^Semana\s+\d+\s*\((\d\d\/\d\d)\)/); if (w) { ws = w[1]; continue; }
        if (l.includes('★') && l.includes('[en ')) stars.push({ ws, txt: l.replace(/^\s*(Sesión\s+[A-Z]\)\s*)?/, '').trim() }); } } } catch (e) {}
    const starOf = (ws, title) => { const t = String(title || '').replace(/\s+/g, ' ').trim(); const m = t && stars.find((x) => x.ws === ws && x.txt.includes('[en ' + t)); return m ? m.txt : null; };
    const panels = [];
    for (const m of win) {
      const ws = dm(m.start);
      for (const s of m.sessions) {
        if (s.strength || !s.executed) continue;
        const e = etOf(s) || {};
        const isBike = BIKE || /cycl|bici|ciclis/i.test(((e.sport || {}).code) || '') || (s.blocks || []).some((b) => b.bike);
        const quality = s.cat === 'HIT' || s.cat === 'THT' || s.cat === 'ThT' || s.key || QUAL.test(s.title || '');
        let star = starOf(ws, s.title);
        if (star) { // misma semana puede tener varias "Base": confirmar que ESTA sesión tiene el tramo rápido (≥80% de los km al ritmo ★ +8")
          const mm = star.match(/(\d+)K a tope (\d+):(\d\d)/); if (mm) { const lim = +mm[2] * 60 + +mm[3] + 8;
            const L = (s.laps || []).map((l) => ({ v: paceSec(l.pace), d: l.distKm || 0 })); let ok = false; // tramo CONTIGUO de ≥90% de los km con ritmo medio ≤ ★+8"
            for (let i = 0; i < L.length && !ok; i++) { let d = 0, t = 0; for (let j = i; j < L.length; j++) { if (!L[j].v || L[j].v > 480) break; d += L[j].d; t += L[j].v * L[j].d; if (d >= +mm[1] * 0.9) { ok = t / d <= lim; break; } } }
            if (!ok) star = null; } }
        if (!quality && !star) continue;
        const p = { ws, d: s.date, ed: s.execDate || null, t: String(s.title || '').replace(/\s+/g, ' ').trim(), cat: s.cat || '', star: star || null, sp: isBike ? 'bike' : 'run', k: !!s.key,
          prog: { dist: s.progDist || null, dur: s.progDur || null, rpe: s.progRpe != null ? s.progRpe : null, tss: e.prog_training_stress_score || null },
          real: { dist: s.realDist || null, dur: s.realDur || null, pace: s.realPace || null, tss: e.athlete_training_stress_score || null },
          srpe: s.sRPE != null ? s.sRPE : null, com: String(s.comment || '').trim().slice(0, 500), pain: s.painClass || null, src: s.source || (s.hasFit ? 'FIT' : 'feedback'), bars: [], zones: [] };
        // FC de la sesión (ponderada por vuelta)
        const laps = s.laps || []; let hw = 0, hs = 0, hm = 0; for (const l of laps) { if (l.hrA) { const w = l.timeSec || 1; hw += w; hs += l.hrA * w; } if (l.hrM > hm) hm = l.hrM; }
        if (hw) p.real.hrA = Math.round(hs / hw); if (hm) p.real.hrM = hm;
        let progReps = 0, inReps = 0;
        if (!isBike) {
          // MISMAS reglas que foco-mensual (workTarget/workReps): bloque de mayor zona ≤Z6; una rep cuenta si la vuelta cae en
          // [techo−25", piso+15"]; pausas (>8'/km) y vueltas <80 m fuera. Así el panel y "Sesiones de referencia" dicen lo mismo.
          const t = workTarget(s); const w = workReps(s, t);
          if (t && t.noRange) p.noRange = true;
          if (t) p.zones.push('Z' + t.zone + ' ' + String(t.range).replace(/–/g, '-') + (t.zoneName ? ' · ' + t.zoneName : '') + (t.noRange ? ' (zona por RPE: ritmos sin juzgar)' : ''));
          if (t && t.reps && t.reps > 1) { progReps = t.reps; inReps = w ? Math.min(w.n, t.reps) : 0; }
          const fl = laps.map((l, i) => ({ v: paceSec(l.pace), d: l.distKm || 0, hr: l.hrA || null, i })).filter((l) => l.v && l.v < 480 && l.d >= 0.08);
          if (fl.length >= 2) {
            for (const l of fl) { const st = (!t || t.noRange) ? '' : l.v < t.fast - 25 ? 'fast' : l.v <= t.slow + 15 ? 'in' : 'out';
              p.bars.push({ v: l.v, lab: fmtP(l.v), u: l.d >= 0.95 && l.d <= 1.05 ? '1 km' : Math.round(l.d * 1000) + ' m', z: st, hr: l.hr }); }
          } else if (w) { // sin splits del reloj: ritmos del bloque (feedback/comentario)
            w.paces.forEach((v, i) => p.bars.push({ v, lab: fmtP(v), u: 'rep ' + (i + 1) + (w.lbl && w.lbl[i] ? ' · ' + w.lbl[i] : ''), z: (!t || t.noRange) ? '' : v < t.fast - 25 ? 'fast' : v <= t.slow + 15 ? 'in' : 'out', hr: (w.hrs || [])[i] || null, c: w.src !== 'FIT' }));
          }
        } else {
          // ciclismo: vueltas del FIT (get_micro → session_resume): potencia si hay potenciómetro, si no velocidad
          const cands = (fitsByDate[s.execDate || s.date] || []).filter((x) => /cycl|bike|bici/i.test(String(x.sport_code || (x.device_info || {}).sport || '')) || BIKE);
          const fit = cands.find((x) => x.session && String(x.session.id || x.session) === String(e.id)) || cands[0];
          if (fit) { try { const rs = await call('session_resume', { resume_id: String(fit.id) }); const R = rs.resume || rs;
            const L = R.laps || []; const pow = L.some((l) => l.avg_power); let tw = 0, th = 0, hmx = 0;
            const tsec = (x) => { if (typeof x === 'number') return x; const m = String(x || '').match(/(?:(\d+)h\s*)?(\d+)'(\d+)"/); return m ? (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3] : 0; };
            for (const l of L) { const sec = tsec(l.total_timer_time) || l.total_elapsed_time || 0; const v = pow ? l.avg_power : (l.avg_speed && l.avg_speed.magnitude); if (!v) continue;
              p.bars.push({ v, lab: pow ? Math.round(v) + ' W' : (+v).toFixed(1) + ' km/h', u: l.total_timer_time || '', z: '', hr: l.avg_heart_rate || null, zi: -1, sec });
              if (l.avg_heart_rate) { tw += sec; th += l.avg_heart_rate * sec; } if (l.max_heart_rate > hmx) hmx = l.max_heart_rate; }
            if (tw) p.real.hrA = Math.round(th / tw); if (hmx) p.real.hrM = hmx; p.bikeUnit = pow ? 'W' : 'km/h';
            // MISMA lectura que foco-mensual: bloque de reps de mayor zona ("6x15\"", "4x8'") → las vueltas de esa duración con
            // más potencia son las reps (verde); el resto (calor, pausas, rodaje) en gris
            const rb = (s.blocks || []).filter((b) => /^\d+\s*x\s*\d+\s*['"]/i.test(b.label || '')).sort((x, y) => (y.zone || 0) - (x.zone || 0))[0];
            if (rb && pow && p.bars.length > 1) { const mm = rb.label.match(/^(\d+)\s*x\s*(\d+)\s*(['"])/); const n = +mm[1], dur = +mm[2] * (mm[3] === "'" ? 60 : 1);
              const c0 = p.bars.map((b, i) => ({ b, i })).filter((x) => (x.b.sec || 0) >= dur - Math.max(5, 0.3 * dur) && (x.b.sec || 0) <= dur + Math.max(5, 0.5 * dur) /* vuelta con pausa adentro: el tiempo total puede superar la dosis */);
              const cmx = Math.max(0, ...c0.map((x) => x.b.v)); const c = c0.filter((x) => x.b.v >= 0.6 * cmx).sort((x, y) => y.b.v - x.b.v).slice(0, n); // fuera calor/vuelta a la calma de duración parecida
              if (c.length >= 2) { p.bars.forEach((b) => { b.z = 'out'; }); c.forEach((x) => { x.b.z = 'in'; }); progReps = n; inReps = c.length;
                p.zones.push(rb.label + ' Z' + rb.zone + (rb.range ? ' (' + rb.range + ')' : '')); p.bikeReps = rb.label; } }
            p.bars.forEach((b) => { delete b.sec; });
            if (R.normalized_power) p.real.np = Math.round(R.normalized_power); if (R.training_stress_score) p.real.tss = p.real.tss || Math.round(R.training_stress_score);
            if (!p.real.dist && R.total_distance) p.real.dist = (R.total_distance / 1000).toFixed(1) + ' km'; p.src = 'FIT';
          } catch (err) { /* sin laps */ } }
        }
        // pedido vs realizado
        const pm = mins(p.prog.dur), rm = mins(p.real.dur);
        p.cum = { series: progReps ? [inReps, progReps] : null, time: pm && rm ? [Math.round(rm), Math.round(pm)] : null,
          tss: p.prog.tss && p.real.tss ? [p.real.tss, p.prog.tss] : null };
        p.night = nightOf(s.execDate || s.date);
        // semana (micro de la sesión): día por día, TSS si ET lo trae (si no, km)
        // TSS si ET lo trae; si el atleta no tiene reloj (feedback manual = TSS ejecutado 0) → MINUTOS prog vs hechos
        const useTss = m.sessions.some((x) => { const ee = etOf(x); return ee && ee.prog_training_stress_score; })
          && m.sessions.some((x) => { const ee = etOf(x); return x.executed && ee && ee.athlete_training_stress_score; });
        const useMin = !useTss && m.sessions.some((x) => x.progDur);
        p.week = []; let wp = 0, wr = 0, wPlan = 0;
        for (let i = 0; i < 7; i++) { const day = addDays(m.start, i); const ds = m.sessions.filter((x) => !x.strength && x.date === day);
          let pr = 0, re = 0, done = ds.length && ds.every((x) => x.executed);
          for (const x of ds) { const ee = etOf(x) || {}; pr += useTss ? (ee.prog_training_stress_score || 0) : useMin ? mins(x.progDur) : km(x.progDist);
            re += x.executed ? (useTss ? (ee.athlete_training_stress_score || 0) : useMin ? mins(x.realDur) : km(x.realDist)) : 0; }
          wPlan += pr; if (day <= TODAY) { wp += pr; wr += re; }
          p.week.push({ d: day, pr: Math.round(pr), re: Math.round(re), st: !ds.length ? 'rest' : day > TODAY ? 'todo' : done ? 'done' : ds.some((x) => x.executed) ? 'part' : 'miss', cur: day === (s.execDate || s.date) }); }
        p.wk = { unit: useTss ? 'TSS' : useMin ? 'min' : 'km', prog: Math.round(wp), real: Math.round(wr), plan: Math.round(wPlan) };
        panels.push(p);
      }
    }
    const out = { cols: { [ym]: panels }, updated: TODAY };
    fs.writeFileSync(path.join(REPORT, 'panels-' + key + '.json'), JSON.stringify(out));
    console.log(d.athlete, '→', key, '·', ym, '·', panels.length, 'paneles ·', JSON.stringify(out).length, 'bytes');
    n++;
  }
  console.log(n + ' atleta(s).');
}
main().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
