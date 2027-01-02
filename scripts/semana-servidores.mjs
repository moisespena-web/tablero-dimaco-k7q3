// NUMSEM01ENE (Moisés, 1-ene-2027): "Semana NN" (norma ISO, lunes a domingo, hora de México) junto al título de las páginas
// que viven en su propio servidor: Herramienta, Calidad, Ingeniería, Remisiones y Permisos (con Colaboradores y Control de Ausencia). Las demás pantallas lo traen en su propio HTML.
// Baja el código que está corriendo, agrega SOLO este script antes del <title> de cada página y lo sube sin tocar
// conexiones ni secretos. Si ya lo tiene, no hace nada. Si algo no cuadra, no sube nada de ese servidor.
// Uso: node scripts/semana-servidores.mjs [--local archivo.js] (con --local solo prueba, no sube).
import fs from "node:fs";

const MARCA = "NUMSEM01ENE";
// Sin comillas dobles, diagonales invertidas, acentos graves ni saltos de línea: así cabe igual dentro de "..." o de `...`.
const SCRIPT = "<script>/* NUMSEM01ENE */(function(){function s(){var f=new Date().toLocaleDateString('en-CA',{timeZone:'America/Mexico_City'}),t=new Date(f+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+3-(t.getUTCDay()+6)%7);return 'Semana '+('0'+Math.ceil(((t-Date.UTC(t.getUTCFullYear(),0,1))/864e5+1)/7)).slice(-2)}function p(){var h=document.querySelector('header h1');if(!h)return;var b=document.getElementById('numsem');if(!b){b=document.createElement('span');b.id='numsem';b.style.cssText='display:block;font-size:13px;font-weight:700;line-height:1.3';h.appendChild(b)}var x=s();if(b.textContent!==x)b.textContent=x}document.addEventListener('DOMContentLoaded',p);setInterval(p,30000)})()</script>";
const SERVIDORES = {
  "dimaco-herramienta": "<title>Estaci\\xF3n de Herramienta",
  "dimaco-calidad": "<title>Estaci\\xF3n de Calidad MAFESA",
  "dimaco-ingenieria": "<title>Ingeniería DIMACO</title>",
  "dimaco-remisiones": "<title>Remisiones DIMACO</title>",
  "dimaco-permisos": ["<title>Permisos · __TITULO__</title>", "<title>Permisos · Dirección</title>", "<title>Estación Colaboradores · DIMACO</title>", "<title>Estación Control de Ausencia · DIMACO</title>"],
};

// Páginas que se revisan en vivo al final (Permisos no tiene nada en "/": ahí responde 404 y es normal).
const PAGINAS = { "dimaco-permisos": ["/lupita", "/supervisor", "/control-ausencia", "/direccion"] };

function parchar(codigo, anclas) {
  for (const ancla of [anclas].flat()) {
    const n = codigo.split(ancla).length - 1;
    if (n !== 1) throw new Error(`se esperaba 1 vez ${ancla} y hay ${n}`);
    codigo = codigo.replace(ancla, () => SCRIPT + ancla);
  }
  return codigo;
}

const i = process.argv.indexOf("--local");
if (i > 0) {
  const c = fs.readFileSync(process.argv[i + 1], "utf8");
  const a = Object.values(SERVIDORES).find((x) => c.includes([x].flat()[0]));
  fs.writeFileSync(process.argv[i + 1] + ".parchado.mjs", parchar(c, a));
  process.exit(0);
}

const { CF_API_TOKEN: TOK, CF_ACCOUNT_ID: ACC } = process.env;
if (!TOK || !ACC) throw new Error("Faltan CF_API_TOKEN o CF_ACCOUNT_ID");
const H = { Authorization: `Bearer ${TOK}` };

async function bajar(base) {
  const r = await fetch(base, { headers: H });
  if (!r.ok) throw new Error(`no se pudo bajar: HTTP ${r.status}`);
  const tipo = r.headers.get("content-type") || "";
  if (!/boundary=/.test(tipo)) throw new Error("respuesta inesperada (sin multipart)");
  const fd = await new Response(await r.arrayBuffer(), { headers: { "content-type": tipo } }).formData();
  const nombres = [...fd.keys()];
  if (nombres.length !== 1) throw new Error("tiene varios módulos: " + nombres.join(", "));
  const f = fd.get(nombres[0]);
  return { modulo: nombres[0], codigo: typeof f === "string" ? f : await f.text() };
}

let mal = 0;
for (const [nombre, ancla] of Object.entries(SERVIDORES)) {
  try {
    const base = `https://api.cloudflare.com/client/v4/accounts/${ACC}/workers/scripts/${nombre}`;
    const { modulo, codigo } = await bajar(base);
    if (codigo.includes(MARCA)) { console.log(nombre, "ya lo tiene"); continue; }
    const nuevo = parchar(codigo, ancla);
    const fd = new FormData();
    fd.append("metadata", new Blob([JSON.stringify({ main_module: modulo })], { type: "application/json" }));
    fd.append(modulo, new Blob([nuevo], { type: "application/javascript+module" }), modulo);
    const up = await fetch(base + "/content", { method: "PUT", headers: H, body: fd });
    const uj = await up.json().catch(() => ({}));
    if (!up.ok || !uj.success) throw new Error(`Cloudflare no aceptó: HTTP ${up.status} ${JSON.stringify(uj.errors || [])}`);
    if (!(await bajar(base)).codigo.includes(MARCA)) throw new Error("después de subir no aparece el cambio");
    const web = await fetch(`https://${nombre}.moises-pena.workers.dev/`);
    console.log(nombre, "listo · responde", web.status);
    if (web.status >= 500) throw new Error("la página responde " + web.status);
  } catch (e) { mal++; console.error(nombre, "ERROR:", e.message); }
}
for (const nombre of Object.keys(SERVIDORES)) {
  for (const ruta of PAGINAS[nombre] || ["/"]) {
    const w = await fetch(`https://${nombre}.moises-pena.workers.dev${ruta}`);
    const n = (await w.text()).split(MARCA).length - 1;
    console.log("en vivo", nombre + ruta, w.status, n === 1 ? "con semana" : `marcas: ${n}`);
    if (!w.ok || n !== 1) mal++;
  }
}
process.exit(mal ? 1 : 0);
