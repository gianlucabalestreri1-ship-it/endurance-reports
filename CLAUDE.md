# Endurance Reports — memoria del proyecto

Objetivo: leer las notificaciones de **Endurance Tool** y entregar al coach una
**tabla de feedback** (por sesión) con reporte de atención. Este archivo estandariza
cómo se accede, dónde están los datos y cómo se entrega, para que cada corrida salga
optimizada. **La vía optimizada es HTTP puro (sin navegador).**

## 0. PRINCIPIO RECTOR (aplica a TODO lo que construyamos)

> **Función clave del asistente: reducir radicalmente el costo de cambio de contexto
> y poner toda la información CLAVE de un pantallazo para decidir con cada deportista.**
> Cada entrega (planilla, informe, triage, master) se diseña con este norte. En la práctica:
> - **Agrupar por bloques** afines (arquetipo / objetivo / período) para trabajar varios atletas
>   seguidos con los mismos circuitos mentales, en vez de saltar de contexto.
> - **Lo urgente primero** (ej. VENCIDOS antes que por vencer), resaltado.
> - **Formato repetitivo y consistente** (mismos rótulos y orden en cada fila/atleta) para
>   detectar patrones rápido; una **acción sugerida** clara por caso.
> - **Traer el dato, no el clic**: si algo está en ET a 3 clics (ritmo por lap, meso, plantilla de
>   librería usada, filtro de decisión), extraerlo y mostrarlo; no obligar a abrir sesión por sesión.
> - **No inventar** lo que es labor del coach (objetivos / a dónde va): se deja vacío.
> - Entregar en el **formato que el coach ya usa** (Excel), sin ruido, centrado y legible.

## 0.1 ANÁLISIS CON OJO DE ENTRENADOR (aplica a TODO informe: renovación, feedback, propuestas, dossiers)

