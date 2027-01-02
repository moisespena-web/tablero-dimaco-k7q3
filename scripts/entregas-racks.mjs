// ENTRACKS02ENE (Moisés, 1-ene-2027: "punto 6, si arranca") · Estación de Remisiones (worker dimaco-remisiones).
// Al marcar entregada una remisión de Racks, la entrega se suma en KDM (ot_entregas) en ese momento.
//   1) KDM lleva la cuenta por folio en remisiones_kmd: un folio nunca se suma dos veces. Los triggers trg_rem_ent_* de la base kmd
//      hacen la suma y la resta, y no dejan entregar más de lo pedido.
//   2) Si se cancela una remisión ya entregada, se resta.
//   3) Si KDM ya trae entregas de ese día capturadas por otro lado, pregunta si son las mismas piezas.
//   4) Lo entregado sale solo de KDM; la estación ya no lo suma otra vez. Las OT que ya están en KDM no salen repetidas.
//   6) SINMO02ENE (Moisés, 1-ene-2027: "Sí, confirmando que están listos"): Bety puede remisionar racks sin MO terminada, hasta lo que
//      falta por entregar de la OT, marcando que ya están terminados. Queda en el historial con su nombre.
//   5) La copia de remisiones que muestra KDM (po_remisiones) se pone al día sola.
// Baja el código que está corriendo, cambia SOLO lo de abajo y lo sube sin tocar conexiones ni secretos.
// Uso: node scripts/entregas-racks.mjs [--local archivo.js] (con --local solo prueba, no sube).
import fs from "node:fs";

