/*
 * DIMACO · Servidor de las Estaciones de piso (TM-2P y Doblez) · Cloudflare Worker
 * ------------------------------------------------------------------------------
 * Guarda la llave de Katana para que nunca viaje a la tablet ni al teléfono.
 *
 * Variables (Settings → Variables and Secrets del Worker):
 *   KATANA_API_KEY  (secreto)  llave de API de Katana
 *   CODIGO_TABLET   (secreto)  código del iPad de la Estación TM-2P (6 a 10 dígitos)
 *   CODIGO_DOBLEZ   (secreto)  código del teléfono de la Estación Doblez (6 a 10 dígitos)
 *   CODIGO_LASER    (secreto)  código del teléfono de la Estación Láser y Router (6 a 10 dígitos)
 *   CODIGO_LIMPIEZA (secreto)  código del teléfono de la Estación Limpieza & SQA (Cynthia) (6 a 10 dígitos)
 *   CODIGO_HABILITADO (secreto) código del teléfono de la Estación Habilitado (Corte Sierra, racks)
 *   CODIGO_CORTE    (secreto)  código del teléfono de la Estación Corte (Corte Mafesa)
 *   CODIGO_PINTURA  (secreto)  código del teléfono de la Estación Pintura
 *   CODIGO_VESTIDO  (secreto)  código del teléfono de la Estación Rotulado y Vestido
 *   CODIGO_ARMADO1  (secreto)  código del teléfono de la Estación Armado y Soldadura 1
 *   CODIGO_TALADRO  (secreto)  código del teléfono de la Estación Taladro (MAFESA)
 *   CODIGO_M65      (secreto)  código del equipo de la Estación M65 (MAFESA · 16-oct-2026, 1er SKU 37A9755-0004 / MO-422)
 *   PINES           (secreto)  ya no se usa: desde el 12-oct-2026 la TM-2P no pide operador ni PIN (se puede borrar)
 *   ORIGEN          (texto)    https://moisespena-web.github.io   (opcional)
 *
 *   DROPBOX_URL     (secreto)  link compartido de la carpeta Dropbox "Dimaco/Tablero TV" (el mismo que usa GitHub)
 *
 * 14-oct-2026 (HOYPZ): GET /tablero trae datos.hoyPz = piezas procesadas HOY por estación (KV hoy:AAAA-MM-DD).
 *
 * Rutas:  GET /estado · GET /operadores · GET /cola · POST /pin · POST /evento
 *         GET /tablero (público: programa + estado real de Katana) · GET /tablero/aviso
 *         GET /tablero/racks/aviso (16-oct-2026: aviso de la TV RACKS, archivos racksaviso-*.json; 404 si no hay)
 *
 * Qué escribe en Katana (solo en la operación cuyo Resource es el de la estación):
 *   start      → IN_PROGRESS + operador asignado
 *   pausa/fin  → PAUSED + avance en las notas de la MO (regla de avance parcial):
 *                "TM-2P (CNC SLT): Emiliano 30/142 (01/10/2026) · 1 h 05 min 12 s"
 *                (Katana solo acepta total_actual_time cuando la operación está COMPLETED)
 *   completar  → COMPLETED + total_actual_time (tiempo acumulado) + completed_by
 *   Nunca cierra la MO ni mueve inventario (eso es de Cynthia). Solo toca SU renglón de las notas.
 *
 * 10-oct-2026 (Moisés · "TVVIVO"): la TV y las estaciones beben del MISMO lugar.
 *   GET /tablero ya no entrega solo el programa que dejó la última corrida: le pone encima el estado real de Katana
 *   (operaciones, piezas, avance de las notas, MOs cerradas o nuevas). Se recalcula:
 *     · cada 15 min (Cron Trigger del Worker, L-S 6:00-20:59 hora de México),
 *     · en cuanto una estación manda START/PAUSA/FIN (máximo una vez por minuto),
 *     · cuando la corrida de 7/12/17 publica un programa nuevo (orden, Laura, cobre, fechas de entrega).
 *   El ORDEN y las fechas de entrega siguen saliendo de la corrida (skill tablero-entregas-mafesa); aquí solo se
 *   reacomoda lo que cambia en el día (Laura, solo-Limpieza, MOs nuevas) con la misma regla del skill.
 *   Necesita un KV namespace con binding  TV  (sin él, /tablero sirve el programa tal cual, como antes).
 *
 * 8-oct-2026 (Moisés · "KAT429"): Katana estaba rechazando al servidor por exceso de solicitudes (429) y los botones
 * dejaban las piezas en las notas pero la operación sin cerrar. Cambios:
 *   1) Evento: primero el estatus de la operación y después las notas (si algo falla a medias, nunca quedan las
 *      piezas adelantadas al estatus). Un reintento de "completar" ya aplicado termina de escribir las notas.
 *   2) Cola: UNA foto de Katana compartida por todas las estaciones (se renueva cada 60 s, ~10 llamadas),
 *      en vez de ~60 llamadas por estación en cada consulta. Si Katana no responde, se sirve la última foto (hasta 15 min).
 *   3) Katana saturado → 503 + Retry-After (5xx: el iPad conserva el aviso y lo reintenta; nunca 4xx, que lo descarta).
 */

const KATANA = 'https://api.katanamrp.com/v1';
const ABIERTOS = ['NOT_STARTED', 'IN_PROGRESS', 'PAUSED', 'BLOCKED'];
const MEM = new Map();
const ESTACIONES = {
  tm2p:   { nombre: 'TM-2P',  recursos: ['TM-2P', 'Cuadrado Mafesa'], etiqueta: r => 'TM-2P (' + (r.operation_name || '').trim() + ')', conPin: false, operador: 'Operador' },
  doblez: { nombre: 'Doblez', recursos: ['Doblez Mafesa'],            etiqueta: () => 'Doblez', conPin: false, operador: 'Miguel' },
  laser:  { nombre: 'Láser y Router', recursos: ['Corte Laser', 'Router'], etiqueta: r => (r.operation_name || '').trim() || 'Láser', conPin: false, operador: 'Luis' },
  limpieza: { nombre: 'Limpieza & SQA', recursos: ['Limpieza & SQA'], etiqueta: () => 'Limpieza', conPin: false, operador: 'Cynthia' },
  habilitado: { nombre: 'Habilitado', recursos: ['Corte Sierra', 'Doblez'], etiqueta: r => ((r && r.resource_name) || '').trim() === 'Doblez' ? 'Doblez' : 'Corte', conPin: false, operador: 'Mario' },   // 3-dic-2026 (Moisés): Doblez de racks también en Habilitado
  corte:    { nombre: 'Corte', recursos: ['Corte Mafesa'], etiqueta: () => 'Corte', conPin: false, operador: 'Operador' },
  pintura:  { nombre: 'Pintura', recursos: ['Pintura'], etiqueta: () => 'Pintura', conPin: false, operador: 'Ricardo' },
  vestido:  { nombre: 'Rotulado y Vestido', recursos: ['Vestido', 'Colocación Dunnage'], etiqueta: () => 'Vestido', conPin: false, operador: 'Ricardo' },
  // ARMSOL7DIC (Moisés, 7-dic-2026): el low profile se arma y después se suelda: dos pasos en Katana ("Armado" 40% y "Soldadura" 60%),
  // cada uno con su renglón en las notas. Las MOs con un solo paso "Armado y Soldadura" siguen igual.
  armado1:  { nombre: 'Armado y Soldadura 1', recursos: ['Armado y Soldadura'], etiqueta: r => { const n = ((r && r.operation_name) || '').trim(); return n === 'Armado' || n === 'Soldadura' ? n : 'Armado y Soldadura'; }, conPin: false, operador: 'Arturo' },
  taladro:  { nombre: 'Taladro', recursos: ['Taladro Mafesa', 'Ø'], etiqueta: () => 'Taladro', conPin: false, operador: 'Operador' },
  m65:      { nombre: 'M65', recursos: ['M65'], etiqueta: () => 'M65', conPin: false, operador: 'Loreto' },   // 16-oct-2026 (Moisés): estación nueva, sustituye a Taladro en 37A9755-0004
};

