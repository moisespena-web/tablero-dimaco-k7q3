// Parche del servidor KDM (worker dimaco-estaciones) · 21-dic-2026 · pedido por Moisés.
// Baja el código que está corriendo en Cloudflare, cambia SOLO las reglas de abajo y lo vuelve a subir
// sin tocar sus conexiones (D1, KV, secretos). El código del servidor no se guarda en este repositorio.
// Si alguna regla no se encuentra tal cual, no sube nada.
//   1) Trazabilidad: quien tiene Cotizaciones en editar puede guardar proyectos y sus documentos.
//   2) Embarques: quien tiene Remisiones en editar puede mandar a remisión/facturación y anotar el folio.
//   3) Costeo (tarifas, personas, gastos) queda cerrado para todos menos el administrador.
//   4) La web sabe si el usuario tiene Remisiones en editar (para mostrarle Embarques).
//   5) 22-dic-2026: cambiar de máquina una MO del TM-2P (a M65 o Fresadora) y regresarla. Solo esa MO; la ruta del SKU no se toca.
//      Lo usa quien tiene la acción "mover MO" (mo_mover: Moisés, Lupita y Cynthia). Queda en la tabla mo_maquina y en la bitácora.
//      El tiempo por operación cuenta solo los lapsos de la máquina actual.
//   6) 22-dic-2026: la misma regla para M65 y Fresadora: cualquiera de las tres (TM-2P, M65, Fresadora) se cambia por otra y se regresa a la suya.
// Uso: node scripts/parche-servidor.mjs [--local archivo.js] (con --local solo prueba, no sube).
import fs from "node:fs";

const MARCA = "/* KDM21DIC */";
const MARCA2 = "/* MAQ22DIC */";
const MARCA3 = "/* MAQ3-22DIC */";
const ANCLA = String.raw`if (ruta === "/kdm/api/mo/accion") {`;
const MAQUINA = String.raw`if (ruta === "/kdm/api/mo/maquina") { ${MARCA2}
      if (!kdmPuede(u, "mo", "ver") || !u.admin && !u.p.a.mo_mover) return no();
      const oid = Number(b.op) || 0, a = String(b.a || ""), mt = String(b.motivo || "").trim().slice(0, 120), cm = String(b.comentario || "").trim().slice(0, 200) || null;
      if (!["M04", "M08", "M02"].includes(a)) return mal("Elige M65 o Fresadora.");
      if (!mt) return mal("Pon el motivo.");
      const o = await DB.prepare("SELECT o.id, o.mo_id, o.item, o.piezas, o.hechas, o.min_pz, e.codigo, e.nombre, m.numero, m.estado, (SELECT count(*) FROM est_lapsos l WHERE l.op_id = o.id AND l.fin IS NULL) ab, (SELECT q.de FROM mo_maquina q WHERE q.op_id = o.id ORDER BY q.id LIMIT 1) ori, (SELECT q.min_ant FROM mo_maquina q WHERE q.op_id = o.id ORDER BY q.id LIMIT 1) mo0, (SELECT count(*) FROM mo_operaciones x JOIN estaciones f ON f.id = x.estacion_id WHERE x.mo_id = o.mo_id AND x.item = o.item AND x.id <> o.id AND f.codigo = ?) ya FROM mo_operaciones o JOIN estaciones e ON e.id = o.estacion_id JOIN mo m ON m.id = o.mo_id WHERE o.id = ?").bind(a, oid).first();
      if (!o) return mal("Esa operaci\u00f3n no existe.");
      if ((o.ori || o.codigo) !== "M04") return mal("Solo se cambian de m\u00e1quina las operaciones del TM-2P.");
      if (!["abierta", "liberada"].includes(o.estado)) return mal("La MO " + o.numero + " ya no est\u00e1 en producci\u00f3n.");
      if (o.codigo === a) return mal("La MO " + o.numero + " ya est\u00e1 en esa m\u00e1quina.");
      if (o.hechas >= o.piezas) return mal("Esa operaci\u00f3n ya est\u00e1 terminada en " + o.nombre + ".");
      if (o.ab) return mal("Est\u00e1n trabajando esta MO en " + o.nombre + ". Primero hay que cerrar el lapso en la tableta.");
      if (o.ya) return mal("Esta MO ya trae un paso en esa m\u00e1quina.");
      const d = await DB.prepare("SELECT id, nombre FROM estaciones WHERE codigo = ?").bind(a).first();
      if (!d) return mal("No existe esa m\u00e1quina.");
      const r = await DB.batch([
        DB.prepare("INSERT INTO mo_maquina (mo_id, op_id, de, a, hechas, piezas, min_ant, motivo, comentario, quien) SELECT o.mo_id, o.id, ?, ?, o.hechas, o.piezas, o.min_pz, ?, ?, ? FROM mo_operaciones o JOIN mo m ON m.id = o.mo_id WHERE o.id = ? AND o.estacion_id = (SELECT id FROM estaciones WHERE codigo = ?) AND o.hechas < o.piezas AND m.estado IN ('abierta', 'liberada') AND NOT EXISTS (SELECT 1 FROM est_lapsos l WHERE l.op_id = o.id AND l.fin IS NULL)").bind(o.codigo, a, mt, cm, "u" + u.id, oid, o.codigo),
        DB.prepare("UPDATE mo_operaciones SET estacion_id = ?, min_pz = ?, actualizado = datetime('now') WHERE id = ? AND changes() > 0").bind(d.id, a === "M04" ? o.mo0 : null, oid)
      ]);
      if (!r[1].meta || !r[1].meta.changes) return mal("Alguien m\u00e1s movi\u00f3 esta MO. Vuelve a abrirla.");
      await kdmLog(env, u, "MO m\u00e1quina", "MO " + o.numero + " \u00b7 " + o.nombre + " a " + d.nombre + " \u00b7 " + mt).run();
      return kdmJ({ ok: true, a: d.nombre });
    }
    `;
