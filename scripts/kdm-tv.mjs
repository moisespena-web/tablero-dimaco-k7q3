#!/usr/bin/env node
/*
 * kdm-tv.mjs · Genera kdm.json (Tablero de piso MAFESA) con datos de KDM (D1 "kmd").
 *
 * Regla del dueño: "ver lo mismo que vemos en KDM y no inventar nada más".
 * Cada número sale de una consulta a KDM; las fórmulas son copia de la app web de KDM:
 *   - Avance por estación de cada MO ......... AVEST19DIC (vista MOs): SUM(piezas) / SUM(MIN(hechas,piezas)) / SUM(hechas)
 *   - Estado de la MO ......................... moSt: abierta = En planeación, liberada = En producción, pausa_desde = En pausa
 *   - Entrega / Vencida ....................... mo.fecha_req (decisión de Moisés 20-dic); sin fecha_req → ot_programa como recalc() de KDM
 *   - Qty faltante (pz) ....................... kpiData(): por partida de OT abierta, cantidad − entregado (solo si > 0), filtrado a MAFESA
 *   - Necesidades de material ................. NEC19DIC (necLoad/necRows), filtro Cliente = MAF (el default de KDM)
 *   - Producido por mes ....................... v_prod_mes (mes de fabricación) + entregas_hist (Bind, hasta 9-dic-2026)
 *   - Entregas por semana ..................... ot_entregas (remisiones/PL capturados en KDM)
 *
 * Uso:
 *   CF_API_TOKEN=... [CF_ACCOUNT_ID=...] node scripts/kdm-tv.mjs            -> escribe kdm.json en la raíz del repo
 *   node scripts/kdm-tv.mjs --fixture <dir> [--out <archivo>]              -> responde cada consulta con <dir>/<nombre>.json
 *     (si falta un archivo, imprime el SQL de esa consulta y sale con código 3: así se arma la carpeta de prueba;
 *      con --seguir lo toma como vacío y continúa, para ver de una vez todas las consultas que faltan)
 *   node scripts/kdm-tv.mjs --hoy 2026-12-20 ...                           -> fija "hoy" (solo para pruebas)
 *
 * Node 20+, sin dependencias.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DB_ID = "41d6583a-befb-4778-8642-d89e16275df3";
const CLIENTE = "MAF"; // clientes.abreviatura de MAFESA
const LIMP_COD = ["M05", "M06"]; // Limpieza + Inspección (antes "Limpieza & SQA" en Katana)

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const FIXTURE = opt("--fixture");
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = opt("--out") || join(ROOT, "kdm.json");

/* ---------- fecha y hora de México (UTC−6, sin horario de verano desde 2022) ---------- */
const OFF = 6 * 3600000;
const pad = (n) => String(n).padStart(2, "0");
const isoD = (d) => d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate());
const ahoraMx = new Date(Date.now() - OFF);
const HOY = opt("--hoy") || isoD(ahoraMx);
const hoyD = new Date(HOY + "T00:00:00Z");
const addD = (d, n) => new Date(d.getTime() + n * 86400000);
const dw = (hoyD.getUTCDay() + 6) % 7; // lunes = 0 (igual que kpiData de KDM)
const LUN = addD(hoyD, -dw), DOM = addD(LUN, 6), LUN_P = addD(LUN, -7), DOM_P = addD(LUN, -1);
const STAMP = isoD(ahoraMx) + "T" + pad(ahoraMx.getUTCHours()) + ":" + pad(ahoraMx.getUTCMinutes()) + ":" + pad(ahoraMx.getUTCSeconds()) + "-06:00";
const MESC = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const rango = (a, b) => a.getUTCMonth() === b.getUTCMonth()
  ? a.getUTCDate() + "-" + b.getUTCDate() + " " + MESC[a.getUTCMonth()]
  : a.getUTCDate() + " " + MESC[a.getUTCMonth()] + "-" + b.getUTCDate() + " " + MESC[b.getUTCMonth()];

