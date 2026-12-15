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

async function planObj(session, id) {
  const r = await ET.getTrainingPlan(session, id);
  return (r && (r.plan || r.response && r.response.plan)) || r;
}

async function main() {
  const ids = process.argv.slice(2);
  if (!ids.length) { console.error('uso: node km-longitudinal.js <plan_id ...>'); process.exit(1); }
  const { session } = await ET.login(EMAIL, PASS);

  for (const pid of ids) {
    let plan;
    try { plan = await planObj(session, pid); } catch (e) { console.log(`plan ${pid}: ERROR ${e.message}`); continue; }
    const ath = plan.athlete || {};
    let athName = (typeof ath === 'string' ? ath : (ath.full_name || [ath.first_name, ath.last_name].filter(Boolean).join(' '))) || plan.athlete_name || '';
    // fallback confiable: nombre del renewal data local si existe
    if (!athName) { try { athName = require(`../report/renewal-${pid}-data.json`).athlete || ''; } catch (_) {} }
    if (!athName) athName = '?';
    const athId = (typeof ath === 'object' && ath.id) || plan.athlete_id || ath;
    const disc = plan.discipline ? (plan.discipline.name || plan.discipline.code || '') : '';

    // todos los planes del atleta (metadata liviana)
    let plans = [];
    try { const r = await ET.call('training_plan_list', { athlete_id: athId }, session); plans = (r && (r.plans || (r.response && r.response.plans))) || []; }
    catch (e) { plans = [{ id: pid }]; }
    // filtrar a los que SOLAPAN los últimos ~7 meses (por fecha fin) para no bajar todo el historial
    const cutoff = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10); // ~13 meses de historial
    const planEnd = (p) => (p.end_date || p.end || p.last_session_date || p.date_end || '').slice(0, 10);
    const recent = plans.filter((p) => { const e = planEnd(p); return !e || e >= cutoff; });
    const planIds = Array.from(new Set([String(pid), ...recent.map((p) => String(p.id || p.training_plan_id)).filter(Boolean)])).slice(0, 8);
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

    // juntar micros + competencias de todos los planes
    const micros = []; // {start, km, progKm}
    const compsRaw = [];
    for (const q of planIds) {
      let pl; try { pl = (q === String(pid)) ? plan : await planObj(session, q); } catch { continue; }
      const mesos = (pl.macro && pl.macro.mesos) || [];
      for (const me of mesos) for (const mi of (me.micros || [])) {
        if (!mi.start_date) continue;
        micros.push({ start: mi.start_date, km: km1(mag(mi.real_distance)), progKm: km1(mag(mi.prog_distance)) });
      }
      for (const c of (pl.competitions || [])) {
        const d = String(c.date || c.competition_date || '').slice(0, 10);
        if (d) compsRaw.push({ name: (c.name || c.title || c.denomination || '').trim(), date: d, priority: c.priority || c.importance || '' });
      }
    }
    // carreras: dedup por nombre+fecha, ordenadas
    const seenC = new Set();
    const carreras = compsRaw.filter((c) => { const k = c.date + '|' + c.name; if (seenC.has(k)) return false; seenC.add(k); return true; }).sort((a, b) => a.date.localeCompare(b.date));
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
    const profile = { athlete: athName, planId: pid, discipline: disc, byTime, firstPlanDate, trainingAgeY,
      rocesBucket: byTime ? null : bucket, rocesYear: byTime ? null : rocesY, rocesRangeKmWk: rocesRng,
      recentTypicalKmWk, recentZeroWeeks: zeros, monthly, historial_planes, carreras };
    fs.writeFileSync(path.join(__dirname, '..', 'report', `km-${pid}.json`), JSON.stringify(profile, null, 1));

    console.log(`\n■ ${athName} [${pid}] · ${disc} · 1er plan ET ${firstPlanDate || '?'} (≈${trainingAgeY ?? '?'} años) · ${byTime ? 'POR TIEMPO (km n/a)' : `Roces ${bucket} año ${rocesY} = ${rocesRng || '?'} k/sem`}`);
    console.log('  Mes      | km ejec | km/sem ej | km prog | km/sem prog | sem');
    for (const m of monthly) console.log(`  ${m.month}  | ${String(m.km).padStart(6)} | ${String(m.kmwk).padStart(8)} | ${String(m.prog).padStart(6)} | ${String(m.progwk).padStart(10)} | ${m.weeks}`);
    console.log(`  km/sem reciente (típico, sin semanas en 0): ${recentTypicalKmWk}${zeros ? ` (${zeros} sem sin reporte descartadas)` : ''}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
