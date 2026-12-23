#!/usr/bin/env node
'use strict';
/*
 * Endurance Tool — SNAPSHOT de INICIO para el artifact "Planificación de corredores".
 *
 * Calcula los 3 documentos que lee el panel Inicio (Panel del equipo):
 *   report/inicio-estado.json        -> meta/estado        {cuentas:[{cuenta,roster,activos,off,por_vencer,vencidos}],updated}
 *   report/inicio-vencimientos.json  -> meta/vencimientos  {list:[{atleta,cuenta,estado,vence}],updated}
 *   report/inicio-retention.json     -> meta/retention     {days,list:[{name,tag,days,estado}],updated}
 *
 * Cuenta 1 (running):  ET_EMAIL / ET_PASSWORD   (están en el env de la rutina).
 * Cuenta 2 (ciclismo): ET_EMAIL2 / ET_PASSWORD2 (OPCIONAL; si faltan, se ARRASTRA ciclismo desde --carry).
 *
 * --carry <dir>: carpeta con meta/{estado,vencimientos,retention}.json (volcado de ArtifactData out_dir).
 *                Para toda cuenta SIN credenciales se copian SUS filas desde esos docs (no se pierden los 5 ciclistas).
 * --days N:      umbral de retención en días (def. 7).
 *
 * Flujo en la rutina (sesión que dispara):
 *   1) ArtifactData get meta/{estado,vencimientos,retention} con out_dir=report/_cur
 *   2) node generator/inicio-snapshot.js --carry report/_cur
 *   3) ArtifactData set los 3 docs desde report/inicio-*.json, pinneando if_version (visible en el paso 1)
 *
 * NUNCA hardcodear credenciales (repo público): llegan por variables de entorno.
 */
const ET = require('../lib/endurance');
const https = require('https');
const fs = require('fs');
const path = require('path');

const API = 'https://api.app.endurancegroup.org/front_ws/call/';
const agent = new https.Agent({ ca: fs.readFileSync('/root/.ccr/ca-bundle.crt'), keepAlive: true });
const OUT = path.join(__dirname, '..', 'report');