const MARCA = "ENTRACKS02ENE", NOMBRE = "dimaco-remisiones";
const R = String.raw;
const CAMBIOS = [
// ---- servidor ----
[R`var MAF_KDM = 1;`, R`var MAF_KDM = 1;
// ENTRACKS02ENE: entregas de Racks en KDM
var piezasKdm = (r) => {
  const m = {};
  for (const p of r.partidas || []) if (p.kdm && p.row_id && num(p.qty) > 0) m[p.row_id] = (m[p.row_id] || 0) + num(p.qty);
  return Object.entries(m).map(([id, q]) => [Number(id), q]);
};
var diaEnt = (r) => String(r.entregada_at || r.fecha || "").slice(0, 10);
async function yaEsta(env, r, fecha) {
  for (const [id] of piezasKdm(r)) {
    const e = await env.KDM.prepare("SELECT cantidad, origen FROM ot_entregas WHERE ot_partida_id = ? AND fecha = ?").bind(id, fecha).first();
    if (e && !/^S\d/.test(e.origen || "")) return num(e.cantidad);
  }
  return 0;
}
var limpio = (e) => String(e && e.message || e).replace(/^D1_ERROR:\s*/, "").replace(/:?\s*SQLITE_[A-Z_]+.*$/, "");
async function sumaKdm(env, r, fecha, quien2, mismas) {
  const L = piezasKdm(r);
  if (!L.length) return;
  const ya = await env.KDM.prepare("SELECT estado FROM remisiones_kmd WHERE folio = ?").bind(r.folio).first();
  if (ya) return;
  try {
    await env.KDM.prepare("INSERT INTO remisiones_kmd (folio, ot, fecha, estado, detalle, nota) VALUES (?, ?, ?, ?, ?, ?)").bind(r.folio, r.ot, fecha, mismas ? "base" : "importada", JSON.stringify(L), (mismas ? "Ya contada en KDM por otra captura; marc\xF3 " : "Entregada; marc\xF3 ") + quien2).run();
  } catch (e) {
    if (/UNIQUE/.test(String(e.message))) return;
    throw new Error(limpio(e));
  }
}
async function copiaKdm(env, folio) {
  try {
    const r = fila(await env.DB.prepare("SELECT " + COLS + " FROM rem WHERE folio = ?").bind(folio).first());
    if (!r || !r.ot) return;
    await env.KDM.prepare("INSERT INTO po_remisiones (folio, ot, fecha, piezas, estado, factura) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(folio, ot) DO UPDATE SET fecha = excluded.fecha, piezas = excluded.piezas, estado = excluded.estado, factura = COALESCE(excluded.factura, po_remisiones.factura), actualizado = datetime('now')").bind(r.folio, r.ot, r.fecha, r.partidas.reduce((a, p) => a + num(p.qty), 0), r.estado, r.factura || null).run();
  } catch (e) { console.log("copia KDM", folio, String(e)); }
}
async function contadas(env) {
  return new Map((await env.KDM.prepare("SELECT folio, estado FROM remisiones_kmd").all()).results.map((x) => [x.folio, x.estado]));
}
// Si algo se qued\xF3 a medias, aqu\xED se empareja: entregada sin contar se suma; contada sin estar entregada se resta.
async function emparejar(env) {
  const K = await contadas(env);
  const rs = (await env.DB.prepare("SELECT " + COLS + " FROM rem WHERE ot IS NOT NULL").all()).results.map(fila);
  for (const r of rs) {
    const k = K.get(r.folio);
    try {
      if (r.estado === "entregada" && !k && piezasKdm(r).length) {
        const f = diaEnt(r);
        if (await yaEsta(env, r, f)) continue;
        await sumaKdm(env, r, f, r.entregada_por || "Estaci\xF3n");
        await copiaKdm(env, r.folio);
        K.set(r.folio, "importada");
      } else if (k === "importada" && r.estado !== "entregada") {
        await env.KDM.prepare("DELETE FROM remisiones_kmd WHERE folio = ? AND estado = 'importada'").bind(r.folio).run();
        K.delete(r.folio);
      }
    } catch (e) { console.log("emparejar", r.folio, String(e)); }
  }
  return K;
}`],
[R`async function pendientesKdm(env) {
  if (!env.KDM) throw new Error("Falta la conexi\xF3n a KDM en el servidor");`, R`async function pendientesKdm(env) {
  if (!env.KDM) throw new Error("Falta la conexi\xF3n a KDM en el servidor");
  const K = await emparejar(env);`],
[R`(await env.DB.prepare("SELECT partidas FROM rem WHERE estado = 'entregada'").all()).results)
    for`, R`(await env.DB.prepare("SELECT folio, partidas FROM rem WHERE estado = 'entregada'").all()).results) if (!K.has(r.folio))
    for`],
[R`  for (const f of her) {
`, R`  const enKdm = new Set((await env.KDM.prepare("SELECT numero FROM ot").all()).results.map((x) => String(x.numero)));
  for (const f of her) {
    if (enKdm.has(String(f.so_no))) continue;
`],
[R`  const apartado = {};
  for (const r of abiertas) for`, R`  const apartado = {}, K = await contadas(env);
  for (const r of abiertas) if (!K.has(r.folio)) for`],
[R`  for (const r of rs) r.t = await firma(r.folio);`, R`  let K = null;
  try { K = await contadas(env); } catch (e) { console.log("contadas", String(e)); }
  for (const r of rs) {
    r.t = await firma(r.folio);
    r.sin_kdm = !!(K && r.estado === "entregada" && !K.has(r.folio) && piezasKdm(r).length);
  }`],
[R`  const at = (/* @__PURE__ */ new Date()).toISOString();
  await env.DB.batch([
    env.DB.prepare("UPDATE rem SET estado = 'entregada', entregada_at = ?, entregada_por = ?, upd_at = ? WHERE folio = ?").bind(txt(b.fecha, 10) || hoyMX(), u.n, at, r.folio),
    log(env, r.folio, "entregada", txt(b.nota, 300) || "Firmada y sellada por el cliente", u)
  ]);`, R`  const at = (/* @__PURE__ */ new Date()).toISOString(), dia = txt(b.fecha, 10) || hoyMX();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia > hoyMX()) throw new Error("La fecha de entrega no puede ser despu\xE9s de hoy");
  const antes = b.mismas || b.otras || (await contadas(env)).has(r.folio) ? 0 : await yaEsta(env, r, dia);
  if (antes) throw new Error("KDM ya tiene " + antes + " pz entregadas ese d\xEDa en la OT " + r.ot + ". \xBFSon estas mismas piezas?");
  await sumaKdm(env, r, dia, u.n, !!b.mismas);
  await env.DB.batch([
    env.DB.prepare("UPDATE rem SET estado = 'entregada', entregada_at = ?, entregada_por = ?, upd_at = ? WHERE folio = ?").bind(dia, u.n, at, r.folio),
    log(env, r.folio, "entregada", (txt(b.nota, 300) || "Firmada y sellada por el cliente") + (b.mismas ? " \xB7 KDM ya ten\xEDa estas piezas, no se sumaron otra vez" : ""), u)
  ]);
  await copiaKdm(env, r.folio);`],
[R`    log(env, r.folio, "cancelada", motivo, u)
  ]);`, R`    log(env, r.folio, "cancelada", motivo, u)
  ]);
  await env.KDM.prepare("DELETE FROM remisiones_kmd WHERE folio = ? AND estado = 'importada'").bind(r.folio).run();
  await copiaKdm(env, r.folio);`],
[R`    log(env, folio, "creada", partidas.map((p) => ${"`"}\${p.qty} pz \${p.sku}${"`"}).join(", ") + (ocupado ? " \xB7 " + ocupado : ""), u)
  ]);`.replaceAll("\\$", "$"), null, R`
  await copiaKdm(env, folio);`],
[R`    log(env, r.folio, "editada", cambios.join(" \xB7 ") || "ECO / MO", u)
  ]);`, null, R`
  await copiaKdm(env, r.folio);`],
// ---- página (dentro de PAGINA: acentos graves y $ van con diagonal) ----
[R`  if (r.estado === 'entregada') p.push('<span class="pill ok">Entregada</span>');`, null, R`
  if (r.sin_kdm) p.push('<span class="pill wa">Sin sumar en KDM</span>');`],
[R`Al confirmar, estas piezas se descuentan de lo pendiente de entrega.`, R`Al confirmar, estas piezas se suman a lo entregado de la OT en KDM.`],
[R`    pp.querySelector('#ok').onclick = async ev => { ev.target.disabled = true; try { const x = await api('/api/entregar', { folio, fecha: pp.querySelector('#fe').value, nota: pp.querySelector('#fn').value }); pp.remove(); P = null; cargarPend(); refrescar('Entregada'); } catch (e) { pp.querySelector('#ee').textContent = e.message; ev.target.disabled = false; } };`,
 R`    const mandar = async (ev, mas) => { ev.target.disabled = true; try { await api('/api/entregar', { folio, fecha: pp.querySelector('#fe').value, nota: pp.querySelector('#fn').value, ...mas }); pp.remove(); P = null; cargarPend(); refrescar('Entregada y sumada en KDM'); } catch (e) { const E = pp.querySelector('#ee'); E.textContent = e.message; ev.target.disabled = false;
      const B = (t, m) => { const b = document.createElement('button'); b.className = 'btn sm'; b.style.margin = '8px 8px 0 0'; b.textContent = t; b.onclick = v => mandar(v, m); return b; };
      if (/mismas piezas/.test(e.message)) E.append(document.createElement('br'), B('S\xED, son las mismas: no sumar', { mismas: true }), B('No, son otras: sumar', { otras: true }));
      else if (/ya est\xE1n entregadas/.test(e.message)) E.append(document.createElement('br'), B('KDM ya las tiene: no sumar', { mismas: true })); } };
    pp.querySelector('#ok').onclick = ev => mandar(ev, {});`],
];
const MARCA2 = "SINMO02ENE";
const CAMBIOS2 = [
[R`    if (q > f.disponible && !(u.dueno && b.forzar)) throw new Error(${"`"}`, R`    const sinMo = q > f.disponible; // SINMO02ENE
    if (sinMo) confirmo.push(f.sku || f.desc);
    if (sinMo && !b.listos) throw new Error(${"`"}`],
[R` pz fabricadas por entregar${"`"});`, R` pz con MO terminada en KDM. Marca la casilla si ya est\xE1n terminados${"`"});`],
[R`  const partidas = [];
  let so = null;`, R`  const partidas = [], confirmo = [];
  let so = null;`],
[R`(ocupado ? " \xB7 " + ocupado : ""), u)`, R`(ocupado ? " \xB7 " + ocupado : "") + (confirmo.length ? " \xB7 Confirm\xF3 que ya est\xE1n terminados (sin MO terminada en KDM): " + confirmo.join(", ") : ""), u)`],
// página
[R`function vistaPend() {`, R`const falta = f => Math.max(0, f.qty - f.entregado - f.apartado);
function vistaPend() {`],
[R`Solo se puede remisionar lo <b>fabricado</b> (MO cerrada o piezas terminadas) que no se ha entregado ni va ya en otra remisi\xF3n.`, R`Se remisiona lo que falta por entregar y no va ya en otra remisi\xF3n. Si KDM no trae la MO terminada, se confirma que los racks ya est\xE1n terminados.`],
[R`disp = g.reduce((a, f) => a + f.disponible, 0);
    h +=`, R`disp = g.reduce((a, f) => a + falta(f), 0);
    h +=`],
[R`<span class="pill">Nada listo</span>`, R`<span class="pill">Todo va en remisi\xF3n</span>`],
[R`Salen las que KDM tiene fabricadas y pendientes de entregar.`, R`Salen las que tienen piezas por entregar en KDM.`],
[R`disp: x.reduce((a, f) => a + f.disponible, 0), txt:`, R`disp: x.reduce((a, f) => a + f.disponible, 0), fal: x.reduce((a, f) => a + falta(f), 0), txt:`],
[R`.filter(x => (x.disp > 0 || D.dueno) && (`, R`.filter(x => x.fal > 0 && (`],
[R`'no hay piezas listas (solo Direcci\xF3n puede forzar)'`, R`\${mil(x.fal)} pz por entregar, sin MO terminada\``.replace(/^/, "\\`")],
[R`\${f.disponible > 0 ? 'checked' : D.dueno ? '' : 'disabled'}`, R`\${f.disponible > 0 ? 'checked' : falta(f) > 0 ? '' : 'disabled'}`],
[R`<td class="r">\${mil(f.disponible)}</td><td class="r"><input type="number" min="0" step="1" value="\${f.disponible}" style="width:76px"></td>`, R`<td class="r">\${mil(f.disponible)}<br><small class="note">faltan \${mil(falta(f))}</small></td><td class="r"><input type="number" min="0" max="\${falta(f)}" step="1" value="\${f.disponible || ''}" style="width:76px"></td>`],
[R`\${D.dueno ? '<label class="sw"><input type="checkbox" id="forzar"> Permitir m\xE1s de lo que KDM marca como fabricado (solo Direcci\xF3n)</label>' : ''}`, R`\${g.some(f => falta(f) > f.disponible) ? '<label class="sw"><input type="checkbox" id="listos"> Confirmo que estos racks ya est\xE1n terminados, aunque KDM no traiga su MO terminada</label>' : ''}`],
[R`forzar: !!ov.querySelector('#forzar')?.checked };`, R`listos: !!ov.querySelector('#listos')?.checked };`],
];

function parchar(c) {
  for (const [de, a, mas] of [...(c.includes(MARCA) ? [] : CAMBIOS), ...(c.includes(MARCA2) ? [] : CAMBIOS2)]) {
    const n = c.split(de).length - 1;
    if (n !== 1) throw new Error(`se esperaba 1 vez y hay ${n}: ${de.slice(0, 90)}`);
    c = c.replace(de, () => (a === null ? de + mas : a));
  }
  return c;
}

const i = process.argv.indexOf("--local");
if (i > 0) {
  fs.writeFileSync(process.argv[i + 1] + ".parchado.mjs", parchar(fs.readFileSync(process.argv[i + 1], "utf8")));
  process.exit(0);
}
const { CF_API_TOKEN: TOK, CF_ACCOUNT_ID: ACC } = process.env;
if (!TOK || !ACC) throw new Error("Faltan CF_API_TOKEN o CF_ACCOUNT_ID");
const H = { Authorization: `Bearer ${TOK}` }, base = `https://api.cloudflare.com/client/v4/accounts/${ACC}/workers/scripts/${NOMBRE}`;
async function bajar() {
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
const { modulo, codigo } = await bajar();
if (codigo.includes(MARCA) && codigo.includes(MARCA2)) console.log("ya lo tiene");
else {
  const fd = new FormData();
  fd.append("metadata", new Blob([JSON.stringify({ main_module: modulo })], { type: "application/json" }));
  fd.append(modulo, new Blob([parchar(codigo)], { type: "application/javascript+module" }), modulo);
  const up = await fetch(base + "/content", { method: "PUT", headers: H, body: fd });
  const uj = await up.json().catch(() => ({}));
  if (!up.ok || !uj.success) throw new Error(`Cloudflare no aceptó: HTTP ${up.status} ${JSON.stringify(uj.errors || [])}`);
  if (!(await bajar()).codigo.includes(MARCA2)) throw new Error("después de subir no aparece el cambio");
}
const w = await fetch(`https://${NOMBRE}.moises-pena.workers.dev/`), t = await w.text();
console.log("en vivo", w.status, t.includes("sumada en KDM") && t.includes("por entregar, sin MO terminada") ? "con el cambio" : "todavía sin el cambio");
if (!w.ok) process.exit(1);