const PARCHES = [
  {
    nombre: "Trazabilidad y Embarques en las reglas de escritura",
    viejo: String.raw`/^\s*INSERT\s+INTO\s+(kdm_pl|kdm_pl_partidas|ot_entregas)\s*\(/i.test(x));`,
    nuevo: String.raw`/^\s*INSERT\s+INTO\s+(kdm_pl|kdm_pl_partidas|ot_entregas)\s*\(/i.test(x) || ${MARCA} lvl("cotizaciones") > 1 && (/^\s*(INSERT\s+INTO|UPDATE)\s+(proyectos|proyecto_docs)\b/i.test(x) || /^\s*DELETE\s+FROM\s+proyecto_docs\s+WHERE\s+id\s*=\s*\d+\s*$/i.test(x)) || lvl("remisiones") > 1 && (/^\s*UPDATE\s+mo\s+SET\s+embarque(_ref)?\s*=/i.test(x) && !/\b(estado|cantidad|terminadas|producto_id|lista_entrega|lista_por|ot_partida_id|bom_rev|ruta_rev|inicio|fin|notas)\s*=/i.test(x.replace(/\bWHERE\b[\s\S]*$/i, "")) || /^\s*INSERT\s+INTO\s+mo_eventos\s*\(mo_id,tipo,quien,comentario\)\s*SELECT\s+id,'embarque',/i.test(x)));`,
  },
  {
    nombre: "Costeo cerrado para no administradores",
    viejo: String.raw`if (/\b(usuarios|permisos|permisos_acciones|bitacora|kdm_docs|kdm_consultas|web|sqlite_\w+)\b/i.test(all)) return no();`,
    nuevo: String.raw`if (/\b(usuarios|permisos|permisos_acciones|bitacora|kdm_docs|kdm_consultas|web|sqlite_\w+|cos_\w+|est_tarifas)\b/i.test(all)) return no();`,
  },
  {
    nombre: "La web recibe el permiso de Remisiones",
    viejo: `cot: lvl("cotizaciones"), matAut:`,
    nuevo: `cot: lvl("cotizaciones"), rem: lvl("remisiones") > 1, matAut:`,
  },
  { marca: MARCA2, nombre: "Cambiar de máquina una MO del TM-2P", viejo: ANCLA, nuevo: MAQUINA + ANCLA },
  {
    marca: MARCA2,
    nombre: "El tiempo de una operación es el de su máquina actual",
    viejo: "FROM est_lapsos l WHERE l.op_id = o.id), 0) seg,",
    nuevo: "FROM est_lapsos l WHERE l.op_id = o.id AND l.estacion = e.codigo), 0) seg,",
  },
  {
    marca: MARCA3,
    nombre: "También se cambian las MOs de M65 y Fresadora",
    viejo: String.raw`if ((o.ori || o.codigo) !== "M04") return mal("Solo se cambian de m\u00e1quina las operaciones del TM-2P.");`,
    nuevo: String.raw`${MARCA3} if (!["M04", "M08", "M02"].includes(o.ori || o.codigo)) return mal("Solo se cambian de m\u00e1quina las operaciones de TM-2P, M65 y Fresadora.");`,
  },
  {
    marca: MARCA3,
    nombre: "Al regresar a su máquina recupera su tiempo",
    viejo: `a === "M04" ? o.mo0 : null`,
    nuevo: `a === o.ori ? o.mo0 : null`,
  },
  { marca: MARCA3, nombre: "Aviso con las tres máquinas", viejo: `mal("Elige M65 o Fresadora.")`, nuevo: `mal("Elige TM-2P, M65 o Fresadora.")` },
];

