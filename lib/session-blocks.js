'use strict';
/*
 * Programmed-vs-executed block breakdown for one session (`session` API detail).
 *
 * Builds, in order, every programmed block (warm-up / work / pauses) with its
 * zone + target range + dose, and aligns the executed device laps to the
 * distance-bearing blocks by ACCUMULATED DISTANCE (devices here mostly auto-lap
 * per km, not per programmed rep, and the execution often diverges from the plan
 * — surfacing that mismatch is the point).
 *
 * Sport-aware: running shows PACE per lap, cycling shows POWER (W) per lap; both
 * show the block's average HR. Output feeds the single "Sesión" column so the
 * coach sees programmed→executed at a glance (the separate FIT column is dropped).
 */

const PAUSE_PACE_MIN = 8; // min/km above which a running lap is a recovery/walk, not work

function magKm(o) { return o && o.magnitude != null ? (o.unit === 'm' ? o.magnitude / 1000 : o.magnitude) : 0; }
function magMin(o) { return o && o.magnitude != null ? (o.unit === 'min' ? o.magnitude : o.magnitude / 60) : 0; }

// "7'10\" / km" -> "7:10"  (strip the /km; keep h for paused giant laps)
function pace(et) {
  if (!et) return '';
  const m = String(et).match(/(?:(\d+)h\s*)?(\d+)'(\d{2})/);
  if (!m) return String(et).replace(/\s*\/\s*km/i, '').trim();
  return (m[1] ? `${m[1]}h` : '') + `${m[2]}:${m[3]}`;
}
function paceMin(et) { // min/km as number, for the pause filter
  const m = String(et || '').match(/(?:(\d+)h\s*)?(\d+)'(\d{2})/);
  if (!m) return null;
  return (m[1] ? +m[1] * 60 : 0) + +m[2] + (+m[3]) / 60;
}
// value.format range "7'30\" / km - 6'26\" / km" -> "7:30–6:26"
function range(vf) {
  if (!vf) return '';
  const parts = String(vf).split(/\s*-\s*/).map((p) => pace(p)).filter(Boolean);
  return parts.length === 2 ? `${parts[0]}–${parts[1]}` : parts.join(' ');
}
function durFmt(o) {
  const min = magMin(o); if (!min) return '';
  const s = Math.round(min * 60), mm = Math.floor(s / 60), ss = s % 60;
  if (mm === 0) return `${ss}"`;
  return ss ? `${mm}'${String(ss).padStart(2, '0')}"` : `${mm}'`;
}
function distLabel(o) {
  const km = magKm(o); if (!km) return '';
  return km >= 1 ? `${(+km.toFixed(2)).toString().replace('.', ',')}K` : `${Math.round(km * 1000)}m`;
}
function zoneName(details) {
  const m = String(details || '').match(/\[Zona\s*\d+:\s*([^,\]]+)/i);
  return m ? m[1].trim() : '';
}
function isBikeSport(full) {
  const s = (full.sport && (full.sport.code + ' ' + full.sport.name)) || (full.resume && full.resume.sport_code) || '';
  return /cycl|bike|bici|mtb|ruta|rodill|ciclis|spinning/i.test(s);
}

// ---- programmed blocks (ordered) ------------------------------------------
function programmedBlocks(full) {
  const bike = isBikeSport(full);
  const blocks = [];
  for (const act of (full.activities || [])) {
    for (const sec of (act.sections || [])) {
      const w = sec.work || {};
      const reps = (sec.series || 1) * (sec.repetitions || 1);
      const repDist = magKm(w.distance);
      const byDur = sec.workout_measure === 'duration';   // rep medido por TIEMPO → la distancia es nominal de zona, no real
      const notes = w.notes || '';
      const vf = (w.value && w.value.format) || '';
      // Pausa ACTIVA vs PASIVA (regla del proyecto, igual que renovación): la pausa PASIVA no
      // informa ritmos; la ACTIVA sí (cuenta como un parcial). Señal CONFIABLE = el value.format
      // ("Pausa pasiva/activa") o el INICIO de la nota (no una mención suelta en medio del texto,
      // que rompería un bloque de trabajo que describe su propia recuperación). Puede NO ser text_only.
      const vfl = vf.trim().toLowerCase(), noteStart = (notes || '').trim().toLowerCase();
      const hasPausa = /^pausa/.test(vfl) || /^pausa/.test(noteStart);
      const activa = /^pausa\s*activa/.test(vfl) || /^pausa\s*activa/.test(noteStart);
      const pasiva = hasPausa && !activa;
      const isPause = pasiva;          // pasiva → NO ritmos
      const isActivePause = activa;    // activa → cuenta, informa ritmo (se trata como bloque de trabajo)
      const isWarm = sec.text_only && !hasPausa;     // mobility / drills
      const zone = w.zone_number;
      const doseLabel = byDur ? (durFmt(w.duration) || distLabel(w.distance)) : (distLabel(w.distance) || durFmt(w.duration));
      let label;
      if (isPause) label = /pasiva/i.test(vf + notes) ? 'Pausa pasiva' : 'Pausa';
      else if (isActivePause) label = `Pausa activa${doseLabel ? ' ' + doseLabel : ''}`;
      else if (isWarm) label = 'Entrada en calor';
      else if (reps > 1) label = `${reps}x${doseLabel}`;
      else label = doseLabel || (w.title || '');
      const mp = sec.micro_pause;
      const rec = mp ? { dur: durFmt(mp.duration), dist: magKm(mp.distance), zone: mp.zone_number } : null;
      // Distancia para alinear laps: solo bloques medidos por DISTANCIA (los por tiempo traen km nominal engañoso).
      // SOLO distancia de TRABAJO (sin la recuperación): las vueltas de pausa se pre-filtran antes de alinear, así
      // que sumar la recuperación al span sólo corría la asignación un lugar (caso 6x400 de Evelyn).
      const totalDist = (isPause || isWarm || byDur) ? 0 : reps * repDist;
      blocks.push({
        label, zone: zone != null ? zone : null, zoneName: zoneName(w.details),
        range: bike ? (vf || '') : range(vf), reps, repDist,
        dur: durFmt(w.duration), isPause, isWarm, totalDist,
        rec: rec && rec.dur ? rec : null,
      });
    }
  }
  return { bike, sportName: (full.sport && full.sport.name) || '', blocks };
}

// ---- executed laps ---------------------------------------------------------
function execLaps(full) {
  const rz = full.resume; if (!rz) return [];
  return (rz.laps || []).map((l) => ({
    dist: +(l.total_distance || 0),
    time: +(l.total_elapsed_time || l.total_timer_time || 0),   // seg (para alinear bloques por TIEMPO)
    pace: (l.avg_speed && l.avg_speed.format) || '',
    paceMin: paceMin(l.avg_speed && l.avg_speed.format),
    hr: l.avg_heart_rate || null,
    power: l.avg_power != null ? Math.round(l.avg_power) : null,
  })).filter((l) => l.dist > 0 || l.pace);
}

// Paces the athlete wrote by hand in the comment (no device): ORDERED, with
// repeats (each split = one value). Returns {paces:['7:28',...], clean:comment
// with the pace dump stripped so it isn't duplicated in the comment column}.
const _PACE_RE = /(\d{1,2})\s*[.:'’]\s*(\d{2})\s*(?:"|”|''|′′)?\s*(?:\/?\s*km|min\s*\/?\s*km|el\s*km|\/km)?/gi;
function commentPacesOrdered(txt) {
  if (!txt) return { paces: [], clean: '' };
  const paces = [], spans = [], avg = [];
  let m; _PACE_RE.lastIndex = 0;
  while ((m = _PACE_RE.exec(txt)) !== null) {
    const mm = +m[1], ss = +m[2];
    if (ss >= 60) continue;
    const t = mm + ss / 60; if (t < 2.4 || t > 12) continue;   // ritmo plausible de running
    const before = txt.slice(Math.max(0, txt.lastIndexOf('\n', m.index) + 1), m.index);
    paces.push(`${mm}:${String(ss).padStart(2, '0')}`);
    spans.push([m.index, m.index + m[0].length]); avg.push(/prom/i.test(before));
  }
  // "Ritmo promedio 7'17\"" = media de TODA la sesión (incluye caminatas/pausas) → no es una rep: afuera si hay otros ≥2
  if (avg.some(Boolean) && avg.filter((x) => !x).length >= 2) { for (let i = paces.length - 1; i >= 0; i--) if (avg[i]) { paces.splice(i, 1); avg.splice(i, 1); } }
  let clean = txt;
  for (let i = spans.length - 1; i >= 0; i--) clean = clean.slice(0, spans[i][0]) + ' ' + clean.slice(spans[i][1]);
  clean = clean
    .replace(/\b\d{1,2}\s*['’)]+\s*/g, ' ')                     // etiquetas huérfanas "10')" "1)"
    .replace(/\bte dejo( los)?\s+ritmos?\s*[:.]?/ig, ' ')       // "te dejo los ritmos:"
    .replace(/\breps?\s*(bloque\s*\d*)?\s*:?\s*(?:[-–]\s*)+/ig, ' ')   // "Reps: - - - -" (quedan los guiones al sacar los ritmos)
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, ' ')
    .replace(/\s+([.,;])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return { paces, clean: clean || txt };
}
// Ritmos agrupados por los rótulos "Bloque …" que escribe el atleta (caso Sofía Ferraretto):
//   "Bloque 1: 1'T x 3'C x2 / 1- 6'17\" / 2- 6'13\" / Bloque 2: 1km x 2\" pasivo x4 / 1- 6'11\" …  / Ritmo promedio 7'59\""
// → [[6:17,6:13],[6:11,…]]. El rótulo NO aporta ritmos (sus 1'30" son pausas) y el promedio queda afuera.
function commentPaceGroups(txt) {
  if (!txt || !/bloque/i.test(txt)) return null;
  const groups = []; let cur = null;
  for (const ln of String(txt).split(/\n/)) {
    // rótulo "Bloque N…": abre grupo. Si en la MISMA línea vienen los ritmos ("Reps Bloque 2: 5:33 - 5:23 - …", caso
    // Paola Sacramone) se toman de ahí; la dosis del rótulo ("1'T x 3'C", "500M x 1'30\"C") no da ritmos plausibles.
    if (/bloque/i.test(ln)) { cur = []; groups.push(cur); cur.push(...commentPacesOrdered(ln).paces); continue; }
    if (/prom/i.test(ln) || !cur) continue;
    const { paces } = commentPacesOrdered(ln); cur.push(...paces);
  }
  const g = groups.filter((x) => x.length);
  return g.length ? g : null;
}
// narrativa que queda al sacar rótulos "Bloque…", líneas "N- ritmo" y el promedio
function groupsClean(txt) {
  return String(txt || '').split(/\n/).filter((ln) => ln.trim() && !/^\s*(reps\s*)?bloque|prom/i.test(ln) && !commentPacesOrdered(ln).paces.length)
    .join(' ').replace(/\s{2,}/g, ' ').trim();
}
// cada grupo va al bloque de trabajo con su mismo nº de reps (el 1º libre); si ninguno coincide, al siguiente en orden
function assignPaceGroups(blocks, groups) {
  const work = blocks.filter((b) => !b.isPause && !b.isWarm); const used = new Set(); let next = 0;
  for (const g of groups) {
    let b = work.find((x) => !used.has(x) && (x.reps || 1) === g.length);
    if (!b) { while (next < work.length && used.has(work[next])) next++; b = work[next]; }
    if (!b) break; used.add(b); b._cexec = g;
  }
}
// Assign ordered comment paces to work blocks sequentially, by each block's rep count.
function assignCommentPaces(blocks, paces) {
  let work = blocks.filter((b) => !b.isPause && !b.isWarm);
  // caminar-correr / piramidal: los bloques Z1 son la CAMINATA. Si los ritmos alcanzan justo para los bloques de trote
  // (zona ≥2), van solo a esos (caso Paola Sacramone, piramidal 5-1-2-3-2-1: 6 ritmos = 6 tramos de trote)
  const run = work.filter((b) => b.zone == null || b.zone >= 2);
  if (run.length < work.length && run.reduce((a, b) => a + Math.max(1, b.reps || 1), 0) === paces.length) work = run;
  let idx = 0;
  for (const b of work) {
    const n = Math.max(1, b.reps || 1);
    b._cexec = paces.slice(idx, idx + n); idx += n;
  }
  if (idx < paces.length && work.length) {            // sobran ritmos → al último bloque
    const last = work[work.length - 1];
    last._cexec = (last._cexec || []).concat(paces.slice(idx));
  }
}

// Vueltas que el atleta PEGA COMO TEXTO en el comentario (no tiene FIT pegado pero copió el
// resumen de su reloj/app), p.ej. "Vuelta 1: 2020 m – 13:41 – 6'47\"" / "Último kilómetro: 1024 m – 06:43 – 6'35\"".
// Se reconstruyen como laps reales {dist(km), pace, paceMin} para ALINEAR a los bloques (igual que un FIT);
// las vueltas de pausa (cortas/lentas) las filtra después el mismo umbral de 8'/km. Devuelve {laps, clean}
// con el comentario SIN el volcado (queda solo la narrativa). Línea por línea = robusto (hay 3 números por vuelta).
const _LAB_RE = /^\s*(pausa\s+(pasiva|activa)|pasadas?\s+de|entrada\s+en\s+calor|skipping|dist(ancia)?\.?\s*\|?\s*tiempo|hiit|trote|[úu]ltim[oa]s?\s+kil[oó]metro|kil[oó]metro\b)/i;
function parseLapDump(txt) {
  if (!txt) return { laps: [], clean: '' };
  const laps = [], keep = [];
  for (const ln of String(txt).split(/\n/)) {
    // token de ritmo CONFIABLE = M'SS" (apóstrofo). NO el tiempo MM:SS (dos puntos), que también aparece por vuelta.
    const pm = ln.match(/(\d{1,2})\s*['’]\s*(\d{2})\s*(?:"|”|''|′′)?/);
    // distancia: con unidad (m/km/k) o, si no hay, un entero "pelado" al inicio de la línea (ej. "806 5'51\"")
    let dm = ln.match(/(\d+(?:[.,]\d+)?)\s*(km|k|m)\b/i), distKm = null, distTok = '';
    if (dm) { const raw = dm[1]; const isK = /k/i.test(dm[2]);
      // "1.606m" / "1.427 m" = separador de MILES (formato AR), no decimal: en metros, d.ddd → dddd
      const v = (!isK && /^\d{1,2}\.\d{3}$/.test(raw)) ? +raw.replace('.', '') : parseFloat(raw.replace(',', '.'));
      distKm = isK ? v : v / 1000; distTok = dm[0]; }
    else if (pm) { const bm = ln.match(/^\s*(\d{2,5})\b/); if (bm) { const v = +bm[1]; distKm = v >= 50 ? v / 1000 : v; distTok = bm[1]; } }
    const pmOk = pm && (+pm[1] + (+pm[2]) / 60) >= 2.4 && (+pm[1] + (+pm[2]) / 60) <= 15 && +pm[2] < 60; // "1'30\"" de pausa ≠ ritmo
    if (pm && pmOk && distKm != null && distKm > 0 && !/prom/i.test(ln)) {
      laps.push({ dist: distKm, pace: `${pm[1]}'${pm[2]}"`, paceMin: +pm[1] + (+pm[2]) / 60, hr: null, power: null });
      // narrativa residual de la MISMA línea (ej. "acá en lugar de correr 800m corrí más…") → conservar si es texto real
      const resid = ln.replace(pm[0], ' ').replace(distTok, ' ')
        .replace(/\d{1,2}:\d{2}/g, ' ').replace(/[|–—]+/g, ' ').replace(/\b\d+(?:[.,]\d+)?\s*m\b/gi, ' ')
        .replace(/[ \t]+/g, ' ').trim();
      if ((resid.match(/[a-záéíóúñ]/gi) || []).length >= 12 && !_LAB_RE.test(resid)) keep.push(resid);
    } else if (ln.trim() && !_LAB_RE.test(ln)) {
      keep.push(ln);                                                     // narrativa; se descartan rótulos ("Pausa…", "Pasadas de…")
    }
  }
  if (!laps.length) return { laps: [], clean: txt };
  const clean = keep.join(' ').replace(/[ \t]+/g, ' ').replace(/\s+([.,;])/g, '$1').replace(/\s{2,}/g, ' ').trim().replace(/^[\/|–—-]+\s*/, '');
  return { laps, clean };
}

// Asigna cada vuelta al bloque (medido por distancia) cuyo rango de distancia ACUMULADA contiene
// el CENTRO de la vuelta. Más robusto que el máximo solape cuando hay bloques chicos NO ejecutados
// (strides, pausas programadas) que, por acumulación, corrían la asignación un lugar.
// duración "15'" / "5'" / "1'30\"" / "45\"" → segundos (para presupuestar bloques por tiempo)
function durSecs(s) {
  if (!s) return 0; s = String(s); let sec = 0;
  const h = s.match(/(\d+)\s*h/); if (h) sec += +h[1] * 3600;
  const m = s.match(/(\d+)\s*['’]/); if (m) sec += +m[1] * 60;
  const ss = s.match(/['’]\s*(\d{1,2})\s*["”]/); if (ss) sec += +ss[1];
  else if (!m) { const only = s.match(/(\d{1,3})\s*["”]/); if (only) sec += +only[1]; }
  if (!sec) { const bare = s.match(/^\s*(\d+)\s*$/); if (bare) sec = +bare[1]; }
  return sec;
}
const _lapTime = (l) => l.time || (l.dist > 0 && l.paceMin ? l.dist * l.paceMin * 60 : 0);
// Asigna las vueltas ejecutadas a los bloques de TRABAJO.
// - Todos los bloques medidos por DISTANCIA → método original (centro de la vuelta en el rango de distancia
//   acumulada; robusto ante bloques chicos no ejecutados —strides/pausas—).
// - Mezcla de bloques por TIEMPO (15'/5'/10') y por distancia (4x100m) → LLENADO SECUENCIAL: cada bloque se
//   llena con su propia unidad natural (distancia si la tiene, si no tiempo) y avanza al siguiente al cubrir
//   su presupuesto o su nº de repeticiones. Así los ritmos caen en el bloque que corresponde (no todos en el
//   único bloque con distancia). Las vueltas de pausa (>8'/km) se pre-filtran en ambos caminos.
function alignLaps(blocks, laps) {
  const work = blocks.filter((b) => !b.isPause && !b.isWarm);
  for (const b of work) b._laps = [];
  if (!work.length) return;
  const ls = laps.filter((l) => !(l.paceMin != null && l.paceMin > PAUSE_PACE_MIN));
  if (!ls.length) return;
  const hasTimeBlock = work.some((b) => !(b.totalDist > 0));
  if (!hasTimeBlock) {                         // --- todos por distancia: método original (centro) ---
    const segs = work.filter((b) => b.totalDist > 0);
    if (!segs.length) return;
    let cum = 0;
    for (const b of segs) { b._start = cum; b._end = cum + b.totalDist; cum += b.totalDist; }
    let lcum = 0;
    for (const l of ls) {
      const center = lcum + l.dist / 2; lcum += l.dist;
      let best = segs.find((b) => center >= b._start && center < b._end);
      if (!best) { let bd = Infinity; for (const b of segs) { const d = Math.min(Math.abs(center - b._start), Math.abs(center - b._end)); if (d < bd) { bd = d; best = b; } } }
      if (best) best._laps.push(l);
    }
    return;
  }
  // --- mezcla tiempo/distancia: llenado secuencial por unidad natural ---
  for (const b of work) {
    if (b.totalDist > 0) { b._unit = 'dist'; b._budget = b.totalDist; }
    else { const s = durSecs(b.dur); b._unit = 'time'; b._budget = s > 0 ? s : null; }
    b._cap = b.reps > 1 ? b.reps : null;
  }
  let bi = 0, acc = 0;
  for (const l of ls) {
    const b = work[bi];
    b._laps.push(l);
    acc += b._unit === 'time' ? _lapTime(l) : (l.dist || 0);
    const budgetMet = b._budget ? acc >= b._budget * 0.95 : false;
    const capMet = b._cap ? b._laps.length >= b._cap : false;
    if ((budgetMet || capMet) && bi < work.length - 1) { bi++; acc = 0; }
  }
}
function kmLabel(km) { return km >= 1 ? `${(+km.toFixed(2)).toString().replace('.', ',')}K` : `${Math.round(km * 1000)}m`; }

// Build the breakdown. Returns { sport, bike, hasFit, fromComment, commentClean,
// lines:[{text,kind}] (para render de texto/feedback) y struct:[{n,kind,...}] (estructurado,
// para render del informe de renovación con el formato del coach: cabecera por bloque + ritmos debajo).
// Ritmos de UNA línea de texto, expandiendo listas COMPRIMIDAS que arrastran el minuto:
// "4'39\"/32\"/30\"/26\"/21\"" → 4'39" 4'32" 4'30" 4'26" 4'21" (los SS" sueltos heredan el último minuto).
function expandPaces(s) {
  const out = []; let lastMin = null;
  const re = /(\d{1,2})\s*['’]\s*(\d{2})\s*(?:"|”|''|′′)?|(\d{2})\s*(?:"|”|''|′′)/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    if (m[1] != null) { const mm = +m[1], ss = +m[2]; if (ss >= 60) continue; const t = mm + ss / 60; if (t < 2 || t > 15) continue; lastMin = mm; out.push(`${mm}'${String(ss).padStart(2, '0')}"`); }
    else if (m[3] != null && lastMin != null) { const ss = +m[3]; if (ss >= 60) continue; out.push(`${lastMin}'${String(ss).padStart(2, '0')}"`); }
  }
  return out;
}
// Volcado "una línea por BLOQUE": la línea empieza con la DOSIS (distancia "1.1kmx5." o duración "10'00\".")
// y sigue con el/los ritmo(s). Devuelve {blocks:[{reps,paces}], clean:narrativa}. Mapea en ORDEN a los bloques
// de trabajo (no por distancia). Solo dispara si la dosis está AL INICIO de la línea (formato de Leandro),
// así no pisa el parseLapDump "Vuelta 1: 2020 m – …" ni los ritmos sueltos.
const _DIST_DOSE = /^\s*(\d+(?:[.,]\d+)?)\s*(?:km|kms|k|m)(?:\s*[x×]\s*(\d+))?\s*[.,:)]?\s*/i;
const _DUR_DOSE = /^\s*\d{1,3}\s*['’]\s*(?:\d{2}\s*(?:"|”)?)?\s*[.,:)]\s*(?=\d)/;
function parseBlockDump(txt) {
  if (!txt) return { blocks: [], clean: txt };
  const blocks = [], keep = [];
  for (const ln of String(txt).split(/\n/)) {
    let rest = null, reps = null, m;
    if ((m = ln.match(_DIST_DOSE))) { rest = ln.slice(m[0].length); reps = m[2] ? +m[2] : null; }
    else if ((m = ln.match(_DUR_DOSE))) { rest = ln.slice(m[0].length); }
    if (rest != null) { const paces = expandPaces(rest); if (paces.length) { blocks.push({ reps, paces }); continue; } }
    if (ln.trim()) keep.push(ln.trim());
  }
  return { blocks, clean: keep.join(' ').replace(/\s{2,}/g, ' ').trim() };
}
function assignBlockDump(blocks, parsed) {
  const work = blocks.filter((b) => !b.isPause && !b.isWarm);
  const n = Math.min(work.length, parsed.length);
  for (let i = 0; i < n; i++) work[i]._cexec = parsed[i].paces;
}
function sessionBreakdown(full) {
  const { bike, sportName, blocks } = programmedBlocks(full);
  const fitLaps = execLaps(full);
  let dump = { laps: [], clean: null };
  const workN = blocks.filter((b) => !b.isPause && !b.isWarm).length;
  let blockDumpUsed = false, bdClean = null;
  if (!fitLaps.length) {
    // 1º: ¿volcado "una línea por bloque"? (dosis al inicio + ritmos; lista comprimida). Mapea en orden.
    const bd = parseBlockDump(full.athlete_comment || '');
    if (bd.blocks.length >= 2 && bd.blocks.length <= workN) { assignBlockDump(blocks, bd.blocks); blockDumpUsed = true; bdClean = bd.clean; }
    else dump = parseLapDump(full.athlete_comment || '');
  }
  const useLaps = fitLaps.length ? fitLaps : dump.laps;
  const hasFit = fitLaps.length > 0;            // dispositivo pegado por ET
  const hasLaps = useLaps.length > 0;           // FIT pegado O vueltas pegadas como texto en el comentario
  let fromComment = false, commentClean = null;
  if (blockDumpUsed) {                       // ritmos por bloque ya asignados a _cexec
    fromComment = true; commentClean = bdClean;
  } else if (hasLaps) {
    alignLaps(blocks, useLaps);
    if (!hasFit) { fromComment = true; commentClean = dump.clean; }   // las vueltas venían del comentario
  } else {                                  // sin dispositivo → ritmos sueltos escritos a mano en el comentario
    const { paces, clean } = commentPacesOrdered(full.athlete_comment || '');
    const groups = commentPaceGroups(full.athlete_comment || '');
    if (groups) { assignPaceGroups(blocks, groups); fromComment = true; commentClean = groupsClean(full.athlete_comment); }
    else if (paces.length) { assignCommentPaces(blocks, paces); fromComment = true; commentClean = clean; }
  }
  const coment = (hasLaps && !hasFit) || !hasLaps;    // la ejecución salió del comentario (no de un FIT pegado)

  const lines = [], struct = [];
  blocks.forEach((b, i) => {
    const n = i + 1;
    const z = b.zone != null ? `Z${b.zone}` : '';
    if (b.isWarm) {
      lines.push({ text: `B${n}: ${b.label}${b.dur ? ' · ' + b.dur : ''}`, kind: 'warm' });
      struct.push({ n, kind: 'warm', label: b.label, dur: b.dur });
      return;
    }
    if (b.isPause) {
      lines.push({ text: `B${n}: ${b.label}${z ? ' (' + z + ')' : ''}${b.dur ? ' · ' + b.dur : ''}`, kind: 'pause' });
      struct.push({ n, kind: 'pause', label: b.label, zone: b.zone, dur: b.dur });
      return;
    }
    // work block
    const isPaceRange = /\d+:\d{2}/.test(b.range);               // real pace range vs RPE/W range
    const rangeSuffix = (isPaceRange && !bike) ? ' /km' : '';
    const head = `B${n}: ${b.label}${z ? ' – ' + z : ''}${b.range ? ' (' + b.range + rangeSuffix + ')' : ''}`;
    let execVals = [], noExec = false, unit = '', hr = null, hrSeq = null;
    if (hasLaps && b._laps) {                         // bloques medidos por DISTANCIA (alineados); los de tiempo → resumen al pie
      const used = b._laps.filter((l) => bike ? l.power != null : (l.paceMin == null || l.paceMin <= PAUSE_PACE_MIN));
      if (used.length) {
        const perKm = used.every((l) => Math.abs(l.dist - 1) < 0.1);
        const perRep = b.reps > 1 && b.repDist > 0 && used.every((l) => Math.abs(l.dist - b.repDist) < Math.max(0.1, b.repDist * 0.2));
        unit = bike ? 'pot/lap' : (perRep ? 'por vuelta' : (perKm ? 'por km' : ''));
        // Anotar la distancia cuando una vuelta se DESVÍA de la dosis programada (ej. corrió 1.020m en vez de 800m):
        // solo cuando hay UNA vuelta por repetición (no FIT auto-por-km) para no ensuciar.
        const annot = !bike && b.repDist > 0 && used.length === b.reps;
        execVals = used.map((l) => {
          if (bike) return `${l.power}W`;
          const p = pace(l.pace);
          return (annot && Math.abs(l.dist - b.repDist) > Math.max(0.15, b.repDist * 0.25)) ? `${p} (${kmLabel(l.dist)})` : p;
        });
        const hrs = used.map((l) => l.hr).filter(Boolean);
        hr = hrs.length ? Math.round(hrs.reduce((a, c) => a + c, 0) / hrs.length) : null;
        hrSeq = used.map((l) => l.hr || null); // FC por repetición (tendencia ↑/=/↓ en el foco mensual)
      } else { noExec = true; }
    } else if (!hasLaps && (b._cexec || []).length) {   // ritmos sueltos del comentario, alineados por nº de reps
      unit = b.reps > 1 ? 'por vuelta' : '';
      execVals = b._cexec.slice();
    }
    let exec = '';
    if (noExec) exec = ` · ejec: — (no ejecutado)`;
    else if (execVals.length) {
      const lbl = unit ? `ejec ${unit}` : 'ejec';
      exec = ` · ${lbl}${coment ? ' (coment.)' : ''}: ${execVals.join(' ')}${hr ? ` (FC ${hr})` : ''}`;
    }
    lines.push({ text: head + exec, kind: 'work', rec: b.rec });
    struct.push({ n, kind: 'work', label: b.label, zone: b.zone, range: b.range, isPaceRange, bike,
      rec: b.rec && b.rec.dur ? { dur: b.rec.dur } : null, exec: execVals, noExec, hr, hrSeq, coment });
    if (b.rec) lines.push({ text: `    rec: ${b.rec.dur || ''}${b.rec.zone != null ? ' Z' + b.rec.zone : ''} pasiva`, kind: 'rec' });
  });

  // Fallback: hay vueltas pero ningún bloque medido por distancia las captó
  // (sesión por tiempo, p.ej.) → una línea resumen con la secuencia ejecutada.
  const anyExec = lines.some((l) => l.kind === 'work' && / · ejec/.test(l.text) && !/no ejecutado/.test(l.text));
  if (hasLaps && !anyExec && useLaps.length) {
    const used = useLaps.filter((l) => bike ? l.power != null : (l.paceMin == null || l.paceMin <= PAUSE_PACE_MIN));
    if (used.length) {
      const km = useLaps.reduce((a, l) => a + l.dist, 0);
      const vals = used.map((l) => bike ? `${l.power}W/${l.hr || '–'}` : pace(l.pace));
      const hrs = used.map((l) => l.hr).filter(Boolean);
      const hr = hrs.length ? Math.round(hrs.reduce((a, c) => a + c, 0) / hrs.length) : null;
      const head = bike ? 'ejec total (W/FC por lap)' : 'ejec total';
      const tail = bike ? '' : (hr ? ` (FC ${hr})` : '');
      lines.push({ text: `${head}: ${(+km.toFixed(2)).toString().replace('.', ',')}K · ${vals.join(' ')}${tail}`, kind: 'work' });
      struct.push({ n: struct.length + 1, kind: 'total', label: head, exec: vals, hr, hrSeq: used.map((l) => l.hr || null), bike, coment });
    }
  }

  return { sport: sportName, bike, hasFit, fromComment, commentClean, lines, struct };
}

// ---- cross-day FITs: el atleta ejecutó la sesión otro día → ET no pegó el FIT ----
function d10(s) { return String(s || '').slice(0, 10); }
function dayDiff(a, b) { return Math.round((new Date(a) - new Date(b)) / 86400000); }
function realDevice(dev) {
  const n = ((dev && dev.device_name) || '').toLowerCase(), o = ((dev && dev.origin) || '').toLowerCase();
  // relojes + ciclocomputadores reales (dan laps/potencia); un ciclocomputador real puede
  // sincronizar vía Strava → el nombre manda, no el origin.
  if (/garmin|amazfit|coros|polar|suunto|apple ?watch|wahoo|fitbit|huawei|forerunner|fenix|instinct|venu|vivoactive|epix|enduro|galaxy watch|igpsport|bryton|hammerhead|karoo|\bedge\b|elemnt|magene|sigma rox|xoss/.test(n)) return true;
  return o === 'garmin';
}
function programmedKm(full) {
  let km = 0;
  for (const act of (full.activities || [])) for (const sec of (act.sections || [])) {
    if (sec.text_only) continue;
    const w = sec.work || {}; const reps = (sec.series || 1) * (sec.repetitions || 1);
    km += reps * magKm(w.distance);
  }
  if (!km) km = magKm(full.distance);
  return km;
}
// Busca en el micro un FIT real de dispositivo (otro día) que corresponda a esta sesión sin
// dispositivo. `ET` = cliente, `cache` = Map por micro_id, `usedFits` = Set global (no reusar).
// Devuelve {resume, execDate} o null.
// Fecha LOCAL (Argentina) de un timestamp de FIT: ET guarda session_date en UTC ("2026-12-20 00:29:57+00:00" = sáb 19/12
// 21:29 AR). Sin esto, las corridas nocturnas (después de las 21 h) caen al día siguiente (caso Gianluca 4K 19/12).
const LOCAL_TZ = process.env.ET_TZ || 'America/Argentina/Buenos_Aires';
function localDay(s) {
  const str = String(s || ''); if (!/\d{2}:\d{2}/.test(str) || !/(\+00:?00|Z)\s*$/.test(str)) return str.slice(0, 10);
  const d = new Date(str.replace(' ', 'T')); if (isNaN(d)) return str.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: LOCAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
async function crossDayLaps(ET, session, full, cache, usedFits) {
  const microId = full.micro && (full.micro.id || full.micro);
  if (!microId) return null;
  let gm = cache.get(microId);
  if (gm === undefined) { try { gm = await ET.getMicro(session, microId); } catch (_) { gm = null; } cache.set(microId, gm); }
  const micro = (gm && (gm.micro || gm)) || {};
  const fits = [];
  for (const slot of (micro.fits || [])) if (Array.isArray(slot)) for (const f of slot) if (f && f.id) {
    if (usedFits && usedFits.has(f.id)) continue;
    const dev = f.device_info || {};
    if (!realDevice(dev) || !/run|cycl|bike/i.test(f.sport_code || '')) continue;
    const km = parseFloat(dev.distance) || 0; if (km < 1) continue;   // descarta fragmentos <1km
    fits.push({ id: f.id, date: localDay(f.session_date), km });
  }
  if (!fits.length) return null;
  const sdate = d10(full.date), progKm = programmedKm(full);
  let best = null, bs = 1e9;
  for (const f of fits) {
    const dd = Math.abs(dayDiff(f.date, sdate)); if (dd > 4) continue;
    if (f.km && progKm && dd > 0 && Math.abs(f.km - progKm) > Math.max(2.5, progKm * 0.6)) continue;
    const score = dd + ((f.km && progKm) ? Math.abs(f.km - progKm) * 0.6 : 0);
    if (score < bs) { bs = score; best = f; }
  }
  if (!best) return null;
  let rr; try { rr = await ET.getResume(session, best.id); } catch (_) { return null; }
  const resume = (rr && (rr.resume || rr)) || null;
  if (!resume || !(resume.laps && resume.laps.length)) return null;
  if (usedFits) usedFits.add(best.id);
  return { resume, execDate: best.date !== sdate ? best.date : null };
}

module.exports = { programmedBlocks, sessionBreakdown, execLaps, pace, range, crossDayLaps, localDay };
