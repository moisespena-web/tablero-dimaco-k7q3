#!/usr/bin/env node
/*
 * kdm-racks.mjs · Genera racks/datos.json (TV RACKS) con datos de KDM (D1 "kmd"). TVRACKSKDM02ENE
 * 2-ene-2027 (Moisés, "punto 3. ok"): la TV de Racks deja de leer Katana. Sustituye a herramientas/racks/build_racks.py.
 * Lo corre el vigilante (.github/workflows/datos.yml) cada 5 min. La página racks/index.html solo cambia con cambios de diseño.
 *
 * Reglas:
 *   - MOs 'abierta' o 'liberada' de OT abiertas de clientes que no son MAFESA. OT en stand by (ot_standby) no salen.
 *   - Avance por columna en JUEGOS COMPLETOS: lo mínimo, entre los items de la columna, de hechas / piezas por pieza de la MO.
 *     Armado = armado Y soldadura (R09 + R10): cuenta lo que ya tiene las dos.
 *   - Entrega = mo.fecha_req; si no tiene, la próxima fecha del programa de la OT (o la última pasada si aún falta). Sin fecha queda vacía.
 *   - Orden: prioridad (notas con "prioridad"), ya iniciadas, OT más vieja, MO más baja; agrupado por cliente.
 *   - OT sin MO: OT abiertas con pendiente y sin ninguna MO abierta.
 * Uso: CF_API_TOKEN=... [CF_ACCOUNT_ID=...] node scripts/kdm-racks.mjs [--out archivo]
 *      node scripts/kdm-racks.mjs --fixture <dir> [--ver]   -> responde cada consulta con <dir>/<nombre>.json ; --ver imprime el SQL
 */
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DB_ID = "41d6583a-befb-4778-8642-d89e16275df3";
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const FIXTURE = opt("--fixture"), VER = args.includes("--ver");
const OUT = opt("--out") || join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "racks", "datos.json");
const mx = new Date(Date.now() - 6 * 3600000).toISOString(); // México = UTC-6
const HOY = mx.slice(0, 10), STAMP = mx.slice(0, 19) + "-06:00";

