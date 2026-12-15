#!/usr/bin/env node
// km-longitudinal.js <plan_id ...>
// Camina TODO el historial de planes del atleta (training_plan_list) y arma el
// kilometraje MENSUAL (km total + km/sem promedio) de los últimos ~6 meses, para
// la recomendación de volumen (Roces) y la ficha de seguimiento. Lee ET (API).
const ET = require('../lib/endurance');

const EMAIL = process.env.ET_EMAIL, PASS = process.env.ET_PASSWORD;
const mag = (o) => (o && typeof o === 'object' && typeof o.magnitude === 'number') ? o.magnitude : 0;
const km1 = (m) => Math.round(m / 100) / 10; // metros -> km, 1 decimal
const monthKey = (d) => (d || '').slice(0, 7); // YYYY-MM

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
    const cutoff = new Date(Date.now() - 220 * 864e5).toISOString().slice(0, 10);
    const planEnd = (p) => (p.end_date || p.end || p.last_session_date || p.date_end || '').slice(0, 10);
    const recent = plans.filter((p) => { const e = planEnd(p); return !e || e >= cutoff; });
    const planIds = Array.from(new Set([String(pid), ...recent.map((p) => String(p.id || p.training_plan_id)).filter(Boolean)])).slice(0, 5);

    // juntar micros de todos los planes
    const micros = []; // {start, km, progKm}
    for (const q of planIds) {
      let pl; try { pl = (q === String(pid)) ? plan : await planObj(session, q); } catch { continue; }
      const mesos = (pl.macro && pl.macro.mesos) || [];
      for (const me of mesos) for (const mi of (me.micros || [])) {
        if (!mi.start_date) continue;
        micros.push({ start: mi.start_date, km: km1(mag(mi.real_distance)), progKm: km1(mag(mi.prog_distance)) });
      }
    }
    // dedup por fecha de inicio (planes solapados) — quedarse con el de mayor real
    const byStart = {};
    for (const m of micros) { const k = m.start; if (!byStart[k] || m.km > byStart[k].km) byStart[k] = m; }
    const weeks = Object.values(byStart).sort((a, b) => a.start.localeCompare(b.start));

    // rollup mensual (últimos 6 meses con datos)
    const months = {};
    for (const w of weeks) { const mk = monthKey(w.start); (months[mk] = months[mk] || { km: 0, prog: 0, n: 0 }); months[mk].km += w.km; months[mk].prog += w.progKm; months[mk].n++; }
    const mkeys = Object.keys(months).sort();
    const last6 = mkeys.slice(-6);

    console.log(`\n■ ${athName} [${pid}] · ${disc} · ${weeks.length} semanas en historial (${planIds.length} planes)`);
    console.log('  Mes      | km ejec | km/sem ej | km prog | km/sem prog | semanas');
    for (const mk of last6) {
      const m = months[mk];
      console.log(`  ${mk}  | ${String(m.km.toFixed(0)).padStart(6)} | ${String((m.km / m.n).toFixed(1)).padStart(8)} | ${String(m.prog.toFixed(0)).padStart(6)} | ${String((m.prog / m.n).toFixed(1)).padStart(10)} | ${m.n}`);
    }
    // últimas 12 semanas ejecutadas (km/sem)
    const l12 = weeks.slice(-12);
    console.log('  Últimas semanas (km ejec): ' + l12.map((w) => `${w.start.slice(5)}:${w.km.toFixed(0)}`).join('  '));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
