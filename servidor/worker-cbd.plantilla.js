/* Estación CBD · DIMACO — servidor dimaco-cbd (Cloudflare Worker).
   Valida el PIN contra la estación RFQ (mismo PIN de cada persona), entrega el catálogo
   solo a quien entra con PIN y guarda las capturas de materiales en el KV "CBD". */
const CAT = __CATALOGO__;
const CAT_FECHA = "12 de diciembre de 2026";
const PERMITIDOS = ["uriel", "moises"];   // quién puede entrar
const ADMIN = ["moises"];                 // quién ve y edita todas las capturas
const ORIGENES = ["https://moisespena-web.github.io"];
const RFQ_URL = "https://dimaco-rfq.moises-pena.workers.dev";
const CACHE = new Map();
const MAX_ARCH = 20 * 1024 * 1024;

function cors(req) {
  const o = req.headers.get("Origin") || "";
  const h = { "Vary": "Origin", "Access-Control-Allow-Headers": "Content-Type, X-Pin, X-Nombre, X-Tipo", "Access-Control-Expose-Headers": "X-Nombre", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Max-Age": "86400" };
  if (ORIGENES.includes(o)) h["Access-Control-Allow-Origin"] = o;
  return h;
}
function json(req, obj, status) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, cors(req)) });
}
async function quien(req, env) {
  const pin = (req.headers.get("X-Pin") || "").trim();
  if (!pin || pin.length > 20) return null;
  const c = CACHE.get(pin);
  if (c && c.t > Date.now()) return c.yo;
  const rq = new Request(RFQ_URL + "/yo", { headers: { "X-Pin": pin } });
  const r = env.RFQ_SRV ? await env.RFQ_SRV.fetch(rq) : await fetch(rq);
  if (r.status === 401 || r.status === 403) return null;
  if (!r.ok) throw new Error("No se pudo validar el PIN con la estación RFQ (" + r.status + ")");
  let d = null; try { d = await r.json(); } catch (e) {}
  const y = d && d.yo;
  if (!y || !y.id) return null;
  const yo = { id: String(y.id), n: String(y.n || y.nombre || y.id), admin: ADMIN.includes(String(y.id)) };
  CACHE.set(pin, { yo, t: Date.now() + 5 * 60 * 1000 });
  return yo;
}
const FOLIO = /^Q(\d{2})(\d{3,})$/;
async function leerIdx(env) { try { return JSON.parse(await env.CBD.get("idx")) || []; } catch (e) { return []; } }
function puedeVer(yo, m) { return yo.admin || m.autor === yo.id; }
function ahoraMx() { return new Date(Date.now() - 6 * 3600 * 1000); }

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(req) });
    const url = new URL(req.url);
    try {
      if (url.pathname === "/" || url.pathname === "/salud") return json(req, { ok: true, servicio: "dimaco-cbd", kv: !!env.CBD, rfq: !!env.RFQ_SRV, materiales: CAT.length });
      if (!env.CBD) return json(req, { ok: false, error: "Falta conectar el almacén CBD al servidor" }, 500);
      const yo = await quien(req, env);
      if (!yo) return json(req, { ok: false, error: "PIN incorrecto" }, 401);
      if (!PERMITIDOS.includes(yo.id)) return json(req, { ok: false, error: "Tu PIN no tiene acceso a la Estación CBD. Pídeselo a Moy." }, 403);

      if (req.method === "GET" && url.pathname === "/inicio") {
        const idx = (await leerIdx(env)).filter(m => puedeVer(yo, m));
        return json(req, { ok: true, yo, capturas: idx, catalogo: CAT, catFecha: CAT_FECHA });
      }
      if (req.method === "GET" && url.pathname === "/captura") {
        const f = url.searchParams.get("f") || "";
        if (!FOLIO.test(f)) return json(req, { ok: false, error: "Folio inválido" }, 400);
        let cap = null; try { cap = JSON.parse(await env.CBD.get("cap:" + f)); } catch (e) {}
        if (!cap) return json(req, { ok: false, error: "No existe la captura " + f }, 404);
        if (!puedeVer(yo, cap)) return json(req, { ok: false, error: "Esa captura es de otra persona" }, 403);
        return json(req, { ok: true, cap });
      }
      if (url.pathname === "/archivo" && (req.method === "GET" || req.method === "POST")) {
        const f = url.searchParams.get("f") || "", id = url.searchParams.get("id") || "";
        if (!FOLIO.test(f) || !/^[a-z0-9]{4,12}$/.test(id)) return json(req, { ok: false, error: "Archivo inválido" }, 400);
        let cap = null; try { cap = JSON.parse(await env.CBD.get("cap:" + f)); } catch (e) {}
        if (!cap) return json(req, { ok: false, error: "No existe la captura " + f }, 404);
        if (!puedeVer(yo, cap)) return json(req, { ok: false, error: "Esa captura es de otra persona" }, 403);
        const key = "arch:" + f + ":" + id;
        if (req.method === "POST") {
          const buf = await req.arrayBuffer();
          if (!buf.byteLength) return json(req, { ok: false, error: "Archivo vacío" }, 400);
          if (buf.byteLength > MAX_ARCH) return json(req, { ok: false, error: "El archivo pasa de 20 MB" }, 413);
          let n = "archivo"; try { n = decodeURIComponent(req.headers.get("X-Nombre") || "archivo"); } catch (e) {}
          await env.CBD.put(key, buf, { metadata: { n: n.slice(0, 200), t: String(req.headers.get("X-Tipo") || "").slice(0, 100), s: buf.byteLength, por: yo.id, ts: new Date().toISOString() } });
          return json(req, { ok: true, bytes: buf.byteLength });
        }
        const r = await env.CBD.getWithMetadata(key, { type: "arrayBuffer" });
        if (!r || !r.value) return json(req, { ok: false, error: "No existe ese archivo" }, 404);
        const md = r.metadata || {};
        return new Response(r.value, { status: 200, headers: Object.assign({ "Content-Type": /^[\w.+-]+\/[\w.+-]+$/.test(md.t || "") ? md.t : "application/octet-stream", "X-Nombre": encodeURIComponent(md.n || "archivo"), "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" }, cors(req)) });
      }
      if (req.method === "POST") {
        let b = {}; try { b = await req.json(); } catch (e) {}
        const now = new Date().toISOString();
        if (url.pathname === "/nueva") {
          const idx = await leerIdx(env);
          const yy = String(ahoraMx().getUTCFullYear()).slice(2);
          let n = 0; idx.forEach(m => { const x = FOLIO.exec(m.folio); if (x && x[1] === yy) n = Math.max(n, parseInt(x[2], 10)); });
          const folio = "Q" + yy + String(n + 1).padStart(3, "0");
          const fecha = ahoraMx().toISOString().slice(0, 10);
          const cap = { folio, autor: yo.id, autorN: yo.n, creado: now, act: now, actPor: yo.id, enviada: null, datos: null, fecha };
          await env.CBD.put("cap:" + folio, JSON.stringify(cap));
          idx.push({ folio, autor: yo.id, autorN: yo.n, creado: now, act: now, actPor: yo.id, enviada: null, cliente: "", proyecto: "", racks: "" });
          await env.CBD.put("idx", JSON.stringify(idx));
          return json(req, { ok: true, folio, fecha });
        }
        if (url.pathname === "/archivo/borrar") {
          const f = String(b.folio || ""), id = String(b.id || "");
          if (!FOLIO.test(f) || !/^[a-z0-9]{4,12}$/.test(id)) return json(req, { ok: false, error: "Archivo inválido" }, 400);
          let cap = null; try { cap = JSON.parse(await env.CBD.get("cap:" + f)); } catch (e) {}
          if (!cap || !puedeVer(yo, cap)) return json(req, { ok: false, error: "Esa captura es de otra persona" }, 403);
          await env.CBD.delete("arch:" + f + ":" + id);
          return json(req, { ok: true });
        }
        if (url.pathname === "/captura" || url.pathname === "/enviar") {
          const f = String(b.folio || "");
          if (!FOLIO.test(f)) return json(req, { ok: false, error: "Folio inválido" }, 400);
          const raw = await env.CBD.get("cap:" + f);
          let cap = null; try { cap = JSON.parse(raw); } catch (e) {}
          if (!cap) return json(req, { ok: false, error: "No existe la captura " + f }, 404);
          if (!puedeVer(yo, cap)) return json(req, { ok: false, error: "Esa captura es de otra persona" }, 403);
          if (url.pathname === "/captura") {
            if (!b.datos || typeof b.datos !== "object" || !b.datos.rows) return json(req, { ok: false, error: "Captura vacía" }, 400);
            const txt = JSON.stringify(b.datos);
            if (txt.length > 2000000) return json(req, { ok: false, error: "La captura es demasiado grande" }, 413);
            if (cap.datos && raw) await env.CBD.put("ant:" + f, raw);   // respaldo de la versión anterior
            b.datos.p = b.datos.p || {}; b.datos.p.cot = f;
            cap.datos = b.datos; cap.act = now; cap.actPor = yo.id;
            if (cap.enviada) cap.cambioTrasEnvio = now;
          } else {
            if (!cap.datos) return json(req, { ok: false, error: "La captura está vacía" }, 400);
            cap.enviada = now; cap.enviadaPor = yo.id; cap.cambioTrasEnvio = null;
          }
          await env.CBD.put("cap:" + f, JSON.stringify(cap));
          const idx = await leerIdx(env);
          let m = idx.find(x => x.folio === f);
          if (!m) { m = { folio: f, autor: cap.autor, autorN: cap.autorN, creado: cap.creado }; idx.push(m); }
          const p = (cap.datos && cap.datos.p) || {};
          Object.assign(m, { act: cap.act, actPor: cap.actPor, enviada: cap.enviada, cambioTrasEnvio: cap.cambioTrasEnvio || null, cliente: String(p.cliente || "").slice(0, 120), proyecto: String(p.proyecto || "").slice(0, 120), racks: String(p.racks || "").slice(0, 12) });
          await env.CBD.put("idx", JSON.stringify(idx));
          return json(req, { ok: true, act: cap.act, enviada: cap.enviada });
        }
      }
      return json(req, { ok: false, error: "Ruta no encontrada" }, 404);
    } catch (e) {
      return json(req, { ok: false, error: String(e && e.message || e) }, 500);
    }
  }
};