let ACC = process.env.CF_ACCOUNT_ID || "";
async function cf(path, init = {}) {
  const tok = process.env.CF_API_TOKEN;
  if (!tok) throw new Error("Falta CF_API_TOKEN");
  const r = await fetch("https://api.cloudflare.com/client/v4" + path, { ...init, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" } });
  const j = await r.json();
  if (!r.ok || j.success === false) throw new Error(`Cloudflare ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 300)}`);
  return j;
}
async function q(nombre, sql) {
  sql = sql.replace(/\s+/g, " ").trim();
  if (!/^(SELECT|WITH)\b/i.test(sql)) throw new Error("Solo SELECT: " + nombre);
  if (VER) { console.log(`-- ${nombre}\n${sql}`); return []; }
  if (FIXTURE) return JSON.parse(readFileSync(join(FIXTURE, nombre + ".json"), "utf8"));
  if (!ACC) ACC = ((await cf("/accounts?per_page=5")).result || [])[0]?.id;
  const r = (await cf(`/accounts/${ACC}/d1/database/${DB_ID}/query`, { method: "POST", body: JSON.stringify({ sql }) })).result?.[0];
  if (!r || r.success === false) throw new Error("D1 falló en " + nombre);
  return r.results || [];
}

/* columnas y bloques: los mismos de siempre (14-oct-2026) */
const BLOQUES = [["DISEÑO", ["Diseño"], "#C9D3DE"], ["HABILITADO", ["Corte", "Doblez"], "#5AB0FF"], ["LÁSER Y ROUTER", ["Laser", "Router"], "#FF9F43"],
  ["MAQUINADOS", ["CNC", "Barrenado"], "#B79CFF"], ["ARMADO Y SOLDADURA", ["Armado"], "#FF7EB6"], ["R&R · REPARACIÓN", ["RR"], "#E8B04A"], ["PINTURA Y VESTIDO", ["Pintura", "Vestido"], "#3FD9D9"]];
const COLS = [["Diseño", "DISEÑO"], ["Corte", "CORTE"], ["Doblez", "DOBLEZ"], ["Laser", "LÁSER"], ["Router", "ROUTER"], ["CNC", "MAQUINADOS"], ["Barrenado", "BARRENADO"], ["Armado", "ARMADO"], ["RR", "R&R"], ["Pintura", "PINTURA"], ["Vestido", "VESTIDO"]];
const COL = { R01: "Corte", R02: "Corte", R03: "Corte", R06: "Corte", R14: "Corte", R04: "Doblez", R05: "Barrenado", R07: "Laser", R08: "Router", R13: "CNC", R09: "Armado", R10: "Armado", R11: "Pintura", R12: "Vestido", R15: "RR" };
const RUTA = ["Diseño", "Corte", "Laser", "Router", "CNC", "Doblez", "Barrenado", "Armado", "RR", "Pintura", "Vestido"];
/* nombre corto y color de cada cliente (los que ya tenía la TV) */
const CLI = { GM: ["GM", "#C2552B"], OPU: ["OpMobility USA", "#8E5BD0"], ANTT: ["Antolin Tlaxcala", "#3F8F2F"], "4G": ["4G Ingeniería", "#2F7FD8"], ANTS: ["Antolin Silao", "#1C8C8C"], ANTI: ["Antolin Interiors", "#B8901A"] };
const PAL = ["#7A1F3D", "#C23C7A", "#1C8C8C", "#B8901A"];
const cli = (k, n) => CLI[k] || [n || k, PAL[[...String(k)].reduce((a, c) => a + c.charCodeAt(0), 0) % PAL.length]];

const ABIERTA = "JOIN ot_partidas op ON op.id=m.ot_partida_id JOIN ot o ON o.id=op.ot_id JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id WHERE m.estado IN ('abierta','liberada') AND o.estado='abierta' AND c.abreviatura<>'MAF'";

async function main() {
  const OT = await q("ots", `SELECT o.numero ot,c.abreviatura k,c.nombre cn,v.edo,SUM(MAX(0,op.cantidad-COALESCE((SELECT SUM(e.cantidad) FROM ot_entregas e WHERE e.ot_partida_id=op.id),0))) pend
    FROM ot o JOIN po_cliente pc ON pc.id=o.po_id JOIN clientes c ON c.id=pc.cliente_id JOIN ot_partidas op ON op.ot_id=o.id LEFT JOIN v_ot_estado v ON v.ot_id=o.id
    WHERE o.estado='abierta' AND c.abreviatura<>'MAF' GROUP BY o.id ORDER BY o.numero`);
  const MO = await q("mos", `SELECT m.id,m.numero mo,m.consec n,o.numero ot,c.abreviatura k,c.nombre cn,p.sku,p.nombre,m.cantidad q,COALESCE(m.terminadas,0) ter,m.fecha_req fr,m.estado,m.pausa_desde pau,m.notas,
    op.cantidad-COALESCE((SELECT SUM(e.cantidad) FROM ot_entregas e WHERE e.ot_partida_id=op.id),0) falta,
    (SELECT MIN(g.fecha) FROM ot_programa g WHERE g.ot_partida_id=op.id AND g.fecha>='${HOY}') prox,(SELECT MAX(g.fecha) FROM ot_programa g WHERE g.ot_partida_id=op.id AND g.fecha<'${HOY}') pasada
    FROM mo m JOIN productos p ON p.id=m.producto_id ${ABIERTA} ORDER BY o.numero,m.consec`);
  const OP = await q("ops", `SELECT x.mo_id,e.codigo c,e.nombre n,x.item,x.piezas_pz u,x.piezas p,x.hechas h FROM mo_operaciones x JOIN estaciones e ON e.id=x.estacion_id JOIN mo m ON m.id=x.mo_id ${ABIERTA} ORDER BY x.mo_id,x.secuencia,x.orden`);
  if (VER) return;
  // sin ninguna OT abierta algo anda mal con la consulta: no se publica una TV vacía
  if (!OT.length) throw new Error("KDM no devolvió OT abiertas de Racks");
  const sb = new Set(OT.filter((o) => o.edo === "standby").map((o) => o.ot));
  const G = {}; for (const o of OP) (G[o.mo_id] = G[o.mo_id] || []).push(o);

  const rows = MO.filter((m) => !sb.has(m.ot)).map((m) => {
    const por = {};
    for (const o of G[m.id] || []) (por[COL[o.c] || o.n] = por[COL[o.c] || o.n] || []).push(o);
    const ops = [], av = {}, jg = {};
    let marcada = false;
    for (const k of Object.keys(por).sort((a, b) => (RUTA.indexOf(a) + 99) % 99 - (RUTA.indexOf(b) + 99) % 99)) {
      const xs = por[k], lista = xs.every((o) => o.h >= o.p), algo = xs.some((o) => o.h > 0);
      const j = Math.max(0, Math.min(m.q, ...xs.map((o) => Math.floor(o.h / o.u + 1e-9))));
      let st = lista ? "COMPLETED" : algo ? "IN_PROGRESS" : "NOT_STARTED";
      if (m.pau && !marcada && st !== "COMPLETED") { st = "PAUSED"; marcada = true; }
      ops.push([k, st]); jg[k] = lista ? m.q : j;
      if (algo) av[k] = jg[k] + "/" + m.q;
    }
    const prio = /prioridad/i.test(m.notas || ""), [cn, color] = cli(m.k, m.cn);
    const ddl = m.fr || m.prox || (m.falta > 0 && m.pasada) || "";
    return { mo: m.mo, id: m.id, sku: m.sku, nombre: m.nombre, uom: "pz", piezas: Math.max(0, m.q - m.ter), plan: m.q, entr: m.ter, deadline: ddl, entrega: ddl, prio, ops, av,
      cliente: cn, color, so: m.ot + " · " + cn, grp: prio ? "urge" : "sig", nota: ops.length ? "" : "SIN RUTA", _jg: jg, _g: prio ? 0 : ops.some((o) => o[1] !== "NOT_STARTED") ? 1 : 2, _ot: m.ot, _n: m.n };
  });
  rows.sort((a, b) => a._g - b._g || a._ot - b._ot || a._n - b._n);
  const pos = {}; rows.forEach((r, i) => { if (!(r.cliente in pos)) pos[r.cliente] = i; });
  rows.sort((a, b) => pos[a.cliente] - pos[b.cliente]); // estable: respeta el orden de ataque dentro del cliente

  const T = {}, H = {};
  for (const r of rows) for (const [k] of r.ops) { T[k] = (T[k] || 0) + r.plan; H[k] = (H[k] || 0) + r._jg[k]; }
  const usadas = [...COLS.filter((c) => T[c[0]]), ...Object.keys(T).filter((k) => !COLS.some((c) => c[0] === k)).map((k) => [k, k.toUpperCase()])];
  const conMO = new Set(rows.map((r) => r._ot));
  for (const r of rows) for (const k of ["_jg", "_g", "_ot", "_n"]) delete r[k];
  const et = (o) => o.ot + " · " + cli(o.k, o.cn)[0];
  const datos = { stamp: STAMP, fuente: "KDM", modo: "entregas", proyecto: "racks", ops: usadas,
    bloques: BLOQUES.map(([b, ks, c]) => [b, ks.filter((k) => T[k]), c]).filter((b) => b[1].length),
    clientes: [...new Map(rows.map((r) => [r.cliente, r.color])).entries()].sort((a, b) => a[0].localeCompare(b[0])), rows,
    avProc: usadas.map(([k, p]) => ({ p, h: H[k], t: T[k], pct: Math.floor((100 * H[k]) / T[k]) })),
    faltaPz: OT.filter((o) => !sb.has(o.ot)).reduce((a, o) => a + o.pend, 0),
    standby: OT.filter((o) => sb.has(o.ot)).map(et), standbyMO: MO.filter((m) => sb.has(m.ot)).map((m) => m.mo),
    soSinMO: OT.filter((o) => !sb.has(o.ot) && o.pend > 0 && !conMO.has(o.ot)).map(et) };
  writeFileSync(OUT, JSON.stringify({ datos }) + "\n");
  console.log(`racks/datos.json · ${rows.length} MOs · ${rows.reduce((a, r) => a + r.piezas, 0)} pz · faltan ${datos.faltaPz} pz en OT · OT sin MO: ${datos.soSinMO.join(", ")} · stand by: ${datos.standby.join(", ")} · ${STAMP}`);
}
main().catch((e) => { console.error("ERROR:", e.message || e); process.exit(1); });