export default {
  async scheduled(event, env, ctx) { return cron(event, env, ctx); },   // TVVIVO
  async fetch(req, env, ctx) {
    CTX = ctx;   // RAPIDO19OCT: para renovar la foto de Katana por detrás
    const origen = env.ORIGEN || 'https://moisespena-web.github.io';
    const cors = {
      'Access-Control-Allow-Origin': origen,
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type,X-Tablet',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const json = (obj, status = 200) =>
      new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(req.url);
    const ruta = url.pathname.replace(/\/+$/, '') || '/';

    // --- COMP3DIC (Moisés): Estación de Componentes. Lectura pública de conteos por item/paso (la TV y Armado la leen) ---
    if (req.method === 'GET' && ruta === '/comp') {
      if (!env.TV) return json({ ok: false, error: 'sin KV' }, 500);
      const p = String(url.searchParams.get('p') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
      if (!p) return json({ ok: false, error: 'falta p' }, 400);
      const s = (await env.TV.get('comp:' + p, 'json')) || { cnt: {}, log: [] };
      // LISTA16DIC: GET /comp ya no lista llaves ev: (el plan gratis de KV solo da 1000 listados al día). La Sierra 2 se repara desde su bitácora del día.
      if (MAQ_P[p]) { try { const d = await env.TV.get('maq:d:' + MAQ_P[p] + ':' + horaMX(new Date()).iso, 'json'); if (maqRepara(s, d, 'Sierra')) await env.TV.put('comp:' + p, JSON.stringify(s)); } catch (e) {} }
      const d = String(url.searchParams.get('d') || '');   // DIA8DIC (Moisés, 8-dic-2026): ?d=AAAA-MM-DD suma piezas y segundos por item y paso de ese día (hora de México) para el reporte Actividades del día
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
        const sT = (await env.TV.get('comp:' + p + 'T', 'json')) || { log: [] }, dia = {};
        const sumar = (log, campo) => { for (const x of log || []) { if (!x.t || horaMX(new Date(x.t)).iso !== d) continue; const k = x.it + '|' + x.paso; dia[k] = dia[k] || { it: x.it, paso: x.paso, est: x.est, pz: 0, seg: 0 }; dia[k][campo] += x.n || 0; } };
        sumar(s.log, 'pz'); sumar(sT.log, 'seg');
        return json({ ok: true, p, fecha: d, items: Object.values(dia), cnt: s.cnt });
      }
      return json({ ok: true, cnt: s.cnt, log: (s.log || []).slice(0, 40) });
    }

    // --- MAQ16DIC (Moisés, 16-dic-2026): QR pegado en la máquina (piloto Sierra 2). El operador escanea, elige su nombre,
    // teclea su número de empleado (se valida aquí; los números viven en el KV "maq:ops", no en la página) y sube los tramos cortados.
    if (ruta === '/maq' || ruta.startsWith('/maq/')) {
      if (!env.TV) return json({ ok: false, error: 'sin KV' }, 500);
      const mq = String((req.method === 'GET' ? url.searchParams.get('m') : '') || '').replace(/[^a-z0-9]/g, '');
      if (req.method === 'GET' && ruta === '/maq') {
        if (!MAQ[mq]) return json({ ok: false, error: 'Máquina no válida' }, 400);
        return json(await maqEstado(env, mq));
      }
      if (req.method === 'POST' && (ruta === '/maq/login' || ruta === '/maq/captura')) {
        let b = {}; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
        const m = String(b.m || '').replace(/[^a-z0-9]/g, '');
        if (!MAQ[m]) return json({ ok: false, error: 'Máquina no válida' }, 400);
        const v = await maqOperador(env, m, b.op, b.num);
        if (!v.ok) return json(v, v.status || 403);
        const aa = await env.TV.get('maq:a:' + m, 'json');
        if (aa && aa.op && aa.op !== v.op.k) return json({ ok: false, error: 'Mario asignó la ' + MAQ[m].nombre + ' a otro operador' }, 403);
        if (ruta === '/maq/login') return json({ ok: true, op: v.op.k, nombre: v.op.n });
        const r = await maqCaptura(env, m, v.op, b);
        return json(r, r.ok ? 200 : (r.status || 400));
      }
      if (req.method === 'POST' && ruta === '/maq/asignar') {   // solo la estación de Habilitado (Mario)
        if (!iguales(req.headers.get('X-Tablet') || '', env.CODIGO_HABILITADO || '')) return json({ ok: false, error: 'Solo la estación de Habilitado asigna OT' }, 401);
        let b = {}; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
        const m = String(b.m || '').replace(/[^a-z0-9]/g, '');
        if (!MAQ[m]) return json({ ok: false, error: 'Máquina no válida' }, 400);
        const p = b.p ? String(b.p) : '';
        if (p && !MAQ[m].ots[p]) return json({ ok: false, error: 'Esa OT no se corta en esta máquina' }, 400);
        const opk = b.op ? String(b.op).slice(0, 10) : '';   // MAQ16DIC v3: Mario también elige al operador
        if (opk && !(await maqOps(env, m)).some(o => o.k === opk)) return json({ ok: false, error: 'Operador no válido' }, 400);
        if (p) await env.TV.put('maq:a:' + m, JSON.stringify({ p, op: opk, t: new Date().toISOString(), por: 'Mario' }));
        else await env.TV.delete('maq:a:' + m);
        return json(await maqEstado(env, m));
      }
      return json({ ok: false, error: 'Ruta no encontrada' }, 404);
    }

    // --- RESUMEN10DIC (Moy, 10-dic-2026): hoja 5 del tablero de su oficina, lo que hizo cada colaborador en el día (solo lectura) ---
    if (req.method === 'GET' && ruta === '/resumen') {
      if (!env.TV) return json({ ok: false, error: 'sin KV' }, 500);
      const q = String(url.searchParams.get('d') || ''), d = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : horaMX(new Date()).iso;
      const [dia, s, sT] = await Promise.all([env.TV.get('dia:' + d, 'json'), env.TV.get('comp:2636LP', 'json'), env.TV.get('comp:2636LPT', 'json')]);
      const comp = {};
      const sumar = (log, campo) => { for (const x of log || []) { if (!x.t || horaMX(new Date(x.t)).iso !== d) continue; const k = x.it + '|' + x.paso; comp[k] = comp[k] || { it: x.it, paso: x.paso, est: x.est, pz: 0, seg: 0 }; comp[k][campo] += x.n || 0; } };
      sumar(s && s.log, 'pz'); sumar(sT && sT.log, 'seg');
      return json({ ok: true, fecha: d, dia: dia || {}, comp: Object.values(comp), cnt: (s && s.cnt) || {} });
    }
    // --- AYER8DIC (Moisés, 8-dic-2026): piezas procesadas por estación MAFESA el día inmediato anterior (hoja 2 del tablero de la oficina) ---
    if (req.method === 'GET' && ruta === '/ayer') {
      try { return json(await ayerKatana(env)); } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 502); }
    }
    // --- VER8DIC (Moisés, 8-dic-2026): las 5 estaciones de racks en una pantalla, SOLO VER (sin código; solo lee la cola, no escribe) ---
    if (req.method === 'GET' && ruta === '/ver/cola') {
      const e = url.searchParams.get('e') || '', est = ['habilitado', 'laser', 'armado1', 'pintura', 'vestido'].includes(e) ? ESTACIONES[e] : null;
      if (!est) return json({ ok: false, error: 'Estación no válida' }, 400);
      if (!env.KATANA_API_KEY) return json({ ok: false, error: 'Falta KATANA_API_KEY' }, 500);
      try { return json({ ok: true, hora: new Date().toISOString(), soloVer: true, mos: await cola(katana(env.KATANA_API_KEY), est) }); }
      catch (err) { return json({ ok: false, error: String(err && err.message || err) }, 502); }
    }
    // --- AHORA8DIC (Moisés, 8-dic-2026): tablero de su oficina, lo que cada departamento trabaja en este momento ---
    if (req.method === 'GET' && ruta === '/ahora') {
      if (!env.KATANA_API_KEY) return json({ ok: false, error: 'Falta KATANA_API_KEY' }, 500);
      try { return json(await ahora(env, katana(env.KATANA_API_KEY))); }
      catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 502); }
    }

    // --- Buzón del Tablero de TV (6-oct-2026): lee la carpeta Dropbox "Tablero TV" directo, sin esperar a GitHub ---
    if (req.method === 'GET' && (ruta === '/tablero' || ruta === '/tablero/aviso')) {
      try {
        const t = await tablero(env);
        if (!t) return json({ ok: false, error: 'Falta DROPBOX_URL o la carpeta no tiene datos' }, 503);
        if (ruta === '/tablero/aviso') return json(t.aviso || {});
        let v = null, falla = '';
        try { v = await tableroVivo(env, t, false); } catch (e) { v = null; falla = String(e && e.message || e).slice(0, 300); }   // si Katana falla, el programa tal cual
        const out = v || t;
        out.diag = { falla: falla || (v && v.diagVivo) || '', ahora: new Date().toISOString() };   // DIAG 14-oct-2026: por qué no se recalculó
        try { if (out.datos && !out.datos.hoyPz) { const hp = await hoyTV(env); if (hp) out.datos = { ...out.datos, hoyPz: hp.pz, hoyFecha: hp.fecha }; } } catch (e) {}   // respaldo: contador viejo solo si no hay HOYK
        return json(out);
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 502); }
    }

    // --- 16-oct-2026 (Moisés): aviso de la TV RACKS, igual de rápido que el de MAFESA (botón Aviso TV del artifact de Racks) ---
    if (req.method === 'GET' && ruta === '/tablero/racks/aviso') {
      try {
        const a = await racksAviso(env);
        if (!a) return json({ ok: false, error: 'sin aviso de racks' }, 404);   // 404: la TV usa su respaldo (GitHub)
        return json(a);
      } catch (e) { return json({ ok: false, error: String(e && e.message || e) }, 502); }
    }

    const codigo = req.headers.get('X-Tablet') || '';
    let est = null;
    if (iguales(codigo, env.CODIGO_TABLET || '')) est = ESTACIONES.tm2p;
    else if (iguales(codigo, env.CODIGO_DOBLEZ || '')) est = ESTACIONES.doblez;
    else if (iguales(codigo, env.CODIGO_LASER || '')) est = ESTACIONES.laser;
    else if (iguales(codigo, env.CODIGO_LIMPIEZA || '')) est = ESTACIONES.limpieza;
    else if (iguales(codigo, env.CODIGO_HABILITADO || '')) est = ESTACIONES.habilitado;
    else if (iguales(codigo, env.CODIGO_CORTE || '')) est = ESTACIONES.corte;
    else if (iguales(codigo, env.CODIGO_PINTURA || '')) est = ESTACIONES.pintura;
    else if (iguales(codigo, env.CODIGO_VESTIDO || '')) est = ESTACIONES.vestido;
    else if (iguales(codigo, env.CODIGO_ARMADO1 || '')) est = ESTACIONES.armado1;
    else if (iguales(codigo, env.CODIGO_TALADRO || '')) est = ESTACIONES.taladro;
    else if (iguales(codigo, env.CODIGO_M65 || '')) est = ESTACIONES.m65;
    if (!est) return json({ ok: false, error: 'Dispositivo no autorizado' }, 401);
    // COMP3DIC: subir piezas terminadas de un item en un paso. Cada estación solo sube sus pasos.
    if (req.method === 'POST' && ruta === '/comp') {
      if (!env.TV) return json({ ok: false, error: 'sin KV' }, 500);
      let b = {}; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
      const PASOS = { 'Habilitado': ['Sierra', 'Plasma', 'Cizalla', 'Doblez'], 'Láser y Router': ['Láser', 'Router'], 'Armado y Soldadura 1': ['Armado', 'Soldadura'] };   // ARMSOL7DIC
      const p = String(b.p || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40), it = String(b.item || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6);
      const paso = String(b.paso || ''), n = Math.round(Number(b.n)), id = String(b.id || '').slice(0, 40);
      if (!p || !it || !isFinite(n) || n === 0 || Math.abs(n) > 5000) return json({ ok: false, error: 'Datos inválidos' }, 400);
      if (!(PASOS[est.nombre] || []).includes(paso)) return json({ ok: false, error: 'Este paso no es de esta estación' }, 403);
      const key = 'comp:' + p, s = (await env.TV.get(key, 'json')) || { cnt: {}, log: [] };
      s.log = s.log || [];
      if (id && s.log.some(x => x.id === id)) return json({ ok: true, repetido: true, cnt: s.cnt });
      const kk = it + '|' + paso, nuevo = (s.cnt[kk] || 0) + n;
      if (nuevo < 0) return json({ ok: false, error: 'No puede quedar en negativo' }, 400);
      // ATOM15DIC (Moisés, 15-dic-2026): cada captura se guarda primero como llave propia (ev:<p>:<id>, 3 días) y después se
      // suman al conteo todas las que falten. Si una lectura vieja del KV pisó una captura, la siguiente la vuelve a sumar.
      const idE = id || (Date.now() + '-' + Math.random().toString(36).slice(2, 8));
      const ev = { id: idE, it, paso, n, est: est.nombre, t: new Date().toISOString() };
      await env.TV.put('ev:' + p + ':' + idE, '1', { metadata: ev, expirationTtl: 3 * 86400 });
      const evs = await compEventos(env, p).catch(() => []);
      if (!evs.some(e => e.id === idE)) evs.push(ev);
      compMezclar(s, evs);
      await env.TV.put(key, JSON.stringify(s));
      // PISOKAT12DIC: el conteo también va a Katana (bloque "Piso por pieza").
      // BOMKAT15DIC (Moisés, 15-dic-2026): después, los juegos completos (racks) van a las líneas "Corte: N/total", "Doblez: N/total"
      // de la MO y la operación queda COMPLETED al completar todos los racks. En serie para que no se pisen las notas.
      if (ctx && (COMP_MO[p] || bomCfg(p))) ctx.waitUntil((async () => {
        if (COMP_MO[p]) await compAKatana(env, p);
        if (bomCfg(p) && env.KATANA_API_KEY) await bomKatana(katana(env.KATANA_API_KEY), bomCfg(p), s.cnt).catch(e => console.log('BOMKAT', p, e && e.message));
      })());
      return json({ ok: true, cnt: s.cnt });
    }
    // SYNC10DIC (Moisés, 10-dic-2026): el teléfono dice qué items tiene corriendo de verdad; se quitan del tablero los que ya no
    // (pausas o fines que no llegaron). Solo items de esta estación y de esa llave del BOM.
    if (req.method === 'POST' && ruta === '/ahora/sync') {
      let b = {}; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
      const ck = String(b.compKey || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
      if (!ck || !Array.isArray(b.corriendo) || !env.TV) return json({ ok: false, error: 'Datos inválidos' }, 400);
      const vivos = new Set(b.corriendo.slice(0, 200).map(x => String(x)));
      const deps = new Set(est.recursos.map(r => depDe(r)).filter(Boolean));
      const s = (await env.TV.get('ahora', 'json')) || { rows: {}, fin: {} };
      let n = 0;
      for (const [kk, v] of Object.entries(s.rows || {})) if (v.item && v.compKey === ck && deps.has(v.dep) && !vivos.has(v.item + '|' + v.itemPaso)) { delete s.rows[kk]; n++; }
      if (n) await env.TV.put('ahora', JSON.stringify(s));
      return json({ ok: true, quitados: n });
    }
    // LIBRE8DIC (Moisés, 8-dic-2026): item del BOM sin operación propia en Katana (p. ej. Láser: la madre no tiene paso de láser).
    // Solo avisa al tablero de la oficina y a la vista "solo ver" qué item corre; no toca Katana.
    if (req.method === 'POST' && ruta === '/ahora/item') {
      let b = {}; try { b = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
      const paso = String(b.paso || '').slice(0, 20), item = String(b.item || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6);
      if (!item || !paso || !['start', 'pausa', 'fin'].includes(b.accion)) return json({ ok: false, error: 'Datos inválidos' }, 400);
      const REC = { 'Láser': 'Corte Laser', 'Router': 'Router', 'Sierra': 'Corte Sierra', 'Plasma': 'Corte Sierra', 'Cizalla': 'Corte Sierra', 'Doblez': 'Doblez', 'Armado': 'Armado y Soldadura', 'Soldadura': 'Armado y Soldadura' };
      const row = { id: 'L:' + est.nombre, resource_name: REC[paso] || est.recursos[0], operation_name: paso };
      await ahoraGuardar(env, est, row, { id: 0, order_no: String(b.mo || '').slice(0, 30), variant_id: null }, b);
      return json({ ok: true });
    }
    if (!env.KATANA_API_KEY) return json({ ok: false, error: 'Falta KATANA_API_KEY en el servidor' }, 500);

    const k = katana(env.KATANA_API_KEY);
    try {
      if (req.method === 'GET' && ruta === '/estado') {
        await k.get('/operators?limit=1');
        return json({ ok: true, katana: true, estacion: est.nombre, hora: new Date().toISOString() });
      }
      if (req.method === 'GET' && ruta === '/operadores') {
        return json({ ok: true, operadores: est.conPin ? Object.keys(pines(env)) : [est.operador] });
      }
      if (req.method === 'GET' && ruta === '/cola') {
        return json({ ok: true, hora: new Date().toISOString(), mos: await cola(k, est) });
      }
      if (req.method === 'POST' && ruta === '/pin') {
        let b = {}; try { b = await req.json(); } catch (e) {}
        return pinOk(est, env, b) ? json({ ok: true }) : json({ ok: false, error: 'PIN incorrecto' }, 403);
      }
      if (req.method === 'POST' && ruta === '/evento') {
        let body;
        try { body = await req.json(); } catch (e) { return json({ ok: false, error: 'JSON inválido' }, 400); }
        const r = await evento(k, est, env, body);
        if (r.ok && !r.repetido && ctx && env.TV) ctx.waitUntil(marcarSucio(env));   // TVVIVO: la TV se entera en el siguiente minuto
        return json(r, r.ok ? 200 : (r.status || 400));
      }
      return json({ ok: false, error: 'Ruta no encontrada' }, 404);
    } catch (e) {
      // 14-oct-2026: si Katana RECHAZA el cambio (4xx), se responde 422 con el motivo: la estación lo aparta en "errores"
      // y sigue con los demás, en vez de reintentar para siempre y atorar toda la fila ("Sin red · N por enviar").
      const rechazo = e && e.status >= 400 && e.status < 500 && e.status !== 429 && !e.saturado;
      const st = e && e.status === 503 ? 503 : (rechazo ? 422 : 502);
      console.error('ERROR ' + (est && est.nombre) + ' ' + req.method + ' ' + ruta + ' · ' + (e && e.status) + ' · ' + String(e && e.message || e));
      const r = json({ ok: false, saturado: !!(e && e.saturado), error: String(e && e.message || e) }, st);
      if (st === 503) r.headers.set('Retry-After', '60');
      return r;
    }
  },
};

