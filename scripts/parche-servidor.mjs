// Parche del servidor KDM (worker dimaco-estaciones) · 21-dic-2026 · pedido por Moisés.
// Baja el código que está corriendo en Cloudflare, cambia SOLO las reglas de abajo y lo vuelve a subir
// sin tocar sus conexiones (D1, KV, secretos). El código del servidor no se guarda en este repositorio.
// Si alguna regla no se encuentra tal cual, no sube nada.
//   1) Trazabilidad: quien tiene Cotizaciones en editar puede guardar proyectos y sus documentos.
//   2) Embarques: quien tiene Remisiones en editar puede mandar a remisión/facturación y anotar el folio.
//   3) Costeo (tarifas, personas, gastos) queda cerrado para todos menos el administrador.
//   4) La web sabe si el usuario tiene Remisiones en editar (para mostrarle Embarques).
// Uso: node scripts/parche-servidor.mjs [--local archivo.js] (con --local solo prueba, no sube).
import fs from "node:fs";

const MARCA = "/* KDM21DIC */";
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
];

function parchar(codigo) {
  if (codigo.includes(MARCA)) return { codigo, ya: true };
  for (const p of PARCHES) {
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
if (!despues.includes(MARCA)) throw new Error("Después de subir, el servidor no muestra el cambio.");
const app = await fetch("https://dimaco-estaciones.moises-pena.workers.dev/kdm/app");
console.log("Revisión: el servidor tiene el cambio · /kdm/app responde", app.status);
if (app.status >= 500) throw new Error("La página responde con error " + app.status);