function parchar(codigo) {
  const faltan = PARCHES.filter((p) => !codigo.includes(p.marca || MARCA));
  if (!faltan.length) return { codigo, ya: true };
  for (const p of faltan) {
    const n = codigo.split(p.viejo).length - 1;
    if (n !== 1) throw new Error(`"${p.nombre}": se esperaba 1 coincidencia y hay ${n}. No se sube nada.`);
    codigo = codigo.replace(p.viejo, () => p.nuevo);
    console.log("ok:", p.nombre);
  }
  return { codigo, ya: false };
}

const i = process.argv.indexOf("--local");
if (i > 0) {
  const { codigo, ya } = parchar(fs.readFileSync(process.argv[i + 1], "utf8"));
  fs.writeFileSync(process.argv[i + 1] + ".parchado.mjs", codigo);
  console.log(ya ? "Ya estaba parchado." : "Prueba local lista (no se subió nada).");
  process.exit(0);
}

const { CF_API_TOKEN: TOK, CF_ACCOUNT_ID: ACC } = process.env;
if (!TOK || !ACC) throw new Error("Faltan CF_API_TOKEN o CF_ACCOUNT_ID");
const BASE = `https://api.cloudflare.com/client/v4/accounts/${ACC}/workers/scripts/dimaco-estaciones`;
const H = { Authorization: `Bearer ${TOK}` };

async function bajar() {
  const r = await fetch(BASE, { headers: H });
  if (!r.ok) throw new Error(`No se pudo bajar el servidor: HTTP ${r.status}`);
  const tipo = r.headers.get("content-type") || "";
  const m = /boundary=("?)([^";]+)\1/.exec(tipo);
  if (!m) throw new Error("Respuesta inesperada al bajar el servidor (sin multipart)");
  const fd = await new Response(await r.arrayBuffer(), { headers: { "content-type": tipo } }).formData();
  const nombres = [...fd.keys()];
  if (nombres.length !== 1 || nombres[0] !== "worker.js") throw new Error("El servidor tiene otros módulos: " + nombres.join(", ") + ". No se sube nada.");
  const f = fd.get("worker.js");
  return typeof f === "string" ? f : await f.text();
}

const antes = await bajar();
const { codigo, ya } = parchar(antes);
if (ya) {
  console.log("El servidor ya tiene este cambio. No se sube nada.");
  process.exit(0);
}
const fd = new FormData();
fd.append("metadata", new Blob([JSON.stringify({ main_module: "worker.js" })], { type: "application/json" }));
fd.append("worker.js", new Blob([codigo], { type: "application/javascript+module" }), "worker.js");
const up = await fetch(BASE + "/content", { method: "PUT", headers: H, body: fd });
const uj = await up.json().catch(() => ({}));
if (!up.ok || !uj.success) throw new Error(`Cloudflare no aceptó el cambio: HTTP ${up.status} ${JSON.stringify(uj.errors || [])}`);
console.log("Subido.");

const despues = await bajar();
if (!despues.includes(MARCA) || !despues.includes(MARCA2) || !despues.includes(MARCA3)) throw new Error("Después de subir, el servidor no muestra el cambio.");
const app = await fetch("https://dimaco-estaciones.moises-pena.workers.dev/kdm/app");
console.log("Revisión: el servidor tiene el cambio · /kdm/app responde", app.status);
if (app.status >= 500) throw new Error("La página responde con error " + app.status);