> **No traer solo el dato: CORRELACIONARLO.** Esto es lo que diferencia al asistente de un simple volcado.
> En cada informe donde haya ejecución, cruzar los números entre sí y leerlos con criterio fisiológico, y
> presentar **la lectura**, no solo la tabla. En concreto:
> - **TRIANGULACIÓN DE DATOS — protocolo OBLIGATORIO antes de leer CUALQUIER sesión de ET (instrucción coach 2026-12-16):**
>   SIEMPRE triangular (o cruzar según lo disponible) las fuentes de ejecución, NUNCA leer una sola variable aislada.
>   · **Running:** **ritmo + sRPE + FC**. · **Ciclismo:** **potencia + sRPE + FC**.
>   **PASO 0 — validar qué hay ANTES de analizar** (checklist, para no omitir información): (1) **FITs vinculados a la sesión**;
>   (2) **FITs dispersos en la semana** = ejecutados otro día ≠ al programado (cross-day: emparejar por fecha±días + distancia
>   para comparar programado vs ejecutado — ya implementado en `pairCrossDayFits`/`crossDayLaps`); (3) **sRPE reportada**;
>   (4) **Feedback de la sesión** (en running, quienes NO tienen dispositivo vinculable detallan los ritmos ejecutados EN el
>   feedback → parsearlos, ver `parseLapDump`/`commentPacesOrdered`); (5) **FC**; (6) **Laps** (distinguir laps de EJECUCIÓN de
>   laps de PAUSA); (7) **Potencia** (ciclismo) / **ritmo** (running).
>   **INTERVALOS:** si la sesión es por intervalos, interpretarla como tal y analizar **qué pasó ENTRE repeticiones** — si el
>   ritmo (running) / la potencia (ciclismo) **cayó, se mantuvo o se incrementó** a medida que avanzaban las reps (lectura de
>   fatiga/dominio del estímulo), no solo el promedio.
>   **IGNORAR SIEMPRE las laps de PAUSA (activas o pasivas)** para enfocar el análisis en los bloques específicos ejecutados
>   (ya: filtro pausa >8'/km en running / detección por `value.format`; en ciclismo filtrar por potencia/FC de recupero).
>   **Saber de antemano:** hay deportistas que NO tienen todos los dispositivos (o a veces olvidan dejar feedback) → algunas
>   fuentes faltarán; igual **validar SIEMPRE los 7 puntos** y leer con lo que haya, dejando explícito qué faltó (sin inventar).
>   **ERROR A NO REPETIR — la MEDIA no es el estímulo (caso Martín Sueta, 2026-12-16):** (A) **"sin feedback de sesión ≠ no
>   entrenó"**: contar SIEMPRE los FITs (vinculados + dispersos) como ejecución antes de hablar de adherencia; un FIT con solo
>   duración ya prueba que entrenó (Martín pasó de "16%" falso a 75% real al contar FITs). (B) **FIT de UNA SOLA LAP (device que
>   sincroniza por Strava sin streams, ej. iGPSPORT) → la FC/potencia MEDIA de la sesión NO refleja los bloques**: un fondo en Z2
>   con 4×15' Z3 adentro promedia en Z2 → leer "blando/soft" por la media es ERROR. Para saber qué se ejecuta de verdad, leer la
>   **ESTRUCTURA PROGRAMADA** (`session.activities[].sections[].work`: series/reps/duración/zona por bloque) y cruzarla con sRPE +
>   feedback + completitud, NO la media del FIT. (C) **NO prescribir por debajo de la dosis que el atleta YA ejecuta = REGRESIÓN**:
>   anclar la recomendación a su capacidad real (ya mete 4×15' Z3 → una clave de 3×12' es para atrás); partir de lo que domina y
>   progresar UNA palanca. (D) **FITs vacíos puntuales no generalizan**: un FIT sin FC/datos no significa que el device no capture
>   FC — revisar varios (la mayoría de los de Martín SÍ traían FC media/máx).
> - **RITMO DE UN FIT = `avg_speed.format` / tiempo en MOVIMIENTO, NUNCA `total_elapsed_time` (REGLA FIJA, caso Natividad 2026-12-23):**
>   para CUALQUIER ritmo de lap (test, bloque, carrera) usar el **`lap.avg_speed.format`** que ET ya entrega (o `total_timer_time`),
>   **NO calcular `total_elapsed_time / distancia`**: el elapsed es reloj de pared e **incluye las pausas/parado dentro de la lap** →
>   infla el ritmo (una lap de 1 km corrida a 5'13" con una pausa adentro da elapsed 7'47"). Caso: el Test 1K de Natividad (12/11)
>   se leyó **6'19"** cuando el real era **5'13"** por DOS errores combinados: (A) se tomó la **lap 1 (entrada en calor)** como si
>   fuera el test, y (B) se computó por elapsed en vez de avg_speed. Corrección: el test era la **L12** (1 km, FC 184/194), y el
>   ritmo real sale de `avg_speed.format`. **El TEST NO es la lap 1:** en un FIT mixto (calentamiento + piques + test) el esfuerzo
>   de test es la **mejor lap de la distancia objetivo** (la más rápida ≈ esa distancia, con FC cerca de máx), que suele estar al
>   medio/final. **Protocolo:** (1) NO asumir que una lap suelta es el test; (2) listar las laps (dist · `avg_speed.format` · FC) y
>   **elegir la de la distancia del test con mejor ritmo**; (3) ante ambigüedad, MOSTRAR las laps y que confirme el coach; (4) nunca
>   reportar un ritmo calculado desde elapsed. (El `scratchpad/test-results.js` que usaba `total_elapsed_time` quedó MAL por esto.)
> - **REGISTRAR SIEMPRE LAS CARRERAS DEL PLAN, AUNQUE NO TENGAN RESULTADO (REGLA FIJA, instrucción coach 2026-12-23):** toda
>   carrera que figure en el plan (`plan.competitions[]`) se **asienta en el perfil del atleta** (tabla Competencias) aunque NO
>   tenga resultado, FIT ni feedback. **Nunca descartar una sesión de carrera por falta de datos** — a veces corren y no dejan
>   feedback o no se sube el FIT, y una sesión de esa importancia no se puede perder. Si no hay resultado: cargar **fecha + nombre
>   + distancia** y dejar el resultado **vacío** (lo completa el coach a mano después). Aplica a **TODOS los corredores**.
> - **RESULTADO DE CARRERA: tiempo TOTAL, el dispositivo NO es confiable, y revisar TODOS los planes (REGLA FIJA, caso Gianluca 2026-12-23):**
>   (1) **Detección de carrera** = sesión cuyo **`type_name` matchea `/competici/`** (NO `base_type`, que no viene en el payload del plan; NO regex de título —"8K Base" es ENTRENAMIENTO, no carrera—) + las entradas de `plan.competitions[]`. (2) **Recorrer TODOS los planes del atleta** (`training_plan_list` → cada `training_plan`), NO solo el actual/anterior: las marcas históricas (ej. 21K 1:28 de 2025) están en planes viejos. (3) El resultado de una carrera es el **tiempo TOTAL de la actividad** (no una lap suelta: tomar una lap daba basura tipo "Media maratón 9:40" / "8K Fuentes 10:18"). **PERO el FIT de carreras es NOTORIAMENTE poco confiable**: grabaciones PARCIALES (Media maratón de Gianluca = 1636 m; 5K All Out = 981 m; Sonder = 2349 m), tiempo con pausas/entrada en calor adentro (8K "47:16" = 5'54/km, imposible), o FIT MAL VINCULADO (un "Test 1600" cuyo FIT es un rodaje suave a 5'30). (4) **Por eso NO auto-rellenar el resultado desde el FIT**: **registrar la carrera (fecha + nombre + distancia nominal) con el resultado VACÍO** y que lo cargue el coach a mano (él tiene las marcas reales). Mismo criterio para TEST por distancia: si el FIT no tiene una lap de ~la distancia del test, dejar el resultado vacío/flaggeado ("revisar"), NO reportar la lap más cercana como si fuera el test. El `avg_speed` sirve para el RITMO de un esfuerzo limpio (test 1K, 5'), no para rescatar un FIT parcial/mal vinculado.
> - **Test vs. entrenamientos:** comparar el test (1000/5'/vVO2) con los ritmos de las sesiones. Ej. caso
>   Damiana (2026-11-17): test 1000 a 5:17 vs 5×1000 a ~5:39 con sRPE 7 → un 1000 máx suele estar 15-25"/km
>   bajo el ritmo de 5K, así que 5:39 (ritmo 5K) → 5:17 es coherente; lo descalibrado era la ETIQUETA: ese
>   "Umbral (Z4)" se corrió a ritmo de 5K (corrió MÁS FUERTE que su umbral) → zona mal seteada o no controla el ritmo.
> - **Ritmo ejecutado vs zona prescrita + sRPE:** marcar cuando corrió por ENCIMA (o debajo) de la zona pautada
>   (sRPE alto + ritmo > rango de zona = se fue de zona). Un "umbral" a sRPE 7 ya es sospechoso.
> - **Apelotonamiento de ritmos / reserva de velocidad:** si 5K ≈ umbral ≈ casi el máximo de 1000 (poca brecha),
>   = **reserva de velocidad angosta** (motor ok, poco techo anaeróbico) → el test no sube con más umbral/base, le
>   falta TECHO (velocidad pura/neuromuscular/VO2), no piso. Caso opuesto (Rocío): sobre-entrenó el VO2 (abuso de PULL).
> - **Marco de lectura (fuentes):** PUSH vs PULL (Magness) para estancamientos; vVO2 = VO2máx × economía (lever de
>   economía: strides/fuerza/cuestas/velocidad pura); Casado (volumen+fácil #1, VO2 largo aporta poco); base sin
>   anaeróbico hasta el período específico. Expresar SIEMPRE en el modelo base Z1-Z8 y por zona (no inventar ritmos
>   que no estén en el dato; el 100% vVO2 = ritmo del test de 5' del atleta).
> - **Entregar la conclusión accionable:** qué significa + qué ajustar (recalibrar zona, cambiar estímulo, etc.),
>   no la planilla sola. Devoluciones rápidas: TEXTO en el chat, sin generar HTML por atleta (gasta recursos).
> - **CITAR SIEMPRE LA FUENTE del análisis y de la decisión (instrucción coach 2026-12-21) — OBLIGATORIO:** en TODO
>   análisis de mes + toma de decisión del próximo paso, **nombrar de dónde sale cada lectura/recomendación** (el autor o
>   la guía de `data/`), para que el coach entienda **desde qué marco** se explica y se aplica cada cosa y tenga más
>   seguridad en el contexto. No basta "conviene subir umbral": decir **por qué y según quién** (ej. "umbral fraccionado
>   controlado por lactato → **Bakken/Casado** `noruego-lgtit-casado`"; "estancamiento = cambiar de PUSH a PULL →
>   **Magness** `magness-umbral-lactato`"; "embudo hacia el ritmo meta → **Canova**"; "volumen+fácil #1 → **Casado 2019**";
>   "regla 45-60' + 2 calidades/sem en recreacional → **Magness amateur** `magness-amateur-volumen-limitado`"; "esqueleto
>   por fase → `noruego-una-sesion-diaria-macrociclos`"). Citar el **autor/fuente original** (Magness, Canova, Bakken,
>   Casado, Tjelta, Koens, Roces, Juan del Campo…) y, cuando aplique, el **archivo `data/`** donde está bajado. Si una
>   afirmación NO tiene respaldo en `data/`, decir explícitamente que es criterio propio/inferencia, no atribuírsela a un
>   autor. Aplica al feedback, renovación, propuestas y dossiers.
> - **CONTEXTUALIZAR LA FUENTE — NO tomar literal lo de ÉLITE (advertencia coach 2026-12-21):** al citar, **poner la
>   evidencia en su contexto de población**. **Casado 2019** (`predictores-rendimiento-casado-2019`) y la mayoría del
>   corpus noruego (Ingebrigtsen/Tjelta/Bakken/LGTIT) son **atletas de ÉLITE / sub-élite** con volúmenes de 120-180 km/sem,
>   13-14 sesiones y años de base — sirven para entender el **PRINCIPIO** (qué cualidad construye qué, la dirección del
>   estímulo), NO como dosis a copiar en un recreacional de 25-40 k/sem. Usar el principio y **bajar la dosis al nivel real
>   del atleta** (cruzar SIEMPRE con `magness-amateur-volumen-limitado` + `microciclos-recreativos` para la mayoría, que son
>   recreacionales). Decirlo al citar cuando importe: ej. "volumen+fácil #1 (Casado 2019 — **en élite**; en recreacional se
>   respeta el principio pero con el volumen que tolera)". Vale igual para cualquier fuente de élite: el marco se respeta,
>   la carga se individualiza.
> - **VO2 en perfiles lentos:** prescribir por TIEMPO (reps de 1' a 100% vVO2 / ritmo 1500), no por 400m (se les va a ~2').
> - **ESQUELETO DE REFERENCIA por DISTANCIA-NIVEL-ETAPA (instrucción coach 2026-12-14):** antes de diseñar/recomendar, SIEMPRE partir del **esqueleto de la base de datos** que corresponde a la **distancia objetivo + nivel del atleta + etapa (fase)** en la que está, para **respetar el sistema y mantener estructura**, y recién desde ahí pulir por caso. Marco de referencia principal: **`data/noruego-una-sesion-diaria-macrociclos`** (macrociclos completos 5K-10K / 21K / 42K con la dosis fase por fase + adaptaciones por nº de días y por distancia) + `noruego-sistema` (plantillas de microciclo 4/5/6 días). No improvisar la estructura: tomar el esqueleto, ubicar al atleta en su fase, y ajustar la dosis a su nivel (ver intensidad relativa) — pulir, no reinventar.
> - **INTENSIDAD RELATIVA — la ZONA manda sobre la distancia (instrucción coach 2026-12-14):** al definir ritmos objetivo, lo determinante es **en qué zona cae ESE ritmo PARA ESE atleta**, no el cartel de la carrera. La zona la define la **DURACIÓN**, no los metros: umbral (vLT2) ≈ sostenible ~40-60'; vVO2máx ≈ ~6-8'. Por eso el **mismo 5K es dos eventos distintos**: un **5K de 14'** cae pegado al vVO2 = evento de **VO2/glucolítico (Z5-Z6)** → su desarrollo es TECHO (VO2/reserva de velocidad/anaeróbico), el umbral es soporte; un **5K de 28'** cae en la ventana de umbral = evento de **UMBRAL (Z3-Z4)** → su desarrollo es UMBRAL + base aeróbica (empujar vLT2), y meterle "VO2" rinde poco (ni accede a esa intensidad, corre a umbral 28'). Mismo cartel, limitante opuesto, **embudo distinto**. **Consecuencias al analizar:** (1) la tabla distancia→zona (5K≈Z5-Z6, 10K≈Z5, 21K≈Z4, 42K≈Z3) es para un corredor ENTRENADO/competitivo — **para perfiles lentos todo se corre ≥1 zona hacia abajo** (su "5K" vive en Z4, su "10K" en Z3-Z4); NO prescribir "ritmo de 5K = Z5-Z6" de tabla genérica a un perfil lento; (2) **primero ubicar dónde cae el ritmo meta en SUS `training_zones`** y recién ahí definir el estímulo; (3) la proporción aeróbico:velocidad por distancia (Magness-amateur) también se corre con el nivel, porque la demanda del evento se corre con la duración. Caso Damiana: su 10K cae pegado al umbral → desarrollo = umbral + techo barato, no VO2 denso temprano.
> - **ESTIMAR EL RITMO DE CARRERA ANTES DE DEFINIR ZONAS/ESTÍMULOS (instrucción coach 2026-12-14):** para cada atleta con objetivo de carrera, **estimar su ritmo de competencia** (PR + **test de 5' = vVO2máx**, 100% vVO2 = ritmo del test) y **ubicar en qué zona cae ESE ritmo PARA ÉL** → de ahí salen el **limitante (TECHO vs PISO)** y la **palanca**. Mismo cartel ("10K"), diagnóstico opuesto según el perfil — NO prescribir por la distancia. **Trío de referencia (2026-12-14):**
>   · **Ariel Luna** (CORRECCIÓN 2026-12-15 al tener el test): **vVO2 4:10 pero 10K a 5:15 (~79% vVO2)** = gap **ANCHO** → tiene MOTOR, **falta PISO** (sustentación/umbral), NO techo. Corre el 10K a ritmo de tempo/Z3, muy por debajo de su motor; target 4:50 (~86% vVO2 = Z4) muy alcanzable subiendo el umbral. Es el MISMO perfil que Agustina (NO "equilibrado/race pace = umbral" como se había leído sin el vVO2). Palanca: umbral + rodaje progresivo largo que cierra en Z4. Entrena 3 días/sem → con esa restricción NO se gasta un día en HIT dedicado (el motor ya está); rectas en el día de base mantienen el techo barato. **Lección: sin el test (vVO2) se puede confundir "corre el 10K a ritmo de su umbral ACTUAL" con "equilibrado" — hay que mirar el %vVO2, no solo si el ritmo meta cae en la zona de umbral.**
>   · **Damiana** — ritmo 10K ≈ umbral PERO pegado al techo (1000 a 5:17 ≈ 5K 5:39), gap **ANGOSTO** → **falta TECHO** → palanca: velocidad pura/VO2 + economía (reserva de velocidad).
>   · **Agustina** — vVO2 4:20 (techo ALTO) pero PR 5:20-5:30 (corre LEJOS del techo, a ritmo de tempo/Z3), gap **ANCHO** → **falta PISO** → palanca: umbral + base aeróbica (subir vLT2 hacia su vVO2). Su target 10K 4:40-4:50 (~90% vVO2 = Z5 para ella hoy) es horizonte 2027, se llega SUBIENDO el umbral, no corriéndolo ya; la velocidad (que ya tiene) es mantenimiento de economía.
>   Agustina y Damiana son **espejo** (reserva ancha/necesita piso vs reserva angosta/necesita techo): la misma etiqueta pide trabajos opuestos. Regla: **primero el ritmo meta y su %vVO2/zona; después el estímulo.**
> - **VOLUMEN: km longitudinal + referencia Roces, CRUZADO (instrucción coach 2026-12-15):** detectar km/sem y km/mes de los últimos ~3 meses (`generator/km-longitudinal.js` → perfil JSON por atleta `report/km-<planId>.json`; el bloque "Volumen (3 meses) + referencia" lo renderiza `renovacion-simple.js`). Comparar con la referencia **Roces** (`data/progresion-volumen-anual.json`, por disciplina + **año de entrenamiento = antigüedad del PRIMER plan asignado en ET**, decisión coach — NO el intake). PERO Roces es REFERENCIA, no mandato — cruzarla SIEMPRE con: (1) el **volumen REAL sostenido** (la antigüedad por plan SOBREESTIMA en recreacionales de bajo volumen: Roberto 5.2 años pero ~25 k/sem, Moni 4.8 años pero ~18 — nunca sostuvieron el año-N de Roces; progresar DESDE DONDE ESTÁN, no saltar a la referencia); (2) la **FASE** (general sube ~+10%/2-3 sem; específico mantiene); (3) **EDAD y SEXO** (Roces es para desarrollo/jóvenes; una master +50 —ej. **Mónica García**— NO se trata como adolescente: volúmenes más conservadores, la recuperación y el riesgo osteoarticular pesan más); (4) tiempo disponible / historial de lesión. Para los que SÍ tienen margen + fase + adherencia (Agustina ~30 vs 60-70 con el piso como limitante, Gianluca ~60 vs 80-90, Ivan reenganche), la referencia marca el rumbo. Los planes POR TIEMPO (CaCo, `planPeakKm<10`) no llevan referencia de km (van en minutos).
> - **PROGRESIÓN DEL HIT / énfasis rotativo (instrucción coach 2026-12-14):** el HIT NO se guarda para el específico y se estrena fresco — se **mantiene vivo en dosis BAJA desde la fase general** (una Z5/VO2 cada ~14 días, volumen chico 8-12', progresando por volumen hacia el pico, ej. →24') para que la atleta llegue entrenada al bloque específico. Marco: **Magness (énfasis que ROTA)** = nunca abandonás una cualidad, la mantenés con dosis mínima para no perderla y en cada bloque UNA sube; después se **invierte** (lo que mantenías pasa a desarrollarse). **Canova (EMBUDO)** = arrancás ancho (cualidades extensivas lejos del ritmo meta) y vas **transformando** todo hacia el ritmo de carrera, estrechando la boca. Combinados: mantener el HIT bajo todo el tiempo + "transformarlo" en el específico. **4 palancas para progresar el HIT, EN ORDEN de menor a mayor shock (cambiar UNA por vez):** (1) más dosis/reps misma estructura → la más barata; (2) sumar una sesión semanal de HIT → +frecuencia sin +intensidad; (3) reps más largas a MISMA intensidad → +costo metabólico; (4) bajar la pausa a mismo trabajo → la más cercana al ahogo, ÚLTIMA y de a poco. **SESGO del coach a corregir (autocrítica 2026-12-14):** tiende a **sobre-controlar los HIT y en varios casos se queda CORTO** (caso Damiana: puro Z2-Z3 no alcanzaba, el instinto de meter velocidad era correcto). **Detector para el feedback:** si una sesión de calidad vuelve SISTEMÁTICAMENTE a sRPE ≤ objetivo−1, reps todas parejas y "salió fácil" → hay techo de sobra → el HIT quedó SUBDOSIFICADO → marcar **"margen para progresar (quedó corto)"**, simétrico al "se fue de zona".
> - **FCmáx subestimada (chequeo OBLIGATORIO con datos de dispositivo):** antes de leer FC o "tiempo en zona", comparar
>   la **FCmáx configurada** (`session.training_zones` HR / 100% FC) contra la **FC MÁXIMA realmente registrada** en
>   esfuerzos máximos recientes (carreras, tests, últimas reps/último km de una sesión dura: `lap.max_heart_rate` del
>   `session_resume`). Si un esfuerzo reciente registró una FC MAYOR que la configurada → las zonas de FC están BAJAS →
>   el %FCmáx, el "tiempo en zona" y cualquier feedback por FC salen **INFLADOS** (una umbral a 92% real leería como ~97%,
>   = parece VO2/casi máximo). Marcarlo y recomendar recalibrar la FCmáx (el pico de carrera/test es piso; el verdadero
>   puede ser un toque más). Caso Leandro Schulman (2026-11-17): 10K cerró en 188 con la FCmáx configurada en 179.

## 1. Acceso al sistema

> **DECISIÓN (2026-10-11): acceso API-first.** El proyecto se construye sobre la
> **API HTTP JSON-RPC**, no sobre automatización de navegador. Se verificó que **todo**
> el flujo del "Asistente de informes" es alcanzable por API, incluido el **ritmo real
> por dispositivo** (ver §2 `session_resume` / `get_resume_recods`). El navegador queda
> **solo como plan B documentado** (ver "Gotcha de navegador"), nunca como base.
> Motivos: 1 llamada autenticada vs. abrir Chromium + MITM + navegar/scrapear (mucho más
> rápido y barato); robusto ante cambios de UI (las capturas del manual son 2018-19); y
> más seguro (las lecturas por API no pueden disparar los peligros del manual: Desvincular,
> Activar plan, Guardar, arrastrar sesiones). Único reparo: la API es **no oficial**
> (ingeniería inversa del mismo backend que usa la web); ha sido estable todo el proyecto.

- **App web:** `https://et.endurancegroup.org/src/#/login/` es un wrapper React que
  embebe en un **iframe** la app real (AngularJS) en
  `https://etangular.endurancegroup.org/src/#/login/`. El form: `input[name=email]`,
  `input[name=password]`, botón `#login_login`. **Para scrapear NO uses la web** — usá la API.
- **Credenciales:** variables de entorno `ET_EMAIL` / `ET_PASSWORD` (presentes en el entorno).
- **API JSON-RPC:** `POST https://api.app.endurancegroup.org/front_ws/call/`
  con body `{"id":null,"session":"","name":<metodo>,"args":{...}}` y
  `Content-Type: application/json`.
  1. `login_coach` → `args:{email,password}` → devuelve `response.session` (**token**) y `response.profile` (`full_name`, `first_name`, `last_name`, `id`…).
  2. Llamadas siguientes: header **`authorization: <token>`** (el campo `session` del body va vacío).
  3. `list_web_notification` → `args:{}` → `response.web_notifications` (array de las ~200 más recientes) + `response.sum_pending_read`. `web_notifications_count` da el total histórico.
- **Node `https` no usa `HTTPS_PROXY`** → va directo, y el `login_coach` responde 200.
  Ver `lib/endurance.js` (`buildAgent` confía en `/root/.ccr/ca-bundle.crt` si existe).

### Gotcha de navegador (solo si algún día hace falta Playwright)
El egress-gateway del entorno hace **MITM transparente** en :443 (presenta una CA
"Egress Gateway / Anthropic"). Node lo resuelve con `NODE_EXTRA_CA_CERTS` o el `ca`
del agente. Chromium necesita: `proxy {server:'direct://'}` + `--no-proxy-server`
+ `--ignore-certificate-errors` + `ignoreHTTPSErrors:true` + DoH off
(`--dns-over-https-mode=off --disable-features=DnsOverHttps`). Sin esto: `ERR_CONNECTION_RESET`.
**Pero para esta tarea el navegador no se usa: todo sale de la API.**

## 2. Dónde está cada dato (modelo de notificación)

Cada item de `web_notifications`: `id`, `type`, `status`, `title`, `body`, `data`, `date`.

- **`status`**: `pending` = **SIN LEER (verde)** · `read` = leída · `accepted`.
- **`body`** (texto plano en `session_comment`/`competition_feedback`; HTML con `<strong>Label:</strong>` en los `key_*`) trae inline:
  `Atleta/Athlete`, `Plan`, `Fecha/Date` (+ `AM`/`PM`), `Titulo/Denominación/Title`,
  `Deporte/Sport`, `Tipo de sesión/Session type`, `Duración`, `RPE` (= **sRPE**),
  `Comentario/Comment`, `Distance` (solo FIT). → **No hace falta entrar sesión por sesión.**
- **`data`**: `session_id`, `plan_id`, `athlete_id`, `garmin_activity_file_id` (FIT).

### `type` → sección (pestañas del panel de notificaciones)
| type | sección | notas |
|---|---|---|
| `session_comment` | **Atletas** | comentario + sRPE (mayoría) |
| `key_session_feedback` | **Atletas** | sesión clave (RPE + comentario) |
| `key_session_fit` | **FIT** | dispositivo: `Distance` + `garmin_activity_file_id` |
| `competition_feedback` | **Competencias** | completada; trae `RPE` y `Prioridad` A/B/C |
| `competition_countdown` | **Competencias** | "cuenta regresiva prioridad A" |
| `request_service` | (ignorar) | solicitudes de servicio |

Un mismo `session_id` puede tener `key_session_feedback` (subjetivo) + `key_session_fit`
(dispositivo): **se agrupan en una fila** (feedback + métrica FIT juntos).

### Tipo de sesión → intensidad (código de color del manual)
- 🔵 **LIT** (azul): Resistencia Endurance/Fondo, /Mantenimiento, Aguas abiertas, regenerativo, continuo.
- 🟡 **ThT** (amarillo): Tempo, FTP/MLSS/Umbral, threshold.
- 🔴 **HIT** (rojo): HIIT (largo/corto), Neuromuscular/Velocidad, VO2, series/intervalos.
- Otros: Fuerza, Test/Valoración.

### Dolor / molestia — 3 estados (`classifyPain` en `lib/endurance.js`)
Detectar **solo en el `Comentario`**. Negación evaluada **por cláusula** (se mira hasta el
último separador `. , ; pero aunque` antes de la palabra, no una ventana fija de 14 chars →
capta "No presento molestias en mi pie", "no me molestó", "sin dolor", y NO tapa un dolor real
en otra cláusula). `classifyPain` devuelve:
- **`active`** = dolor real (mención no negada) → en el Excel **"SÍ"** (rojo).
- **`improving`** = mención **negada + con contexto** (parte del cuerpo o palabra de recuperación:
  pie/rodilla/tobillo/…, "mejor", "recuper", "menos") = **progresión buena** en un dolor/lesión →
  **"Mejora 🟣"** (lila, color diferenciado). Ej.: "No presento molestias en mi pie derecho".
- **`none`** = sin mención relevante → **"NO"**.
`detectPain` = `classifyPain === 'active'` (los conteos de dolor cuentan solo activos; "Mejora" no suma).
**Etiquetas del formulario (fix 2026-11-16):** si la palabra de dolor está seguida de `:` es un RÓTULO
(`"molestias: sin molestias"`, `"Sensaciones / molestias: un poco de cansancio"`), NO una mención → se saltea y se
evalúa la RESPUESTA que viene después. Así "sin molestias" = NO hubo dolor y "cansancio" (que NO está en la lista de
dolor) no dispara. `/` también separa cláusulas. (Sync en `lib/endurance.js` + `endurance.js` raíz.)

### APIs de planes (más allá de las notificaciones)

- **`get_upcoming_activities` → `args:{}`** (ventana fija ~7 días; ignora args):
  `plans` (vencen en ≤7 días: `plan_id`, `athlete_id`, `title`, `last_session_date`, `athlete_name`),
  `expired_plans` (vencidos sin renovar), `competitions` (próximas, con `date` exacta), `controls`.
- **`training_plan` → `args:{training_plan_id:"<id>", full:true, athlete:true}`**: plan completo.
  `response.plan.macro.mesos[].micros[].sessions.{am,pm}` = 7 slots/semana; cada sesión trae
  `date`, `title`, `status`, `rpe` (prog.), **`athlete_rpe` (sRPE)**, `athlete_comment`,
  `athlete_duration/distance`, `has_feedback`, `key_session`, y **`type.intensity_type`
  (LIT/THT/HIT) + `type.color` (hex oficial del manual)**. `plan.competitions` trae RPE/comentario.
  → **El dossier de un atleta sale de UNA llamada** (no depende del tope de 200 notificaciones).
- **`athlete_list` → `args:{}`**: todos los atletas. **`get_micro` → `{micro_id}`**: micro completo.
- **`training_plan_list` → `args:{athlete_id}`**: todos los planes de un atleta (activos e inactivos) → historial completo.
- **`get_metrics` → `args:{}`** (o por atleta): métricas cargadas (sueño, peso, FC reposo, estrés).
- **`web_notifications_readed` → `args:{notifications_ids:[...]}`**: marca feedbacks como leídos (única escritura permitida).
- **`bookshops_list` / `folder_bookshops_list` → `args:{}`**: biblioteca (bookshop) del coach — plantillas de plan/meso/micro/sesión/control, con `object_type`, `type_bookshop` (Personal/IEG), `folder_name`.
- **Datos de dispositivo (FIT / ritmo real) — verificado 2026-10-11:**
  - En `training_plan`, cada micro trae `micros[].fits[]` (actividades de dispositivo): `{id, session_date, time_str, sport_code, downloadable, session:{...}}`. Ese **`fits[].id` es el `resume_id`**.
  - **`session_resume` → `args:{resume_id}`**: objeto `resume` (sesión + datos del dispositivo).
  - **`session_resume.resume.laps[]`** es lo mejor para ritmo real: ET ya entrega **`avg_speed`
    como objeto `{magnitude, unit:"min / km", format:"6'44\" / km"}`** (ritmo medio ya formateado) + `max_speed`,
    `total_elapsed_time` (seg), `total_distance` (**km**), `avg_heart_rate`/`max_heart_rate`, cadencia, potencia, TSS/IF por lap.
    El `resume` también trae agregados: `total_distance` (m), `num_laps`, `sport_lit_time`/`sport_tht_time`/`sport_hit_time`
    (tiempo en fase), `normalized_power`, `training_stress_score`, `intensity_factor`.
  - **`get_resume_recods` → `args:{resume_id}`**: `response.records[]` = stream punto a punto
    (`{timestamp, distance, altitude, speed, heart_rate, cadence, power, position:[lat,lng]}`, ~1000+ puntos) para curvas finas.
    Para el reporte alcanza con `laps` (ya resueltos); los `records` son opcionales.
  - Arg correcto es `resume_id` (no `id`/`pk`); con nombre equivocado el back responde "ResumeSession doesn't exist".
- **`session` → `args:{session_id}`** = detalle COMPLETO de una sesión en UNA llamada: lo **programado** en
  `activities[].sections[].work` (cada bloque: `series`, `repetitions`, `micro_pause`, `distance`, `duration`,
  `zone_number`, `coach_unit`, y **`details` con el ritmo objetivo ya formateado**, p.ej. `6'35" / km [Zona 2: Endurance…]`),
  las **zonas del atleta** `training_zones` (`MAS` = min/km por zona, `HR`, `FTP`, `RPE`, `SW`), el **`resume`** embebido
  (laps del dispositivo) y las `metrics` del día. Bloques con `text_only:true` o strength no son de carrera (descontar).
- **Ritmo real — regla de fuentes (prioridad):**
  1. **FIT** (`resume.laps`): ritmo por lap ya formateado.
  2. **Sin FIT pero con feedback manual:** `session.athlete_distance` + `session.athlete_duration` → ritmo medio;
     y **parsear el `athlete_comment`** por ritmos que el atleta dejó a mano (formatos AR: `7.37/km`, `7'37"/km`,
     `5:10`, `a 6.00 el km`, `ritmo 6'10`). Muchos atletas NO tienen dispositivo vinculado y cargan el ritmo en el comentario.
  3. **Sin nada:** informar "sin datos de ritmo".
- Rutas web (por si hace falta): plan = `#/plan/{athlete_id}/{plan_id}/{meso_id}/{micro_id}/`.

### "Asistente de informes" (guía 2026-10-11) — estado 2026-10-12: TODO DESPLEGADO
- **Marcar leído** ✅ `markNotificationsRead` en el cliente + `mark-read.js` (ver §3). Probado: marcó 83 → 0 sin leer.
- **Informe de renovación** ✅ `renewal.js` → `renewal-html.js` (HTML, entregable oficial; Excel legacy) (ver §3).
- **Alerta de adherencia** ✅ `alert.js` + `make_alert_xlsx.py` (ver §3).
- **Ritmo real vs objetivo** ✅ resuelto a nivel sesión (ritmo objetivo del bloque vs laps del FIT / ritmos del comentario).
  Pendiente opcional: alinear lap↔bloque para un "real por bloque" quirúrgico (hoy es aproximado + tabla de laps completa).
- **Modelo de activación**: la guía lo quiere **a demanda** (el coach pega la lista). La Routine diaria de feedback sigue programada.

## 3. Cómo se entrega el resultado

Pipeline diario: **`node feedback-table.js`** → `report/feedback-table.html` + `report/feedback-data.json`
(incluye `upcoming`: próximas competencias = agenda con fecha + countdowns con semanas).
**ENTREGABLE = HTML (decisión coach 2026-11-12: feedback SOLO HTML, igual que renovación; el Excel `make_xlsx.py`
quedó legacy, NO se genera más para el feedback diario).**
Y para cerrar el ciclo: **`node mark-read.js`** marca como leídas las notificaciones sin leer (feedbacks +
carreras; saltea servicios/otros) — **única escritura del flujo, SIEMPRE correr DESPUÉS de generar/entregar el reporte**
(instrucción del coach 2026-11-12: marcar leídos los feedbacks una vez generado el reporte). `--dry` previsualiza;
`node mark-read.js <id> <id>` marca puntuales. **Multi-cuenta:** si `ET_EMAIL2`/`ET_PASSWORD2` están seteadas, marca
TAMBIÉN la cuenta de ciclismo (misma lógica que el reporte). Correr: `ET_EMAIL2=... ET_PASSWORD2=... node mark-read.js`.

**Formato de la tabla de feedback (rediseño 2026-11-12):**
- **Agrupado por ATLETA** (fila-separador azul con el nombre; alfabético sin acentos) para evitar el switch de
  contexto (§0). Sin columna Atleta.
- **Columna "Sesión" = PROGRAMADO → EJECUTADO por bloque** (B1, B2…), reemplaza a la vieja columna FIT (todo de
  un pantallazo). Cada bloque: dosis (series×reps o distancia/tiempo, respeta `workout_measure`) · zona + rango
  objetivo · **ejecutado** (ritmo por km/vuelta en running, **potencia + FC por lap en ciclismo**) · FC media.
  "— (no ejecutado)" en rojo cuando no se llegó al bloque. Lógica en **`lib/session-blocks.js`** (`sessionBreakdown`).
- **Pausas:** PASIVA no informa ritmos; **ACTIVA sí** (cuenta como parcial) — misma regla que renovación. Detección
  por `value.format`/inicio de nota "Pausa activa|pasiva" (no una mención suelta en medio del texto).
- **Sin dispositivo → ritmos del comentario:** se parsean ORDENADOS y con repetidos y se alinean a los bloques de
  trabajo por nº de reps (`commentPacesOrdered`+`assignCommentPaces`); se limpian del comentario para no duplicar.
- **Cross-day FITs:** si la sesión no tiene FIT pegado, se busca en el micro (`get_micro`) un FIT real de dispositivo
  (`realDevice`) ejecutado en OTRO día y se empareja por fecha±4 + distancia (`crossDayLaps`), marcando "ejec. DD-MM".
  Misma lógica que renovación.
- **CICLISMO = otra cuenta de coach:** multi-cuenta por env **`ET_EMAIL2`/`ET_PASSWORD2`** (NUNCA hardcodear — repo
  público). `feedback-table.js` procesa ambas cuentas (`processAccount`) y mergea; los ciclistas salen con su tag 🚲
  y potencia. Correr: `ET_EMAIL2=... ET_PASSWORD2=... node feedback-table.js`.
- **Sección "Sin feedback ≥N días" (pedido coach 2026-11-12):** ARRIBA del feedback (lo urgente primero, §0) va la
  lista de atletas con plan activo que NO dejaron señal (feedback manual NI dispositivo) hace > N días. Reusa la
  lógica de `alert.js` (`lastActivityOfPlan` por plan vigente) embebida en `feedback-table.js` (`computeSilence`):
  cruza el **roster completo** (`athlete_list` + `training_plan` por atleta activo de CADA cuenta), por eso capta a
  los que no tienen ninguna notificación. Ordena de más a menos días; tag 🚲 ciclistas; marca "plan vencido"/"sin
  actividad". Umbral `--silence-days N` (def. 7); `--no-silence` la desactiva (agrega 1 `athlete_list` + 1
  `training_plan` por atleta activo por cuenta → la corrida tarda más). También va en `feedback-data.json` (`silence`).
- **De 60 "feedbacks" a ~19 filas — NO se pierde nada (diagnóstico 2026-11-12):** el contador de notificaciones mezcla
  cosas que NO son feedback de sesión: `competition_countdown` (cuenta regresiva) y `competition_feedback` van a sus
  propias secciones, y `request_service`/`change_athlete_coach` se ignoran. Además el filtro de edad descarta las
  FIT viejas >30 días (notifs de dispositivo que quedan `pending` meses) y **feedback+FIT de la MISMA sesión se
  fusionan en una fila**. Para ver TODO sin filtro de edad: `--days 0` o `--all-dates`.

**Informe de renovación a demanda** (`renewal.js` → **`renewal-html.js`**):
- **QUIÉNES entran al lote (criterio 2026-11-16, caso Nancy/Juan Sandoval):** el lote se arma por **VENCIMIENTO del plan**
  (ventana estándar ≤7 días, o la que pida el coach), **NO por quién respondió el formulario**. Responder el form ≠ estar
  por renovar: varios lo llenan anticipadamente (Nancy respondió 1/11 con plan hasta 13/12) o ya fueron renovados (Juan
  Sandoval, renovado la semana pasada, plan hasta 04/12). El formulario es CONTEXTO que se adosa a la ficha, no el disparador.
  Fuente de vencimientos: `plans.js --report` (`get_upcoming_activities`: por vencer ≤7d + vencidos). Si el coach pide una
  ventana mayor, confirmar cuántos entran y filtrar por `plan.end` (ya está en cada `renewal-<id>-data.json`) antes de generar el HTML.
- `node renewal.js --names "Nombre Apellido" ...` | `--file lista.txt` | `--dry` (previsualiza el match) | `<plan_id>`.
  Resuelve nombre→atleta→plan vigente con `athlete_list` (fuzzy: acentos + tokens + Levenshtein; match flojo se
  marca "⚠ revisar", nombre-de-pila solo en consulta multi-palabra NO matchea). → `report/renewal-<plan>-data.json`.
- **★ ENTREGABLE OFICIAL (decisión coach 2026-11-26) = DISEÑO RUDIMENTARIO `generator/renovacion-simple.js`** →
  **`report/Renovacion-Simple.html`**. Reemplaza al `renewal-html.js` (que queda **LEGACY**: era "cachibachero", demasiados
  chips/pills/barras/alertas de colores). El nuevo es **simple y claro**, por atleta 4 bloques (FORMATO v5, fijado 2026-12-13):
  1. **Encabezado con BANDA DE COLOR** (azul `#1f3a5f`, nombre en blanco + plan·disciplina·volumen) para separar de un
     pantallazo un atleta de otro y detectar rápido de quién se trata.
  2. **Formulario** (respuestas clave `Campo: valor`, sin tarjetas). Si NO se envió form esta vez, el coach lo avisa y NO se busca.
  3. **Ejecución del mes = TABLA semanas×días:** columnas = días con sesión, filas = microciclos (S1, S2…). Cada celda:
     `Título Zx (objetivo) = ritmos ejecutados` (reusa `blocks` obj→ejec; fuerza excluida).
  4. **Análisis y próximo paso = lo ESCRIBE EL ASISTENTE** (NO motor de reglas), razonado y CONTRASTADO contra `data/` + la
     LIBRERÍA. **5 SECCIONES de alto valor** (condensado de 7→5: el coach pidió sacar relleno/redundancia):
     **Objetivo/carreras** · **Qué hizo este mes** (volumen + ejecución correlacionada; absorbió el ex-"Volumen") ·
     **Próximo paso** (la decisión + la PLANTILLA concreta de librería; absorbió el ex-"Estímulos") · **Microciclo recomendado** ·
     **Qué comunicarle**.
  - **Metodología del análisis (OBLIGATORIO, instrucción coach 2026-12-13):**
    · **De dónde viene:** tipos/cantidad/frecuencia de los últimos ~2 mesos (recordar qué viene estimulando).
    · **Objetivo:** si NO está claro, PREGUNTAR antes de asumir (el coach lo detalla por chat). NO inventar el destino.
    · **Programado vs EJECUTADO fino:** no solo "si entrenó" — comparar **REPS** (prog vs ejec) y **DOMINIO DEL RITMO** en días de
      moderada/alta. **OJO con los laps:** separar vueltas de TRABAJO de las de RECUPERO (el `exec` del bloque las mezcla +
      artefactos GPS; filtrar rec por ritmo > rango+~25" antes de juzgar). Ej.: no decir "se va de zona (4:10-6:20)" cuando el 6:20
      es trote de recupero. Si un `6x3' HIT` no se completó o el ritmo fue malo, NO progresar a `8x3'` la semana siguiente.
    · **La recomendación SALE DE LA LIBRERÍA:** anclar el "próximo paso" a una PLANTILLA concreta — primero la **librería (bookshop)
      de ET** (`node generator/et-library-audit.js` → `report/et-library-inventory.json`: plan/meso/micro/sesión por nombre; ej.
      iniciante CaCo → "Mesociclo 4 del plan Caminar-Correr"), y las SESIONES desde nuestra `data/libreria-et-maestra.json` (NOR) +
      catálogo. **ADVERTENCIA:** la librería de ET está EN MODIFICACIÓN (faltan mesos/micros/sesiones) → si NO ves lo que se necesita,
      NO fuerces el encaje (decilo: triatlón/retorno-de-lesión, p.ej., no tienen plantilla).
  - **Microciclo recomendado = TABLA:** campo `microciclo` = `{titulo, semanas:[{sem, dias:{Lu,Ma,Mi,Ju,Vi,Sa,Do}}], nota}`; el
    generador lo renderiza como grilla semanas×días con **color por tipo** (base/trote-caminata azul · tempo ámbar · HIT/vo2/race/
    glucolítico/cuestas rojo · recuperación/fuerza gris). 7 días (iniciante/re-enganche/transición) o 14 (base-general), según
    **fase + nivel + días reales**. **Las sesiones DEBEN usar la CLASIFICACIÓN de ET del coach:** Recuperación · Base mantenimiento ·
    Base desarrollo · Rodaje progresivo largo · Tempo largo/medio/corto (NOR) · HIT corto (vo2) · HIT largo (vo2) · Glucolítico ·
    Race pace (CaCo: Trote y caminata · HIT corto cuestas). Fallback al texto `micro` si falta `microciclo`.
  - **Volumen por TIEMPO:** los planes diseñados por tiempo (CaCo/trote-caminata, `planPeakKm<10`) cuantifican en **minutos/horas**
    ("pico ~N'/sem" en el header + en "Qué hizo este mes"), NO en km (para trote/caminata era engañoso). Los de distancia (10K/21K)
    siguen en km.
  - **GRUPOS (pedido coach 2026-12-14):** si ≥3 atletas comparten el MISMO plan (ej. "Fundamentos del running, armando las bases"),
    el generador los junta en UN bloque contiguo (banner verde 👥 + los individuales adentro, NO mezclados con otros corredores),
    para decidir sobre el grupo de un tirón. El banner lleva un **macro grupal** (objetivo común · estado/adherencia de cada uno ·
    **decisión de grupo**) que se escribe en `report/renovacion-analisis.json` bajo la clave `__grupos` = `{ <titulo_plan_norm>:
    {nombre, objetivo, estado, decision} }`. El bloque se ubica por su atleta MÁS urgente. Dentro, orden por urgencia.
  - **Urgencia (orden):** las fichas/unidades se ordenan por **vencimiento real = última sesión programada** del plan (NO `plan.end`,
    que a veces es muy posterior): vencidos primero (más vencido arriba), luego por vencer (más cercano). Cada header muestra
    "Vencido hace N / Vence en N" (rojo si vencido).
  - **Sin feedback ≠ entrenó 0 (chequeo OBLIGATORIO):** antes de marcar a alguien como "re-enganche/casi no entrena" por adherencia
    baja, confirmar con el coach si NO reportó (casos Giana, Rubén Pérez: entrenaron todo, no cargaron feedback). La adherencia la
    calcula ET por lo reportado; la falta de registro infla el "no ejecutado".
  - **Dónde va el análisis:** `report/renovacion-analisis.json` (gitignored) = `{ <nombre_norm>: {objetivo, km, mes, paso, estimulos,
    microciclo, micro, comunicar} }`. El generador inyecta por match de tokens (≥2); sin entrada → "Análisis pendiente". **Correr
    renovacion-simple.js DESPUÉS de escribir ese JSON.** Adaptar SIEMPRE por caso (NO repetir fórmulas; respetar etapa Y frecuencia).
- **Flujo completo:** (1) [si hay form] refrescar formulario (`build-form-responses.js`) → (2) `node plans.js --report` + `node renewal.js <ids>`
  (acotar a vencidos: dejar en `report/` solo sus `renewal-*-data.json`) → (3) `node generator/et-library-audit.js` (inventario de plantillas)
  → (4) escribir `report/renovacion-analisis.json` (análisis fino + microciclo en tabla, anclado a librería) → (5) `node generator/renovacion-simple.js`.
- **Legacy:** `node renewal-html.js ["etiqueta"]` → `report/Informe-Renovacion.html` (ficha con dashboard/sugerencia automática).
  Se mantiene pero NO es el entregable; el oficial es el rudimentario.
  - **Agrupado por TIPO DE CORREDOR** (batching de contexto, Newport): Iniciantes (caminar-correr, detectado por títulos
    de sesión CaCo) · Consolidando 15-30 · Desarrollo 30-50 · Fondo 50-70 · Alto volumen +70 km/sem. **Dentro de cada tier,
    los que respondieron el formulario van PRIMERO** (luego por adherencia asc.). Los tiers vacíos no se muestran.
  - **El tier = NIVEL REAL del atleta, NO la semana de receso** (bug detectado 2026-11-05: Franco, ultramaratonista en
    receso con 0 km programado, caía en Consolidando). Resolución: nivel = **pico de volumen de TODO el plan**
    (`renewal.js` expone `planPeakKm` = máx `prog_distance` sobre todos los mesos; `renewal.js` también expone
    `discipline`) · **PISO por disciplina** (`DISC_FLOOR`: ultra/50-100k/gran fondo→t5 · maratón/42k→t4 · 21k/media/
    trail21→t3 · 10k→t2): un fondista nunca cae en Iniciantes/Consolidando aunque su volumen actual sea bajo · marca
    **"en receso"** cuando el volumen actual <15 km y la disciplina es de fondo · **override manual** opcional
    `report/tier-overrides.json` = `{<nombre_norm>: {"tier":"t5","note":"…"}}` (gitignored) para casos que uno conoce de
    contexto (ej. Franco = ultra, aunque su disciplina ET figure Trail-21k). La ficha muestra la **disciplina** y la nota de receso/override.
  - Cada ficha: **adherencia** (pill de color, solo runs) · **formulario conciso** (ver abajo) · **feedback del último
    mesociclo** (fecha, tipo LIT/ThT/HIT, sRPE, comentario, dolor, **ritmo obj→real**; laps de pausa >8'/km descartadas;
    sin FIT → ritmos parseados del comentario) · **sugerencia automática** (ver abajo; NO reemplaza
    al coach; los objetivos de destino los define el coach).
  - **MESOCICLO DE LIBRERÍA EN CURSO + SUGERENCIA EN 3 PARTES (pedido coach 2026-11-16, caso Evelyn Virgilio):** la vieja
    sugerencia de una línea ("buena adherencia → progresar") era superficial. Ahora cada ficha trae:
    1. **Bloque de librería** (`libBlock` en `renewal-html.js`, dato `libMeso` en `renewal.js`): el `book_shop_template`
       del **meso que contiene HOY** (o el último del período) → `name` (ej. "Mesociclo 5 - Consolidando al corredor") +
       `folder` + **próximo paso** (`next` = Mesociclo N+1, derivado del nº) + la **`description` = tu FILTRO DE DECISIÓN**
       escrito para la revisión (apto/no-apto · alertas de control · VERDICTO EXPRESS), en un `<details>` desplegable.
       (`folder_bookshops_list` NO trae descripción por-meso; la fuente autoritativa es `meso.book_shop_template`.)
    2. **Sugerencia en 3 partes** (`sugerencia(d,a,fr)` = motor de reglas, NO heurística de una línea):
       **Progresión** (apto-para-progresar al próximo meso / repetir / cuidar, según adherencia del meso actual + molestia
       activa + formulario; remite a tu filtro de decisión) · **Formulario** (`formSignals`: señales que condicionan la
       carga — carga alostática alta por sueño/estrés → no sumar densidad; energía/motivación ≤5; calendario competitivo
       → afinar; cambios logísticos → recalcular días) · **Foco (base)**: recomendación metodológica ANCLADA a `data/`
       y citando la fuente — **fondo/alto volumen (t4/t5)** → corpus noruego (aeróbico primero + umbral fraccionado
       @2.5-3.5 mmol, fondo ≤21 km) · **desarrollo (t3 ≥35 km)** → equilibrio umbral+economía (~2:1, Magness) ·
       **recreacional (<80 km, la mayoría)** → `magness-amateur-volumen-limitado` (regla 45-60', 2 calidades/sem,
       sub-umbral Z3-Z4, idiot-proofing, progresar por duración/densidad no por ritmo). El branch lidera por **tier**
       (un fondista en receso con km actual bajo igual recibe el ancla noruega, no la recreacional).
    **FIX 2026-11-16 (el Foco NO puede ser el mismo para todos — pedido coach):** la primera versión mandaba a TODO
    iniciante a "45-60' continuos" de Magness, que un caminar-correr NO tolera. El branch ahora distingue la ETAPA REAL:
    **CaCo/iniciante (`_caco` o tier t1)** → NO correr continuo largo: progresar la **duración del trote de a poco** y
    reducir las pausas de caminata gradualmente (+1-2' trote ó −1 pausa/micro), meta mediano plazo ~20-30' continuos
    ANTES de calidad (Magness: idiot-proofing/consistencia) · **consolidando (t2, corre continuo <50 km)** → llevar los
    rodajes **HACIA** 45-60' SIN saltos bruscos + strides, recién después sub-umbral · **desarrollo (t3 ≥35 km)** →
    umbral+economía · **fondo (t4/t5)** → noruego. La regla 45-60' es META, no punto de partida.
  - **Lote de este informe = SOLO VENCIDOS (pedido coach 2026-11-16):** para una corrida puntual el coach puede pedir
    solo los planes YA vencidos (sin "por vencer ≤7d"). `renewal-html.js` toma TODOS los `report/renewal-*-data.json`
    presentes → para acotar, generar/mantener en `report/` solo los data de los vencidos (mover el resto fuera) antes de
    renderizar. La ventana estándar sigue siendo vencidos + ≤7d; esto es un override por pedido.
    Cierra con la aclaración de que el objetivo de destino y la decisión final los define el coach.
  - **FITs ejecutados en OTRO día** (pedido del coach 2026-11-05): `renewal.js` empareja solo los FITs que ET no pegó a
    la sesión (el atleta entrenó otro día) — mismo criterio que el pipeline de feedback: `pairCrossDayFits` llama
    `get_micro(micro_id)`, junta los FITs de reloj real (`realDevice`), de-dup, y empareja cada uno con la sesión de
    running más cercana sin FIT (fecha ±4 días + distancia); trae las laps con `session_resume(fit.id)` y marca la
    **fecha de ejecución real** (`execDate` → "ejec. DD-MM" en la ficha). Los FITs sin sesión → fila "(actividad sin
    sesión programada)". Evita tener que mover los FITs a mano en ET.
  - **CICLISMO — adherencia (fix 2026-11-16, caso Martin Sueta):** para ciclistas la ejecución salía mal (daba ~52%
    cuando las semanas recientes eran 100%). DOS causas: (1) el endpoint `session` NO devuelve `resume` en la cuenta de
    ciclismo → `hasFit` falso aunque el FIT esté pegado; (2) `pairCrossDayFits` descartaba todo lo no-running (`/run/`) y
    `realDevice` no reconocía el **ciclocomputador** (`iGPSPORT iGS520`, que además sincroniza con `origin:strava`, no
    `garmin`). Fix: `realDevice` ahora incluye ciclocomputadores reales (iGPSPORT/Bryton/Hammerhead/Edge/Elemnt/Magene/
    Sigma/Xoss) — el **nombre manda sobre el origin** (un ciclocomputador real vía Strava SÍ cuenta; Strava-teléfono con
    device_name genérico NO) — y `pairCrossDayFits` suma un bloque **aditivo** (solo NO→EJEC): marca ejecutada la sesión
    de bici con un FIT real en la **MISMA fecha** (señal confiable; validado con el coach: reproduce la adherencia semana
    a semana). En sync en `lib/session-blocks.js` (feedback). OJO: la adherencia agregada del informe usa período 1+2;
    las primeras semanas de un bloque nuevo pueden salir bajas si el ciclista entrenó en días distintos a los programados
    (match es por fecha exacta, no ±días como en running).
  - **Adherencia = MESOCICLO ACTUAL (fix 2026-11-16, caso Martin Sueta):** el pill, la sugerencia automática y el orden
    dentro del tier usan la adherencia del **meso actual** (el que se renueva), NO el agregado de período 1+2. Cuando
    `selectPeriod` agrega el meso PREVIO como contexto (porque el actual es corto ≤2 micros), ese meso de arranque NO debe
    arrastrar el número (Martin: meso actual 100% 9/9, pero el arranque lo bajaba a 59%). `adh()` en `renewal-html.js`
    agrupa micros por meso y usa el último; si el actual recién arrancó (<4 sesiones vencidas o 0 hechas) cae al período
    completo para no mostrar 0% falso. El pill marca "· meso actual" y el global del período va al lado como contexto.
  - **"QUÉ HIZO ESTE MES" — carga + sesiones de calidad (pedido coach 2026-11-16, iterado 3×; pensar como Magness,
    optimizar como Newport):** la grilla-calendario era catarata; el resumen por VEREDICTOS dejaba ciego; la tabla de
    1-línea-por-sesión seguía con "muchos colores / info dispersa". **Diseño final** (`resumenBlock` en `renewal-html.js`):
    pensá qué mira un entrenador con 80 atletas de un vistazo →
    1. **Dashboard de carga** (`.dash`, arriba de la ficha, justo bajo el header): **VOLUMEN programado→ejecutado**
       (`metersOf`/`km1` suman `micro.progVol`/`realVol` del período → "ejec / prog km (%)" + barra) y **distribución de
       INTENSIDAD por sesiones** (conteo por `cat` LIT/ThT/HIT, hechas/prog → "Fácil 7/8 · Moderada 5/5 · Alta 3/4"),
       = los 2 charts prog-vs-ejec que el coach mira en ET. + flag de molestia.
    2. **Sesiones de calidad** (`keyRow`): SOLO moderada-alta + fondos (`isQuality`: cat ThT/HIT, `s.key`, o título
       `LONG_RE`=fondo/long/largo/tirada). Cada una: fecha · nombre (★) · sRPE · **objetivo → ejecutado** (`blocksInline`)
       + comentario. **Los rodajes de base/mantenimiento y la FUERZA ya NO aparecen** (no son decisión de calidad).
    **Color MÍNIMO** (Newport): fondo gris calmo, 1 barra azul de volumen, sesión de calidad = tarjeta blanca con
    **borde izquierdo** por intensidad (rojo HIT · ámbar ThT · azul fondo · gris-azul easy); nada de filas tintadas,
    pills de 3 colores ni chips por todos lados. **Orden de la ficha:** header → Qué hizo este mes → meso de librería →
    formulario → sugerencia (top-down: qué pasó → dónde está en el roadmap → su feedback → recomendación).
    `weekGrid`/`execTable`/`sessRow` quedan en el código pero YA NO se usan en la ficha. (De 147 KB a ~99 KB.)
  - **VISTA SEMANAL tipo calendario ET (histórico 2026-11-16, YA NO SE USA — reemplazada por la tabla de 1 línea/sesión):** el feedback del mesociclo se mostraba como
    **grilla semanal** (NO lista). Una grilla por microciclo: encabezado azul con "Microciclo N · Meso — DD/MM al DD/MM ·
    X/Y ejecutadas", columnas **Lun→Dom** (fecha en el `<th>`), y la info de cada sesión DENTRO de la celda de su día
    (tipo LIT/ThT/HIT con borde de color, sRPE, bloques prog→ejec compactos vía `ritmoCompact`, dolor, comentario);
    "programada"/"sin reporte" en futuras/no reportadas, tag AM/PM. `fbTable`/`weekGrid`/`sessCard`/`ritmoCompact` en
    `renewal-html.js`. Scroll horizontal en pantallas chicas. **Ajuste 2026-11-16:** se OMITEN las columnas de días SIN
    sesión (no se muestra "Descanso") para repartir el ancho entre los días con datos → celdas más anchas y menos altas;
    el ancho de columna se auto-distribuye (`table-layout:fixed`, min-width = nº columnas × 150px).
  - **Breakdown POR BLOQUE (fix 2026-11-16, caso Evelyn Virgilio):** reemplaza la vieja "Ritmo obj → real" (que volcaba
    las vueltas crudas = ruido). Usa el MISMO motor que el feedback (`SB.sessionBreakdown` de `lib/session-blocks.js`),
    que expone `struct` (bloques estructurados): cada bloque con su dosis + zona + rango objetivo y los **ritmos ejecutados
    alineados a ese bloque** (ej. `B3 4x1K Z4 (6:03 - 5:41) → 5'36" 5'43" 5'37" 5'32"`). `renewal.js` guarda `blocks` por sesión.
  - **Vueltas pegadas como TEXTO en el comentario (`parseLapDump`, v2 2026-11-16):** muchos atletas sin FIT pegado copian
    el resumen de su reloj como texto, en VARIOS formatos: `"Vuelta 1: 2020 m – 13:41 – 6'47\""`, `"806 5'51\""`
    (distancia pelada + ritmo), `"3035 m| 19:56| 6'35\""` (dist| tiempo| ritmo). `parseLapDump` (en `lib/session-blocks.js`)
    reconoce CUALQUIER línea con `<distancia> … <ritmo>` y reconstruye laps reales {dist, pace} — **token confiable = el
    ritmo `M'SS"` (apóstrofo), NO el tiempo `MM:SS` (dos puntos) ni la distancia**. Preserva la narrativa de la misma línea
    (ej. "acá en lugar de correr 800m corrí más…") y limpia el volcado. Reglas de alineación (lib/session-blocks.js):
    (1) `totalDist` de cada bloque = SOLO trabajo (sin la recuperación); (2) `alignLaps` **pre-filtra las vueltas de pausa**
    (ritmo >8'/km) para que no consuman distancia acumulada y asigna por **CENTRO de la vuelta** al bloque cuyo rango de
    distancia lo contiene (robusto ante bloques chicos no ejecutados —strides, pausas—); (3) **anota la distancia** cuando
    una vuelta se desvía >25% de la dosis y hay una vuelta por repetición (ej. corrió 1.020m en vez de 800m → `6'05" (1,02K)`).
    Casos validados (Evelyn): 4x800 con descansos intercalados, 6x400 con strides programados no ejecutados, 4x1000. Aplica
    a feedback y renovación. OJO ciclismo: el endpoint `session` no trae `resume` en esa cuenta → los bloques de bici salen
    programados SIN potencia ejecutada (la adherencia sí se resuelve por `get_micro`). PENDIENTE: sesiones donde la atleta
    rotula ella misma "Bloque N:" o reporta TIEMPOS por rep (`2:14-2:20…`) en vez de ritmos — todavía no se parsean.
  - **Formulario conciso** (pedido del coach: "lo clave de cada respuesta sin ensuciar con texto"): Molestia (rojo si
    reporta dolor) · Estado (Sueño·Estrés·Energía/10·Motivación/10) · Carreras · Cambios · Peso · Sensación · Nota;
    cada campo truncado, se omiten los triviales (no/nada/ninguno). Lee `report/form-responses.json`.
  - **VALIDAR EL FORMULARIO EN CADA INFORME (OBLIGATORIO — instrucción coach 2026-11-23):** ANTES de generar cualquier
    informe de renovación, **re-bajar las respuestas del Formulario de renovación y reconstruir `report/form-responses.json`**
    (los atletas responden sobre la marcha; si no se refresca, salen con `conForm 0` aunque hayan respondido — bug detectado
    2026-11-23: faltaban 9 respondedores). Paso a paso: (1) `download_file_content` del Sheet
    `1TYqDW6rM0BP8a_YnHhdf5o61M5FLYNhZphy5wEW_LIg` (`exportMimeType: text/csv`); (2) **`node build-form-responses.js <csv>`**
    (ventana por defecto 14 días; última respuesta por persona; aplica `ALIASES` de apodos) → reescribe `report/form-responses.json`;
    (3) recién ahí `node renewal.js <ids>` + `node renewal-html.js`. El log de `build-form-responses.js` dice cuántas respuestas
    entraron; verificar que los que sabés que respondieron aparezcan (`conForm` en el log de renewal-html).
  - **Apodos (ALIASES en `build-form-responses.js`):** el matcher de `renewal-html.js` empareja atleta↔form por tokens (≥2,
    con prefijos). Si el atleta llena el form con un APODO que no comparte 2 tokens/prefijos con su nombre de ET (ej. **"Ely Reba"
    ≠ "Eliana Rebagliatti"**: "ely" no es prefijo de "eliana"), no matchea → agregar el apodo al mapa `ALIASES` del builder
    (`<nombre_norm_del_form>`: `"Nombre Real como en ET"`). Ahí se canoniza antes de escribir el JSON.
  - **Altas / nuevos ingresos** (opcional): si existe `report/altas.json` (`[{n,s,warn,acc,dat},…]`, gitignored, datos
    de intake), agrega al final una sección con la acción por atleta. Se arma leyendo el **formulario de inicio** (intake,
    Sheet `1etcgQ_o77y7yyEb40cBO9Y2dpNopi9nyxBeEKfz1OOw`) de cada ingreso nuevo.
  - **Notas del coach por atleta** (planificación / recordatorios que deben reaparecer en la próxima renovación):
    `report/athlete-notes.json` = `{ <nombre_norm>: {updated, title, text(\n-separado)} }` (gitignored). Si existe una
    nota para el atleta (match por tokens ≥2), se muestra un bloque destacado **"Nota del coach"** (ámbar) ARRIBA de
    la ficha (antes del formulario y el feedback). Úsalo cuando el coach piensa en voz alta una estrategia/periodización
    a futuro y quiere "no olvidarla en su próxima renovación" (ej. Leandro Berdayes → periodización inversa a 21K Pinamar).
  - **Frescura:** los atletas cargan feedback/formularios a lo largo del día → correr `renewal.js` **tarde** (o re-correr)
    antes de generar el HTML; si se corre temprano, la adherencia y los feedbacks salen incompletos.
- **Alternativa (legacy):** `python3 make_renewal_xlsx.py report/renewal-*-data.json` → **`report/Renovacion.xlsx`** (1 pestaña/atleta;
  también ordena respondedores-primero). Se mantiene por si hace falta la vista semanal del mesociclo, pero el entregable por defecto es el HTML.
  - Período = mesociclo que contiene HOY (+ el anterior si es corto ≤2 micros o si el actual aún no tiene ejecución).
  - **Vista semanal**: 1 tabla por microciclo, columnas Lunes→Domingo, filas = atributos; banner combinado con el
    rango de fechas y "X sesiones ejecutadas vs Y programadas". Fila **"Realizada"** (semáforo): verde=hecha como
    programada · amarillo=hecha pero distinta (dolor / desvío en el comentario / sRPE ≤ prog−3 / parcial) · rojo=no hecha.
  - **Adherencia = solo runs** (la fuerza no se reporta → no cuenta; se muestra pero no penaliza; nota al pie).
  - **Ejecutada** = feedback manual **o FIT** (`resume_fit`). Ritmo real: FIT→laps; sin FIT→ritmos del comentario.
  - Formato: columnas B–H ancho 30,86; nombre de atleta y plan en celdas combinadas; todo centrado/medio/ajustado.
  - **Respuestas del formulario de renovación (Google Form) EN la hoja de cada atleta** (pedido del coach:
    no abrir el form aparte ni cambiar de contexto). Fuente: Google Sheet de respuestas
    `1TYqDW6rM0BP8a_YnHhdf5o61M5FLYNhZphy5wEW_LIg` (hoja "Respuestas de formulario 1", cols A=Marca temporal,
    B=Nombre, C–N=preguntas, O=email). Leer con el connector de Google Drive: `download_file_content` devuelve el
    **CSV en base64** (decodificar), filtrar las respuestas de los **últimos 7-10 días** (col A `DD/MM/YYYY`) y
    escribir `report/form-responses.json` = `{ <nombre_norm>: {name, date(ISO), email, qa:[[etiqueta,respuesta],…]} }`
    (etiquetas cortas por pregunta; se omiten respuestas vacías). `make_renewal_xlsx.py` lo lee solo si existe y
    **inyecta un bloque "Formulario de renovación — respondido DD/MM" arriba de las tablas semanales** de cada
    pestaña. Match atleta↔respuesta por tokens (acentos fuera + prefijos, p.ej. "Ana"↔"Anabel", "Ariel Luna"↔
    "Roberto Ariel Luna", ignora paréntesis "(todavia)"; umbral ≥2 tokens). La fila **Dolores/molestias** se resalta
    en rojo si la respuesta no empieza por no/nada/ningún/sin. `report/form-responses.json` queda en `report/` (gitignored).

### Planilla de PLANIFICACIÓN por atleta — Google Sheet NATIVO en su carpeta de Drive
Pedido del coach (2026-10-26): una **planilla nativa de Google Sheets por deportista**, en su **carpeta
privada** dentro de la carpeta madre `1UQ0YzfaAZBE5ilTeExJIhr-D11VZRBCS`. Nombre del archivo:
**`Nombre Apellido - Planificación AÑO`** (ej. `Roberto Ariel Luna - Planificación 2026`). Ejemplo modelo
ya construido: `1ojnx-WAF16b3yGzbm6TSS3UsJoI7nS312LKXe8sbkTM`. Estructura = réplica de `Plantilla_planificación`
(el PDF/Sheets modelo del coach): **3 pestañas** (sheetId 0=Ficha, 1=Rendimiento, 2=Planificación).

- **Pestaña Ficha** (col A rótulo gris `EEF2F7` negrita, col B valor; banda de sección azul `1F3A5F` blanco):
  - **DATOS DEL DEPORTISTA** (banner A1:B1) + 21 campos (NOMBRE, FECHA NAC, SEXO, RESIDENCIA, TELÉFONO, EMAIL,
    CONDICIÓN MÉDICA, LESIONES, MEDICACIÓN, CIRUGÍAS, FUMA/ALCOHOL, DIETA, HORAS DE SUEÑO, TRABAJO, EXPERIENCIA
    EN RUNNING, COMPETENCIAS QUE HA PARTICIPADO, EXPERIENCIA CON ENTRENADOR, OTRAS DISCIPLINAS, MOTIVACIONES,
    DÍAS DISPONIBLES, CUANDO NO PUEDE ENTRENAR).
  - **HISTORIAL DEPORTIVO** (banner) + 6 (Años Corriendo, Experiencia Previa, Última Carrera y Ritmo, Volumen
    Promedio Semanal (km), Entrenamientos Semanales Actuales (#), KMS PICO máx. semanal histórico).
  - **FORMULARIO DE RENOVACIÓN**: va **AL COSTADO** de DATOS DEL DEPORTISTA (no debajo), **misma altura**,
    dejando **columna C vacía de separación** → banner en D1:E1, 12 preguntas en D2:E13 (mismo formato: rótulo
    gris D, valor E). Se agrega **solo si el atleta cargó un formulario de renovación en los últimos 7 días**
    (ver §3 renovación, Sheet `1TYqDW6rM0BP8a_YnHhdf5o61M5FLYNhZphy5wEW_LIg`). Si no, la Ficha va sin esa tabla.
- **Pestaña Rendimiento**: tabla PRs por año (header violeta `674EA7`: Año·5K·10K·21K·42K·Milla·VO2·FCM·VT1·VT2·KMS pico,
  filas en blanco para el coach) + **Registro de competencias (histórico ET)** (A8 combinado; header azul oscuro:
  Fecha·Tiempo·Ritmo·FC·Condiciones·Carrera/Notas) con **todas las competencias de TODOS los planes** y sus
  resultados reales del Garmin.
- **Pestaña Planificación**: título combinado + Objetivos (los carga el coach, NO inventar) + grilla 28 microciclos
  con código de color del manual: **COMPETENCIA** malva `C27BA0` · **TEST** verde `6AA84F` · **SPRINT/GLUCOLÍTICA/
  VO2MAX/SUPRAUMBRAL** rojo `E06666` (HIT) · **UMBRAL/TEMPO** amarillo `FFD966` (ThT) · **ENDURANCE/RECUPERACIÓN**
  azul `6FA8DC` (LIT). PERÍODO = banda violeta. Filas MESOCICLO/OBJETIVO/KILÓMETROS/COMENTARIOS vacías (coach).

**Fuentes de datos y PRIORIDAD para llenar la Ficha (antes de dejar un campo vacío):**
1. **DATOS DEL DEPORTISTA** ← **Formulario de inicio del deportista (intake)**, Sheet
   `1etcgQ_o77y7yyEb40cBO9Y2dpNopi9nyxBeEKfz1OOw` (hoja "Respuestas de formulario 1", ~147 respuestas; cols:
   C=Nombre, D=Nac, E=Sexo, F=Residencia, G=Tel, H=Email, I=Cond.médica (+M entrenador), J=Lesiones, K=Medicación,
   L=Cirugías, N=Fuma/alcohol, O=Dieta, P=Sueño, Q=Trabajo, R=Años corriendo, S=Competencias, U=Entrenador,
   W=Otra disciplina, Z=Motivaciones, AB=Días disponibles). Descargar con `download_file_content` (base64 CSV,
   decodificar) → `report/intake-data.json` = `{<nombre_norm>: {name,email,norm,ficha:{...}, años_corriendo, otra_disc}}`
   (última ocurrencia gana). Match por tokens (acentos fuera + prefijos, ≥2).
2. Si falta en intake → **Endurance Tool** (`athlete_list`: nombre, email). 3. Si no está en ninguno → **vacío** (lo carga el coach; NO inventar).
   (`report/intake-data.json` gitignored — datos personales de salud.)
- **HISTORIAL DEPORTIVO / Competencias** ← ET: `training_plan_list{athlete_id}` → por cada plan `training_plan`
  → competencias + sesiones con `resume_fit` (Garmin). `getSession(session_id)`→`resume.total_distance`(m) +
  `laps`(ritmo/FC) por sesión; sumar por semana ISO → **volumen promedio (12 sem) y KMS pico histórico**; sesiones
  ejecutadas/semana del plan activo → **entrenamientos semanales**; match fecha carrera↔sesión del día (±1) →
  tiempo/ritmo/FC reales. Script: `generator/batch.js` (lista de nombres → `report/planifdata-<id>.json`).
  **Ojo:** muchos NO usan `athlete_distance` (viene vacío con dispositivo); el dato real está en `resume` por sesión.

**Construcción (connector Google Sheets NATIVO):**
- `generator/gen_sheets_payload.py <planifdata.json> <out>` → `<out>.setup.json` (addSheet/rename),
  `<out>.values.json` (lista {range,values} para `mcp__Google_Sheets__update_values`), `<out>.format.json`
  (requests para `mcp__Google_Sheets__update_spreadsheet`: merges, repeatCell colores, anchos). Colores hex→rgb
  **redondeado a 3 decimales** (más chico). El **formato es IDÉNTICO para todos**; sólo cambian los valores.
- Flujo por atleta: `create_file` (Drive, `contentMimeType: application/vnd.google-apps.spreadsheet`, `parentId`=carpeta)
  → `update_spreadsheet`(setup) → `update_values`(texto) → `update_spreadsheet`(format, en trozos de ~10 requests
  porque mi salida corrompe JSON grande). La tabla lateral de renovación: expandir `columnCount` a 6 + anchos C/D/E
  + merge D1:E1 + fills, y `update_values` D1:E13.
- **Patrón eficiente para el lote (plantilla + copy):** como el formato es igual, mantener UNA plantilla con formato
  y rótulos fijos + datos vacíos; por atleta `copy_file(plantilla, parentId=carpeta, title=...)` (conserva todo el
  formato) y sólo `update_values` de los datos variables (DATOS, HISTORIAL, competencias, y tabla renovación si tiene).
- **GOTCHA CRÍTICO — NO subir .xlsx por base64 inline:** `create_file` con `base64Content` de un .xlsx >~10 KB se
  **corrompe/trunca en mi salida** (archivo inválido en Drive) y la conversión a Sheets nativo la rechaza el connector
  ("Invalid conversion requested"). Por eso se construye NATIVO con el connector Google Sheets, no subiendo openpyxl.
  (`generator/make_planificacion_xlsx.py` queda sólo para previsualizar/entregar por `SendUserFile`.)

**Variante CICLISTAS (formulario de ingreso COMPLETO de endurance) — 2026-10-26:** algunos deportistas son
**ciclistas** (MTB xco/xcm, ruta, RuralBike) y NO están en esta cuenta de ET (están en **otra cuenta de coach**),
así que con estas credenciales NO hay `athlete_list`/Garmin → Rendimiento/competencias queda **vacío** (lo carga el
coach, o si pasan la otra cuenta se traen). Vienen de un **formulario de ingreso distinto** (más largo: preguntas de
potencia/vatios, potenciómetro, rodillo, FC máx/reposo, días+horas disponibles, controles médicos, antecedentes).
Se reusa el MISMO template de 3 pestañas (copy a su carpeta) pero se **sobreescribe TODO el bloque `Ficha!A1` 29×2
(etiquetas col A + valores col B)** con rótulos adaptados a ciclismo (no runner), + un `update_spreadsheet` que pone
`B1:B29` en `WRAP`+`MIDDLE` (las celdas son densas, multi-línea con `\n`). Mapeo intake→Ficha (col del CSV por índice
0-based; ojo campos citados multi-línea): DATOS = Nombre(2)·Fecha nac(3)·Edad(5)·Altura(4)·Peso(6)·Email(1)·Profesión(7)·
Día normal/traslado(8)·Condición médica actual(53)·Lesiones 5a(54)·Dolor articular/espalda(56)·Antecedentes
familiares(57)·Medicación/tratamiento(58)·Controles médicos(59)·Ciclos menstruales mujeres(55)·Alimentación(61)·
Hidratación(60)·Gimnasio(41)·Act. que le gustan(42)·Act. que NO quiere(43)·Días+horas disponibles(19 + 20-26).
HISTORIAL = Disciplina/especialidad(9)·Años sistemáticos(17)+discontinuó(18)·Entren. reciente(12)+meses(10)+comp.(11)·
Nivel actual(16)+nivel competencia(44)·Dispositivos GPS/FC(45)+potenciómetro(46)+rodillo(47)+FC máx(51)/reposo(52)+
récords potencia(48)·Objetivos(14)+competencias deseadas(15). SEXO no se pregunta en este form → no va (no inventar).
Carpetas creadas 2026-10-26 (dentro de la madre): Nancy Perez `1gI34420kFKZd14dSEkDaG2VG5rJSNA9d`, Odduardo Díaz y
Reyes `1PU3bQ_t75m5gjOZ3AdGZa_TSgVFhwzT8`, Martin Sueta `1RFdIHPn1L5OXrXiT65FAaEfxoQ2Pfil1`, Emilio Muhlenpfordt
`1vUqgkmfCRc_Zt0dWpqTW8ES3_r7Oq1So`.

**Alerta de adherencia semanal** (`alert.js` + `make_alert_xlsx.py`):
- `node alert.js` (todos) | `--days N` (umbral, def. 7) | `--names ...`. → `report/alert-data.json`;
  `python3 make_alert_xlsx.py` → **`report/Alerta-Adherencia.xlsx`**.
- **Activo** = tiene plan activo con `last_programmed_session`. **Off** = sin plan (se detecta solo = roster − activos);
  notas/motivos opcionales en `config-standby.json` (`notes`: nombre→motivo). **Por comenzar** = plan futuro.
- Última actividad por atleta = max fecha con feedback manual **o** `resume_fit` (el `fits[]` del plan trae
  `session_date` vacío → NO usar). **Reintentos** por plan (3×): un plan grande puede dar timeout y no debe
  volverse falsa alerta (si falla → estado `sin_dato`, no `alerta`). Plan vencido reciente **aplica igual** (debía reportar esta semana).

**Planes y dossiers** (`plans.js` + modos de `make_xlsx.py`):
- `node plans.js --report` → `plans-expiry-data.json`; `python3 make_xlsx.py expiry` → `Planes-Vencimientos.xlsx`
  (3 hojas: Por vencer ≤7 días con semáforo, Vencidos sin renovar, Competencias próximas). **Se envía los lunes.**
- `node plans.js --dossiers` → un `dossier-<plan>-data.json` por cada plan que vence en **exactamente 7 días**
  (`DOSSIER_DUE_DAYS` lo cambia); `--all-expiring` = todos los de la ventana; `--plan <id>` = manual.
  `python3 make_xlsx.py dossier <json>` → `Dossier-<Atleta>.xlsx` (historial completo de sesiones reportadas:
  fecha, tipo con color oficial de la API, RPE prog vs sRPE, duración/distancia real, comentario, dolor, estado,
  ★ sesiones clave; + hoja Competencias del plan).

- **Excel = formato preferido del coach.** 3 hojas: `Feedback`, `⚠ Atención` (KPIs + casos
  priorizados: dolor primero, luego sRPE↓, + competencias; incluye "Mejora ↓" en lila),
  `Competencias` (completadas + countdown A).
- **Hoja `Feedback` (layout):** ordenada **alfabéticamente por atleta** (sin acentos/mayúsc.);
  cada atleta abre con una **fila-separador combinada a lo ancho** con el nombre centrado (tamaño 12,
  fondo celeste) y cierra con una **fila vacía de respiro**. **Sin columna Atleta ni punto de leído.**
  Columnas: Fecha · Mom · Sesión · Deporte · Tipo (coloreado LIT/ThT/HIT) · sRPE · Feedback/comentario ·
  **Dolor/molestia** (SÍ rojo / NO / Mejora 🟣 lila) · **FIT (laps + métrica)**. Todo el contenido
  **centrado + al medio + ajustado**; encabezados centrados.
- **Columna FIT = métrica real del dispositivo** (no solo la notificación `key_session_fit`, que solo
  existe para sesiones clave): `feedback-table.js` enriquece cada fila leyendo `session`→`resume`
  (`ET.getSession`/`ET.fitMetric`) y muestra **resumen (km · duración · FC) + cada lap** (vuelta ·
  tiempo · dist · ritmo · FC), igual que renovación. Cuesta 1 llamada por sesión (en `--all` son muchas).
  - **Al mostrar las laps, DESCARTAR las de pausa** (pedido del coach 2026-11-02): laps con **ritmo > 8'/km**
    (recuperaciones/caminatas; ojo parsear el `Nh M'SS" / km` de laps paradas = ritmo enorme) **no se envían** —
    solo las laps con ritmo real de trabajo/calentamiento/strides. Se mantiene el **número de lap** original (L1, L2, L8…)
    para que el salto marque dónde hubo pausa. El **resumen** (km·dur·FC) sigue siendo el de la sesión completa.
    Umbral configurable (hoy 8'/km); para ciclismo (laps en km/h) no aplica el filtro.
  - **Ritmos dejados a mano en el comentario** (pedido del coach 2026-11-02): para atletas SIN dispositivo que
    cargan sus parciales en el `athlete_comment` (formatos AR `7.52`, `7:24`, `7.36/km`, `6:20`…), parsearlos
    **ordenados y sin de-duplicar** (cada parcial = una lap) y mostrarlos en la MISMA columna `FIT — resumen · laps`
    (rótulo "Ritmos (comentario)"), y **quitarlos del comentario** para no duplicar. No confundir distancias con
    ritmos: `X.YY km` (con "km" sin barra) es distancia; validar ritmo plausible 2:24–12:00. Al limpiar el comentario,
    colapsar solo separadores huérfanos (con espacios), NO los puntos de decimales de la narrativa (ej. "km 1.5 al 2.5").
    Base del parser: `parseCommentPaces` de `renewal.js` (pero ahí de-duplica; para mostrar laps va ordenado y con repetidos).
  - **Emparejar FITs ejecutados en OTRO día** (pedido del coach 2026-11-03): muchos atletas ejecutan la sesión un día
    distinto al programado → el FIT NO queda pegado a la sesión (`session.resume_fit=false`) y se pierde. **`training_plan`
    trae `micro.fits` VACÍO; hay que llamar `get_micro(micro_id)`**, que sí lo pobla: `micro.fits` = **7 slots por día**,
    cada uno un **array** de actividades `{id(=resume_id), session_date(fecha real), sport_code, session(null si suelto),
    device_info{device_name, origin, distance, duration, avg_rhythm, avg/max_heart_rate}}`. Algoritmo: juntar los fits del
    micro, **de-duplicar** subidas repetidas (misma corrida de 2 fuentes: misma fecha ±1 día y distancia ~igual → una sola),
    y **emparejar cada fit con la sesión de running programada más cercana** por **fecha (±4 días) + distancia** (rechazar
    mismatch de distancia salvo mismo día; score = díasDiff + |fitKm−progKm|·0.6). Laps del fit: `session_resume(fit.id)`.
    Marcar la **fecha de ejecución real** cuando difiere de la programada ("ejec. DD-MM"). Los fits que no matchean ninguna
    sesión → fila "(actividad sin sesión programada)".
  - **Solo dispositivos con laps reales** (pedido del coach 2026-11-03): contar como FIT **solo relojes GPS reales** que
    dan splits — `device_name` tipo **Garmin/Apple Watch/Amazfit/Coros/Polar/Suunto/Fitbit/…** o `origin=="garmin"`.
    **Nike Run / Strava-teléfono / `device_name` desconocido ("?") dan UNA sola lap (solo el resumen)** → NO se tratan como
    FIT: para esos atletas alcanza su **feedback manual** (parciales escritos en el comentario). Verificado: Apple Watch = 14
    laps con ritmo+FC; Nike / "?"-Strava = 1 lap. También elegir el **último meso COMPLETADO** (end ≤ hoy) o con actividad
    sustancial (≥4), no el meso de noviembre recién arrancado (1 sesión).
- **Resaltar siempre:** `sRPE ≥ 6`, competencias completadas, dolor/molestia.
- **Gotcha openpyxl:** `freeze_panes` por **string** (`"A2"`), no `ws.cell(...)` (materializa una fila
  fantasma). **No usar `drop_ghost_row`/`delete_rows` en hojas con celdas combinadas** (los separadores):
  `delete_rows` corrompe/borra los datos. El freeze por string ya evita la fila fantasma.
- Por defecto solo **sin leer** (`status=pending`); `feedback-table.js --all` incluye leídas.
- **Filtro de antigüedad (2026-10-30):** las notificaciones **FIT (dispositivo/Garmin)** se acumulan sin leer
  (el coach lee el feedback del atleta pero la notif. de dispositivo queda `pending` en la pestaña FIT) → arrastraban
  feedbacks de **2025** al reporte diario. `feedback-table.js` ahora **descarta las > 30 días** (parseando `date`
  DD/MM/YYYY). Override: `--days N` (0 = sin filtro) o env `FEEDBACK_MAX_AGE_DAYS`; `--all` / `--all-dates` lo desactivan.
  Imprime cuántas filtró. (Limpieza de fondo: marcar leídas las viejas con `mark-read.js` para bajar el contador de 169.)
- El Excel es export estático: **sin fórmulas**, no requiere recalc de LibreOffice.
- **Datos sensibles** (salud de atletas): entregar como **archivo** (`SendUserFile`), no
  publicar como Artifact. `report/` está en `.gitignore`.

### Planilla MASTER por atleta (`generator/`)
- `node generator/extract.js --name "X" | --id N` → `report/master-<id>-data.json` (TODO el historial
  del atleta en 1 estructura). `python3 generator/make_master_xlsx.py report/master-<id>-data.json`
  → `report/Master-<Atleta>.xlsx`. Hojas: **PANEL** (capa de decisión), DASHBOARD, PLANIFICACIÓN ACTUAL,
  HISTORIAL, PERFILADO Y COMPETENCIAS, RECOMENDACIÓN. Base = `plantilla.xlsx` (DASHBOARD/PERFILADO).
- **PANEL:** FUNDAMENTOS (quién/dónde/adónde — "a dónde va" SIEMPRE vacío, lo carga el coach: NO inventar
  objetivos), KPIs (volumen programado · adherencia · sRPE · molestias), **PLANIFICACIÓN MENSUAL** (meses
  en filas, atributos en columnas), último análisis + alertas. **Sin feedback ≠ entrenó 0:** si hubo
  sesiones programadas pero cero ejecución registrada → KPIs en `s/d` + alerta "no cargó feedback".
- **RECOMENDACIÓN** (referencias, NO programa): adaptación objetivo del período, volumen Roces vs actual,
  distribución sugerida → km, sesiones Juan del Campo (sólo 21-42k), y **DE TU LIBRERÍA ET** (sugiere
  plantillas por nombre EXACTO, filtradas por disciplina + período + banda de volumen; excluye
  trail/ciclismo/natación e iniciación salvo principiante real). Todo en el **modelo base Z1-Z8**.
- **Formato (decisión coach):** sin emojis; fuentes chicas (≤9)→10 y 10→12 (contraste); **todo centrado**;
  títulos concretos. Se aplica en un post-proceso global antes de `wb.save` (no tocar a mano celda por celda).
- **Datos que ET no tiene** (resultado de carrera sin FIT ni feedback): `config-races.json` (`by_name`:
  nombre normalizado → carreras {date,name,km,pace,time,hr,comment}); el builder los inyecta en PERFILADO
  (PR + track por distancia + tabla de competencias). **Está en `.gitignore`** (datos de rendimiento de
  atletas con nombre → NO al repo público); es un override local por sesión.
- **data/ (referencias de metodología, base de asesoramiento):** `baremo-perfil-fondo`, `progresion-volumen-anual`,
  `distribucion-carga-periodo`, `metodos-entrenamiento`, `microciclos-patron`, `sesiones-microciclos-jdc`
  (Juan del Campo), `modelo-zonas-base` (Z1-Z8 canónico — TRADUCIR zonas de otros autores a este),
  **`predictores-rendimiento-casado-2019`** (evidencia de cohorte, NO noruego: 85 élites, qué entrena cada uno vs. marca.
  Volumen total = predictor #1 (~59% var.); fáciles = mejor predictor por tipo + ~2/3 del volumen; tempo/umbral = la calidad
  que importa y crece con la carrera; cortos > largos (VO2 largo es lo que menos aporta); competir no construye fitness.
  Valida la estructura base fácil + tempo del catálogo),
  `libreria-et` (catálogo de plantillas del coach), **`magness-sistema`** (Steve Magness — periodización
  base/precomp/competición/pico, tabla de tipos, ejemplos de sesiones con progresión, semanas de descarga),
  **`magness-periodizacion-masterclass`** (masterclass de Magness 'How to Build a Training Program' — YouTube, cargada
  2026-12-21: el TRIÁNGULO DE ESPECIFICIDAD / stepping-stones. La prueba en el centro + 6 pilares de soporte (3 aeróbicos:
  directo 10K / umbral / base; 3 de velocidad: directo 3K / anaeróbico 1500-800 / velocidad pura) mapeados al modelo base;
  progresión DUAL de la clave específica (bottom-up + blended top-down, con las escaleras exactas para 5K) y UNA dirección
  por soporte (alternancias 10K/MP, umbral 15→30', cuestas, 3K bottom-up); regla de CONGRUENCIA, fases INTEGRADAS/solapadas
  con puentes, regla del 60-70% de MANTENIMIENTO, y criterios de ajuste por feedback (70-80% acierto). Es el 'CÓMO' arma el
  macrociclo por especificidad; RE-MAPEAR por distancia, no copiar los ritmos de 5K. Fotos del pizarrón = original en Drive.
  OJO: transcripción asistida por IA → verificar contra las fotos),
  **`magness-diseno-sesiones-4-metodos`** (masterclass de Magness 'Workout Design' — YouTube, cargada 2026-12-21: el COMPLEMENTO
  operativo del anterior — cómo EVOLUCIONAR una sesión en el tiempo, no la sesión aislada ('no buscar la sesión mágica = oro de
  tontos'; el entrenamiento es un estímulo que muta al adaptarse). Los 4 MÉTODOS de progresión con sus escaleras exactas:
  **Bottom-Up** (corto a ritmo meta → alargar, para EXTENDER), **Top-Down/Bridging** (volumen a ritmo lento → acelerar, puente
  desde lo aeróbico, para los de base fuerte), **Alternancias** (Canova: ritmo meta / steady continuo sin pausa, para 10K-Cross
  y foco), **Blends & Combos** (dos ritmos en una sesión, para romper estancamientos). + manipulación de variables (pausa/PCr vs
  apagar el motor aeróbico, velocidad, sets&reps, extensión) y MATRIZ DE DECISIÓN (elegir 2 métodos por la debilidad del atleta).
  Mapeado a Z1-Z8, RE-CALIBRAR por distancia (ejemplos a 5K 5:00/milla). OJO: transcripción IA. Para recreacionales respetar el
  principio con dosis baja (cruzar con `magness-amateur-volumen-limitado`)),
  **`magness-no-responders-estancamiento`** (masterclass de Magness 'There Are No Non-Responders' — YouTube, cargada 2026-12-21:
  framework DIAGNÓSTICO de estancamientos. Tesis 'la dosis hace al veneno' (Montero & Lundby 2017: los 'no-respondedores' caen a
  0% al sumar volumen) → 4 causas reales (dosis insuficiente · estímulo agotado · dirección equivocada · fatiga que enmascara el
  fitness, Banister) y 4 PROTOCOLOS (1 más volumen aeróbico sostenido 4-6 sem tipo Lydiard · 2 empujar intensidad progresiva ·
  3 cambiar el estímulo manipulando pausa/longitud/macro-series · 4 dirección OPUESTA = 'kink in the pipe', el cuello de botella
  se desplaza → PUSH↔PULL + refresh period 7-10 días). + MATRIZ de diagnóstico por síntoma. Mapeado a Z1-Z8. OJO: transcripción
  IA. Para recreacionales el protocolo #1 (volumen) suele ser el de mayor retorno y el más desatendido),
  **`daniels-sistema`** (Jack Daniels / VDOT — PDFs del coach en Drive, cargado 2026-12-22: zonas **E/M/T/I/R** con %VO2máx, duración por rep, propósito y **TOPE de volumen semanal por zona** (T≤10% · I≤8% · R≤5%); sesiones tipo por zona (tempo/cruise intervals, I 3-5'@vVO2 pausa 1:1, R 200-600 pausa amplia); filosofía 'máximo beneficio con el MENOR esfuerzo'. VDOT da todos los ritmos desde un test/carrera. Mapeo E→Z1-2 · M→Z3 · T→Z3-4 · I→Z6 · R→Z7-8),
  **`pfitzinger-sistema`** (Pete Pfitzinger — PDFs del coach en Drive, cargado 2026-12-22: zonas por %FCmáx (recovery/general aeróbico/long/LT/VO2/speed) + UMBRAL LT2 muy desarrollado con 4 métodos (tempo clásico · **change-of-pace / alternancias** ±LT ≈ Canova · LT intervals/cruise · LT hills) y progresiones de umbral por banda de km para 5K/10K/15K-HM/maratón. Fuerte para fondo. Mapeo LT→Z3-4),
  **`progresiones-10k`** (Sheet del coach '10K Progresiones' — RunningFront/Runner's World, cargado 2026-12-22: 3 ingredientes (resistencia general · velocidad: strides/hill sprints/short reps · resistencia específica a ritmo 10K), trabajos específicos (3×3000, 15×400, 8×1000, tempo 15-30', test 5K) y la **progresión de 8 semanas** (cuenta regresiva al 10K, en % vVO2/ritmo de carrera). OJO intensidad relativa: su '90%=10K=Z5' es para entrenado; en perfiles lentos re-ubicar el ritmo meta en SUS zonas. También cargado como macro de referencia en la app),
  **`magness-amateur-volumen-limitado`** (masterclass de Magness para AMATEURS con <50 millas/80 km semanales —
  cargada 2026-11-16: el coach lo marca como **EL SISTEMA QUE YA USA** con mejoras, y aplica a la MAYORÍA de sus
  atletas. Diagnóstico de 3 restricciones reales (lesión/tolerancia tisular · tiempo/estilo de vida · carga
  alostática) + cuello de botella (perfiles); base aeróbica con **regla 45-60' continuos** en 4-5 días + strides
  'feel-good-fast'; fase específica con **sub-umbral 2.3-3.0 mmol = base Z3-Z4** (dosis 15→25-30', ≤2/sem) y
  **velocidad moderada fraccionada de Igloi** (6-7/10, 'corto antes que largo'); proporción aeróbico:velocidad por
  distancia (milla 1:1 · 5-10K 2:1 · media/maratón 3:1-5:1); crítica a la tirada larga en distancias cortas; **ciclos
  móviles de 10-14 días** con 2 estímulos de calidad; afinamiento 4-6 sem (8-9/10, 2-3 sesiones) + combos; caso real
  milla 4:43 con carrito; 4 principios rectores (no hacer estupideces, idiot-proofing, consistencia>heroísmo, cálculo
  individual). Trae mapeo al modelo base y cómo aplicarlo al programar/renovar recreacionales. Cruza con
  microciclos-recreativos + corpus noruego (sub-umbral)),
  **`noruego-una-sesion-diaria-macrociclos`** (GUÍA PRÁCTICA DE PROGRAMACIÓN del coach, NO una fuente de evidencia —
  es el "CÓMO" bajar el corpus noruego a la práctica para amateurs de **1 sesión diaria, 4-6 días/sem**; cargada
  2026-11-19). Adapta el doble umbral de élite a 1 sesión/día (el doble umbral desaparece → **umbral simple 2×/sem**,
  subumbral @2-3 mmol, intervalos, 1 "elemento X"/sem). Trae: los 7 estímulos + tabla de intensidad por zona
  (lactato/%FCmáx/RPE/ritmo/habla) + reglas con y sin lactámetro (incl. ajuste de ritmo por duración del intervalo);
  **plantillas de microciclo 4/5/6 días** (Umbral A largos + Umbral B cortos + X + tirada larga) con límites
  (20-40 min en umbral/sesión, 48-72h entre umbrales, ≥75-80% fácil); y **MACROCICLOS COMPLETOS por distancia listos
  para armar el plan: 5K-10K (18 sem), 21K (18 sem), 42K (22 sem)** con la dosis fase por fase (general→específica→
  competitiva→transición) + cómo evoluciona + ajuste por nº de días + catálogo de sesiones por distancia + semáforo de
  Bakken para decidir la carga del día + qué datos mirar por sesión. Marca explícitamente qué es documentado vs
  inferencia del coach. **Regla de uso:** usar este doc como MANUAL DE APLICACIÓN al programar/renovar; citar la
  EVIDENCIA desde las fuentes originales (Casado/Haugen/Tønnessen/Bakken), no desde acá.),
  **`noruego-sistema`** (SISTEMA NORUEGO / doble umbral — microciclo semanal de Bakken/SISU + sesiones por zona
  del paper PMC11560996, **en FORMATO TIEMPO** por pedido del coach: dosis universal por tiempo, distancia = ajuste
  secundario. Trae mapeo zonas noruegas→modelo base (su 'threshold' Z3 = base Z3-Z4 sub-umbral), tabla de parámetros
  en tiempo por zona —AWD, dur. intervalo, nº reps, recuperación, ratio work:rest—, el microciclo doble-umbral de 7
  días + opciones del sábado + sesión X por distancia, y el catálogo de sesiones ya nombrado para la librería ET).
  **`microciclos-recreativos`** (microciclos de 4 días POR FASE para corredores recreacionales, diseñados con el coach
  2026-10-28, cruzando Magness + Roces + Noruego, en el modelo base + librería NOR: **Base** (énfasis umbral+aeróbico,
  mantenimiento de un toque de VO2 vía HIIT corto en cuesta, apoyo velocidad pura; distinción cuestas explosivas
  alácticas vs HIIT corto en cuesta vs ondulado) → **Prep. especial/Precompetición** (entra VO2) → **Competición**
  (entra tolerancia/ritmo de carrera, mini-tapers; Z7 solo avanzado 5-10K) → **Transición**. Jerarquía énfasis
  (progresa) vs mantenimiento (dosis fija), progresión por duración/pausa no por ritmo, cuidados osteoarticulares).
  **`magness-umbral-lactato`** (masterclass de Steve Magness sobre el UMBRAL DE LACTATO, de YouTube — guía cargada
  2026-10-29: lactato=combustible (lactate shuttle), MLSS y falsa precisión del lab (±5-10 s/milla), el ESPECTRO del
  umbral mapeado al modelo base (Steady/maratón→Z3 · Sub-umbral noruego→Z3-Z4 · Umbral estricto Daniels→Z4 · Super-
  umbral/CV Canova→Z5), los métodos (tempo continuo Daniels · fraccionado sub-umbral noruego = NOR Z3-4 · volumen
  histórico Lydiard/Peters/Clarke · CV · alternancias de Canova), **PUSH vs PULL** y el **diagnóstico de estancamiento**
  (si abusó de push→pasar a pull y viceversa; aplica al caso 'estancada' tipo Bárbara), programación por distancia y
  el framework de decisión del entrenador).
  **`koens-metodo`** (método de **Grete Koens**, entrenadora neerlandesa de pista/medio fondo — de su web `gretekoens.nl/de-methode/`,
  cargado 2026-12-12: NO es paper, es su VISIÓN. Umbral = factor más prestacional (1500m-maratón) → (sub)umbral **2x/sem TODO
  el año**, bien dosificado y ESPACIADO (martes/sábado, por glucógeno) — umbral SIMPLE, no doble (se diferencia del noruego).
  **Evita la ZONA GRIS** (Z2-Z3 tempo medio: mucha fatiga, poco rendimiento) y el **hype del HIIT/VO2máx** (intervalos EXTENSIVOS,
  no intensivos). **Velocidad de carrera TODO el año y extensiva**: reps cortas 100-400m a ritmo de carrera (400≈10K/Z4-Z5 ·
  300≈5-3K/Z5 · 200≈3-2K/Z6) con pausa ≤1' (15-45\") + sprint semanal (Z7-Z8). Específico ENTRA TARDE y gradual (intensificar
  corto 2-3 sem → 1 intervalo largo tipo 5-6x1000@5K, 10-14 días pre-carrera); competir = estímulo intenso. Individualización
  total ('la método Grete no existe'). Mapeado al modelo base. Útil para pista/medio fondo y el caso 'polarizar sin zona gris'
  tipo Bárbara; para recreacionales bajar frecuencias (cruzar con magness-amateur + microciclos-recreativos)).
  **`noruego-bakken-ama`** (AMA de Reddit del PROPIO **Marius Bakken** — fuente autoritativa, solo sus respuestas,
  cargada 2026-10-31: los **6 pilares** del sistema, consejo central para aficionados (entrenás los PROCESOS internos,
  no el ritmo), sub-umbral + Golden Zone conservadora (ante dudas ajustar A LA BAJA), **45/15** (20-30 reps, cómo
  introducirlo gradual), **doble umbral** (tarde+mañana NO equivale; separación máx ~12h), **TONO MUSCULAR** en
  profundidad (pasivo/reposo, medible, estudio Nike 2025 PMC12174218, test de escaleras, normaliza en 3-4 días),
  periodización plana vs natural (guiar por VFC/escaleras no calendario), cuestas/economía/fuerza, fibras rápidas
  (protocolo de prueba 4 sem), maratón (período específico 12→4 sem, taper manteniendo frecuencia), y cuándo cambiar
  el estímulo. Su 'sub-umbral controlado' = base Z3-Z4).
  **`noruego-best-practice`** (paper Sandbakk/Tønnessen/Seiler/Haugen 2025, *Sports Med Open*, doi 10.1186/s40798-025-00848-3 —
  12 entrenadores noruegos de élite olímpica: periodización tradicional volumen→específico, calidad de sesión + control
  sistemático carga-recuperación, 2-3 días clave/sem, datos + mentalidad experimental; da la FILOSOFÍA de mejores prácticas).
  **`noruego-ingebrigtsen-tjelta`** (paper Tjelta 2019, *Int J Sports Sci Coach* 14(5):694-700, doi 10.1177/1747954119872321 —
  caso de los hermanos **Ingebrigtsen** (Henrik/Filip/Jakob): fuente PRIMARIA del método. 140-160 km/sem, 13-14 sesiones,
  23-25% en/por encima de umbral, mayoría como umbral fraccionado controlado por LACTATO; umbral ≈ ritmo de ~1 h ≈ HM; reps
  cortas con pausa corta a ritmo 5-10K al MISMO costo metabólico (densidad); progresión por volumen gradual + aeróbico primero.
  **OJO:** usa escala de 5 zonas lactato/FC propia donde su 'Z2 umbral' = base Z3-Z4 — el JSON trae el mapeo a modelo base).
  **`noruego-ingebrigtsen-2013-longitudinal`** (paper Tjelta 2013, *Int J Appl Sports Sci* 25(1):11-18 — estudio LONGITUDINAL
  de 5 temporadas de **Henrik Ingebrigtsen 17→21 años**: la fuente más detallada del linaje y la que **documenta el doble
  umbral ya en 2012** (AM 5×6' + PM 12×1000/25×400, 2 días/sem). Progresión 100→156 km, 80:20 que sube a 33% de calidad desde
  los 19 SIN subir intensidad; VO2máx 84.4, vAT 18.2 km/h, mejor economía de 34 élites noruegos. **Razonamiento central:**
  el umbral controlado permite tolerar carga alta en CADA sesión — más intensidad habría dado sobreentrenamiento (el 'por qué'
  del piso de zona). Mismo mapeo de su escala al base).
  **`noruego-enoksen-distribucion`** (paper Enoksen/Tjelta/Tjelta 2011, *Int J Sports Sci Coach* 6(2):273-293 — 6 élites
  noruegos, 3 pista + 3 MARATÓN, varones y mujeres, incluido **Marius Bakken**. La fuente MÁS útil del corpus: trae la
  **escala de 7 zonas** (ritmo+lactato+FC, la que mejor mapea al modelo base) y el **ancla citable del umbral = 80-87% VO2máx
  / 82-92% FCmáx / 3-4.5 mmol** (responde la pregunta del %vVO2máx). Incluye la **transformación de Bakken** (bajo vol/alta
  int → alto vol/umbral: vAT 16.3→19.3 km/h, 5000 14:45→13:22) y el caso de individualizar volumen (runner F mejoró bajándolo).
  Mapeo de su escala al base en el JSON).
  **`noruego-lgtit-casado`** (paper Casado/Foster/**Bakken**/Tjelta 2023, *IJERPH* 20(5):3782, doi 10.3390/ijerph20053782 —
  **LA PIEZA CENTRAL del corpus**, co-escrito por el propio Bakken: define el **LGTIT** (entrenamiento de umbral GUIADO POR
  LACTATO/carga interna, no por ritmo). Trae: (1) escala de 6 zonas con **%vVO2máx** → ancla citable **umbral Z4 = 84-88%
  vVO2máx** (10K/medio, 3.5-4.5 mmol) y **sub-umbral = 80-84%** (maratón, 2-3.5 mmol); (2) la **ciencia de fatiga del LT2**
  (Burnley: 3-5× más fatiga apenas por encima = el 'por qué' duro del piso de zona); (3) **progresión = más velocidad a IGUAL
  lactato/FC**, no más dureza (encaja con el recálculo de zonas de ET); (4) el **microciclo de Bakken con targets de lactato**
  por sesión (umbral largo @2.5 · corto @3.5 · cuestas @8); periodización piramidal→polarizada, fondo ≤21 km. Linaje Bakken→
  Gjert→hermanos + Blummenfelt. Salvedad: review observacional, individualizar zonas).
  **`noruego-juniors-tjelta-enoksen`** (paper Tjelta/Enoksen 2010, *Int J Sports Sci Coach* 5(2):193-203 — 4 juniors noruegos
  (incl. Henrik Ingebrigtsen de 17a) 2º por equipos en el Europeo de Cross 2008. El ángulo de DESARROLLO/JUVENILES: 132 km/sem
  ya de junior con poca edad de entrenamiento, ~80/20, y **CERO anaeróbico en período base** (la intensidad anaeróbica entra
  solo en competencia) → regla de progresión para jóvenes/base. VO2máx 79.2. Reafirma el ancla umbral = 85% VO2máx / 82-92% FCmáx).
  **`noruego-doble-umbral-review`** (revisión sistemática Kelemen/Benczenleitner/Tóth 2024, *Sci J Sport Perf* 3(1):38-46,
  doi 10.55860/NBXV4075 — **es el paper del "método de doble umbral"** que el coach buscaba: 7 estudios, n=13 élite noruega.
  120-180 km/sem, 75-80% baja intensidad, 15-20% umbral (30-40 km), 1-2 sesiones/sem de alta; el **día de doble umbral**
  (AM largo <2.5 mmol ≈maratón · PM corto <3.5 mmol 5-10K) + **semana modelo de Kalle Berglund** + sesión de cuestas sábado
  @8 mmol = 'Sesión X'. Anclas de lactato operativas para fijar el 'piso de zona'. Mismo mapeo de zonas al base).
  **`noruego-catalogo-sesiones`** (catálogo de sesiones noruegas por zona para la librería de ET, **SOLO running** — **v2
  refinada 2026-11-12** tras releer todo el corpus): carpetas `NOR - Long run (Z1-Z2)` · `NOR - Tempo (Z3)` · `NOR - Umbral
  (Z4)` · `NOR - Supraumbral (Z5)` · `NOR - VO2max (Z6)` · `NOR - Glucolítico (Z7)`; bloques **configurados por ZONA** (ET
  auto-calcula el ritmo → no hay que ajustar) + dosis en tiempo. La v2 agrega: **anclas lactato/%FCmáx/%vVO2máx por zona**
  (umbral Z4=84-88% vVO2máx @3.5 · Tempo Z3=80-84% @2.5), **targets de lactato por sesión** (AM@2.5 / PM@3.5 / cuestas@8),
  **principio de progresión** (más velocidad a IGUAL lactato → ET lo hace solo al recalcular zonas), la **ciencia de fatiga
  del LT2** (3-5× más fatiga apenas arriba = el porqué del piso), **distribución 75-80/15-20 + fondo ≤21 km + base sin
  anaeróbico**, **periodización piramidal→polarizada**, **intro gradual del 45/15** (3 pasos) y **monitoreo de tono muscular**
  (test de escaleras, normaliza 3-4 días). Entregado como HTML (`nor-catalogo-v2.html`) y guardado para reusar al programar.
  **OJO (corrección 2026-11-12):** ET calcula el ritmo desde las zonas que carga el coach, pero **NO actualiza las zonas solo**
  al mejorar el atleta → el coach **testea y recarga los valores a mano**.
  **`protocolos-testeo-zonas`** (cómo fijar/actualizar las zonas en ET — creado 2026-11-12): **vVO2máx/MAS** (test de 5'
  actual · 6' · **VAMEVAL** recomendado, incremental +0.5 km/h/min · UMTT) y **umbral vLT2** (derivar a 84-88% vVO2máx ·
  **test de lactato por escalones** = gold noruego LT1~2/LT2~4 mmol · **Critical Speed** con 2-3 TT sin sangre · TT de 30'
  de Friel). Validación en sesión midiendo lactato (@2.5/@3.5). Re-test cada meso/4-6 sem o ante la señal de progresión.
  Recomendación: camino mínimo = VAMEVAL+% ; gold = lactámetro (escalones) + VAMEVAL.
  **Ampliación v2.1 (2026-11-12):** el catálogo suma `especificos_por_distancia` (sesiones a RITMO DE CARRERA del período
  competitivo: 5K≈Z5-Z6, 10K≈Z5, HM≈Z4, Maratón≈Z3 — ej. 10K 6-8×1000/3-4×2000 @10K), `descripciones_libreria_por_zona`
  (texto corto para pegar en la DESCRIPCIÓN de cada carpeta ET: para qué · **dato #1 a mirar** · RPE esperado (sRPE 1-10 +
  Borg) · sensaciones a reportar · comportamiento de FC · **decisión p/ próxima sesión**), y `datos_ET_por_sesion` (mapa
  priorizado: mirar SIEMPRE sRPE + comentario + ritmo real por lap vs objetivo + FC por lap; el resto solo ante bandera).
  Para **asesorar en cualquier situación**: basarse en Magness + Juan del Campo + Roces + Noruego (+ AMA de Bakken + best-practice),
  expresado SIEMPRE en el modelo base. (El coach irá sumando más guías —YouTube de Magness, etc.— a `data/`.)
- **ORIGINALES de la base en Drive (pedido coach 2026-11-19):** además de la extracción a `data/*.json`, los documentos
  ORIGINALES (PDF/Excel que el coach sube) se guardan **en su formato original** en la carpeta de Drive
  **"Base de datos — Metodología (originales)"** (`1L64OnJGjdc1dLXJ5hgLuXKejJX_6Y9b7`) para acceso de 1 clic. Regla:
  **cada doc que el coach suba → (1) subir el ORIGINAL a esa carpeta + (2) extraer a `data/`.** Subida confiable:
  `create_file` con `base64Content` = **referencia** `sha256:<hash>:<ruta ABSOLUTA>` (NO base64 pegado — corrompe >10 KB).
  OJO: la ruta de `/root/.claude/uploads/...` NO es referenciable → copiar antes al scratchpad y referenciar esa copia;
  `contentMimeType: application/pdf` + `disableConversionToGoogleType: true`. Ya está el manual noruego de 1 sesión diaria.
  (Hay también una `report/Biblioteca-Metodologia.html` = índice buscable que renderiza data/ legible, `generator/biblioteca-html.js`,
  pero el coach quiere el ORIGINAL → Drive manda.) Los sources viejos (papers/masterclasses de sesiones previas) NO tienen
  su archivo original disponible; muchos `data/` traen el DOI/link al paper; el coach puede re-soltar el original en la carpeta.
- **Librería (bookshop) de ET — NO editable por API** (solo lectura: `bookshops_list`/`folder_bookshops_list`; la
  única escritura del proyecto es marcar leído). Crear/renombrar/configurar sesiones de la librería se hace desde la
  **app de ET** (el asistente entrega el catálogo ya nombrado + lo guarda en `data/`). **Nomenclatura acordada
  (2026-10-28):** `NOR` (prefijo del sistema) + **zona del modelo base** + **dosis en tiempo** → ordena alfabético y
  agrupa por zona. Ej.: `NOR Z3-4 Umbral · 3×10'/90"`. El coach tenía 16 plantillas de Z1 (cada 5', 30-105') en una
  sola carpeta "Sesiones de entrenamiento - Noruegas" → **colapsar a 3-4 canónicas** y ajustar duración al soltarlas.

### FOCO MENSUAL — capa de DECISIÓN de la renovación en la app (decisión coach 2026-12-27)
El perfil de cada atleta en la app de Planificación (artifact `Mmivm5LaqsA6HZ7yjv7TEg`) se trabaja en **Foco mensual**
(meses en columnas, filas = foco) en vez de la grilla semanal (que queda como toggle "Grilla semanal", por navegador).
Reparto: **app = decidir · ET = ejecutar** (flujo de 2 pantallas, meta 15-20 renovaciones en 2 h).
- **CADA COLUMNA = UNA RENOVACIÓN COMPLETA (coach 2026-12-28):** la columna es el mesociclo que se PLANIFICA; adentro va la
  ejecución del mes ANTERIOR + el análisis + la propuesta. Ej.: renovando a fin de diciembre → columna **Ene 2027** = ejecución de
  diciembre + Observaciones (análisis del asistente) + objetivo/volúmenes/microciclo/progresiones de enero. La app resalta
  "· a renovar" (mes de hoy+10 días), abre en esa columna y siempre deja ≥2 columnas a la vista. Todo centrado y al medio;
  rótulos y secciones más grandes que los datos.
- **QUIÉN COMPLETA QUÉ (coach 2026-12-28 — "la planificación para adelante la hago yo"):**
  · **Automático (script):** Competencias (también las nuevas que detecte) + toda EJECUCIÓN ANTERIOR (Volumen · Sesiones de
    referencia · Comentarios del atleta). **Observaciones = el análisis del asistente** (prop, corto, sin repetir lo que ya está
    en Sesiones de referencia: solo la LECTURA y la decisión, con fuente).
  · **Coach:** Tipo de mesociclo + TODO el MESOCICLO SIGUIENTE. Esas celdas quedan VACÍAS.
  · **Sugerencias del asistente** para Objetivo · Volúmenes · Microciclo · Tipos (progresiones) · Plantilla ET van en
    `plans/<key>.foco.rec = {ym:{fila:texto}}` (NO en cells): la app las muestra EN GRIS dentro de la celda vacía con un botón
    **"usar"** que la copia; cuando el coach escribe algo, la sugerencia desaparece. En `foco-propuestas.json` esas claves se
    escriben igual; el script las manda a `rec` (y borra mis celdas viejas de esas filas).
- **Estilo (coach 2026-12-28, Newport + su planilla):** minimalista: sin fondos de color en rótulos ni celdas, UN acento (rojo,
  `--flab`) para rótulos y encabezados en mayúscula (ENERO, FEBRERO…), secciones en una banda gris tenue, ⚠ en el mismo acento.
  Letra: encabezados y columna 1 a 15 px, datos a 14 px, sugerencias 13 px gris. Contenido corto como sus casilleros
  ("30-40k", "PRIORIZAR UMBRAL Y LARGO Z2", "8K SANFORD"); Volumen = `66 k/sem (prog 74) · 89%` + `Sem: 70 · 68 · 50 · 78`;
  Sesiones de referencia = máx 6 líneas (★ + ⚠ + claves/HIT) + "+N sesiones más sin observaciones".
- **Estructura (definida por el coach 2026-12-28; la columna = el MESOCICLO, rotulado con el mes):**
  **OBJETIVOS Y ORGANIZACIÓN MACRO** → Competencias · Tipo de mesociclo (ej. "Específica precompetitiva (+ 4K race)").
  **EJECUCIÓN ANTERIOR** → Volumen semanal ejecutado vs programado · Sesiones de referencia · Comentarios del atleta · Observaciones (coach).
  **MESOCICLO SIGUIENTE** → Objetivo prioritario (intensidad/énfasis en una frase, ej. "resistencia a ritmo 10K y mantener umbral";
  ahí va el ritmo meta) · Volúmenes semanales · Microciclo típico propuesto (7 o 14 días: SOLO la estructura Lu…Do, sin dosis) ·
  Tipos de entrenamiento = las PROGRESIONES del mes por tipo (ej. "10K pace (Z5): 10×800 → 6×1000 → 4×1500 → 3×2000";
  "Umbral: 5×5' → 6×5' → 4×8' → 3×10'") · Plantilla ET a cargar.
  Ya NO existen: Alertas, Estado, Valoraciones, Mesociclo/mes, Ritmo meta, Intensidad, Taper (el script borra esas celdas si eran
  suyas). Cada aviso vive en la fila de su dato: ⚠ sesión → Sesiones de referencia (rojo); ★ esfuerzo a tope, tests, FC máx y último
  test → Sesiones de referencia; ⚠ adherencia → Volumen; estado del form, ⚠ molestia/dolor → Comentarios del atleta; taper → Tipo +
  Volúmenes + Tipos. Las renovaciones viejas quedan al FINAL de la ficha como "Historial de renovaciones" (cerrado).
- **Modelo:** `plans/<key>.foco = {meses:["YYYY-MM"], cells:{ym:{fila:texto}}, auto:{"ym|fila":"auto"|"prop"}, updated}`.
  Celda `auto` = dato extraído (celeste) · `prop` = propuesta del asistente (ámbar) · sin marca = del coach (blanco).
  Editar una celda le saca la marca → pasa a ser del coach y el script **nunca la pisa**.
- **Flujo:** (1) form con ventana **35 días** (`node build-form-responses.js <csv> 35`; la de 14 suele dar 0 a fin de mes) →
  (2) `node renewal.js <ids>` → (3) volcar la ficha de la app (ArtifactData get `plans/<key>` con out_dir) →
  (4) escribir `report/foco-propuestas.json` = `{<nombre_norm>:{meses:{"YYYY-MM":{meso,tipo,ritmo,volObj,intensidad,tipos,taper,plantilla}}}}`
  (lo ESCRIBE EL ASISTENTE razonando y citando fuente, §0.1 — el script no decide) → (5)
  `node generator/foco-mensual.js <planIds> --plans-dir <volcado> --roster <meta/roster.json>` → `report/foco-<key>.json` →
  (6) ArtifactData `update` de `plans/<key>` con ese archivo (**pinneado** a la versión leída) → avisar al coach que **recargue**.
- **Qué autocompleta** (mes ejecutado = microciclos que arrancaron ≤31 días atrás): volumen por semana prog→ejec (km de
  reloj + km manuales sin reloj; "s/d" si entrenó sin km) + adherencia; sesiones de referencia (HIT/ThT/clave/fondo/test):
  reps prog vs ejec (si las vueltas superan 1,3× las reps = **autolap**, no se cuentan como reps), ritmos por rep desde
  `avg_speed` (sin pausas >8'/km ni recuperos: solo vueltas dentro del rango de la zona −25"/+15"), tendencia de ritmo entre
  reps (cayó/se mantuvo/se aceleró) y de FC (`hrSeq` por rep en `lib/session-blocks.js`: ascendente ≥+5 / estable / descendente),
  sRPE (solo si lo cargó), comentario; valoraciones (laps candidatas del test "confirmar cuál es", FC máx registrada del mes,
  último test con resultado); estado del form con semáforo (energía/motivación ≤5 🔴, ≤7 🟡); comentarios del form
  (Cambios/Molestias/Carreras/Motivación/Nota); competencias por mes (comp[] de la ficha + fechas de Objetivos); plantilla
  de librería que venía (`libMeso`).
- **Alertas automáticas:** dolor activo · molestia en el form · corrió POR ENCIMA de la zona (mediana > 5" más rápida que el
  techo) · reps incompletas (≤80% → no progresar dosis) · sRPE ≤ prog−2 en calidad (quedó corto) · **FIT sin ninguna vuelta en
  la zona** (¿FIT mal vinculado/rodaje o no hizo el estímulo?) · FIT de 1 vuelta (la media no refleja bloques) · calidad sin
  FIT ni ritmos · adherencia <60% (confirmar falta de REGISTRO) · estado en rojo.
- Probado headless con datos reales (Valentina, Gianluca) a 960 y 1366 px: abre mostrando el mes ejecutado + los 2 siguientes.
- **EXTRACCIÓN = ESTÁNDAR APROBADO (coach 2026-12-27: "EXCELENTE, mantené exactamente el mismo trabajo"):** en TODA extracción
  futura (Foco, renovación, feedback) mantener el mismo nivel: laps por rep desde `avg_speed`, reps prog vs ejec, sRPE prog vs ejec,
  tendencia de ritmo y de FC entre reps, pausas fuera, alertas de zona/FIT mal vinculado. No simplificar.
- **ESFUERZOS A TOPE NO PROGRAMADOS = marca de referencia (coach 2026-12-27, caso Gianluca 4K 19/12 a 3:47 dentro de una
  "Base"):** el script los detecta solo en CUALQUIER sesión (aunque sea de base o una actividad suelta): tramo continuo ≥2 km de
  vueltas ≥0,4 km, ≥20"/km más rápido que el techo de la zona programada (sin zona: más rápido que el techo de Z4 del mes) y FC
  máx ≥95% de la máx del mes. Sale ★ primero en Alertas, en Sesiones de referencia y en Valoraciones, con **equivalencias VDOT
  (Daniels `daniels-sistema`) a 5K/10K** para leer el ritmo meta. Cargarlo como marca en la ficha (PRs) tras confirmarlo con el coach.
- **FECHA DE FIT EN UTC (fix 2026-12-27):** ET guarda `session_date` en UTC → una corrida nocturna (después de las 21 h AR) caía
  al día siguiente. `SB.localDay()` (lib/session-blocks.js) la pasa a hora argentina (env `ET_TZ` para otra zona); lo usan
  renewal.js y el cross-day del feedback.
- **RELOJ QUE PARTE LA SALIDA EN VARIOS ARCHIVOS (fix 2026-12-27):** entrada en calor + carrera/test + vuelta a la calma = FITs
  distintos el mismo día; ET pega UNO solo. Antes, el resto se descartaba como "ya representado" y se perdía el esfuerzo clave.
  Ahora solo se descarta si la distancia coincide (±25%) con el FIT ya pegado; si no, sigue al emparejamiento cross-day o queda
  como fila "(actividad sin sesión programada)".
- **FORMATO COMPACTO (regla fija, coach 2026-12-28: "con pocas palabras entender qué estoy viendo", todo de un pantallazo):**
  cada celda en POCAS palabras, como las planillas del coach. Sesión de referencia = UNA línea: `fecha título · reps ejec/prog ·
  ritmo mediano · acelera/parejo/cae · FC deriva/estable/baja · sRPE` + `— motivo` si hay ⚠ (el detalle por lap se CALCULA igual,
  no se vuelca). No ejecutadas = una sola línea al final. Volumen = 2 líneas (`prog → ejec km (%) · prom/sem · adh` + semanas).
  Propuestas cortas: Tipo tipo "Específica precompetitiva (+ 4K race)"; Ritmo meta 3 líneas cortas; Volumen objetivo
  `80 · 90 · 90 · 70 (4K)`; Microciclo = un día por renglón (`Lu Umbral A 3×10' Z3`) + fuente corta entre []. Las columnas de
  mes reparten todo el ancho de la pantalla (máx 3 visibles).
- **FORMULARIO SOLO SI TIENE ≤7 DÍAS (regla fija, coach 2026-12-28):** en Comentarios del atleta (y en cualquier análisis)
  se usa la respuesta del formulario SOLO si es de los últimos 7 días; más vieja se DESCARTA (casos Selva/Mariana: datos de un
  form del 25/11 aparecían como actuales). El script lo aplica solo (`buildFor`); el asistente tampoco cita forms viejos en sus análisis.
- **Volumen = POR SEMANA (coach 2026-12-28):** "Por semana (prog → ejec km): 30/11 20→18 · 07/12 20→14 …" + "Total mes: 79 → 60 km
  (76%) · sesiones 11/13 (85%)". Antes el total del mes aparecía primero y se leía como volumen semanal (Selva "79 km/sem" = falso).
- **CONCRETO, NO EXPLICATIVO (regla fija, coach 2026-12-28 — trabaja con DOS pantallas: app + ET):** cada casillero en palabras
  clave; demasiado detalle = demasiado esfuerzo cognitivo. Ej.: Tipo = `ESPECÍFICO`, no "período específico pre 10K con carrera
  de 4K, entonces…". Objetivo = `VO2/3K + umbral · meta 10K 3:52 (hoy 3:58)`. Observaciones = 2-4 líneas cortas (lectura +
  decisión + dato clave tipo "umbral a 15-19"/km del ritmo meta"), sin repetir lo que ya está en otra fila.
- **Sesiones de referencia POR SEMANA (coach 2026-12-28):** `Semana N (dd/mm):` + máx 3 sesiones `Sesión A) Título (dosis) (8/8 · 4:11 ·
  acelera · FC estable)`, elegidas por lo que vale analizar (★ esfuerzo a tope, ⚠, test/carrera, intensidad específica:
  umbral/HIIT/ritmo de carrera); lo que salió bien sin más → `✓ OK: …`; lo no hecho → `✗ No hizo: …`. Al final FC máx y último test.
- **SUGERENCIAS = UNA fila (coach 2026-12-28):** en MESOCICLO SIGUIENTE, la fila SUGERENCIAS junta OBJETIVO · VOLUMEN · MICROCICLO ·
  PROGRESIONES · PLANTILLA ET (reemplaza al "Historial de renovaciones", que ya no se muestra). Las filas Objetivo / Volúmenes /
  Microciclo / Tipos / Plantilla quedan VACÍAS para el coach (nada de texto gris adentro: evita borrar y sobrescribir).
- **Ficha abierta se actualiza sola (2026-12-28):** si los datos cambian afuera (el asistente carga la renovación) y el coach no
  está escribiendo, la ficha se refresca (onSnapshot compara con lo que hay en pantalla). Evita que una pestaña vieja muestre o
  guarde encima datos viejos. Igual conviene avisar "recargá".
- **Tabla:** anchos FIJOS (rótulos 190 px, meses 320 px), rótulos y encabezados en NEGRO y MAYÚSCULA; el único color es el rojo de ⚠.
- **FORMATO APROBADO de sesión de referencia (coach 2026-12-28, "este está mejor, bien" — ESTÁNDAR):** `⚠ 04/12 HIIT Corto 30/30 · 15 de 20 reps en zona · ritmo 5:14 · más rápido al final · FC sube — faltan 5 reps en zona (¿no las hizo o salieron fuera de ritmo?)`. Se condensa la CANTIDAD de líneas (máx 6: ★ + ⚠ + claves/HIT; el resto "+N sesiones más sin observaciones"), NO esta línea.
- **Sesiones de referencia en palabras (coach 2026-12-28):** "15 de 20 reps en zona" (no "15/20"), "ritmo 5:14", "más rápido al final /
  ritmo parejo / más lento al final" (tendencia del ritmo entre reps), "FC sube / estable / baja", y el ⚠ dice qué falta ("faltan 5
  reps en zona (¿no las hizo o salieron fuera de ritmo?)"). Las reps se cuentan por vueltas DENTRO del rango de la zona: una rep
  que no aparece puede ser no hecha, fuera de ritmo o no marcada en el reloj → por eso va como pregunta, no como afirmación.
- **GUARDADO — la base entrega los documentos CONGELADOS (bug 2026-12-28, grave):** desde que existe el Foco, la app modificaba la copia superficial de `foco.cells[mes]` (objeto congelado) → TODO guardado de esas fichas fallaba en silencio ("Sin guardar") y las ediciones del coach se perdían; también Pagos y agregar corredor. Fix: `thawDB` envuelve la base y toda lectura sale como copia profunda editable (`deepCopy`). REGLA: nunca mutar `snap.data()`; antes de cambiar algo de la app, probar headless con datos CONGELADOS (Object.freeze profundo) que la edición llegue a `set`.
- **GUARDADO COMBINADO (fix 2026-12-28):** con la ficha abierta y editando, la app no se refresca sola; antes, al guardar escribía su copia vieja y PISABA lo que el asistente cargó afuera (caso Agustina, Sugerencias de Enero). Ahora `mergeFoco` combina 3 vías al guardar: celda que el coach no tocó y que cambió afuera → se toma la de afuera (y se actualiza en pantalla). Igual: después de escribir en una ficha, pedir al coach que recargue si tenía una pestaña vieja.
- **ADHERENCIA = HASTA LA FECHA DE RENOVACIÓN (regla fija, coach 2026-12-29):** si se renueva antes de que venza el plan, la semana en curso todavía no se pudo completar → NO se cuenta. Volumen y adherencia salen solo de las semanas CERRADAS antes de la fecha de renovación (`winC` en `foco-mensual.js`), y una sesión cuya fecha todavía no pasó nunca figura como "✗ No hizo". Aplica a toda renovación/informe.
- **PANEL DE SESIÓN (coach 2026-12-29):** en el Foco, cada `Sesión X)` / ítem de `✓ OK:` / `★ a tope` de "Sesiones de referencia"
  es un botón que abre un panel modal de esa sesión: Distancia·Duración·Ritmo/Potencia·FC·sRPE (prog vs real) · anillos PEDIDO VS
  REALIZADO (series en zona, tiempo, TSS, sRPE) · barras por vuelta (verde = en zona, ámbar = más rápido, gris = calor/pausa/fuera;
  ritmo en running, potencia o km/h en ciclismo) · CÓMO LLEGÓ (sueño, estrés y FC de reposo del día, de `get_micro.metrics_micro`
  = la carga diaria de Garmin a ET; **VFC NO la entrega ET**; FC reposo fuera de 30-100 = "dato dudoso") · SU SEMANA (TSS hecho/
  programado por día) + comentario del atleta. Generador: `node generator/session-panels.js <planIds> --roster <roster.json>
  [--account bike]` → `report/panels-<key>.json` → ArtifactData `set panels/<key>` (batch ≤50). MISMAS reglas de reps que
  foco-mensual (workTarget/workReps) para que el panel y la línea digan lo mismo. Correr DESPUÉS de foco-mensual (lee
  `report/foco-<key>.json` para los ★ a tope en sesiones de base y confirma cuál sesión por el tramo rápido). La app empareja por
  semana (dd/mm) + prefijo del título. Cobertura 1ª corrida: 106/106 sesiones.
- **CICLISTAS EN EL FOCO + PANEL (coach 2026-12-30):** `renewal.js <ids> --account bike` (ET_EMAIL2/ET_PASSWORD2 por env) →
  `foco-mensual.js` (detecta plan de bici por disciplina MTB/ruta/xco/xcm o bloques `bike`) → `session-panels.js --account bike`.
  Reglas bici: **volumen en HORAS** prog → ejec (+ km/sem como dato secundario), no en km; **reps = vueltas de la duración del
  bloque de reps de mayor zona** (tolerancia −30%/+50%: el tiempo total de la vuelta puede incluir pausa) con potencia ≥60% de la
  mayor (deja afuera calor/vuelta a la calma de duración parecida) → "4 de 4 reps · 171W · potencia pareja/sube/cae · FC …"
  (triangulación potencia+FC+sRPE, §0.1); FIT de 1 vuelta (Strava/iGPSPORT) → "duración · W med · FC" sin ⚠ por sesión + UNA nota
  al pie; ⚠ sRPE ≥ prog+3 = "más duro de lo pautado". En el panel, las reps van en verde y el resto en gris. Docs nuevos: el
  `foco-<key>.json` trae marcas `__delete__` → sacarlas antes de un `set` (solo valen en `update`).
- **RITMOS ESCRITOS EN EL FEEDBACK — cómo interpretarlos (coach 2026-12-31, casos Bautista / Sofía / Paola):**
  (1) **"1.606m/6'14"** = 1.606 METROS (punto = separador de miles AR), no 1,6 m → `parseLapDump` lo lee bien y muestra la
  distancia de la rep ("6:14 · 1,61K"). (2) **"Ritmo promedio 7'17"** = media de TODA la sesión (con caminatas/pausas) → NO es
  una rep; se descarta si hay ≥2 ritmos más (si es el único dato, como "2,47 km ritmo prom 6'36" en un continuo, se usa).
  (3) **Rótulos "Bloque N: …"** (Sofía: "Bloque 1: 1'T x 3'C x2 / 1- 6'17 / 2- 6'13 / Bloque 2: 1km x 2\" x4 / 1- …") y
  **"Reps Bloque N: 5:33 - 5:23 - …"** en la misma línea (Paola) → cada grupo va al bloque programado con su MISMO nº de reps
  (si no hay, en orden); la dosis del rótulo (1'30" de pausa) no es ritmo. (4) **Caminar-correr**: los bloques Z1 son la
  caminata → si los ritmos alcanzan justo para los tramos de trote (zona ≥2), van solo a esos (piramidal 5-1-2-3-2-1 = 6 ritmos).
  (5) **Zona por RPE** (CaCo sin rango de ritmo): igual se leen las reps y sus ritmos (sin juzgar "en zona"); el bloque principal =
  zona máxima (+ la inmediata si es ≥Z2); los previos más suaves (2×1' progresivos) y los bloques sin ritmo reportado de igual o
  menor zona no cuentan. (6) ≤4 reps → la línea muestra cada ritmo ("6:14 / 6:02"); más → la mediana. (7) Dos sesiones con el
  MISMO nombre en la semana se listan ambas con fecha ("CaCo 2.10 22/12 · CaCo 2.10 26/12") y cada una abre su panel.
  (8) La **semana EN CURSO** entra en Sesiones de referencia (lo ya hecho); volumen/adherencia siguen solo con semanas cerradas.
  (9) Planes POR TIEMPO (CaCo) → volumen en minutos/horas. (10) `renewal.js` cubre siempre las últimas ~5 semanas (si el meso
  actual arrancó hace menos, suma los anteriores).
- **COMENTARIOS DEL ATLETA = TEXTO COMPLETO (regla fija, coach 2026-12-31):** las respuestas del formulario (Cambios, Carreras,
  Nota, Molestia, estado) y los comentarios de sesión van ENTEROS, nunca cortados con "…" ("Cambios: Es invierno… (mañan…" no se
  entiende). `full()` en foco-mensual.js solo normaliza espacios. Lo compacto se logra eligiendo QUÉ mostrar, no cortando frases.
- **Inicio → ficha en un clic:** en "Renovaciones — agenda de la semana" y "Sin señal" el nombre del atleta abre su ficha.
- **RESPIRO VISUAL (regla fija, coach 2026-12-27, cognición Newport):** dentro de una celda, cada ítem (alerta, sesión, semana,
  test, comentario, párrafo de propuesta, sesión de librería) va separado por **una línea en blanco** (`SEP='\n\n'` en el script),
  para leer por bloques/sesión. Aplica también a las propuestas que escribe el asistente y a cualquier texto en la planificación.

### TRIAGE de renovaciones por ARQUETIPO (`generator/triage.js` + `make_triage_xlsx.py`)
Encarna el PRINCIPIO RECTOR (§0): trabajar por bloques, lo urgente primero, todo de un pantallazo.
- `node plans.js --report` → `report/plans-expiry-data.json` (vencidos + por vencer ≤7d).
  `node generator/triage.js` → `report/triage-data.json`. `python3 generator/make_triage_xlsx.py`
  → `report/Triage-Renovaciones.xlsx` (necesita `report/renewal-<planId>-data.json` de `node renewal.js <ids>`
  para las hojas de mesociclo). Correr renewal con los MISMOS plan_id de la lista de vencimientos.
- **7 arquetipos** (escalera de progresión): A0 primeros pasos (caminar/correr) · A1 consolidando al corredor ·
  A2 base/desarrollo · A3 10K (5-10K) · A4 21K · A5 42K/ultra/trail · A6 medio fondo/velocidad.
  Clasifica por la **disciplina oficial de ET** + el **`book_shop_template` del meso actual** (autoritativo),
  no por la distancia de una carrera lejana.
- **Detección de librería (clave):** `meso.book_shop_template` / `plan.book_shop_template` traen `name`,
  `folder_name` y `description` → dicen EXACTO con qué plantilla tuya entrenó este mes, el **próximo paso del
  roadmap** (Mesociclo N→N+1) y tu propio **filtro de decisión** (va como comentario en la celda).
- **Hoja TRIAGE:** una fila por atleta agrupada por arquetipo, **VENCIDOS primero**; columnas: urgencia · vence ·
  librería+roadmap · disciplina · vol prog · adherencia · **tendencia** (↑/↓, RIESGO de abandono comparando los
  2 mesos COMPLETOS) · feedback sí/no · molestia · próx. comp · **acción sugerida**
  (CUIDAR molestia · PEDIR FEEDBACK si ejecución 0 · AFINAR si comp ≤28d · MANTENER <50% · LISTO→progresar si
  ≥80% sin molestia con feedback · REVISAR). Cabecera con cantidad de atletas por arquetipo.
- **Una hoja por atleta = extracción del MESOCICLO del mes** (para no abrir ET sesión por sesión): tabla
  cronológica con tipo (LIT/ThT/HIT), prog→ejecutado, estado, **Dolor** (SÍ rojo / **Mejora** lila si
  `classifyPain==='improving'` / —), y el **feedback estructurado**:
  `Sens:` (sensaciones/dolor) · `Mod:` (qué modificó, si se detecta) · `Parc:` (parciales del estímulo;
  **descarta laps de pausa ≥10'/km**, excepto variable/progresivo/fartlek/ondulado/cuestas/pausa activa = `[var.]`;
  si no hay parciales reales → "sin parciales reportados").
- **Ritmo obj → real POR BLOQUE (FIT):** alineación lap↔bloque RESUELTA. Con dispositivo (`hasFit`) y estructura
  (`targets`), la columna de ritmo muestra cada bloque programado con su objetivo y las laps ejecutadas que caen
  dentro (por distancia acumulada), salteando las pausas intercaladas.
  - **El objetivo es una ZONA (rango), no un ritmo único:** se extrae el **rango de la zona** del bloque
    (`work.value.format` / `details`, ej. Z3 `6'03–5'18`) + el **nivel piso/mitad/techo** si el coach lo escribió
    en `work.notes` (ej. "Mitad a techo de zona…"). renewal.js expone `range`, `zoneName`, `notes`, `nivel` por target.
  - Ej.: `2K Tempo [obj Z3 6'03–5'18 · mitad-techo]: 5'33 5'32` / `5x400m Supraumbral [obj Z5 4'59–4'27]: 4'16 4'20 4'11 4'11 4'11` / `pausa 4'`.
  - Sin FIT/estructura → obj/real simple.
- **MOLESTIA vs MEJORA:** la acción CUIDAR y la columna Molestia usan sólo dolor **activo**; las menciones en
  **progresión** ("me molestó menos", "va cediendo") se muestran como **Mejora** (lila) y NO disparan CUIDAR ni
  bloquean LISTO→progresar. `classifyPain` (lib/endurance.js + endurance.js raíz, en sync) ahora detecta el
  comparativo de reducción DESPUÉS de la palabra de dolor, no sólo la negación antes.
- **Adherencia = sólo semanas REALIZADAS** (excluye sesiones futuras, fecha > hoy), igual que renewal.js.
- **Formato:** sin emojis, **todo centrado/medio, letra mínima 11**, alto de fila **ajustado al contenido** del
  feedback. Datos sensibles → `SendUserFile` (no Artifact).

## 4. Tarea programada

- Routine durable `Endurance — tabla de feedback (Lun–Vie)` (`trig_01NG5NSPkccbikqnNypUD8Wp`) —
  sesión nueva Lun–Vie **11:57 UTC (8:57 AR)** en `env_01DhayXXCk1WNRKQwpcp6SNe` (tiene ET_EMAIL/ET_PASSWORD).
- **Routine `Planificación — refresco Inicio (Lun–Vie)` (`trig_01LNzZZGceGRHMXrXXpFtZPX`)** — sesión nueva
  Lun–Vie **7:37 AR** (`CRON_TZ=America/Argentina/Buenos_Aires 37 7 * * 1-5`) en `env_01DhayXXCk1WNRKQwpcp6SNe`.
  Refresca el panel **Inicio** del artifact "Planificación de corredores" (`https://claude.ai/artifact/Mmivm5LaqsA6HZ7yjv7TEg`):
  clona el repo (rama `claude/endurance-tool-feedback-table-1gybwt`), corre **`node generator/inicio-snapshot.js --carry report/_cur`**
  y escribe con **ArtifactData** (batch, pinneado por versión) los 3 docs que lee Inicio: `meta/estado`
  (por cuenta: roster/activos/off/por_vencer/vencidos + fila Total), `meta/vencimientos` (vencidos + por vencer ≤7d),
  `meta/retention` (>7 días sin señal). **RUNNING se refresca en vivo** (ET_EMAIL/ET_PASSWORD del env); **CICLISMO
  NO está en el env a propósito (no hardcodear, repo público) → se ARRASTRA del volcado actual** (`--carry`, los ~5
  activos no cambian seguido). Para refrescar ciclismo en vivo: correr en sesión con `ET_EMAIL2`/`ET_PASSWORD2`
  (scratchpad `cyc.env`) seteadas y luego escribir los `report/inicio-*.json` al artifact. Los análisis de renovación
  (colección `renov`) y los perfiles los sigo escribiendo yo en sesión; la rutina SOLO toca `meta/estado|vencimientos|retention`.
- **NUNCA embeber código en el prompt como base64**: el clasificador de seguridad lo bloquea (con razón).
  La rutina **clona el repo público** `https://github.com/gianlucabalestreri1-ship-it/endurance-reports`
  (rama `main`) y corre el código legible: feedback diario + `plans.js --report --dossiers` +
  dossiers Excel + (solo lunes) `make_xlsx.py expiry`. Envía: Feedback siempre, Dossiers si hay,
  Vencimientos los lunes.
- **Push: DESBLOQUEADO (2026-10-12)** tras instalar/reconectar la Claude GitHub App. Rama de trabajo
  `claude/endurance-tool-feedback-table-1gybwt`. `git push -u origin <rama>` funciona desde la sesión.
  (Histórico: antes daba 403 read-only y el usuario subía a mano.) `report/` está en `.gitignore` (datos sensibles).
  `endurance.js` va DENTRO de `lib/`; se mantienen en sync `lib/endurance.js` y `endurance.js` raíz.
- En `SendUserFile` de las rutinas: no forzar `status:"proactive"` (dio InputValidationError en
  el entorno de la rutina); indicar "usá un status válido según el schema".

## 5. Optimizaciones / notas para la próxima corrida

- Usar **API HTTP pura** (ya). Nada de Playwright salvo exploración.
- `list_web_notification` devuelve 200 items; hoy cubre las 169 sin leer. Si alguna vez
  las sin-leer superan 200, agregar paginación en `args`.
- `node` está en `/opt/node22/bin/node`. `openpyxl` puede no estar preinstalado → `pip install -q openpyxl`.
- Recalc de LibreOffice se cuelga en este entorno → mantener el Excel **sin fórmulas** (valores literales).