/* ---------------- MAQ16DIC (Moisés, 16-dic-2026): estaciones por máquina con QR (piloto Sierra 2) ----------------
   Mario asigna la OT a la máquina desde Habilitado; el operador ve OT, proyecto y lo que falta por medida, arma su tramo
   (medidas fijas, alerta si no cabe) y sube. Las piezas se suman al BOM (comp:<p>, paso Sierra) como si las capturara Habilitado.
   KV: maq:ops = { sierra2: [{k, n, num}] } (números de empleado, NO van en la página) · maq:a:<m> = OT asignada ·
   maq:d:<m>:AAAA-MM-DD = tramos/piezas/extra del día · maq:f:<m>:<op> = intentos fallidos (candado 15 min). */
const MAQ = {
  sierra2: { nombre: 'Sierra 2', material: 'HSS 8" x 3" (0.125")', largo: 480, corte: 0.0625, holgura: 0.0625, paso: 'Sierra',   // HOLG16DIC (Moisés): cada pieza se corta 1/16" menos (holgura para soldar); disco de sierra cinta 1/16"
    ots: {
      '2636LP': { ot: '2636 / 1', proy: 'D2UC', cli: 'OpMobility', desc: 'Front Lower Fascia', plan: 417,   // LIBRE30DIC: sin tope (antes META300) (Moy, 17-dic-2026): la Sierra 2 corta a 300 LP; la MO sigue en 417
        cortes: [
          { med: 88, nom: 'Larguero', items: [['1', 1], ['1B', 1]] },
          { med: 32, nom: 'Travesaño', items: [['3', 2]] },
          { med: 16, nom: 'Corto', items: [['2', 2]] },
        ] },
    } },
};
async function maqOps(env, m) { const o = (await env.TV.get('maq:ops', 'json')) || {}; return Array.isArray(o[m]) ? o[m] : []; }
async function maqOperador(env, m, op, num) {
  const ops = await maqOps(env, m), k = String(op || '').slice(0, 10), x = ops.find(o => o.k === k);
  if (!x) return { ok: false, error: 'Operador no autorizado en esta máquina', status: 403 };
  const fk = 'maq:f:' + m + ':' + k, f = Number(await env.TV.get(fk)) || 0;
  if (f >= 5) return { ok: false, error: 'Demasiados intentos. Espera 15 minutos o avisa a Mario.', status: 429 };
  if (!iguales(String(num || '').replace(/\D/g, ''), String(x.num))) {
    await env.TV.put(fk, String(f + 1), { expirationTtl: 900 });
    return { ok: false, error: 'Número de empleado incorrecto', status: 403 };
  }
  if (f) await env.TV.delete(fk);
  return { ok: true, op: x };
}
/* LISTA16DIC (16-dic-2026): el KV gratis solo permite 1000 listados al día y se agotaron (las capturas de la Sierra 2 dejaron de sumarse).
   Las piezas de la máquina se suman al conteo comp:<p> desde la bitácora del día maq:d (ids MQ-<id>-<item>), sin env.TV.list. */
