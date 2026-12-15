#!/usr/bin/env node
// km-longitudinal.js <plan_id ...>
// Camina TODO el historial de planes del atleta (training_plan_list) y arma el
// kilometraje MENSUAL (km total + km/sem promedio) de los últimos ~6 meses, para
// la recomendación de volumen (Roces) y la ficha de seguimiento. Lee ET (API).
const ET = require('../lib/endurance');
const fs = require('fs'), path = require('path');

const EMAIL = process.env.ET_EMAIL, PASS = process.env.ET_PASSWORD;
const mag = (o) => (o && typeof o === 'object' && typeof o.magnitude === 'number') ? o.magnitude : 0;
const km1 = (m) => Math.round(m / 100) / 10; // metros -> km, 1 decimal
const monthKey = (d) => (d || '').slice(0, 7); // YYYY-MM
// "1h 12'23\"" / "40'00\"" -> minutos
const toMin = (fmt) => { const m = String(fmt || '').match(/(?:(\d+)h\s*)?(\d+)'(?:(\d+))?/); return m ? (+(m[1] || 0) * 60 + +m[2] + (+(m[3] || 0)) / 60) : 0; };
const m1 = (x) => Math.round(x * 10) / 10;

// --- referencia Roces (data/progresion-volumen-anual.json): disciplina ET -> bucket ---
const ROCES = require('../data/progresion-volumen-anual.json');
function rocesBucket(disc) {
  const d = (disc || '').toLowerCase();
  if (/(^|[^0-9])(21|42|media|mara|half)/.test(d) || /trail/.test(d)) return '21.1-42.2km';
  if (/(800|1500|3000|1\.5|pista)/.test(d)) return '800-3000m';
  if (/(5k|10k|5000|10000|calle)/.test(d)) return '5000-10000m';
  return '5000-10000m'; // default fondo-calle
}
function rocesRange(bucket, year) {
  const row = (ROCES.disciplinas || []).find((x) => x.disciplina === bucket);
  if (!row) return null;
  const y = String(Math.min(8, Math.max(1, year)));
  return row.por_anio_km_sem[y] || null;
}

let SESSION;
async function relogin() { SESSION = (await ET.login(EMAIL, PASS)).session; }
async function call(method, args) { // con re-login automático si la sesión expira (corridas largas)
  for (let i = 0; i < 2; i++) {
    try { return await ET.call(method, args, SESSION); }
    catch (e) { if (i === 0 && /expir|sesion|session/i.test(e.message)) { await relogin(); continue; } throw e; }
  }
}
async function planObj(id) {
  const r = await call('training_plan', { training_plan_id: String(id), full: true, athlete: true });
  return (r && (r.plan || r.response && r.response.plan)) || r;
}
// nota de análisis = bloque(s) de texto work.notes en activities[].sections[].work (work es OBJETO, no array)
function sessionNotes(S) {
  const out = [];
  for (const a of (S.activities || [])) for (const sec of (a.sections || [])) {
    const ws = Array.isArray(sec.work) ? sec.work : (sec.work ? [sec.work] : []);
    for (const w of ws) { const n = (w && w.notes || '').trim(); if (n) out.push(n); }
  }
  return out.join('\n').replace(/\s+\n/g, '\n').trim().slice(0, 1500);
}

async function main() {
  const ids = process.argv.slice(2);
  if (!ids.length) { console.error('uso: node km-longitudinal.js <plan_id ...>'); process.exit(1); }
  await relogin();

  for (const pid of ids) {
    let plan;
    try { plan = await planObj(pid); } catch (e) { console.log(`plan ${pid}: ERROR ${e.message}`); continue; }
    const ath = plan.athlete || {};
    let athName = (typeof ath === 'string' ? ath : (ath.full_name || [ath.first_name, ath.last_name].filter(Boolean).join(' '))) || plan.athlete_name || '';
    // fallback confiable: nombre del renewal data local si existe
    if (!athName) { try { athName = require(`../report/renewal-${pid}-data.json`).athlete || ''; } catch (_) {} }
    if (!athName) athName = '?';
    const athId = (typeof ath === 'object' && ath.id) || plan.athlete_id || ath;
    const disc = plan.discipline ? (plan.discipline.name || plan.discipline.code || '') : '';

    // todos los planes del atleta (metadata liviana)
    let plans = [];
    try { const r = await call('training_plan_list', { athlete_id: athId }); plans = (r && (r.plans || (r.response && r.response.plans))) || []; }
    catch (e) { plans = [{ id: pid }]; }
    // filtrar a los que SOLAPAN los últimos ~7 meses (por fecha fin) para no bajar todo el historial
    // HISTORIAL COMPLETO (decisión coach 2026-12-15): caminar TODOS los planes del atleta,
    // no una ventana — el seguimiento es histórico. Si el consumo es grande, se corre en tandas.
    const planEnd = (p) => (p.end_date || p.end || p.last_session_date || p.date_end || '').slice(0, 10);
    const planIds = Array.from(new Set([String(pid), ...plans.map((p) => String(p.id || p.training_plan_id)).filter(Boolean)]));
    // antigüedad = primer plan asignado en ET (decisión coach: años de entrenamiento = primer plan)
    const planStart = (p) => (p.start_date || p.start || p.date_start || '').slice(0, 10);
    const starts = plans.map(planStart).filter(Boolean).sort();
    const firstPlanDate = starts[0] || null;
    // historial de planes (timeline de bloques de entrenamiento) — metadata liviana, todos
    const historial_planes = plans.map((p) => ({ title: (p.title || p.name || '').trim(), start: planStart(p), end: planEnd(p) }))
      .filter((x) => x.start).sort((a, b) => a.start.localeCompare(b.start));
    const trainingAgeY = firstPlanDate ? +((Date.now() - new Date(firstPlanDate)) / (365.25 * 864e5)).toFixed(1) : null;
    // disciplina / byTime desde renewal data si está
    let planPeakKm = null; try { const rd = require(`../report/renewal-${pid}-data.json`); planPeakKm = rd.planPeakKm; } catch (_) {}
    const byTime = planPeakKm != null && planPeakKm < 10;

    // juntar micros + competencias + sesiones (análisis/tests) de todos los planes
    const micros = []; // {start, km, progKm}
    const compsRaw = [], analisisRefs = [], testsRaw = [];
    // TECHOS por estímulo (capacidad DEMOSTRADA = sesiones EJECUTADAS). high/mid/low_zone = % LIT/ThT/HIT.
    const qSessions = []; // {date, fmt, durM, hitM, thtM, isLong}
    for (const q of planIds) {
      let pl; try { pl = (q === String(pid)) ? plan : await planObj(q); } catch { continue; }
      const mesos = (pl.macro && pl.macro.mesos) || [];
      for (const me of mesos) for (const mi of (me.micros || [])) {
        if (mi.start_date) micros.push({ start: mi.start_date, km: km1(mag(mi.real_distance)), progKm: km1(mag(mi.prog_distance)) });
        const sess = mi.sessions || {};
        for (const slot of Object.keys(sess)) { const arr = Array.isArray(sess[slot]) ? sess[slot] : [sess[slot]];
          for (const s of arr) { if (!s || typeof s !== 'object') continue;
            const t = (s.title || '').toLowerCase(), tn = (s.type_name || '').toLowerCase();
            const cc = (s.coach_comment || '').replace(/\s+/g, ' ').trim();
            // TECHOS: solo sesiones de ENTRENAMIENTO EJECUTADAS (finished / con sRPE / con feedback).
            // Excluir COMPETENCIAS (son esfuerzo máximo de carrera, no un techo de diseño; van en Carreras/PRs).
            const did = s.finished || s.athlete_rpe != null || s.has_feedback;
            const isComp = s.base_type === 'competition' || /competici|carrera/.test(tn);
            if (did && !isComp && !/fuerza|strength/.test(t + ' ' + tn)) {
              const durM = toMin((s.athlete_duration && s.athlete_duration.format) || (s.duration && s.duration.format));
              qSessions.push({ date: String(s.date || '').slice(0, 10), fmt: (s.title || '').trim(),
                durM, hitM: (typeof s.high_zone === 'number' ? s.high_zone : 0) / 100 * durM, thtM: (typeof s.mid_zone === 'number' ? s.mid_zone : 0) / 100 * durM,
                isLong: (typeof s.low_zone === 'number' ? s.low_zone : 0) >= 85 && /fondo|long|larg|tirada|rodaje|endurance/i.test(t) });
            }
            // la NOTA de análisis NO está en coach_comment: es un bloque de texto (work.notes) → hace falta el full session
            // nota de renovación/devolución: títulos VARIADOS (leer, devolución, análisis y siguiente mes, etc.);
            // no es actividad de dispositivo. El full session + sessionNotes filtra las que no tienen nota real.
            if (/leer|devoluc|an[aá]lisis|lectura|siguiente mes|pr[oó]ximo mes|renovaci|mensaje/i.test(t) && s.id) analisisRefs.push({ id: s.id, date: String(s.date || '').slice(0, 10) });
            if ((/test/.test(t) || /valoraci/.test(tn)) && (cc || s.resume_fit)) testsRaw.push({ date: String(s.date || '').slice(0, 10), title: (s.title || '').trim(), nota: cc, fit: !!s.resume_fit });
          } }
      }
      for (const c of (pl.competitions || [])) {
        const d = String(c.date || '').slice(0, 10); if (!d) continue;
        compsRaw.push({ name: (c.name || c.title || '').trim(), date: d, priority: c.priority || '',
          status: c.status || '', tiempo: (c.athlete_duration && c.athlete_duration.format && c.athlete_duration.format !== '-') ? c.athlete_duration.format : '',
          rpe: c.athlete_rpe != null ? c.athlete_rpe : '', comentario: (c.athlete_comment || '').replace(/\s+/g, ' ').trim() });
      }
    }
    const dedup = (arr, keyf) => { const s = new Set(); return arr.filter((x) => { const k = keyf(x); if (s.has(k)) return false; s.add(k); return true; }); };
    const carreras = dedup(compsRaw, (c) => c.date + '|' + c.name).sort((a, b) => a.date.localeCompare(b.date));
    const tests = dedup(testsRaw, (x) => x.date + '|' + x.title).sort((a, b) => b.date.localeCompare(a.date));
    // TECHOS: computar maximos sobre sesiones de entrenamiento, excluyendo las que coinciden con una CARRERA
    const raceTok = carreras.map((c) => (c.name || '').toLowerCase()).filter((x) => x.length > 4);
    const qf = qSessions.filter((x) => { const f = x.fmt.toLowerCase(); return !raceTok.some((rn) => f.includes(rn) || rn.includes(f)); });
    const bestBy = (arr, key, pred) => { let b = null; for (const x of arr) if ((!pred || pred(x)) && x[key] > 0 && (!b || x[key] > b[key])) b = x; return b; };
    const pack = (b, key) => b ? { min: m1(b[key]), date: b.date, format: b.fmt } : null;
    const techos = { tirada_larga: pack(bestBy(qf, 'durM', (x) => x.isLong), 'durM'), max_hit: pack(bestBy(qf, 'hitM'), 'hitM'), max_tht: pack(bestBy(qf, 'thtM'), 'thtM') };
    // NOTAS de análisis: 1 llamada full session por sesión → work.notes (bloque de texto que escribe el coach)
    const analisis_notas = [];
    for (const ref of dedup(analisisRefs, (r) => String(r.id))) {
      try { const rr = await call('session', { session_id: ref.id }); const S = (rr && (rr.session || rr)) || rr; const nota = sessionNotes(S); if (nota) analisis_notas.push({ date: ref.date, nota }); } catch (_) {}
    }
    analisis_notas.sort((a, b) => b.date.localeCompare(a.date));
    // PRs por distancia: de carreras FINISHED con tiempo, distancia parseada del nombre
    const distOf = (name) => { const m = String(name).match(/(\d+(?:[.,]\d+)?)\s*k/i); return m ? Math.round(parseFloat(m[1].replace(',', '.'))) : null; };
    const toSec = (f) => { const m = String(f).match(/(?:(\d+)h\s*)?(\d+)'(\d+)/); return m ? (+(m[1] || 0) * 3600 + +m[2] * 60 + +m[3]) : null; };
    const prMap = {};
    for (const c of carreras) { if (!c.tiempo) continue; const d = distOf(c.name), sec = toSec(c.tiempo); if (!d || !sec) continue; if (!prMap[d] || sec < prMap[d].sec) prMap[d] = { dist: d, tiempo: c.tiempo, sec, date: c.date, carrera: c.name }; }
    const prs = Object.values(prMap).sort((a, b) => a.dist - b.dist);
    // dedup por fecha de inicio (planes solapados) — quedarse con el de mayor real
    const byStart = {};
    for (const m of micros) { const k = m.start; if (!byStart[k] || m.km > byStart[k].km) byStart[k] = m; }
    const weeks = Object.values(byStart).sort((a, b) => a.start.localeCompare(b.start));

    // rollup mensual (últimos 6 meses con datos)
    const months = {};
    for (const w of weeks) { const mk = monthKey(w.start); (months[mk] = months[mk] || { km: 0, prog: 0, n: 0 }); months[mk].km += w.km; months[mk].prog += w.progKm; months[mk].n++; }
    const mkeys = Object.keys(months).sort();
    const last6 = mkeys.slice(-12); // 12 meses de evolución (longitudinal)

    // km/sem reciente ROBUSTO: últimas ~12 sem, descartando semanas en 0 (sin reporte / gap)
    const l12 = weeks.slice(-12);
    const reported = l12.filter((w) => w.km > 0.5);
    const recentTypicalKmWk = reported.length ? +(reported.reduce((a, w) => a + w.km, 0) / reported.length).toFixed(1) : 0;
    const zeros = l12.length - reported.length;
    // Roces
    const bucket = rocesBucket(disc);
    const rocesY = trainingAgeY != null ? Math.floor(trainingAgeY) + 1 : null;
    const rocesRng = (!byTime && rocesY) ? rocesRange(bucket, rocesY) : null;

    const monthly = last6.map((mk) => ({ month: mk, km: Math.round(months[mk].km), kmwk: +(months[mk].km / months[mk].n).toFixed(1), prog: Math.round(months[mk].prog), progwk: +(months[mk].prog / months[mk].n).toFixed(1), weeks: months[mk].n }));
    // VOLUMEN HISTÓRICO (longitudinal): pico de semana de siempre + promedio km/sem por AÑO
    const peakWeek = weeks.reduce((mx, w) => Math.max(mx, w.km), 0);
    const yr = {}; for (const w of weeks) { if (w.km <= 0.5) continue; const y = w.start.slice(0, 4); (yr[y] = yr[y] || { sum: 0, n: 0 }); yr[y].sum += w.km; yr[y].n++; }
    const por_anio = Object.keys(yr).sort().map((y) => ({ anio: y, km_sem: +(yr[y].sum / yr[y].n).toFixed(1), semanas: yr[y].n }));
    const vol_historico = { pico_semana_km: Math.round(peakWeek * 10) / 10, por_anio };

    const profile = { athlete: athName, planId: pid, discipline: disc, byTime, firstPlanDate, trainingAgeY,
      rocesBucket: byTime ? null : bucket, rocesYear: byTime ? null : rocesY, rocesRangeKmWk: rocesRng,
      recentTypicalKmWk, recentZeroWeeks: zeros, monthly, vol_historico, historial_planes, carreras, prs, tests, analisis_notas, techos };
    fs.writeFileSync(path.join(__dirname, '..', 'report', `km-${pid}.json`), JSON.stringify(profile, null, 1));

    console.log(`\n■ ${athName} [${pid}] · ${disc} · 1er plan ET ${firstPlanDate || '?'} (≈${trainingAgeY ?? '?'} años) · ${byTime ? 'POR TIEMPO (km n/a)' : `Roces ${bucket} año ${rocesY} = ${rocesRng || '?'} k/sem`}`);
    console.log('  Mes      | km ejec | km/sem ej | km prog | km/sem prog | sem');
    for (const m of monthly) console.log(`  ${m.month}  | ${String(m.km).padStart(6)} | ${String(m.kmwk).padStart(8)} | ${String(m.prog).padStart(6)} | ${String(m.progwk).padStart(10)} | ${m.weeks}`);
    console.log(`  km/sem reciente (típico, sin semanas en 0): ${recentTypicalKmWk}${zeros ? ` (${zeros} sem sin reporte descartadas)` : ''}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