/* ---------- acceso a D1 ---------- */
const CF = "https://api.cloudflare.com/client/v4";
let ACCOUNT = process.env.CF_ACCOUNT_ID || "";
async function cf(path, init = {}) {
  const tok = process.env.CF_API_TOKEN;
  if (!tok) throw new Error("Falta CF_API_TOKEN (token de Cloudflare con permiso D1 Read).");
  const r = await fetch(CF + path, { ...init, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json", ...(init.headers || {}) } });
  let j; try { j = await r.json(); } catch { throw new Error(`Cloudflare respondió ${r.status} sin JSON en ${path}`); }
  if (!r.ok || j.success === false) throw new Error(`Cloudflare ${r.status} en ${path}: ${JSON.stringify(j.errors || j).slice(0, 400)}`);
  return j;
}
async function cuenta() {
  if (ACCOUNT) return ACCOUNT;
  const j = await cf("/accounts?per_page=50");
  const xs = j.result || [];
  if (!xs.length) throw new Error("El token no ve ninguna cuenta de Cloudflare. Define CF_ACCOUNT_ID o da al token acceso a la cuenta.");
  if (xs.length > 1) console.warn(`Aviso: el token ve ${xs.length} cuentas; se usa la primera (${xs[0].name}). Define CF_ACCOUNT_ID para fijarla.`);
  return (ACCOUNT = xs[0].id);
}
async function q(nombre, sql) {
  sql = sql.replace(/\s+/g, " ").trim();
  if (!/^(SELECT|WITH)\b/i.test(sql)) throw new Error("Solo se permiten SELECT: " + nombre);
  if (FIXTURE) {
    const f = join(FIXTURE, nombre + ".json");
    if (!existsSync(f)) { console.log(`FALTA ${f}\n-- ${nombre}\n${sql}`); if (args.includes("--seguir")) return []; process.exit(3); }
    const j = JSON.parse(readFileSync(f, "utf8"));
    return Array.isArray(j) ? j : (j[0] && j[0].results) || j.results || j.result?.[0]?.results || [];
  }
  const acc = await cuenta();
  const j = await cf(`/accounts/${acc}/d1/database/${DB_ID}/query`, { method: "POST", body: JSON.stringify({ sql }) });
  const r = (j.result || [])[0];
  if (!r || r.success === false) throw new Error("D1 falló en " + nombre + ": " + JSON.stringify(r || j).slice(0, 400));
  return r.results || [];
}
const lista = (xs) => (xs.length ? [...new Set(xs)].map((x) => +x).filter((x) => Number.isFinite(x)).join(",") : "0");
const sq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/* Tablas comunes: partida de OT abierta → PO → cliente MAFESA */
const J_CLI = `JOIN ot_partidas op ON op.id=m.ot_partida_id JOIN ot o ON o.id=op.ot_id JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id`;
const MAT = (pid, rev) => `CASE WHEN EXISTS (SELECT 1 FROM bom b JOIN articulos a ON a.id=b.articulo_id WHERE b.producto_id=${pid} AND b.revision=${rev} AND lower(a.subfamilia) LIKE '%cobre%') THEN 'cu'
  WHEN EXISTS (SELECT 1 FROM bom b JOIN articulos a ON a.id=b.articulo_id WHERE b.producto_id=${pid} AND b.revision=${rev} AND lower(a.subfamilia) LIKE '%aluminio%') THEN 'al' ELSE 'otro' END`;

async function main() {
  /* 1 · Estaciones de la línea MAFESA (M01…M08), en el orden de KDM */
  const EST = await q("estaciones", `SELECT id,codigo,nombre,orden FROM estaciones WHERE linea='M' AND activo=1 ORDER BY orden`);

  /* 2 · MOs abiertas de MAFESA (KDM: abierta = En planeación, liberada = En producción). Las cerradas
         (lista para facturar / embarque) ya no están en proceso. */
  const MO = await q("mos", `SELECT m.id,m.numero,m.ot_num ot,m.cantidad,m.fecha_req fr,m.estado,m.pausa_desde,m.pausa_motivo,m.ot_partida_id opid,
    p.sku,p.nombre,pc.oc_cliente oc,op.cantidad otq,
    COALESCE((SELECT SUM(e.cantidad) FROM ot_entregas e WHERE e.ot_partida_id=op.id),0) ent,
    (SELECT MIN(g.fecha) FROM ot_programa g WHERE g.ot_partida_id=op.id AND g.fecha>=${sq(HOY)}) prox,
    (SELECT MAX(g.fecha) FROM ot_programa g WHERE g.ot_partida_id=op.id AND g.fecha<${sq(HOY)}) pasada,
    ${MAT("m.producto_id", "m.bom_rev")} mat
    FROM mo m JOIN productos p ON p.id=m.producto_id ${J_CLI}
    WHERE c.abreviatura=${sq(CLIENTE)} AND m.estado IN ('abierta','liberada') ORDER BY m.ot_num,m.consec`);

  /* 3 · Avance por estación (copia de AVEST19DIC de KDM) */
  const OPS = MO.length ? await q("ops", `SELECT o.mo_id,e.codigo c,e.nombre n,MIN(o.secuencia) s,SUM(o.piezas) p,SUM(MIN(o.hechas,o.piezas)) h,SUM(o.hechas) hr
    FROM mo_operaciones o JOIN estaciones e ON e.id=o.estacion_id WHERE o.mo_id IN (${lista(MO.map((m) => m.id))})
    GROUP BY o.mo_id,e.id ORDER BY o.mo_id,s`) : [];
  const G = {}; for (const o of OPS) (G[o.mo_id] = G[o.mo_id] || []).push(o);

  /* 4 · Qty faltante (pz): kpiData de KDM → por partida de OT abierta, cantidad − entregado, solo las > 0 */
  const FAL = (await q("faltante", `SELECT COALESCE(SUM(f),0) falta,COUNT(*) n FROM (SELECT op.cantidad-COALESCE((SELECT SUM(e.cantidad) FROM ot_entregas e WHERE e.ot_partida_id=op.id),0) f
    FROM ot_partidas op JOIN ot o ON o.id=op.ot_id JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id
    WHERE o.estado='abierta' AND c.abreviatura=${sq(CLIENTE)}) WHERE f>0`))[0] || { falta: 0 };

  /* 5 · Producido por mes, y entregas (ot_entregas) por día de esta semana y la pasada, separadas por material del BOM */
  const ENT_SQL = (extra, grp) => `SELECT ${grp} k,${MAT("op.producto_id", "pr.bom_rev")} mat,SUM(e.cantidad) q
    FROM ot_entregas e JOIN ot_partidas op ON op.id=e.ot_partida_id JOIN productos pr ON pr.id=op.producto_id JOIN ot o ON o.id=op.ot_id
    JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id
    WHERE c.abreviatura=${sq(CLIENTE)} AND o.estado<>'cancelada' ${extra} GROUP BY k,mat ORDER BY k`;
  /* 20-dic-2026 (Moisés): 12 meses móviles + el mes actual (dic-25 a dic-26); cada mes nuevo se recorre.
     Lo anterior a KDM sale de entregas_hist (piezas facturadas a MAFESA en Bind). v_prod_mes solo trae
     piezas que no estaban facturadas al 9-dic-2026, así no se cuentan dos veces. */
  const ini12 = (() => { const d = new Date(Date.UTC(hoyD.getUTCFullYear(), hoyD.getUTCMonth() - 12, 1)); return isoD(d); })();
  /* PRODMES02ENE (Moisés, 2-ene-2027): igual que la gráfica de KDM, el mes es el de FABRICACIÓN, no el de entrega.
     v_prod_mes = última operación de cada MO + prod_base (lo hecho antes de las MO de KDM). Las semanas siguen siendo entregas. */
  const EM = await q("producido_mes", `SELECT mes k,mat,q FROM v_prod_mes WHERE cliente=${sq(CLIENTE)} AND mes>=${sq(ini12.slice(0, 7))} AND mes<=${sq(HOY.slice(0, 7))}`);
  const EH = await q("entregas_hist", `SELECT mes,cu,al,otro FROM entregas_hist WHERE cliente=${sq(CLIENTE)} AND mes>=${sq(ini12.slice(0, 7))}`);
  const ED = await q("entregas_dia", ENT_SQL(`AND e.fecha>=${sq(isoD(LUN_P))} AND e.fecha<=${sq(isoD(DOM))}`, "e.fecha"));

  /* 6 · Piezas capturadas HOY por estación (lapsos cerrados en las estaciones KDM) */
  const HY = await q("hoy_pz", `SELECT e.nombre n,SUM(l.piezas) pz FROM est_lapsos l JOIN mo_operaciones x ON x.id=l.op_id JOIN estaciones e ON e.codigo=l.estacion
    JOIN mo m ON m.id=x.mo_id ${J_CLI}
    WHERE c.abreviatura=${sq(CLIENTE)} AND l.fin IS NOT NULL AND date(l.fin,'-6 hours')=${sq(HOY)} GROUP BY e.id`);

  /* 7 · Necesidades de material (copia de NEC19DIC de KDM, filtro Cliente = MAF) */
  const NEC = await necesidades();

  /* ---------- armar renglones ---------- */
  const estN = {}; for (const e of EST) estN[e.codigo] = e;
  const usadas = new Set();
  const rows = MO.map((m) => {
    const ops = G[m.id] || [];
    let pausa = !!(m.pausa_desde && m.estado === "liberada"), marcada = false;
    const o2 = ops.map((o) => {
      usadas.add(o.c);
      // KDM moAvEst: ✓ si h >= p · "h/p" en naranja si ya hay hechas · "−" si no ha iniciado
      let st = o.h >= o.p ? "COMPLETED" : o.hr > 0 ? "IN_PROGRESS" : "NOT_STARTED";
      // La pausa es de la MO completa en KDM; se marca en la estación donde va (la primera sin terminar)
      if (pausa && !marcada && st !== "COMPLETED") { st = "PAUSED"; marcada = true; }
      return [o.n, st];
    });
    // "hechas/piezas" por estación, solo donde ya hay piezas hechas (como KDM, que pinta h/p en naranja solo si hechas > 0)
    const av = {}; for (const o of ops) if (o.hr > 0) av[o.n] = fmt(o.h) + "/" + fmt(o.p);
    const falt = (+m.otq || 0) - (+m.ent || 0);
    // 20-dic (Moisés): la TV usa la FECHA REQUERIDA de la MO (mo.fecha_req). Solo si la MO no la tiene,
    // se usa el programa de entregas de la OT (próxima fecha; si ya pasaron todas y falta → Vencida).
    let entrega = m.fr || m.prox || null, deadline = m.fr || m.prox || (falt > 0 && m.pasada ? m.pasada : null);
    const pend = ops.filter((o) => o.h < o.p);
    const limp = ops.length > 0 && pend.length > 0 && pend.every((o) => LIMP_COD.includes(o.c));
    const grp = limp ? "limp" : entrega === HOY ? "hoy" : "sig";
    let nota = "";
    if (pausa) nota = "EN PAUSA"; // el motivo va en pausaMotivo (en la TV no cabe junto a la fecha)
    else if (!ops.length) nota = "SIN ESTACIONES";
    else if (m.estado === "abierta") nota = "EN PLANEACIÓN";
    return {
      id: m.id, mo: "MO " + m.numero, sku: m.sku, nombre: m.nombre,
      piezas: +m.cantidad, plan: +m.cantidad, entr: 0, // la MO entrega al cerrarse; mientras está abierta no hay entregadas
      entrega, deadline, fr: m.fr || null, ops: o2, av, grp, prio: false, nota,
      so: "OT " + m.ot + " · OC " + (m.oc || ""), ot: m.ot, oc: m.oc || "",
      cu: m.mat === "cu", estadoKDM: m.estado, pausaMotivo: pausa ? m.pausa_motivo || "" : undefined,
    };
  });

  // Programa de entregas: primero la fecha más vieja (vencidas arriba), luego por número de MO
  rows.sort((a, b) => String(a.deadline || "9999").localeCompare(String(b.deadline || "9999")) || a.mo.localeCompare(b.mo));

  /* Avance por proceso: suma por estación de las MOs abiertas (mismas cifras de AVEST) */
  const AP = {};
  for (const o of OPS) { const a = (AP[o.c] = AP[o.c] || { p: o.n, h: 0, t: 0 }); a.h += +o.h; a.t += +o.p; }
  // Columnas: estaciones de KDM que usan las MOs abiertas, en el orden en que las recorren las rutas
  // (posición promedio dentro de la ruta de cada MO; empate → estaciones.orden de KDM)
  const rk = {};
  for (const id in G) G[id].forEach((o, i) => { const x = (rk[o.c] = rk[o.c] || { s: 0, n: 0 }); x.s += i; x.n++; });
  const prom = (c) => (rk[c] ? rk[c].s / rk[c].n : 99);
  const estaciones = EST.filter((e) => usadas.has(e.codigo))
    .sort((a, b) => prom(a.codigo) - prom(b.codigo) || a.orden - b.orden)
    .map((e) => ({ c: e.codigo, n: e.nombre }));
  const avProc = estaciones.map((e) => { const a = AP[e.c]; return { p: a.p, c: e.c, h: a.h, t: a.t, pct: a.t ? Math.floor((100 * a.h) / a.t) : 0 }; });

  /* Alerta de Limpieza/Inspección (regla 3-oct-2026: > 30 % de los SKUs con MO abierta solo esperan Limpieza/Inspección) */
  let alertaLimpieza = null;
  const skus = new Set(rows.map((r) => r.sku)), skL = new Set(rows.filter((r) => r.grp === "limp").map((r) => r.sku));
  if (skus.size && skL.size / skus.size > 0.3)
    alertaLimpieza = { n: rows.filter((r) => r.grp === "limp").length, skus: skL.size, total: skus.size, pct: Math.round((100 * skL.size) / skus.size) };

  /* Entregas por mes */
  const mesAct = HOY.slice(0, 7), MM = {};
  for (const x of EM) { const o = (MM[x.k] = MM[x.k] || { m: x.k, cu: 0, al: 0, otro: 0 }); o[x.mat] += +x.q || 0; }
  for (const h of EH) { const o = (MM[h.mes] = MM[h.mes] || { m: h.mes, cu: 0, al: 0, otro: 0 }); o.cu += +h.cu || 0; o.al += +h.al || 0; o.otro += +h.otro || 0; }
  const meses = [];
  { let [a, b] = ini12.slice(0, 7).split("-").map(Number);   // siempre los 13 meses, aunque alguno no tenga dato
    for (;;) { const k = a + "-" + pad(b); meses.push(MM[k] || { m: k, cu: 0, al: 0, otro: 0, ...(k < mesAct ? { sd: true } : {}) }); if (k >= mesAct) break; if (++b > 12) { b = 1; a++; } } }
  const sem = (d1, d2) => { const o = { cu: 0, al: 0, otro: 0, rango: rango(d1, d2) }, A = isoD(d1), B = isoD(d2); for (const x of ED) if (x.k >= A && x.k <= B) o[x.mat] += +x.q || 0; return o; };
  const entregasMes = meses.length ? { mes: mesAct, meses, semanas: { actual: sem(LUN, DOM), pasada: sem(LUN_P, DOM_P) } } : null;

  /* Piezas de hoy por estación */
  let hoyPz = null;
  if (HY.length) { hoyPz = {}; for (const e of estaciones) hoyPz[e.n] = 0; for (const x of HY) hoyPz[x.n] = +x.pz || 0; }


  /* VIVO22DIC (Moisés, 22-dic-2026): datos para "DIMACO en VIVO" (oficina/): estaciones de las dos líneas,
     lapsos abiertos, capturas de 2 días y avance de todas las MOs abiertas. Si algo falla, kdm.json sale igual sin "vivo". */
  let vivo = null;
  try {
    const vEst = await q("v_est", `SELECT codigo c,nombre n,linea l,orden o FROM estaciones WHERE activo=1 ORDER BY linea,orden`);
    const vLap = await q("v_lap", `SELECT l.id,e.codigo c,l.inicio i,l.operador op,m.numero mo,p.nombre pn,x.hechas h,x.piezas pz,x.item it
      FROM est_lapsos l JOIN mo_operaciones x ON x.id=l.op_id JOIN estaciones e ON e.id=x.estacion_id JOIN mo m ON m.id=x.mo_id JOIN productos p ON p.id=m.producto_id
      WHERE l.fin IS NULL ORDER BY l.inicio`);
    /* Armado y Soldadura 1 mandó capturas de miles (21-dic): no son piezas reales, no se cuentan.
       AJUSTE28DIC: los ajustes por conteo físico (origen "Ajuste conteo") tampoco: no son trabajo del momento. */
    const vCap = await q("v_cap", `SELECT c.estacion c,c.n,c.recibido r,c.origen o,m.numero mo,c.item it FROM mo_capturas c LEFT JOIN mo m ON m.id=c.mo_id
      WHERE c.recibido>=datetime('now','-2 days') AND NOT (c.origen LIKE 'Armado y Soldadura%' AND c.n>=300) AND c.origen NOT LIKE 'Ajuste%' ORDER BY c.recibido DESC LIMIT 600`);
    const vMo = await q("v_mo", `SELECT m.numero mo,c.abreviatura cli,p.nombre pn,m.cantidad q,m.fecha_req fr,e.codigo ec,MIN(x.secuencia) s,SUM(x.piezas) p,SUM(MIN(x.hechas,x.piezas)) h
      FROM mo m JOIN productos p ON p.id=m.producto_id ${J_CLI} JOIN mo_operaciones x ON x.mo_id=m.id JOIN estaciones e ON e.id=x.estacion_id
      WHERE m.estado IN ('abierta','liberada') GROUP BY m.id,e.id ORDER BY m.numero,s`);
    vivo = { est: vEst, lap: vLap, cap: vCap, mo: vMo };
  } catch (e) { console.warn("vivo falló: " + e.message); }
  const datos = {
    fuente: "KDM", modo: "entregas", cliente: CLIENTE, stamp: STAMP, hoy: HOY,
    estaciones, rows, avProc, faltaPz: +FAL.falta || 0,
    material: NEC.material, materialDet: NEC.det, materialNota: "",
    entregasMes, hoyPz, alertaLimpieza, vivo,
  };
  for (const k of Object.keys(datos)) if (datos[k] == null) delete datos[k];
  writeFileSync(OUT, JSON.stringify({ datos }, null, 1) + "\n");
  console.log(`kdm.json · ${rows.length} MOs · ${estaciones.length} estaciones · faltan ${datos.faltaPz} pz · ${NEC.material.length} materiales por comprar · ${STAMP}`);
}

const fmt = (n) => { n = +n || 0; return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100); };

/* ---------- Necesidades de material (KDM NEC19DIC) ---------- */
async function necesidades() {
  // P: partidas de OT abiertas con pendiente (KDM salta las que no tienen pendiente: if(!(p.pend>0))continue)
  const P = await q("nec_partidas", `SELECT * FROM (SELECT op.id opid,o.numero ot,op.producto_id pid,op.cantidad-COALESCE((SELECT SUM(e.cantidad) FROM ot_entregas e WHERE e.ot_partida_id=op.id),0)-COALESCE((SELECT h.q FROM v_ot_hechas h WHERE h.ot_partida_id=op.id),0) pend
    FROM ot o JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id JOIN ot_partidas op ON op.ot_id=o.id
    WHERE o.estado='abierta' AND c.abreviatura=${sq(CLIENTE)}) WHERE pend>0`);
  const MQ = await q("nec_mq", `SELECT ot_partida_id opid,producto_id pid,SUM(cantidad) q FROM mo WHERE estado IN ('abierta','liberada') GROUP BY ot_partida_id,producto_id`);
  // MR: lo que las MOs abiertas no han cortado (fórmula de KDM), solo MOs de partidas de OT abiertas de MAFESA
  const MR = await q("nec_mr", `SELECT o.id,o.numero,o.ot_partida_id opid,ot.numero ot,b.articulo_id a,o.cantidad-MIN(o.cantidad,COALESCE(x.hechas*1.0/x.piezas_pz,0)) pz,b.cantidad*(o.cantidad-MIN(o.cantidad,COALESCE(x.hechas*1.0/x.piezas_pz,0))) req
    FROM mo o JOIN bom b ON b.producto_id=o.producto_id AND b.revision=o.bom_rev
    LEFT JOIN mo_operaciones x ON x.id=(SELECT y.id FROM mo_operaciones y WHERE y.mo_id=o.id AND y.item=b.item ORDER BY y.orden,y.secuencia LIMIT 1)
    JOIN ot_partidas op ON op.id=o.ot_partida_id JOIN ot ON ot.id=op.ot_id JOIN po_cliente pc ON pc.id=ot.po_id JOIN clientes c ON c.id=pc.cliente_id
    WHERE o.estado IN ('abierta','liberada') AND b.articulo_id IS NOT NULL AND ot.estado='abierta' AND c.abreviatura=${sq(CLIENTE)}`);
  // BOM vigente (productos.bom_rev) y subensambles, leídos por niveles (KDM baja hasta 4 niveles)
  const bom = {}, sub = {}, vistos = new Set();
  let pend = [...new Set(P.map((p) => p.pid))];
  for (let d = 0; pend.length && d <= 5; d++) {
    pend.forEach((x) => vistos.add(x));
    const BM = await q("nec_bom_" + d, `SELECT b.producto_id pid,b.articulo_id a,b.subensamble_id s,b.cantidad q FROM bom b JOIN productos p ON p.id=b.producto_id AND b.revision=p.bom_rev WHERE b.producto_id IN (${lista(pend)})`);
    const PS = await q("nec_sub_" + d, `SELECT producto_id pid,subensamble_id s,cantidad q FROM producto_subensambles WHERE producto_id IN (${lista(pend)})`);
    for (const b of BM) (bom[b.pid] = bom[b.pid] || []).push(b);
    for (const s of PS) (sub[s.pid] = sub[s.pid] || []).push(s);
    pend = [...new Set([...BM.filter((b) => b.s).map((b) => b.s), ...PS.map((s) => s.s)])].filter((x) => !vistos.has(x));
  }
  const mq = {}; for (const m of MQ) mq[m.opid + "|" + m.pid] = m.q;
  const L = [];
  for (const p of P) {
    if (!(p.pend > 0)) continue;
    const go = (pid, qq, d) => {
      if (d > 4) return;
      qq = Math.max(0, qq - (mq[p.opid + "|" + pid] || 0));
      if (!(qq > 0)) return;
      const bs = bom[pid] || []; let hasSub = false;
      for (const b of bs) { if (b.a) L.push({ a: b.a, ot: p.ot, req: qq * b.q }); else if (b.s) { hasSub = true; go(b.s, qq * b.q, d + 1); } }
      if (!hasSub) for (const s of sub[pid] || []) go(s.s, qq * s.q, d + 1);
    };
    go(p.pid, p.pend, 0);
  }
  for (const r of MR) { if (!(r.req > 0.0001)) continue; L.push({ a: r.a, ot: r.ot, req: r.req }); }
  const ids = [...new Set(L.map((x) => x.a))];
  if (!ids.length) return { material: [], det: [] };
  const A = await q("nec_articulos", `SELECT id,sku,nombre,unidad un,COALESCE(subfamilia,categoria,'') fam,stock FROM articulos WHERE id IN (${lista(ids)})`);
  const RQ = await q("nec_req", `SELECT articulo_id a,SUM(cantidad-COALESCE(recibido,0)) q FROM compras_req WHERE estado IN ('pendiente','cotizando','pedido') GROUP BY articulo_id`);
  const art = {}, ped = {}; for (const a of A) art[a.id] = a; for (const r of RQ) ped[r.a] = r.q;
  const Gr = {};
  for (const x of L) { const a = art[x.a]; if (!a) continue; const g = (Gr[x.a] = Gr[x.a] || { a, req: 0, ots: new Set() }); g.req += x.req; g.ots.add(x.ot); }
  // necRows de KDM: soleras (unidad 'in') en tramos de 144" redondeado hacia arriba
  const R = Object.values(Gr).map((g) => {
    const s = g.a.un === "in", u = (v) => (s ? v / 144 : v), pe = ped[g.a.id] || 0, fal = g.req - (g.a.stock || 0) - pe;
    return { sku: g.a.sku, nombre: g.a.nombre, fam: g.a.fam, un: s ? "tramos" : g.a.un || "pz", req: r1(u(g.req)), stock: r1(u(g.a.stock || 0)), pedido: r1(u(pe)),
      falta: fal > 0.001 ? (s ? Math.ceil(fal / 144 - 1e-9) : Math.ceil(fal - 1e-9)) : 0, ots: [...g.ots].sort().join(", ") };
  }).sort((x, y) => y.falta - x.falta || y.req - x.req);
  return { material: R.filter((r) => r.falta > 0).map((r) => ({ sku: r.sku, barras: r.falta, un: r.un })), det: R };
}
const r1 = (v) => Math.round(v * 100) / 100;

main().catch((e) => { console.error("ERROR:", e.message || e); process.exit(1); });