function call(name, args, auth) {
  return new Promise((res, rej) => {
    const p = JSON.stringify({ id: null, session: '', name, args: args || {} });
    const r = https.request(API, { method: 'POST', agent, headers: { 'content-type': 'application/json;charset=UTF-8', accept: 'application/json', referer: 'https://etangular.endurancegroup.org/', authorization: auth } },
      (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => { try { const j = JSON.parse(b); j.error ? rej(new Error(j.error_msg || name)) : res(j.response); } catch (e) { rej(e); } }); });
    r.on('error', rej); r.setTimeout(30000, () => r.destroy(new Error('timeout'))); r.write(p); r.end();
  });
}
function todayAR() { return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10); }
function daysBetween(a, b) { return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Última actividad del plan vigente (feedback manual o FIT). Igual criterio que alert.js.
function lastActivityOfPlan(tp, today) {
  const plan = tp.plan || {};
  const mesos = (plan.macro && plan.macro.mesos) || [];
  let lastActivity = null, nPast = 0;
  for (const meso of mesos) for (const mi of (meso.micros || [])) {
    const slots = mi.sessions || {};
    for (const mom of ['am', 'pm']) for (const s of (slots[mom] || [])) {
      if (!s || !s.id || !s.date || s.date > today) continue;
      nPast++;
      const manual = s.athlete_rpe != null || s.has_feedback || s.status === 'finished';
      const fit = !!s.resume_fit;
      if ((manual || fit) && (!lastActivity || s.date > lastActivity)) lastActivity = s.date;
    }
  }
  return { lastActivity, notStarted: nPast === 0, planExpired: plan.end_date ? plan.end_date < today : false };
}

// Crawl de una cuenta -> filas de estado + vencimientos + retención.
async function crawlAccount(email, password, label, tag, thr) {
  const { session } = await ET.login(email, password);
  const today = todayAR();

  const al = await call('athlete_list', {}, session);
  const roster = (Array.isArray(al) ? al : (al.athletes || al.athlete_list || Object.values(al)));
  const hasPlan = (a) => (a.active_plan || a.current_plan_id) && a.last_programmed_session;
  const active = roster.filter(hasPlan);
  const offRoster = roster.filter((a) => !hasPlan(a));

  const ret = [];
  let activos = 0;
  for (const a of active) {
    const planId = a.active_plan || a.current_plan_id;
    let tp = null;
    for (let i = 0; i < 3 && !tp; i++) { try { tp = await ET.getTrainingPlan(session, planId); } catch (e) { await sleep(600 * (i + 1)); } }
    activos++;
    const info = tp ? lastActivityOfPlan(tp, today) : { lastActivity: null, notStarted: false, planExpired: false };
    const days = info.lastActivity ? daysBetween(info.lastActivity, today) : null;
    // por_comenzar (plan futuro sin sesiones pasadas) no es alerta; todo lo demás con días>thr o sin señal sí.
    if (info.notStarted) continue;
    if (days != null && days <= thr) continue;
    const estado = info.planExpired ? 'plan vencido' : (days == null ? 'sin señal en el plan' : '');
    ret.push({ name: a.full_name, tag, days, estado });
  }

  // Vencimientos: get_upcoming_activities (ventana ~7 días + vencidos sin renovar).
  const ua = await ET.getUpcomingActivities(session);
  const porvencer = (ua.plans || []);
  const vencidos = (ua.expired_plans || []);
  const venc = [];
  for (const p of vencidos) venc.push({ atleta: p.athlete_name || p.full_name || '', cuenta: label, estado: 'vencido', vence: p.last_session_date || '' });
  for (const p of porvencer) venc.push({ atleta: p.athlete_name || p.full_name || '', cuenta: label, estado: 'porvencer', vence: p.last_session_date || '' });

  return {
    estado: { cuenta: label, roster: roster.length, activos, off: offRoster.length, por_vencer: porvencer.length, vencidos: vencidos.length },
    venc, ret,
  };
}

function readCarry(dir) {
  const r = { estado: null, venc: null, ret: null };
  if (!dir) return r;
  try { r.estado = JSON.parse(fs.readFileSync(path.join(dir, 'meta', 'estado.json'), 'utf8')); } catch (_) {}
  try { r.venc = JSON.parse(fs.readFileSync(path.join(dir, 'meta', 'vencimientos.json'), 'utf8')); } catch (_) {}
  try { r.ret = JSON.parse(fs.readFileSync(path.join(dir, 'meta', 'retention.json'), 'utf8')); } catch (_) {}
  return r;
}

async function main() {
  const argv = process.argv.slice(2);
  const di = argv.indexOf('--days');
  const thr = di >= 0 ? parseInt(argv[di + 1], 10) : 7;
  const ci = argv.indexOf('--carry');
  const carryDir = ci >= 0 ? argv[ci + 1] : null;
  const carry = readCarry(carryDir);
  const today = todayAR();

  const accounts = [
    { email: process.env.ET_EMAIL, password: process.env.ET_PASSWORD, label: 'Running', tag: 'run' },
    { email: process.env.ET_EMAIL2, password: process.env.ET_PASSWORD2, label: 'Ciclismo', tag: 'bike' },
  ];

  const estadoRows = [];
  let vencList = [];
  let retList = [];

  for (const acc of accounts) {
    if (acc.email && acc.password) {
      process.stderr.write(`Crawl ${acc.label}…\n`);
      const r = await crawlAccount(acc.email, acc.password, acc.label, acc.tag, thr);
      estadoRows.push(r.estado);
      vencList = vencList.concat(r.venc);
      retList = retList.concat(r.ret);
      process.stderr.write(`  ${acc.label}: roster ${r.estado.roster} · activos ${r.estado.activos} · off ${r.estado.off} · por vencer ${r.estado.por_vencer} · vencidos ${r.estado.vencidos} · retención ${r.ret.length}\n`);
    } else {
      // Sin credenciales -> arrastrar esta cuenta desde los docs actuales (no se pierde).
      const row = ((carry.estado && carry.estado.cuentas) || []).find((c) => c.cuenta === acc.label);
      if (row) { estadoRows.push({ cuenta: acc.label, roster: row.roster, activos: row.activos, off: row.off, por_vencer: row.por_vencer, vencidos: row.vencidos }); }
      if (carry.venc && carry.venc.list) vencList = vencList.concat(carry.venc.list.filter((v) => v.cuenta === acc.label));
      if (carry.ret && carry.ret.list) retList = retList.concat(carry.ret.list.filter((v) => v.tag === acc.tag));
      process.stderr.write(`  ${acc.label}: sin credenciales -> arrastrado desde --carry${row ? '' : ' (no encontrado)'}\n`);
    }
  }

  // Fila Total = suma de las cuentas.
  const sum = (k) => estadoRows.reduce((a, r) => a + (r[k] || 0), 0);
  const estado = { cuentas: [...estadoRows, { cuenta: 'Total', roster: sum('roster'), activos: sum('activos'), off: sum('off'), por_vencer: sum('por_vencer'), vencidos: sum('vencidos') }], updated: today };

  // Vencimientos: vencidos primero (fecha asc = más vencido arriba), luego por vencer por fecha asc.
  vencList.sort((a, b) => {
    const pa = a.estado === 'vencido' ? 0 : 1, pb = b.estado === 'vencido' ? 0 : 1;
    if (pa !== pb) return pa - pb;
    return (a.vence || '') < (b.vence || '') ? -1 : (a.vence || '') > (b.vence || '') ? 1 : 0;
  });
  const vencimientos = { list: vencList, updated: today };

  // Retención: sin señal (días null) primero, luego por días desc.
  retList.sort((a, b) => (b.days == null ? 1e9 : b.days) - (a.days == null ? 1e9 : a.days));
  const retention = { days: thr, list: retList, updated: today };

  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'inicio-estado.json'), JSON.stringify(estado, null, 2));
  fs.writeFileSync(path.join(OUT, 'inicio-vencimientos.json'), JSON.stringify(vencimientos, null, 2));
  fs.writeFileSync(path.join(OUT, 'inicio-retention.json'), JSON.stringify(retention, null, 2));
  process.stderr.write(`OK -> report/inicio-estado.json · inicio-vencimientos.json (${vencList.length}) · inicio-retention.json (${retList.length})\n`);
}

main().catch((e) => { console.error('ERROR', e && e.message || e); process.exit(1); });
