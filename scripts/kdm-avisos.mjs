#!/usr/bin/env node
/*
 * kdm-avisos.mjs · Copia los avisos que Moisés escribe en KDM (D1 "kmd", tabla kdm_avisos)
 * al archivo aviso.json que lee cada pantalla:
 *   tv     -> aviso.json          (TV KDM de piso, /kdm/)
 *   racks  -> racks/aviso.json    (TV Racks)
 *   corte  -> app-corte/aviso.json, y así cada estación.
 * 20-dic-2026 (Moisés): "cada estación tiene un aviso diferente, pero déjame la opción de enviar a todas
 * o solo elegir a las que quiero". Reemplaza los aviso-*.json / racksaviso-*.json de Dropbox.
 *
 * Solo escribe un archivo si cambió el texto o el nivel. Imprime "CAMBIOS=<n>" al final.
 * Uso: CF_API_TOKEN=... [CF_ACCOUNT_ID=...] node scripts/kdm-avisos.mjs
 *      node scripts/kdm-avisos.mjs --fixture <archivo.json>   (prueba: filas de kdm_avisos en un JSON)
 * Node 20+, sin dependencias.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DB_ID = "41d6583a-befb-4778-8642-d89e16275df3";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const FIX = args.includes("--fixture") ? args[args.indexOf("--fixture") + 1] : null;
const CF = "https://api.cloudflare.com/client/v4";
// Solo estos archivos se pueden escribir (nunca otra ruta del repo, aunque la tabla diga otra cosa).
const PERMITIDO = /^(aviso\.json|racks\/aviso\.json|app-[a-z0-9]+\/aviso\.json)$/;

async function cf(path, init = {}) {
  const tok = process.env.CF_API_TOKEN;
  if (!tok) throw new Error("Falta CF_API_TOKEN");
  const r = await fetch(CF + path, { ...init, headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error("Cloudflare " + r.status + ": " + JSON.stringify(j.errors || j).slice(0, 300));
  return j;
}
async function filas() {
  if (FIX) return JSON.parse(readFileSync(FIX, "utf8"));
  let acc = process.env.CF_ACCOUNT_ID || "";
  if (!acc) acc = ((await cf("/accounts")).result || [])[0]?.id;
  const j = await cf(`/accounts/${acc}/d1/database/${DB_ID}/query`, {
    method: "POST",
    body: JSON.stringify({ sql: "SELECT destino,archivo,texto,nivel,actualizado FROM kdm_avisos" }),
  });
  const r = (j.result || [])[0];
  if (!r || r.success === false) throw new Error("D1 falló: " + JSON.stringify(r || j).slice(0, 300));
  return r.results || [];
}

let cambios = 0;
for (const f of await filas()) {
  const rel = String(f.archivo || "");
  if (!PERMITIDO.test(rel)) { console.warn("Ruta no permitida, se ignora: " + rel); continue; }
  const abs = join(ROOT, rel);
  if (!existsSync(dirname(abs))) { console.warn("No existe la carpeta de " + rel); continue; }
  const texto = String(f.texto || "").trim().slice(0, 300);
  const nivel = f.nivel === "alerta" ? "alerta" : "info";
  let viejo = null;
  try { viejo = JSON.parse(readFileSync(abs, "utf8")); } catch (e) {}
  if (viejo && String(viejo.texto || "").trim() === texto && (viejo.nivel === "alerta" ? "alerta" : "info") === nivel) continue;
  const nuevo = { texto, nivel, actualizado: f.actualizado || new Date().toISOString() };
  writeFileSync(abs, JSON.stringify(nuevo) + "\n");
  console.log(`${f.destino}: ${texto ? "«" + texto.slice(0, 60) + "»" : "(sin aviso)"} -> ${rel}`);
  cambios++;
}
console.log("CAMBIOS=" + cambios);