const MAQ_P = { '2636LP': 'sierra2' };
function maqRepara(s, d, paso) {
  const evs = [];
  for (const l of (d && d.log) || []) for (const [it, n] of Object.entries(l.sumas || {})) evs.push({ id: 'MQ-' + l.id + '-' + it, it, paso, n, est: 'Habilitado', t: l.t });
  return compMezclar(s, evs);
}
function maqHechas(cnt, paso, c) { return c.items.reduce((s, [it]) => s + (cnt[it + '|' + paso] || 0), 0); }
async function maqEstado(env, m) {
  const M = MAQ[m], hoy = horaMX(new Date()).iso;
  const [ops, a, d] = await Promise.all([maqOps(env, m), env.TV.get('maq:a:' + m, 'json'), env.TV.get('maq:d:' + m + ':' + hoy, 'json')]);
  const out = { ok: true, m, nombre: M.nombre, material: M.material, largo: M.largo, corte: M.corte, holgura: M.holgura || 0, hoy,
    ops: ops.map(o => ({ k: o.k, n: o.n })),
    ots: Object.entries(M.ots).map(([p, o]) => ({ p, ot: o.ot, proy: o.proy, cli: o.cli, desc: o.desc })),
    asig: null, dia: d || { tramos: 0, pz: 0, extra: {}, porOp: {}, log: [] } };
  if (a && M.ots[a.p]) {
    const o = M.ots[a.p], s = (await env.TV.get('comp:' + a.p, 'json')) || { cnt: {} }, cnt = s.cnt || {};
    // LISTA16DIC: sumar capturas de la máquina que aún no estén en el conteo, desde la bitácora del día (sin listar llaves)
    try { if (maqRepara(s, d, M.paso)) await env.TV.put('comp:' + a.p, JSON.stringify(s)); } catch (e) {}
    let juegos = Infinity;
    const cortes = o.cortes.map(c => {
      const nec = o.plan * c.items.reduce((t, [, q]) => t + q, 0), hechas = maqHechas(s.cnt, M.paso, c);
      for (const [it, q] of c.items) juegos = Math.min(juegos, Math.floor((s.cnt[it + '|' + M.paso] || 0) / q));
      return { med: c.med, nom: c.nom, items: c.items.map(([it, q]) => ({ it, q, hechas: s.cnt[it + '|' + M.paso] || 0 })), nec, hechas, faltan: Math.max(0, nec - hechas) };
    });
    const ao = a.op ? ops.find(x => x.k === a.op) : null;
    out.asig = { p: a.p, t: a.t, por: a.por, op: ao ? { k: ao.k, n: ao.n } : null, ot: o.ot, proy: o.proy, cli: o.cli, desc: o.desc, plan: o.plan, juegos: isFinite(juegos) ? juegos : 0, cortes };
  }
  return out;
}
async function maqCaptura(env, m, op, b) {
  const M = MAQ[m], a = await env.TV.get('maq:a:' + m, 'json');
  if (!a || !M.ots[a.p]) return { ok: false, error: 'Pide a Mario que asigne la OT a la ' + M.nombre, status: 409 };
  const o = M.ots[a.p], T = Math.round(Number(b.tramos)), arr = b.arr || {}, id = String(b.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
  if (!id) return { ok: false, error: 'Falta id' };
  if (!(T >= 1 && T <= 20)) return { ok: false, error: 'Tramos inválidos' };
  let largo = 0, nPz = 0;
  for (const c of o.cortes) { const x = Math.round(Number(arr[c.med]) || 0); if (x < 0 || x > 60) return { ok: false, error: 'Cantidad inválida' }; largo += x * (c.med - (M.holgura || 0)); nPz += x; }
  if (!nPz) return { ok: false, error: 'No hay piezas' };
  largo += nPz * M.corte;
  if (largo > M.largo + 1e-6) return { ok: false, error: 'Ese arreglo no cabe en el tramo (' + largo + '" de ' + M.largo + '")' };
  const hoy = horaMX(new Date()).iso, dk = 'maq:d:' + m + ':' + hoy;
  const d = (await env.TV.get(dk, 'json')) || { tramos: 0, pz: 0, extra: {}, porOp: {}, log: [] };
  if ((d.log || []).some(x => x.id === id)) return { ok: true, repetido: true, estado: await maqEstado(env, m) };
  const s = (await env.TV.get('comp:' + a.p, 'json')) || { cnt: {}, log: [] };
  maqRepara(s, d, M.paso);
  const cnt = Object.assign({}, s.cnt), sumas = {}, extra = {};
  for (const c of o.cortes) {
    let n = Math.round(Number(arr[c.med]) || 0) * T; if (!n) continue;
    const nec = o.plan * c.items.reduce((t, [, q]) => t + q, 0), antes = maqHechas(cnt, M.paso, c);
    const ex = Math.max(0, Math.min(n, antes + n - nec)); if (ex) extra[c.med] = ex;
    while (n-- > 0) {   // reparte cada pieza al item que va más atrás (88": items 1 y 1B)
      let best = null, bv = Infinity;
      for (const [it, q] of c.items) { const v = (cnt[it + '|' + M.paso] || 0) / q; if (v < bv) { bv = v; best = it; } }
      cnt[best + '|' + M.paso] = (cnt[best + '|' + M.paso] || 0) + 1; sumas[best] = (sumas[best] || 0) + 1;
    }
  }
  const t = new Date().toISOString();
  for (const [it, n] of Object.entries(sumas)) {
    const ev = { id: 'MQ-' + id + '-' + it, it, paso: M.paso, n, est: 'Habilitado', t, op: op.k, maq: m };
    await env.TV.put('ev:' + a.p + ':' + ev.id, '1', { metadata: ev, expirationTtl: 3 * 86400 });
  }
  const s2 = (await env.TV.get('comp:' + a.p, 'json')) || { cnt: {}, log: [] };
  maqRepara(s2, { log: [{ id, t, p: a.p, sumas }].concat(d.log || []) }, M.paso);   // LISTA16DIC: sin listar llaves ev:
  await env.TV.put('comp:' + a.p, JSON.stringify(s2));
  if (CTX && (COMP_MO[a.p] || bomCfg(a.p))) CTX.waitUntil((async () => {
    if (COMP_MO[a.p]) await compAKatana(env, a.p);
    if (bomCfg(a.p) && env.KATANA_API_KEY) await bomKatana(katana(env.KATANA_API_KEY), bomCfg(a.p), s2.cnt).catch(e => console.log('BOMKAT', a.p, e && e.message));
  })());
  d.tramos += T; d.pz += Object.values(sumas).reduce((x, y) => x + y, 0);
  d.extra = d.extra || {}; for (const [k, v] of Object.entries(extra)) d.extra[k] = (d.extra[k] || 0) + v;
  d.porOp = d.porOp || {}; const po = d.porOp[op.k] = d.porOp[op.k] || { n: op.n, tramos: 0, pz: 0 }; po.tramos += T; po.pz += Object.values(sumas).reduce((x, y) => x + y, 0);
  d.ult = t; d.op = op.n;
  d.log = [{ id, t, op: op.k, n: op.n, p: a.p, tramos: T, arr, sumas, extra }].concat(d.log || []).slice(0, 300);
  await env.TV.put(dk, JSON.stringify(d), { expirationTtl: 400 * 86400 });
  return { ok: true, sumas, extra, estado: await maqEstado(env, m) };
}

/* ---------------- PISOKAT12DIC (Moy, 12-dic-2026): conteos por pieza también en Katana ----------------
   Lo que la pantalla BOM sube por item y paso (POST /comp, KV comp:<llave>) se copia a las notas de la MO madre en Katana,
   para que el Planeador MRP vea el avance real de piso. Va en un bloque aparte al final de las notas:
     Piso por pieza (12/12/2026)
     Piso item 1: Sierra 250 · Plasma 200
   No toca las líneas de estación ("Corte: Mario 0/417 …"). Si nada cambió, no escribe. */
/* ATOM15DIC: capturas del BOM como llaves propias en el KV (no se pierden aunque lleguen varias seguidas). */
async function compEventos(env, p) {
  const out = []; let cursor;
  do { const r = await env.TV.list({ prefix: 'ev:' + p + ':', cursor }); for (const k of r.keys) if (k.metadata && k.metadata.id) out.push(k.metadata); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return out;
}
function compMezclar(s, evs) {
  s.cnt = s.cnt || {}; s.log = s.log || [];
  const ya = new Set(s.log.map(x => x && x.id).filter(Boolean)); let m = 0;
  for (const e of evs.slice().sort((a, b) => String(a.t).localeCompare(String(b.t)))) {
    if (ya.has(e.id)) continue;
    const kk = e.it + '|' + e.paso; s.cnt[kk] = (s.cnt[kk] || 0) + (Number(e.n) || 0);
    s.log.push({ id: e.id, it: e.it, paso: e.paso, n: e.n, est: e.est, t: e.t }); ya.add(e.id); m++;
  }
  if (m) { s.log.sort((a, b) => String(b.t || '').localeCompare(String(a.t || ''))); s.log = s.log.slice(0, 1000); }
  return m;
}
const COMP_MO = { '2636LP': '2636 / 1', '2639LP1': '2639 / LP / 1' };
const PISO_PASOS = ['Sierra', 'Plasma', 'Cizalla', 'Láser', 'Router', 'Doblez', 'Armado', 'Soldadura'];
async function compAKatana(env, p) {
  const orden = COMP_MO[p];
  if (!orden || !env.KATANA_API_KEY || !env.TV) return;
  try {
    const k = katana(env.KATANA_API_KEY);
    const lista = await k.getCache('/manufacturing_orders?order_no=' + encodeURIComponent(orden) + '&limit=5', 6 * 3600e3);
    const hit = ((lista && lista.data) || []).find(m => String(m.order_no || '').trim() === orden && !m.deleted_at);
    if (!hit) return;
    const s = (await env.TV.get('comp:' + p, 'json')) || { cnt: {} };   // lo más nuevo del KV, justo antes de escribir
    const mo = await k.get('/manufacturing_orders/' + hit.id);
    if (!mo || mo.status === 'DONE' || mo.deleted_at) return;
    const antes = String(mo.additional_info || ''), nuevas = escribirPiso(antes, s.cnt);
    if (nuevas !== antes) await k.patch('/manufacturing_orders/' + mo.id, { additional_info: nuevas });
  } catch (e) { console.error('PISOKAT12DIC ' + p + ' · ' + String(e && e.message || e)); }
}
function escribirPiso(notas, cnt) {
  const porItem = {};
  for (const [kk, n] of Object.entries(cnt || {})) {
    const [it, paso] = kk.split('|');
    if (!it || !paso || !(n > 0)) continue;
    (porItem[it] = porItem[it] || []).push([paso, Math.round(n)]);
  }
  const pos = x => { const i = PISO_PASOS.indexOf(x); return i < 0 ? 99 : i; };
  const items = Object.keys(porItem).sort((a, b) => (parseInt(a, 10) || 1e6) - (parseInt(b, 10) || 1e6) || a.localeCompare(b));
  const resto = String(notas || '').split('\n').filter(l => !/^Piso (por pieza|item )/.test(l.trim()));
  while (resto.length && resto[resto.length - 1].trim() === '') resto.pop();
  if (!items.length) return resto.join('\n');
  const viejo = String(notas || '').split('\n').find(l => /^Piso por pieza/.test(l.trim()));
  const cuerpo = items.map(it => 'Piso item ' + it + ': ' + porItem[it].sort((a, b) => pos(a[0]) - pos(b[0])).map(x => x[0] + ' ' + x[1]).join(' · '));
  const igual = String(notas || '').split('\n').filter(l => /^Piso item /.test(l.trim())).join('\n') === cuerpo.join('\n');
  const enc = igual && viejo ? viejo.trim() : 'Piso por pieza (' + fechaMX(new Date()) + ')';   // la fecha solo cambia cuando cambian los conteos
  return resto.concat(resto.length ? [''] : [], [enc], cuerpo).join('\n');
}

/* ---------------- TVVIVO: cron cada 15 min ---------------- */
async function cron(event, env, ctx) {
  ctx.waitUntil((async () => {
    const h = horaMX(new Date());
    if (h.dia === 0 || h.h < 6 || h.h > 20) return;   // L-S 6:00-20:59
    for (const p of Object.keys(COMP_MO)) await compAKatana(env, p);   // PISOKAT12DIC: repaso cada 15 min (si nada cambió, no escribe)
    const t = await tablero(env);
    if (t) await tableroVivo(env, t, true);
  })());
}

function pinOk(est, env, b) {
  if (!est.conPin) return true;
  const P = pines(env), op = String(b.operador || '');
  return !!(P[op] && iguales(String(b.pin || ''), String(P[op])));
}

/* ---------------- Katana ---------------- */
function katana(key) {
  async function call(method, path, body) {
    for (let intento = 0; intento < 2; intento++) {
      const r = await fetch(KATANA + path, {
        method,
        headers: { Authorization: 'Bearer ' + key, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (r.status === 429) {   // KAT429: una espera corta como máximo; si sigue saturado, que el dispositivo reintente después
        if (intento === 0) { await dormir(2000); continue; }
        const e = new Error('Katana está saturado (demasiadas solicitudes); se reintenta solo en un minuto');
        e.status = 503; e.saturado = true; throw e;
      }
      const txt = await r.text();
      let data = null;
      try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
      if (!r.ok) {
        const msg = data && ((data.error && data.error.message) || data.message || data.name) || ('HTTP ' + r.status);
        const err = new Error('Katana ' + method + ' ' + path.split('?')[0] + ': ' + msg);
        err.status = r.status; throw err;
      }
      return data;
    }
    const e = new Error('Katana está saturado (demasiadas solicitudes); se reintenta solo en un minuto');
    e.status = 503; e.saturado = true; throw e;
  }
  async function getCache(path, ttlMs) {
    const hit = MEM.get(path);
    if (hit && Date.now() - hit.t < ttlMs) return hit.v;
    const v = await call('GET', path);
    MEM.set(path, { t: Date.now(), v });
    return v;
  }
  async function todas(path) {
    const out = [];
    for (let page = 1; page <= 20; page++) {
      const sep = path.includes('?') ? '&' : '?';
      const d = await call('GET', path + sep + 'limit=250&page=' + page);
      const rows = (d && d.data) || [];
      out.push(...rows);
      if (rows.length < 250) break;
    }
    return out;
  }
  return { get: p => call('GET', p), patch: (p, b) => call('PATCH', p, b), getCache, todas };
}

/* ---------------- BOMKAT15DIC: piezas del BOM -> racks en Katana ----------------
   Una entrada por llave de la pantalla BOM (app-componentes). items = copia de ITEMS de app-componentes (it, por rack, ruta).
   Si cambia el BOM o se abre otro lote, agregar/cambiar aquí (mo = order_no de la MO en Katana). */
const BOMKAT = {
  '2636LP': { mo: '2636 / 1 / 1', racks: 417, items: [
    { it: '1', q: 1, ruta: ['Sierra', 'Plasma'] }, { it: '1B', q: 1, ruta: ['Sierra', 'Plasma'] }, { it: '2', q: 2, ruta: ['Sierra'] },
    { it: '3', q: 2, ruta: ['Sierra'] }, { it: '8', q: 8, ruta: ['Sierra'] }, { it: '12', q: 2, ruta: ['Sierra'] },
    { it: '20', q: 1, ruta: ['Láser', 'Doblez'] }, { it: '21', q: 2, ruta: ['Láser', 'Doblez'] }, { it: '22', q: 2, ruta: ['Cizalla', 'Doblez'] }] },
  '2639LP2': { mo: '2639 / LP / 2', racks: 11, items: [
    { it: '3', q: 5, ruta: ['Sierra'] }, { it: '4', q: 2, ruta: ['Sierra'] }, { it: '5', q: 15, ruta: ['Sierra'] }, { it: '6', q: 16, ruta: ['Sierra'] },
    { it: '22', q: 2, ruta: ['Cizalla'] }, { it: '23', q: 4, ruta: ['Sierra', 'Doblez'] }] },
};
/* LOTE16DIC (Moy): cada lote nuevo de la VW38 (MO 2639 / LP / N, 11 racks) usa la misma receta que el lote 2 */
function bomCfg(p) { const x = /^2639LP(\d+)$/.exec(p || ''); if (BOMKAT[p]) return BOMKAT[p]; if (x && +x[1] >= 3) return Object.assign({}, BOMKAT['2639LP2'], { mo: '2639 / LP / ' + x[1] }); return null; }
// juegos completos de una etapa: Corte = último paso de corte de cada item (Sierra/Plasma/Cizalla/Láser); Doblez = items con doblez
function bomJuegosK(cfg, cnt, etapa) {
  let m = Infinity, hay = false;
  for (const x of cfg.items) {
    let i = -1; x.ruta.forEach((r, k) => { if (etapa === 'Doblez' ? r === 'Doblez' : r !== 'Doblez') i = k; });
    if (i < 0) continue; hay = true;
    m = Math.min(m, Math.floor((cnt[x.it + '|' + x.ruta[i]] || 0) / x.q));
  }
  return hay ? Math.max(0, Math.min(m, cfg.racks)) : null;
}
function etapaDeOp(o) {
  const n = (o.operation_name || '').toLowerCase(), r = (o.resource_name || '').toLowerCase();
  if (n.startsWith('doblez') || r === 'doblez') return 'Doblez';
  if (n.startsWith('soldadura')) return 'Soldadura';
  if (n.startsWith('armado')) return 'Armado';
  if (n.startsWith('corte') || r.includes('sierra') || r.includes('cizalla') || r.includes('laser') || n.includes('plasma')) return 'Corte';
  return null;
}
async function bomKatana(k, cfg, cnt) {
  const d = await k.get('/manufacturing_orders?order_no=' + encodeURIComponent(cfg.mo) + '&limit=5');
  const mo = ((d && d.data) || []).find(x => x.order_no === cfg.mo && !x.deleted_at);
  if (!mo || mo.status === 'DONE') return;
  const total = cfg.racks, hoy = fechaMX(new Date());
  const val = {
    Corte: bomJuegosK(cfg, cnt, 'Corte'), Doblez: bomJuegosK(cfg, cnt, 'Doblez'),
    Armado: cnt['LP|Armado'] != null ? Math.min(total, cnt['LP|Armado']) : null,
    Soldadura: cnt['LP|Soldadura'] != null ? Math.min(total, cnt['LP|Soldadura']) : null,
  };
  let notas = mo.additional_info || '', cambio = false;
  for (const [etq, n] of Object.entries(val)) {
    if (n == null) continue;
    const prev = leerAvance(notas, etq);
    if (prev && prev.pz === n && prev.total === total) continue;
    if (!prev && n === 0) continue;
    notas = escribirAvance(notas, etq, { ops: prev ? prev.ops : [], pz: n, total, fecha: hoy, seg: prev ? prev.seg : 0 });
    cambio = true;
  }
  if (cambio) await k.patch('/manufacturing_orders/' + mo.id, { additional_info: notas });
  const ops = ((await k.get('/manufacturing_order_operation_rows?manufacturing_order_id=' + mo.id + '&limit=50')) || {}).data || [];
  for (const o of ops) {
    const e = etapaDeOp(o);
    if (!e || val[e] == null || o.status === 'COMPLETED') continue;
    if (val[e] >= total) await k.patch('/manufacturing_order_operation_rows/' + o.id, { status: 'COMPLETED' });
    else if (val[e] > 0 && o.status === 'NOT_STARTED') await k.patch('/manufacturing_order_operation_rows/' + o.id, { status: 'PAUSED' });
  }
}

/* ---------------- Cola de la estación ---------------- */
function esDeEst(row, est) { return est.recursos.includes((row.resource_name || '').trim()); }
function normop(row) {
  const n = (row.operation_name || '').trim(), r = (row.resource_name || '').trim();
  if (r === 'TM-2P' || r === 'Cuadrado Mafesa') return 'CNC';
  if (n.toUpperCase().startsWith('CNC')) return 'Taladro';
  return n;
}

// KAT429 · Foto compartida de Katana: una sola lectura sirve a todas las estaciones durante FOTO_TTL.
const FOTO_TTL = 60e3, FOTO_VIEJA = 15 * 60e3;
let FOTO = null, FOTO_PROM = null, RECS = null;
function fotoVencida() { if (FOTO) FOTO = { ...FOTO, vencida: true }; }   // tras un evento: renovar en la próxima consulta
/* RAPIDO19OCT (Moisés, 19-oct-2026): las estaciones marcaban "Sin enviar · el servidor tardó demasiado" porque, tras cada
   registro, la siguiente consulta esperaba a releer TODO Katana. Ahora, si hay una foto de menos de 15 min, se contesta al
   instante con ella y la foto nueva se arma por detrás (la estación ya cuenta por su lado lo que acaba de enviar). */
let CTX = null;
async function foto(k) {
  if (FOTO && !FOTO.vencida && Date.now() - FOTO.t < FOTO_TTL) return FOTO;
  if (FOTO && Date.now() - FOTO.t < FOTO_VIEJA) {
    if (!FOTO_PROM) { const p = fotoNueva(k).catch(() => null); if (CTX && CTX.waitUntil) CTX.waitUntil(p); }
    return FOTO;
  }
  return fotoNueva(k);
}
async function fotoNueva(k) {
  if (FOTO_PROM) return FOTO_PROM;
  FOTO_PROM = (async () => {
    try {
      const mos = [];
      for (const st of ['NOT_STARTED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED', 'BLOCKED'])
        mos.push(...(await k.todas('/manufacturing_orders?status=' + st)).filter(m => !m.deleted_at));
      const moMap = new Map(mos.map(m => [m.id, m]));
      // operaciones y recetas solo desde que se creó la MO abierta más vieja (no toda la historia)
      const min = mos.reduce((a, m) => (m.created_at && m.created_at < a ? m.created_at : a), new Date().toISOString());
      const desde = new Date(Date.parse(min) - 864e5).toISOString();
      const ops = (await k.todas('/manufacturing_order_operation_rows?created_at_min=' + encodeURIComponent(desde)))
        .filter(o => !o.deleted_at && moMap.has(o.manufacturing_order_id));
      // 14-oct-2026 (LIGERO): las recetas casi no cambian → se leen cada 30 min (o si hay una MO nueva sin receta), no cada minuto.
      // Así cada lectura de Katana pesa la mitad y no rebasa el tiempo de cómputo del plan de Cloudflare.
      const faltaRec = !RECS || Date.now() - RECS.t > 30 * 60e3 || RECS.desde > desde || mos.some(m => !RECS.ids.has(m.id) && Date.parse(m.created_at || 0) > RECS.t - 60e3);
      if (faltaRec) {
        const rows = (await k.todas('/manufacturing_order_recipe_rows?created_at_min=' + encodeURIComponent(desde))).filter(r => !r.deleted_at);
        RECS = { t: Date.now(), desde, rows, ids: new Set(rows.map(r => r.manufacturing_order_id)) };
      }
      const rec = RECS.rows.filter(r => moMap.has(r.manufacturing_order_id));
      const opsPor = new Map(), recPor = new Map();
      for (const o of ops) { if (!opsPor.has(o.manufacturing_order_id)) opsPor.set(o.manufacturing_order_id, []); opsPor.get(o.manufacturing_order_id).push(o); }
      for (const r of rec) { if (!recPor.has(r.manufacturing_order_id)) recPor.set(r.manufacturing_order_id, []); recPor.get(r.manufacturing_order_id).push(r); }
      for (const l of opsPor.values()) l.sort((a, b) => (a.rank || 0) - (b.rank || 0));
      // variantes: un solo llamado por lote para las que no están en caché (6 h)
      const faltan = [...new Set([...mos.map(m => m.variant_id), ...rec.map(r => r.variant_id)])].filter(v => !VARS.has(v));
      for (let i = 0; i < faltan.length; i += 80) {
        const lote = faltan.slice(i, i + 80);
        const d = await k.get('/variants?limit=250&extend[]=product_or_material&' + lote.map(v => 'ids[]=' + v).join('&'));
        for (const v of (d && d.data) || []) VARS.set(v.id, { t: Date.now(), v });
      }
      FOTO = { t: Date.now(), mos: moMap, ops: opsPor, rec: recPor };
      return FOTO;
    } catch (e) {
      if (FOTO && Date.now() - FOTO.t < FOTO_VIEJA && e && e.saturado) return FOTO;   // mejor la foto de hace unos minutos que nada
      throw e;
    } finally { FOTO_PROM = null; }
  })();
  return FOTO_PROM;
}
const VARS = new Map();
function variante(id) { const h = VARS.get(id); return h && Date.now() - h.t < 6 * 3600e3 ? h.v : (h ? h.v : null); }

async function cola(k, est) {
  const F = await foto(k);
  const mos = [];
  for (const [id, mo] of F.mos) {
    if (mo.status === 'DONE') continue;
    const ops = F.ops.get(id) || [];
    const mias = ops.filter(o => esDeEst(o, est) && ABIERTOS.includes(o.status));
    if (!mias.length) continue;
    const fila = ops.find(o => esDeEst(o, est) && o.status !== 'COMPLETED') || mias[0];
    const ingredientes = [];
    for (const rr of F.rec.get(id) || []) {
      const v = variante(rr.variant_id);
      const pm = v && v.product_or_material || {};
      const porUnidad = num(rr.planned_quantity_per_unit);
      ingredientes.push({ sku: v && v.sku || '', nombre: pm.name || '', uom: pm.uom || '', porUnidad, total: +(porUnidad * num(mo.planned_quantity)).toFixed(3) });
    }
    const va = variante(mo.variant_id);
    const pm = va && va.product_or_material || {};
    const av = leerAvance(mo.additional_info, est.etiqueta(fila));
    mos.push({
      id: mo.id, mo: mo.order_no, sku: va && va.sku || '', nombre: pm.name || '', uom: pm.uom || '',   // UNIDAD2DIC (Moisés, 2-dic-2026): unidad (pz, kit) para la estación
      piezas: num(mo.planned_quantity), entregadas: num(mo.completed_quantity), hechas: av ? av.pz : 0,   // 5-oct-2026: la estación muestra piezas − entregadas
      deadline: (mo.production_deadline_date || '').slice(0, 10), estadoMO: mo.status,
      notas: mo.additional_info || '',
      ruta: ops.map(o => ({ nombre: normop(o), paso: o.operation_name, recurso: o.resource_name, status: o.status })),
      op: { rowId: fila.id, paso: fila.operation_name, recurso: fila.resource_name, status: fila.status,
            planeado: num(fila.planned_time_parameter), tiempoReal: av ? av.seg : num(fila.total_actual_time),
            asignados: (fila.assigned_operators || []).map(o => o.name) },
      // ARMSOL7DIC: todos los pasos abiertos de esta estación en la MO (la pantalla BOM manda el tiempo de cada paso a su renglón)
      pasos: mias.map(o => { const a = leerAvance(mo.additional_info, est.etiqueta(o)); return { rowId: o.id, paso: o.operation_name, status: o.status, tiempoReal: a ? a.seg : num(o.total_actual_time) }; }),
      ingredientes,
    });
  }
  mos.sort((a, b) => (a.id < b.id ? 1 : -1));
  return mos;
}

/* ---------------- Avance en las notas de la MO ---------------- */
// Renglón: "<etiqueta>: <operadores> <pz>/<total> (<dd/mm/aaaa>) · <h> h <mm> min <ss> s"
function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function reLinea(etq) { return new RegExp('^' + escRe(etq) + ':\\s*(.*?)\\s+(\\d+)\\/(\\d+)\\s*\\(([^)]*)\\)(.*)$'); }
function leerAvance(notas, etq) {
  const lines = String(notas || '').split('\n');
  for (const l of lines) {
    const m = l.trim().match(reLinea(etq));
    if (!m) continue;
    const resto = m[5] || '';
    const h = (resto.match(/(\d+)\s*h\b/) || [])[1], mi = (resto.match(/(\d+)\s*min/) || [])[1], s = (resto.match(/(\d+)\s*s\b/) || [])[1];
    return { ops: m[1].split(',').map(x => x.trim()).filter(Boolean), pz: +m[2], total: +m[3], fecha: m[4], seg: (+h || 0) * 3600 + (+mi || 0) * 60 + (+s || 0) };
  }
  return null;
}
function durTxt(seg) {
  seg = Math.round(seg); const h = Math.floor(seg / 3600), m = Math.floor(seg % 3600 / 60), s = seg % 60;
  return (h ? h + ' h ' + String(m).padStart(2, '0') + ' min' : m + ' min') + (s ? ' ' + s + ' s' : '');
}
function fechaMX(d) {
  const p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(d).forEach(x => p[x.type] = x.value);
  return p.day + '/' + p.month + '/' + p.year;
}
// 14-oct-2026 (Moisés): TM-2P va SIN nombre de operador en las notas (fase de pruebas 11-oct → 11-nov-2026)
const SIN_NOMBRE = /^TM-2P\b/;
function escribirAvance(notas, etq, av) {
  const ops = SIN_NOMBRE.test(etq) ? [] : av.ops;
  const linea = etq + ':' + (ops.length ? ' ' + ops.join(', ') : '') + ' ' + av.pz + '/' + av.total + ' (' + av.fecha + ')' + (av.seg > 0 ? ' · ' + durTxt(av.seg) : '');
  const lines = String(notas || '').split('\n');
  const re = reLinea(etq);
  const i = lines.findIndex(l => re.test(l.trim()));
  if (i >= 0) lines[i] = linea; else lines.push(linea);
  return lines.filter((l, j) => l !== '' || j < lines.length - 1).join('\n').replace(/^\n+/, '');
}

/* ---------------- Eventos ---------------- */
const ACCIONES = { start: 'IN_PROGRESS', pausa: 'PAUSED', fin: 'PAUSED', completar: 'COMPLETED' };

async function evento(k, est, env, b) {
  const status = ACCIONES[b && b.accion];
  if (!status) return { ok: false, error: 'Acción inválida' };
  const operador = est.conPin ? String(b.operador || '') : est.operador;
  if (!pinOk(est, env, { operador, pin: b.pin })) return { ok: false, status: 403, error: 'PIN incorrecto' };
  const rowId = parseInt(b.rowId, 10);
  if (!rowId) return { ok: false, error: 'Falta la operación' };
  const seg = Math.max(0, Math.round(num(b.segundos)));
  if (seg > 16 * 3600) return { ok: false, error: 'Tiempo fuera de rango (más de 16 h en un lapso)' };
  const pzLapso = Math.max(0, Math.round(num(b.piezas)));

  const row = await k.get('/manufacturing_order_operation_rows/' + rowId);
  if (!row || row.deleted_at) return { ok: false, status: 404, error: 'La operación ya no existe en Katana' };
  if (!esDeEst(row, est)) return { ok: false, status: 403, error: 'Esa operación no es de la Estación ' + est.nombre };
  const mo = await k.get('/manufacturing_orders/' + row.manufacturing_order_id);
  if (mo.status === 'DONE') return { ok: false, status: 409, error: mo.order_no + ' ya está cerrada en Katana' };
  const etq = est.etiqueta(row);
  // 5-oct-2026: si la estación aún no tiene renglón y la MO ya tiene entregas parciales, el avance arranca en lo entregado
  // (las notas cuentan sobre la MO completa: x/planeadas)
  const prev = leerAvance(mo.additional_info, etq) || { ops: [], pz: num(mo.completed_quantity), total: num(mo.planned_quantity), fecha: '', seg: 0 };
  const suma = b.accion !== 'start';
  const total = num(mo.planned_quantity);

  if (row.status === 'COMPLETED') {
    if (b.accion !== 'completar') return { ok: false, status: 409, error: 'La operación ya está completada en Katana' };
    // KAT429: reintento de un "completar" cuyo estatus sí entró pero las notas no → terminar de escribirlas
    if (prev.pz < total) {
      const nv = { ops: prev.ops.includes(operador) ? prev.ops : prev.ops.concat(operador), pz: total, total, fecha: fechaMX(new Date()), seg: Math.max(prev.seg, num(row.total_actual_time)) };
      await k.patch('/manufacturing_orders/' + mo.id, { additional_info: escribirAvance(mo.additional_info, etq, nv) });
      fotoVencida();
      await sumarHoy(env, est, nv.pz - prev.pz, mo, 0);   // HOYPZ + RESUMEN10DIC
      return { ok: true, repetido: true, mo: mo.order_no, op: resumen(row, nv) };
    }
    return { ok: true, repetido: true, mo: mo.order_no, op: resumen(row, null) };
  }

  // reintento de un evento ya aplicado (el dispositivo perdió la respuesta): no sumar dos veces
  if (suma && b.esperado != null && seg > 0 && row.status === status && Math.abs(prev.seg - (num(b.esperado) + seg)) < 2) {
    return { ok: true, repetido: true, mo: mo.order_no, op: resumen(row, prev) };
  }

  // 16-oct-2026 (M65): "Mario y Miguel" = dos operadores de Katana; se asignan los dos.
  const opIds = [];
  try {
    const ops = await k.getCache('/operators?limit=250', 3600e3);
    for (const nom of operador.split(/\s+y\s+/i)) {
      const hit = ((ops && ops.data) || []).find(o => (o.operator_name || o.name || '').trim().toLowerCase() === nom.trim().toLowerCase());
      if (hit) opIds.push(hit.id);
    }
  } catch (e) { if (e && e.saturado) throw e; }
  const conOp = lista => {
    const out = (lista || []).map(o => ({ operator_id: o.operator_id }));
    for (const id of opIds) if (!out.some(o => o.operator_id === id)) out.push({ operator_id: id });
    return out;
  };

  // avance nuevo (pausa / fin / completar)
  let nuevo = prev;
  if (suma) {
    nuevo = {
      ops: prev.ops.includes(operador) ? prev.ops : prev.ops.concat(operador),
      pz: b.accion === 'completar' ? total : Math.min(total, prev.pz + pzLapso),
      total, fecha: fechaMX(new Date()), seg: prev.seg + seg,
    };
  }

  // 1) PRIMERO la operación (KAT429): se reenvían sus campos tal como están (sin manufacturing_order_id)
  const cuerpo = {
    status,
    operation_id: row.operation_id,
    resource_id: row.resource_id,
    type: row.type,
    planned_time_parameter: num(row.planned_time_parameter),
    assigned_operators: conOp(row.assigned_operators),
    completed_by_operators: status === 'COMPLETED' ? conOp(row.completed_by_operators) : (row.completed_by_operators || []).map(o => ({ operator_id: o.operator_id })),
  };
  // 14-oct-2026: Katana solo acepta total_actual_time cuando la operación YA está COMPLETED. Si viene de NOT_STARTED /
  // IN_PROGRESS / PAUSED se hace en dos pasos: primero el estatus, luego el tiempo (antes se rechazaba y se perdía el registro).
  const tiempoAparte = status === 'COMPLETED' && row.status !== 'COMPLETED';
  if (status === 'COMPLETED' && !tiempoAparte) cuerpo.total_actual_time = Math.round(nuevo.seg);
  if (row.cost_parameter != null) cuerpo.cost_parameter = num(row.cost_parameter);
  if (row.custom_fields) cuerpo.custom_fields = row.custom_fields;
  let despues = row;
  if (status !== row.status || status === 'COMPLETED' || b.accion === 'start') {
    let r = await k.patch('/manufacturing_order_operation_rows/' + rowId, cuerpo);
    if (tiempoAparte && nuevo.seg > 0) r = await k.patch('/manufacturing_order_operation_rows/' + rowId, { ...cuerpo, total_actual_time: Math.round(nuevo.seg) });
    despues = (r && r.id) ? r : await k.get('/manufacturing_order_operation_rows/' + rowId);
    fotoVencida();
  }
  const bien = despues.status === status && (status !== 'COMPLETED' || Math.abs(num(despues.total_actual_time) - nuevo.seg) < 2);
  if (!bien) return { ok: false, status: 502, error: 'Katana no guardó el cambio como se esperaba', op: resumen(despues, nuevo) };

  // 2) DESPUÉS las piezas en las notas (con las notas recién leídas de la MO)
  if (suma && (seg > 0 || pzLapso > 0 || b.accion === 'completar')) {
    await k.patch('/manufacturing_orders/' + mo.id, { additional_info: escribirAvance(mo.additional_info, etq, nuevo) });
    fotoVencida();
    await sumarHoy(env, est, nuevo.pz - prev.pz, mo, nuevo.seg - prev.seg);   // HOYPZ + RESUMEN10DIC
  }
  await ahoraGuardar(env, est, row, mo, b);   // AHORA8DIC
  return { ok: true, mo: mo.order_no, op: resumen(despues, nuevo) };
}

function resumen(r, av) {
  return { rowId: r.id, status: r.status, tiempoReal: av ? av.seg : num(r.total_actual_time), hechas: av ? av.pz : 0,
           asignados: (r.assigned_operators || []).map(o => o.name), completadoPor: (r.completed_by_operators || []).map(o => o.name) };
}

/* ---------------- HOYPZ (14-oct-2026, Moisés): piezas procesadas hoy por estación ----------------
   Cada lapso que una estación captura (pausa / fin / completar) suma sus piezas al contador del día en el KV "TV",
   llave hoy:AAAA-MM-DD (hora de México) → { "TM-2P": n, "Doblez": n, ... } por nombre de estación.
   "Procesadas" = trabajo de esa estación: una pieza que pasa por 4 estaciones cuenta en cada una.
   El contador arranca en 0 cada día; los días anteriores al 14-oct-2026 no existen (antes nadie guardaba el dato por día).
   Lectura y escritura no son atómicas en KV: con capturas simultáneas de dos estaciones podría perderse un lapso (raro). */
const HOY_COL = { 'Corte': 'Corte', 'Taladro': 'Taladro', 'M65': 'M65', 'TM-2P': 'CNC', 'Doblez': 'Doblez', 'Limpieza & SQA': 'Limpieza & SQA' };
async function sumarHoy(env, est, n, mo, seg) {
  n = Math.round(n || 0); seg = Math.max(0, Math.round(seg || 0));
  if (!env || !env.TV || !(n > 0 || seg > 0)) return;
  try {
    const iso = horaMX(new Date()).iso;
    if (n > 0) {
      const key = 'hoy:' + iso;
      const cur = (await env.TV.get(key, 'json')) || {};
      cur[est.nombre] = (cur[est.nombre] || 0) + n;
      await env.TV.put(key, JSON.stringify(cur), { expirationTtl: 400 * 86400 });
    }
    // RESUMEN10DIC (Moy, 10-dic-2026): hoja 5 del tablero de su oficina = lo que hizo cada colaborador en el día.
    // Además del total por estación, se guarda por MO (piezas y segundos del lapso) en dia:AAAA-MM-DD.
    if (mo && mo.order_no) {
      const kd = 'dia:' + iso, d = (await env.TV.get(kd, 'json')) || {};
      const e = d[est.nombre] = d[est.nombre] || {}, va = variante(mo.variant_id), pm = va && va.product_or_material || {};
      const m = e[mo.order_no] = e[mo.order_no] || { pz: 0, seg: 0, sku: va && va.sku || '', nombre: pm.name || '' };
      m.pz += Math.max(0, n); m.seg += seg;
      await env.TV.put(kd, JSON.stringify(d), { expirationTtl: 400 * 86400 });
    }
  } catch (e) {}
}
/* HOYK (14-oct-2026, Moisés: "que Katana sea la única verdad"): las piezas de HOY salen de Katana, no de un contador aparte.
   A la primera lectura del día se guarda una foto base (KV base:AAAA-MM-DD) con lo hecho por MO y columna según las notas
   (x de "x/y"; si la operación ya está COMPLETED y no hay renglón, el total planeado). HOY = lo de ahora − la base,
   nunca negativo. Una MO que sale del tablero (Cynthia la cerró) cuenta como completa en todas sus columnas.
   Así, si alguien corrige una nota en Katana, la TV se corrige sola en la siguiente lectura. */
function hechoCols(r) {
  const o = {};
  for (const [op, st] of r.ops || []) { const av = (r.av || {})[op]; o[op] = av ? (parseInt(av, 10) || 0) : (st === 'COMPLETED' ? (r.plan || 0) : 0); }
  return o;
}
async function hoyKatana(env, D) {
  if (!env.TV || !D || !D.rows) return null;
  const iso = horaMX(new Date()).iso, key = 'base:' + iso, cur = {};
  for (const r of D.rows) cur[r.id] = { plan: r.plan || 0, entr: r.entr || 0, c: hechoCols(r) };
  let base = await env.TV.get(key, 'json');
  if (!base) { base = cur; await env.TV.put(key, JSON.stringify(cur), { expirationTtl: 3 * 86400 }); }
  return { fecha: iso, pz: difPz(base, cur) };
}
// HOYK: piezas por columna entre dos fotos (base → cur). AYER8DIC la reusa con base de ayer → base de hoy.
function difPz(base, cur) {
  const pz = { 'Corte': 0, 'Taladro': 0, 'M65': 0, 'CNC': 0, 'Doblez': 0, 'Limpieza & SQA': 0 };
  for (const id of new Set([...Object.keys(base), ...Object.keys(cur)])) {
    const b = base[id], c = cur[id];
    for (const col of new Set([...Object.keys(b ? b.c : {}), ...Object.keys(c ? c.c : {})])) {
      if (!(col in pz)) continue;
      // lo ya entregado cuenta como hecho en todas las columnas (sin renglón en la nota, el avance arranca en lo entregado)
      const ent = c ? c.entr : (b && b.entr || 0);
      const v0 = b ? Math.max(b.c[col] || 0, ent) : 0, v1 = c ? Math.max(c.c[col] || 0, ent) : (b ? b.plan : 0);
      pz[col] += Math.max(0, v1 - v0);
    }
  }
  return pz;
}
/* AYER8DIC (Moisés): "cuántas piezas dobló Miguel el día inmediato anterior; no acumules ni sumes más días".
   = foto base del último día con foto (L-S) antes de hoy → foto base de hoy (la primera lectura del día, ~6:00). */
async function ayerKatana(env) {
  if (!env.TV) return { ok: false, error: 'sin KV' };
  const hoy = horaMX(new Date()).iso, b1 = await env.TV.get('base:' + hoy, 'json');
  if (!b1) return { ok: true, fecha: '', pz: null, nota: 'falta la foto de hoy (se toma en la primera lectura del día, ~6:00)' };
  for (let i = 1; i <= 3; i++) {
    const d = new Date(Date.parse(hoy + 'T12:00:00Z') - i * 864e5).toISOString().slice(0, 10);
    const b0 = await env.TV.get('base:' + d, 'json');
    if (b0) return { ok: true, fecha: d, pz: difPz(b0, b1) };
  }
  return { ok: true, fecha: '', pz: null, nota: 'sin foto de días anteriores' };
}
async function hoyTV(env) {
  if (!env.TV) return null;
  const iso = horaMX(new Date()).iso, cur = (await env.TV.get('hoy:' + iso, 'json')) || {}, pz = {};
  for (const [nom, col] of Object.entries(HOY_COL)) pz[col] = cur[nom] || 0;
  return { fecha: iso, pz };
}

/* ---------------- utilidades ---------------- */
function pines(env) { try { return JSON.parse(env.PINES || '{}'); } catch (e) { return {}; } }
function num(x) { const n = parseFloat(x); return isFinite(n) ? n : 0; }
function dormir(ms) { return new Promise(r => setTimeout(r, ms)); }
function iguales(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}


/* ---------- Buzón del Tablero de TV ----------
   Descarga la carpeta compartida de Dropbox como ZIP (dl=1), toma el datos-*.json más nuevo y el aviso-*.json más nuevo
   que sea JSON válido (si no hay aviso-*, usa el aviso que trae el datos). Mismo criterio que el robot de GitHub.
   Se guarda 20 s en la caché del Worker para no pegarle a Dropbox en cada consulta de la TV. */
async function tablero(env) {
  if (!env.DROPBOX_URL) return null;
  const cache = caches.default, key = new Request('https://tablero.cache/v1');
  const hit = await cache.match(key);
  if (hit) return await hit.json();
  let u = String(env.DROPBOX_URL).replace('dl=0', 'dl=1');
  if (!/[?&]dl=1/.test(u)) u += (u.includes('?') ? '&' : '?') + 'dl=1';
  const r = await fetch(u, { redirect: 'follow' });
  if (!r.ok) throw new Error('Dropbox respondió ' + r.status);
  const files = await leerZip(new Uint8Array(await r.arrayBuffer()), n => /(^|\/)(datos|aviso)-[^/]*\.json$/.test(n));
  const base = n => n.split('/').pop();
  const datosN = Object.keys(files).filter(n => base(n).startsWith('datos-')).sort((a, b) => base(a) < base(b) ? -1 : 1);
  const avisoN = Object.keys(files).filter(n => base(n).startsWith('aviso-')).sort((a, b) => base(a) < base(b) ? 1 : -1);
  let datos = null, avisoDatos = null, archivo = null;
  for (let i = datosN.length - 1; i >= 0; i--) {
    try { const j = JSON.parse(files[datosN[i]]); if (j && j.datos && j.datos.rows && j.datos.rows.length) { datos = j.datos; avisoDatos = j.aviso || null; archivo = base(datosN[i]); break; } } catch (e) {}
  }
  if (!datos) return null;
  let aviso = null;
  for (const n of avisoN) { try { aviso = JSON.parse(files[n]); break; } catch (e) {} }
  if (!aviso && !avisoN.length) aviso = avisoDatos;
  delete datos.requisicion; (datos.rows || []).forEach(x => { delete x.ocs; });   // la página es pública
  const out = { datos, aviso: aviso || {}, fuente: archivo, leido: new Date().toISOString() };
  await cache.put(key, new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=20' } }));
  return out;
}

/* 16-oct-2026: aviso de la TV RACKS. Mismo ZIP de la carpeta "Tablero TV", pero solo los racksaviso-*.json
   (prefijo distinto: nunca se mezcla con el aviso de MAFESA). Toma el más nuevo que sea JSON válido. Caché 20 s. */
async function racksAviso(env) {
  if (!env.DROPBOX_URL) return null;
  const cache = caches.default, key = new Request('https://tablero.cache/racks-aviso-v1');
  const hit = await cache.match(key);
  if (hit) { const j = await hit.json(); return j.aviso || null; }
  let u = String(env.DROPBOX_URL).replace('dl=0', 'dl=1');
  if (!/[?&]dl=1/.test(u)) u += (u.includes('?') ? '&' : '?') + 'dl=1';
  const r = await fetch(u, { redirect: 'follow' });
  if (!r.ok) throw new Error('Dropbox respondió ' + r.status);
  const files = await leerZip(new Uint8Array(await r.arrayBuffer()), n => /(^|\/)racksaviso-[^/]*\.json$/.test(n));
  const base = n => n.split('/').pop();
  const ns = Object.keys(files).sort((a, b) => base(a) < base(b) ? 1 : -1);
  let aviso = null;
  for (const n of ns) { try { const j = JSON.parse(files[n]); if (j && typeof j === 'object') { aviso = j; break; } } catch (e) {} }
  await cache.put(key, new Response(JSON.stringify({ aviso }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=20' } }));
  return aviso;
}

async function leerZip(b, quiero) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), td = new TextDecoder();
  let e = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
  if (e < 0) throw new Error('ZIP de Dropbox inválido');
  const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const out = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const metodo = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), loc = dv.getUint32(p + 42, true);
    const nombre = td.decode(b.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + xl + cl;
    if (!quiero(nombre)) continue;
    const ini = loc + 30 + dv.getUint16(loc + 26, true) + dv.getUint16(loc + 28, true), crudo = b.subarray(ini, ini + csize);
    let datos;
    if (metodo === 0) datos = crudo;
    else if (metodo === 8) datos = new Uint8Array(await new Response(new Blob([crudo]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else continue;
    out[nombre] = td.decode(datos);
  }
  return out;
}


/* ======================= TVVIVO (10-oct-2026) =======================
   Programa de la última corrida (orden, Laura, cobre, fechas de entrega, material) + estado real de Katana.
   Misma lógica que build_entregas.py del skill tablero-entregas-mafesa para lo que cambia durante el día. */
const VIVO_TTL = 15 * 60e3, VIVO_MIN = 60e3;   // 14-oct-2026: el recálculo lo hace el cron cada 5 min; las consultas de la TV/estaciones solo leen (y recalculan si el cron lleva >12 min sin correr o si una estación acaba de capturar)
const MAF_REC = new Set(['Corte Mafesa', 'Taladro Mafesa', 'M65', 'TM-2P', 'Cuadrado Mafesa', 'Doblez Mafesa', 'Limpieza & SQA']);
const ORDOPS = ['Corte', 'Taladro', 'M65', 'CNC', 'Doblez', 'Limpieza & SQA'];   // M65: 16-oct-2026
const TIPOS_TV = { 'Corte': 1, 'Corte|Taladro': 2, 'Corte|Doblez|Taladro': 3, 'CNC|Corte': 4, 'CNC|Corte|Doblez': 5 };

function horaMX(d) {
  const p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' }).formatToParts(d).forEach(x => p[x.type] = x.value);
  const dias = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { dia: dias[p.weekday], h: +p.hour, m: +p.minute, iso: p.year + '-' + p.month + '-' + p.day,
           stamp: p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':00-06:00' };
}
function enHorario(d) { const h = horaMX(d); return h.dia !== 0 && h.h >= 6 && h.h <= 20; }

async function marcarSucio(env) { try {await env.TV.put('sucio', String(Date.now())); } catch (e) {} }

async function tableroVivo(env, t, forzar) {
  if (!env.TV || !env.KATANA_API_KEY || !t || !t.datos) return null;
  const prev = await env.TV.get('vivo', 'json');
  const sucio = await env.TV.get('sucio');
  const edad = prev ? Date.now() - prev.calc : Infinity;
  const nuevoPrograma = !prev || prev.fuente !== t.fuente;
  const toca = forzar || nuevoPrograma || (sucio && edad > VIVO_MIN) || (enHorario(new Date()) && edad > (forzar ? 0 : 12 * 60e3));
  if (!toca) return { ...prev.out, diagVivo: 'sin recalcular: edad ' + Math.round(edad / 1000) + ' s' };
  if (sucio) fotoVencida();   // que la foto de Katana traiga lo que la estación acaba de escribir
  const F = await foto(katana(env.KATANA_API_KEY));
  const datos = armarVivo(t.datos, F, new Date());
  if (!datos) return prev ? { ...prev.out, diagVivo: 'Katana devolvió 0 MOs abiertas (' + (F && F.mos ? F.mos.size : 'sin foto') + ')' } : null;
  try { const hp = await hoyKatana(env, datos); if (hp) { datos.hoyPz = hp.pz; datos.hoyFecha = hp.fecha; } } catch (e) {}   // HOYK
  const out = { datos, aviso: t.aviso || {}, fuente: t.fuente, leido: new Date().toISOString(), vivo: true };
  try { await env.TV.put('vivo', JSON.stringify({ calc: Date.now(), fuente: t.fuente, out })); }
  catch (e) { out.diagVivo = 'no se pudo guardar en KV: ' + String(e && e.message || e).slice(0, 200); }   // igual se sirve lo recién calculado
  if (sucio) { try { await env.TV.delete('sucio'); } catch (e) {} }
  return out;
}

function tipoTV(names) { const s = [...new Set(names.filter(n => n !== 'Limpieza & SQA'))].sort().join('|'); const t = TIPOS_TV[s]; return t ? 'Tipo ' + t : 'Mixto'; }
function opsTV(ops) {   // igual que opsof() de build_entregas.py: columnas de la TV, dos pasos en la misma columna se fusionan
  const out = new Map();
  for (const o of ops) {
    const n = normop(o); if (!ORDOPS.includes(n)) continue;
    if (!out.has(n)) { out.set(n, o.status); continue; }
    const ss = new Set([out.get(n), o.status]);
    out.set(n, ss.size === 1 && ss.has('COMPLETED') ? 'COMPLETED' : (ss.size === 1 && ss.has('NOT_STARTED') ? 'NOT_STARTED' : 'IN_PROGRESS'));
  }
  return [...out.entries()];
}
function avanceTV(info) {   // igual que avance() de build_entregas.py: {columna: 'x/y'} leído de las notas
  const av = {};
  for (const ln of String(info || '').split('\n')) {
    const mh = ln.match(/^\s*([^:\n]+):(.*)$/); if (!mh) continue;
    const fr = [...mh[2].matchAll(/(?<![\d/])(\d+)\s*\/\s*(\d+)(?![\d/])/g)]; if (!fr.length) continue;
    const mm = fr[fr.length - 1], et = mh[1].trim().toLowerCase();
    const col = et.startsWith('tm-2p') ? 'CNC' : et.startsWith('doblez') ? 'Doblez' : et.startsWith('taladro') ? 'Taladro' : et.startsWith('m65') ? 'M65'
      : et.startsWith('corte') ? 'Corte' : et.startsWith('limpieza') ? 'Limpieza & SQA' : null;
    if (col) av[col] = mm[1] + '/' + mm[2];
  }
  return av;
}

function armarVivo(D0, F, ahora) {
  if (!F || !F.mos || !F.mos.size) return null;   // Katana vacío o caído: no borrar la TV
  const H = horaMX(ahora), D = JSON.parse(JSON.stringify(D0));
  const base = D.rows || [], idx = new Map(), rows = [];
  const llenar = (r, mo, ops) => {
    if (ops.length) r.ops = opsTV(ops);
    r.av = avanceTV(mo.additional_info);
    r.plan = Math.round(num(mo.planned_quantity)); r.entr = Math.round(num(mo.completed_quantity));
    r.piezas = Math.round(num(mo.remaining_quantity) || num(mo.planned_quantity));   // FALTAN = Remaining de Katana (PZ7OCT)
    r.deadline = (mo.production_deadline_date || r.deadline || '').slice(0, 10);
    r.prio = /prioridad/i.test(mo.additional_info || '');
    if (r.cu == null) r.cu = /\bCU\b/.test(String(r.nombre || '').toUpperCase());
    const pend = (r.ops || []).filter(x => x[1] !== 'COMPLETED').map(x => x[0]);
    if (pend.every(n => n === 'Limpieza & SQA')) r.grp = 'limp';                         // regla 3-oct: solo falta Limpieza & SQA
    else if (r.prio) r.grp = 'urge';                                                      // Laura primero
    else if (r.grp === 'limp' || r.grp === 'urge') r.grp = r.entrega === H.iso ? 'hoy' : 'sig';
    return r;
  };
  base.forEach((r, i) => {
    const mo = F.mos.get(r.id); if (!mo || mo.status === 'DONE') return;   // Cynthia ya la liberó
    idx.set(r.id, i); rows.push(llenar(r, mo, F.ops.get(r.id) || []));
  });
  // MOs que nacieron después de la corrida (reposición, Cynthia, Lupita): solo MAFESA (todas sus operaciones en recursos MAFESA)
  for (const [id, mo] of F.mos) {
    if (idx.has(id) || mo.status === 'DONE') continue;
    // solo las que nacieron DESPUÉS de la corrida (las viejas que el programa no trae, las dejó fuera a propósito: sin demanda MAFESA)
    if (!D0.stamp || !mo.created_at || Date.parse(mo.created_at) <= Date.parse(D0.stamp)) continue;
    const ops = F.ops.get(id) || [];
    const rec = ops.map(o => (o.resource_name || '').trim());
    if (!ops.length || !rec.every(x => MAF_REC.has(x)) || !rec.some(x => x !== 'Limpieza & SQA')) continue;
    const va = variante(mo.variant_id), pm = va && va.product_or_material || {};
    const r = { mo: mo.order_no, id, sku: va && va.sku || '', nombre: pm.name || '', so: '', sos: [], nota: '', ocCob: [], nuevo: true,
                entrega: (mo.production_deadline_date || H.iso).slice(0, 10) };
    llenar(r, mo, ops); r.tipo = tipoTV(r.ops.map(x => x[0]));
    if (!r.grp) r.grp = r.entrega === H.iso ? 'hoy' : 'sig';
    rows.push(r);
  }
  // mismo orden del skill: limpieza al final · Laura · fecha de entrega · cobre · y lo demás como lo dejó la corrida
  const key = r => [r.grp === 'limp' ? 1 : 0, r.prio && r.grp !== 'limp' ? 0 : 1, r.entrega || '9999', r.cu ? 0 : 1, idx.has(r.id) ? idx.get(r.id) : 1e6];
  rows.sort((a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; });
  D.rows = rows;
  // avance por proceso en piezas (mismo cálculo del skill, regla 4-oct)
  const COLP = { 'CNC': 'TM-2P', 'Limpieza & SQA': 'Limpieza' }, T = {}, Hh = {};
  for (const r of rows) for (const [op, st] of r.ops || []) {
    const k = COLP[op] || op, q = r.piezas, av = (r.av || {})[op];
    T[k] = (T[k] || 0) + q; Hh[k] = (Hh[k] || 0) + (st === 'COMPLETED' ? q : (av ? Math.min(q, parseInt(av, 10)) : 0));
  }
  D.avProc = ['Corte', 'Taladro', 'M65', 'TM-2P', 'Doblez', 'Limpieza'].filter(k => T[k]).map(k => ({ p: k, h: Hh[k], t: T[k], pct: Math.round(100 * Hh[k] / T[k]) }));
  const limp = rows.filter(r => r.grp === 'limp'), skAll = new Set(rows.map(r => r.sku)), skL = new Set(limp.map(r => r.sku));
  D.alertaLimpieza = limp.length ? { n: limp.length, skus: skL.size, total: skAll.size, pct: Math.round(100 * skL.size / Math.max(1, skAll.size)) } : null;
  D.programa = D0.stamp || '';   // hora de la corrida que dejó el orden
  D.stamp = H.stamp;             // hora de esta lectura de Katana
  D.vivo = true;
  return D;
}


/* ======================= AHORA8DIC (Moisés, 8-dic-2026) =======================
   Tablero privado de la oficina de Moisés: "solo lo que en ese momento está procesando cada departamento" (Racks primero).
   · Cada START / PAUSA / FIN de una estación (o de un item en la pantalla BOM) se anota en el KV TV, llave "ahora".
     La pantalla BOM manda además el item (item, itemNom, paso, compKey, itemTotal); el operador no ve ningún cambio.
   · GET /ahora (público, sin código: Moisés no lo pidió) junta ese registro con la foto de Katana:
     trabajando = START sin PAUSA/FIN; pausa = PAUSA de hoy; una operación IN_PROGRESS en Katana sin registro también cuenta.
   · Nunca escribe en Katana. */
const AHORA_DEP = [['Habilitado', ['Corte Sierra', 'Doblez']], ['Láser', ['Corte Laser']], ['Router', ['Router']],
  ['Armado 1', ['Armado y Soldadura']], ['Pintura', ['Pintura']], ['Vestido', ['Vestido', 'Colocación Dunnage']],
  // MAF8DIC (Moisés, 8-dic-2026): hoja 2 del tablero de la oficina = MAFESA
  ['Corte Mafesa', ['Corte Mafesa']], ['Taladro / M65', ['Taladro Mafesa', 'Ø', 'M65']], ['TM-2P', ['TM-2P', 'Cuadrado Mafesa']],
  ['Doblez Mafesa', ['Doblez Mafesa']], ['Limpieza & SQA', ['Limpieza & SQA']]];
const AHORA_MAF = new Set(['Corte Mafesa', 'Taladro / M65', 'TM-2P', 'Doblez Mafesa', 'Limpieza & SQA']);
function depDe(rec) { rec = (rec || '').trim(); const d = AHORA_DEP.find(x => x[1].includes(rec)); return d ? d[0] : ''; }
function estDeRec(rec) { rec = (rec || '').trim(); return Object.values(ESTACIONES).find(e => e.recursos.includes(rec)) || null; }
async function ahoraGuardar(env, est, row, mo, b) {
  if (!env || !env.TV) return;
  try {
    const dep = depDe(row.resource_name); if (!dep) return;
    const s = (await env.TV.get('ahora', 'json')) || { rows: {}, fin: {} };
    s.rows = s.rows || {}; s.fin = s.fin || {};
    const item = String(b.item || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6), ipaso = String(b.paso || '').slice(0, 20);
    const key = row.id + (item ? '|' + item + '|' + ipaso : ''), now = new Date().toISOString();
    if (b.accion === 'fin' || b.accion === 'completar') { delete s.rows[key]; s.fin[dep] = now; }
    else {
      const prev = s.rows[key] || {}, va = variante(mo.variant_id), pm = va && va.product_or_material || {};
      s.rows[key] = { dep, rowId: row.id, moId: mo.id, mo: mo.order_no, sku: va && va.sku || prev.sku || '', nombre: pm.name || prev.nombre || '',
        paso: (row.operation_name || '').trim(), recurso: (row.resource_name || '').trim(), operador: est.operador,
        accion: b.accion, inicio: b.accion === 'start' ? now : (prev.inicio || null), t: now,
        item, itemNom: String(b.itemNom || '').slice(0, 80), itemPaso: ipaso,
        compKey: String(b.compKey || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40), itemTotal: Math.max(0, Math.round(num(b.itemTotal))) };
    }
    const lim = Date.now() - 3 * 864e5, hoy = horaMX(new Date()).iso;
    for (const [kk, v] of Object.entries(s.rows)) if (Date.parse(v.t) < lim || (v.accion !== 'start' && horaMX(new Date(v.t)).iso !== hoy)) delete s.rows[kk];
    await env.TV.put('ahora', JSON.stringify(s));
  } catch (e) { console.error('AHORA8DIC guardar · ' + String(e && e.message || e)); }
}
async function ahora(env, k) {
  const s = (env.TV && await env.TV.get('ahora', 'json')) || { rows: {}, fin: {} };
  let F = null, falla = '';
  try { F = await foto(k); } catch (e) { falla = String(e && e.message || e).slice(0, 200); }
  const hoy = horaMX(new Date()).iso, out = [], vistos = new Set(), rowsK = new Map(), comp = {};
  if (F) for (const lista of F.ops.values()) for (const o of lista) rowsK.set(o.id, o);
  const avance = (o, e) => {
    const mo = F && F.mos.get(o.manufacturing_order_id); if (!mo) return;
    const est = estDeRec(o.resource_name), av = est ? leerAvance(mo.additional_info, est.etiqueta(o)) : null;
    const va = variante(mo.variant_id), pm = va && va.product_or_material || {};
    e.mo = mo.order_no; e.sku = e.sku || (va && va.sku) || ''; e.nombre = e.nombre || pm.name || ''; e.uom = pm.uom || '';
    e.hechas = av ? av.pz : 0; e.total = num(mo.planned_quantity); e.segAcum = av ? av.seg : 0;
    e.metaSeg = num(o.planned_time_parameter); e.deadline = (mo.production_deadline_date || '').slice(0, 10);
  };
  for (const v of Object.values(s.rows || {})) {
    const o = rowsK.get(v.rowId);
    if (F && !String(v.rowId).startsWith('L:') && (!o || o.status === 'COMPLETED')) continue;   // L: = item sin operación propia (LIBRE8DIC)   // la operación ya se cerró o la MO ya no está abierta
    if (v.accion === 'pausa' && horaMX(new Date(v.t)).iso !== hoy) continue;
    if (v.accion === 'start' && !v.item && o && o.status !== 'IN_PROGRESS') continue;
    vistos.add(v.rowId);
    const e = { ...v, estado: v.accion === 'start' ? 'trabajando' : 'pausa' };
    if (o) avance(o, e);
    if (v.item) {
      e.hechas = 0; e.total = v.itemTotal || 0; e.metaSeg = 0;
      if (v.compKey) {
        if (!comp[v.compKey]) comp[v.compKey] = ((await env.TV.get('comp:' + v.compKey, 'json')) || { cnt: {} }).cnt || {};
        e.hechas = comp[v.compKey][v.item + '|' + v.itemPaso] || 0;
      }
    }
    out.push(e);
  }
  if (F) for (const o of rowsK.values()) {   // arrancadas antes de AHORA8DIC o directo en Katana
    if (o.status !== 'IN_PROGRESS' || vistos.has(o.id)) continue;
    const dep = depDe(o.resource_name); if (!dep) continue;
    const e = { dep, rowId: o.id, paso: (o.operation_name || '').trim(), recurso: (o.resource_name || '').trim(), operador: (o.assigned_operators || []).map(x => x.name).join(', '),
      accion: 'start', inicio: null, estado: 'trabajando', sinRegistro: true };
    avance(o, e); out.push(e);
  }
  // PROY8DIC (Moisés, 8-dic-2026): avance de cada MO abierta de racks (para el cuadro de cada proyecto en el tablero de la oficina)
  const mos = [];
  if (F) for (const [id, mo] of F.mos) {
    if (mo.status === 'DONE') continue;
    const ops = (F.ops.get(id) || []).filter(o => depDe(o.resource_name));
    if (!ops.length) continue;
    const va = variante(mo.variant_id), pm = va && va.product_or_material || {}, plan = num(mo.planned_quantity);
    mos.push({ id, hoja: ops.some(o => AHORA_MAF.has(depDe(o.resource_name))) ? 'mafesa' : 'racks', mo: mo.order_no, sku: va && va.sku || '', nombre: pm.name || '', uom: pm.uom || '', plan, entr: num(mo.completed_quantity),
      deadline: (mo.production_deadline_date || '').slice(0, 10),
      ops: ops.map(o => { const est = estDeRec(o.resource_name), av = est ? leerAvance(mo.additional_info, est.etiqueta(o)) : null;
        return { paso: (o.operation_name || '').trim(), dep: depDe(o.resource_name), status: o.status, hechas: o.status === 'COMPLETED' ? plan : (av ? av.pz : 0) }; }) });
  }
  return { ok: true, hora: new Date().toISOString(), deps: AHORA_DEP.map(d => d[0]), trabajos: out, fin: s.fin || {}, mos, falla };
}
