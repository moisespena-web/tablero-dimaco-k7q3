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
//   7) 22-dic-2026: la misma MO en dos máquinas a la vez (TM-2P, M65, Fresadora). La operación se parte en un renglón por máquina
//      (mismo orden) que juntos suman lo mismo. Queda en la tabla mo_reparto. Las dos comparten lo que ya se cortó, y la estación
//      que sigue ve la suma de las dos.
//   8) 24-dic-2026: cuando una estación de Racks pica ▶ / pausa / termina, el servidor también lo anota en KDM (tabla est_ahora),
//      para que "Estaciones ahorita" salga en verde. Antes solo quedaba en la memoria del servidor. Las apps no cambian.
//   9) 27-dic-2026: Habilitado de Racks también puede leer de KDM (cizalla, sierras, doblez y plasma). Ve las MO liberadas y las
//      abiertas que ya tienen llave de estación (al subir la primera pieza la MO se libera sola). En esas MO "piezas" son racks,
//      porque lo cortado se cuenta por item en la pantalla BOM. Todas las estaciones reciben la llave (2639LP7, 2639ES1…).
//      Se prende y se apaga con el renglón "Habilitado" de la tabla est_fuente.
// Uso: node scripts/parche-servidor.mjs [--local archivo.js] (con --local solo prueba, no sube).
import fs from "node:fs";

const MARCA = "/* KDM21DIC */";
const MARCA2 = "/* MAQ22DIC */";
const MARCA5 = "/* PLAY24DIC */";
const MARCA3 = "/* MAQ3-22DIC */";
const MARCA6 = "/* HAB27DIC */";
// 10) 28-dic-2026: los ajustes por conteo físico (id CONTEO*/AJ* o ajuste:true) quedan como origen "Ajuste conteo":
//     no cuentan como producción del día ni encienden "trabajando" en DIMACO en VIVO. Los totales sí se mueven.
const MARCA7 = "/* AJUSTE28DIC */";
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
const MARCA4 = "/* REP22DIC */";
const REPARTO = String.raw`if (ruta === "/kdm/api/mo/reparto") { ${MARCA4}
      if (!kdmPuede(u, "mo", "ver") || !u.admin && !u.p.a.mo_mover) return no();
      const M3 = ["M04", "M08", "M02"], mt = String(b.motivo || "").trim().slice(0, 120), cm = String(b.comentario || "").trim().slice(0, 200) || null;
      const T = (Array.isArray(b.maq) ? b.maq : []).map((x) => ({ c: String(x && x.c), n: Number(x && x.n) }));
      if (T.length < 1 || T.length > 2 || T.some((x) => !M3.includes(x.c) || !Number.isInteger(x.n) || x.n < 1) || new Set(T.map((x) => x.c)).size !== T.length) return mal("Elige una o dos m\u00e1quinas y pon cu\u00e1ntas piezas a cada una.");
      if (!mt) return mal("Pon el motivo.");
      const o = await DB.prepare("SELECT o.mo_id, o.item, o.orden, m.numero, m.estado FROM mo_operaciones o JOIN mo m ON m.id = o.mo_id WHERE o.id = ?").bind(Number(b.op) || 0).first();
      if (!o) return mal("Esa operaci\u00f3n no existe.");
      if (!["abierta", "liberada"].includes(o.estado)) return mal("La MO " + o.numero + " ya no est\u00e1 en producci\u00f3n.");
      const G = (await DB.prepare("SELECT o.id, o.secuencia, o.hechas, o.piezas, o.min_pz, e.codigo, e.nombre, (SELECT count(*) FROM est_lapsos l WHERE l.op_id = o.id AND l.fin IS NULL) ab, (SELECT q.de FROM mo_maquina q WHERE q.op_id = o.id ORDER BY q.id LIMIT 1) ori, (SELECT q.min_ant FROM mo_maquina q WHERE q.op_id = o.id ORDER BY q.id LIMIT 1) mo0 FROM mo_operaciones o JOIN estaciones e ON e.id = o.estacion_id WHERE o.mo_id = ? AND o.item = ? AND o.orden = ? ORDER BY o.id").bind(o.mo_id, o.item, o.orden).all()).results;
      if (G.some((x) => !M3.includes(x.codigo))) return mal("Solo se cambian de m\u00e1quina las operaciones de TM-2P, M65 y Fresadora.");
      const pend = G.reduce((a, x) => a + Math.max(0, x.piezas - x.hechas), 0);
      if (!pend) return mal("Esa operaci\u00f3n ya est\u00e1 terminada.");
      if (T.reduce((a, x) => a + x.n, 0) !== pend) return mal("Ahorita faltan " + pend + " piezas y lo repartido no suma eso. Vuelve a abrir la ventana.");
      const otra = await DB.prepare("SELECT e.nombre FROM mo_operaciones x JOIN estaciones e ON e.id = x.estacion_id WHERE x.mo_id = ? AND x.item = ? AND x.orden <> ? AND e.codigo IN (" + T.map(() => "?").join(",") + ") LIMIT 1").bind(o.mo_id, o.item, o.orden, ...T.map((x) => x.c)).first();
      if (otra) return mal("Esta MO ya trae otro paso en " + otra.nombre + ".");
      const fuera = G.filter((x) => x.hechas < x.piezas && !T.some((t) => t.c === x.codigo)), ab = fuera.find((x) => x.ab);
      if (ab) return mal("Est\u00e1n trabajando esta MO en " + ab.nombre + ". Primero hay que cerrar el lapso en la tableta.");
      const r0 = await DB.prepare("SELECT ori, min_ori FROM mo_reparto WHERE mo_id = ? AND item = ? AND orden = ? ORDER BY id LIMIT 1").bind(o.mo_id, o.item, o.orden).first();
      const ori = r0 ? r0.ori : G[0].ori || G[0].codigo, minOri = r0 ? r0.min_ori : G[0].ori ? G[0].mo0 : G[0].min_pz;
      const FIRMA = "(SELECT group_concat(f, ',') FROM (SELECT o.id || ':' || o.estacion_id || ':' || CAST(o.hechas AS INTEGER) || ':' || CAST(o.piezas AS INTEGER) || ':' || (SELECT count(*) FROM est_lapsos l WHERE l.op_id = o.id AND l.fin IS NULL) f FROM mo_operaciones o WHERE o.mo_id = ? AND o.item = ? AND o.orden = ? ORDER BY o.id))";
      const firma = (await DB.prepare("SELECT " + FIRMA + " f").bind(o.mo_id, o.item, o.orden).first()).f;
      const clave = crypto.randomUUID(), SI = " AND EXISTS (SELECT 1 FROM mo_reparto WHERE clave = ?)", quien = "u" + u.id;
      const antes = JSON.stringify(G.map((x) => ({ c: x.codigo, h: x.hechas, p: x.piezas }))), det = JSON.stringify(T.map((x) => ({ c: x.c, n: x.n })));
      const st = [DB.prepare("INSERT INTO mo_reparto (clave, mo_id, item, orden, secuencia, ori, min_ori, antes, detalle, piezas, motivo, comentario, quien) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE " + FIRMA + " = ? AND EXISTS (SELECT 1 FROM mo WHERE id = ? AND estado IN ('abierta', 'liberada'))").bind(clave, o.mo_id, o.item, o.orden, G[0].secuencia, ori, minOri, antes, det, pend, mt, cm, quien, o.mo_id, o.item, o.orden, firma, o.mo_id)];
      const libres = fuera.filter((x) => !x.hechas), queda = [];
      for (const x of fuera) if (x.hechas) { st.push(DB.prepare("UPDATE mo_operaciones SET piezas = hechas, actualizado = datetime('now') WHERE id = ?" + SI).bind(x.id, clave)); queda.push(x.id); }
      for (const t of T) {
        const x = G.find((g) => g.codigo === t.c);
        if (x) {
          st.push(DB.prepare("UPDATE mo_operaciones SET piezas = hechas + ?, actualizado = datetime('now') WHERE id = ?" + SI).bind(t.n, x.id, clave));
          queda.push(x.id);
          continue;
        }
        const min = t.c === ori ? minOri : null, l = libres.shift();
        if (l) {
          st.push(DB.prepare("UPDATE mo_operaciones SET estacion_id = (SELECT id FROM estaciones WHERE codigo = ?), piezas = ?, min_pz = ?, actualizado = datetime('now') WHERE id = ?" + SI).bind(t.c, t.n, min, l.id, clave));
          queda.push(l.id);
        } else st.push(DB.prepare("INSERT INTO mo_operaciones (mo_id, secuencia, item, pieza, estacion_id, orden, piezas_pz, piezas, min_pz) SELECT mo_id, secuencia, item, pieza, (SELECT id FROM estaciones WHERE codigo = ?), orden, piezas_pz, ?, ? FROM mo_operaciones WHERE id = ?" + SI).bind(t.c, t.n, min, G[0].id, clave));
      }
      for (const l of libres) {
        for (const tb of ["est_lapsos", "mo_maquina"]) st.push(DB.prepare("UPDATE " + tb + " SET op_id = ? WHERE op_id = ?" + SI).bind(queda[0], l.id, clave));
        st.push(DB.prepare("DELETE FROM mo_operaciones WHERE id = ? AND hechas = 0" + SI).bind(l.id, clave));
      }
      const r = await DB.batch(st);
      if (!r[0].meta || !r[0].meta.changes) return mal("Alguien m\u00e1s movi\u00f3 o captur\u00f3 en esta MO. Vuelve a abrirla.");
      await kdmLog(env, u, "MO m\u00e1quina", "MO " + o.numero + " \u00b7 " + T.map((x) => x.n + " pz en " + x.c).join(" y ") + " \u00b7 " + mt).run();
      return kdmJ({ ok: true });
    }
    `;
const HERM = "NOT EXISTS (SELECT 1 FROM mo_operaciones y WHERE y.mo_id = mo_operaciones.mo_id AND y.item = mo_operaciones.item AND y.orden = mo_operaciones.orden AND y.id < mo_operaciones.id)";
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
  { marca: MARCA4, nombre: "Una MO en dos máquinas a la vez", viejo: ANCLA, nuevo: REPARTO + ANCLA },
  {
    marca: MARCA4,
    nombre: "Rechazo: las piezas a reponer van una sola vez aunque el paso esté en dos máquinas",
    viejo: String.raw`UPDATE mo_operaciones SET piezas = piezas + ? * piezas_pz, actualizado = datetime('now') WHERE mo_id = ?"`,
    nuevo: "UPDATE mo_operaciones SET piezas = piezas + ? * piezas_pz, actualizado = datetime('now') WHERE mo_id = ? AND " + HERM + '"',
  },
  {
    marca: MARCA4,
    nombre: "Lo disponible se comparte entre las dos máquinas",
    viejo: String.raw`  const lim = Math.min(...prev.filter((x) => x.orden === mx).map((x) => Math.floor(Math.min(x.hechas, x.piezas) * o.piezas / (x.piezas || 1))));
  return Math.max(0, Math.min(o.piezas, lim));`,
    nuevo: String.raw`  const ant = prev.filter((x) => x.orden === mx), her = todas.filter((x) => x.item === o.item && x.orden === o.orden && x.id !== o.id), tot = her.reduce((a, x) => a + x.piezas, o.piezas);
  const lim = Math.floor(ant.reduce((a, x) => a + Math.min(x.hechas, x.piezas), 0) * tot / (ant.reduce((a, x) => a + x.piezas, 0) || 1)) - her.reduce((a, x) => a + Math.min(x.hechas, x.piezas), 0);
  return Math.max(0, Math.min(o.piezas, lim));`,
  },
  {
    marca: MARCA4,
    nombre: "La estación que sigue ve la suma de las dos máquinas",
    viejo: "const ant = todas.filter((x) => x.item === fila.item && x.orden < fila.orden).pop();",
    nuevo: String.raw`const junta = [];
    for (const x of todas) {
      if (x.item === fila.item && x.orden === fila.orden && x.id !== fila.id) continue;
      const j = junta.find((y) => y.item === x.item && y.orden === x.orden);
      if (!j) {
        junta.push({ ...x, sts: [kdmStOp(x)] });
        continue;
      }
      j.est += " y " + x.est;
      j.hechas = Math.min(j.hechas, j.piezas) + Math.min(x.hechas, x.piezas);
      j.piezas += x.piezas;
      j.sts.push(kdmStOp(x));
    }
    const stJ = (j) => j.sts.length === 1 ? j.sts[0] : j.sts.every((s) => s === "COMPLETED") ? "COMPLETED" : j.sts.includes("IN_PROGRESS") ? "IN_PROGRESS" : j.sts.some((s) => s !== "NOT_STARTED") ? "PAUSED" : "NOT_STARTED";
    const ant = junta.filter((x) => x.item === fila.item && x.orden < fila.orden).pop();`,
  },
  {
    marca: MARCA4,
    nombre: "Notas de avance con las dos máquinas juntas",
    viejo: String.raw`todas.filter((x) => x.item === fila.item && x.orden < fila.orden).map((x) => x.est + " "`,
    nuevo: String.raw`junta.filter((x) => x.item === fila.item && x.orden < fila.orden).map((x) => x.est + " "`,
  },
  {
    marca: MARCA4,
    nombre: "Ruta con las dos máquinas juntas",
    viejo: "ruta: todas.map((o) => ({ nombre: o.est, paso: o.est, recurso: o.est, status: kdmStOp(o) })),",
    nuevo: "ruta: junta.map((o) => ({ nombre: o.est, paso: o.est, recurso: o.est, status: stJ(o) })),",
  },
  {
    marca: MARCA4,
    nombre: "Si una máquina hizo más de lo que le tocaba, se le pasan de la otra",
    viejo: "    let dispE = o.piezas;\n",
    nuevo: String.raw`    if (o.hechas + pz > o.piezas) {
      const h = await DB.prepare("SELECT y.id, y.piezas - CASE WHEN y.hechas > 0 THEN y.hechas WHEN EXISTS (SELECT 1 FROM est_lapsos l WHERE l.op_id = y.id AND l.fin IS NULL) THEN 1 ELSE 0 END q, y.piezas yp FROM mo_operaciones y JOIN mo_operaciones x ON x.mo_id = y.mo_id AND x.item = y.item AND x.orden = y.orden AND x.id <> y.id WHERE x.id = ? AND y.hechas < y.piezas ORDER BY q DESC LIMIT 1").bind(rowId).first(), mv = h ? Math.min(o.hechas + pz - o.piezas, h.q) : 0;
      if (mv > 0) {
        const quita = mv >= h.yp ? [...["est_lapsos", "mo_maquina"].map((t) => DB.prepare("UPDATE " + t + " SET op_id = ? WHERE op_id = ?").bind(rowId, h.id)), DB.prepare("DELETE FROM mo_operaciones WHERE id = ? AND hechas = 0").bind(h.id)] : [DB.prepare("UPDATE mo_operaciones SET piezas = piezas - ? WHERE id = ?").bind(mv, h.id)];
        await DB.batch([...quita, DB.prepare("UPDATE mo_operaciones SET piezas = piezas + ? WHERE id = ?").bind(mv, rowId)]);
        o.piezas += mv;
      }
    }
    let dispE = o.piezas;
`,
  },
  {
    marca: MARCA4,
    nombre: "Hojas de captura: lo que llega suma las dos máquinas y descuenta lo que ya hizo la otra",
    viejo: "(SELECT x.hechas FROM mo_operaciones x WHERE x.mo_id = o.mo_id AND x.item = o.item AND x.orden < o.orden ORDER BY x.orden DESC LIMIT 1) prev,",
    nuevo: "(SELECT max(0, sum(x.hechas) - COALESCE((SELECT sum(h.hechas) FROM mo_operaciones h WHERE h.mo_id = o.mo_id AND h.item = o.item AND h.orden = o.orden AND h.id <> o.id), 0)) FROM mo_operaciones x WHERE x.mo_id = o.mo_id AND x.item = o.item AND x.orden = (SELECT max(z.orden) FROM mo_operaciones z WHERE z.mo_id = o.mo_id AND z.item = o.item AND z.orden < o.orden) HAVING count(*) > 0) prev,",
  },
  {
    marca: MARCA4,
    nombre: "Hojas de captura: nombre de la estación anterior",
    viejo: "(SELECT e2.nombre FROM mo_operaciones x JOIN estaciones e2 ON e2.id = x.estacion_id WHERE x.mo_id = o.mo_id AND x.item = o.item AND x.orden < o.orden ORDER BY x.orden DESC LIMIT 1) prevn,",
    nuevo: "(SELECT group_concat(e2.nombre, ' y ') FROM mo_operaciones x JOIN estaciones e2 ON e2.id = x.estacion_id WHERE x.mo_id = o.mo_id AND x.item = o.item AND x.orden = (SELECT max(z.orden) FROM mo_operaciones z WHERE z.mo_id = o.mo_id AND z.item = o.item AND z.orden < o.orden)) prevn,",
  },
  {
    marca: MARCA5,
    nombre: "El ▶ de Racks también queda en KDM",
    viejo: String.raw`    await env.TV.put("ahora", JSON.stringify(s));
  } catch (e) {
    console.error("AHORA8DIC guardar`,
    nuevo: String.raw`    await playKdm(env, dep, key, b.accion === "start" ? s.rows[key] : null);
    await env.TV.put("ahora", JSON.stringify(s));
  } catch (e) {
    console.error("AHORA8DIC guardar`,
  },
  {
    marca: MARCA5,
    nombre: "Función que anota el ▶ en KDM",
    viejo: "async function ahoraGuardar(env, est, row, mo, b) {",
    nuevo: String.raw`${MARCA5}
var PLAY_EST = { "Corte Cizalla": "R01", "Cizalla": "R01", "Sierra": "R02", "Corte": "R02", "Doblez": "R04", "Plasma": "R06", "L\xE1ser": "R07", "Corte Laser": "R07", "Router": "R08", "Armado": "R09", "Soldadura": "R10", "Pintura": "R11", "Vestido": "R12" };
var PLAY_DEP = { "Habilitado": "R02", "L\xE1ser": "R07", "Router": "R08", "Armado 1": "R09", "Pintura": "R11", "Vestido": "R12" };
async function playKdm(env, dep, key, v) {
  if (!env.KDM || !PLAY_DEP[dep]) return;
  try {
    if (!v) await env.KDM.prepare("DELETE FROM est_ahora WHERE k = ?").bind(key).run();
    else await env.KDM.prepare("INSERT OR REPLACE INTO est_ahora (k, estacion, dep, mo, llave, item, item_nom, paso, operador, inicio) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))").bind(key, PLAY_EST[v.itemPaso] || PLAY_EST[v.paso] || PLAY_DEP[dep], dep, v.mo || "", v.compKey || "", v.item || "", v.itemNom || "", v.itemPaso || v.paso || "", v.operador || "").run();
  } catch (e) {
    console.log("PLAYKDM", e && e.message);
  }
}
async function ahoraGuardar(env, est, row, mo, b) {`,
  },
  {
    marca: MARCA5,
    nombre: "Si el teléfono dice que ya no corre, también se quita de KDM",
    viejo: String.raw`      if (n) await env.TV.put("ahora", JSON.stringify(s));`,
    nuevo: String.raw`      if (n) await env.TV.put("ahora", JSON.stringify(s));
      if (env.KDM) try {
        await env.KDM.prepare("DELETE FROM est_ahora WHERE llave = ? AND dep IN (SELECT value FROM json_each(?)) AND item || '|' || paso NOT IN (SELECT value FROM json_each(?))").bind(ck, JSON.stringify([...deps]), JSON.stringify([...vivos])).run();
      } catch (e) {
        console.log("PLAYKDM", e && e.message);
      }`,
  },
  {
    marca: MARCA5,
    nombre: "Los ▶ olvidados de Racks se quitan solos con la misma regla de MAFESA",
    viejo: String.raw`    WHERE fin IS NULL AND (inicio <= datetime('now', '-12 hours') OR ?)` + "`" + String.raw`).bind(madrugada ? 1 : 0).run();`,
    nuevo: String.raw`    WHERE fin IS NULL AND (inicio <= datetime('now', '-12 hours') OR ?)` + "`" + String.raw`).bind(madrugada ? 1 : 0).run();
  await env.KDM.prepare("DELETE FROM est_ahora WHERE inicio <= datetime('now', '-12 hours') OR ?").bind(madrugada ? 1 : 0).run();`,
  },
  {
    marca: MARCA6,
    nombre: "Habilitado de Racks lee KDM",
    viejo: String.raw`"Armado y Soldadura 1": ["R09", "R10"] };`,
    nuevo: String.raw`"Armado y Soldadura 1": ["R09", "R10"], ${MARCA6} "Habilitado": ["R01", "R02", "R03", "R04", "R06"] };`,
  },
  {
    marca: MARCA6,
    nombre: "La cola trae la llave de estación de cada MO",
    viejo: "m.producto_id, m.bom_rev, p.sku, p.nombre FROM mo m JOIN productos p ON p.id = m.producto_id\n    JOIN mo_operaciones o",
    nuevo: "m.producto_id, m.bom_rev, p.sku, p.nombre, (SELECT group_concat(z.llave) FROM mo_llaves z WHERE z.mo_id = m.id) llave FROM mo m JOIN productos p ON p.id = m.producto_id\n    JOIN mo_operaciones o",
  },
  {
    marca: MARCA6,
    nombre: "Habilitado también ve las MO abiertas que tienen llave",
    viejo: "WHERE m.estado = 'liberada' AND e.codigo IN (${ph}) AND o.hechas < o.piezas ORDER BY m.fecha_req IS NULL, m.fecha_req, m.numero`).bind(...cods)",
    nuevo: "WHERE (m.estado = 'liberada'${est.nombre === \"Habilitado\" ? \" OR m.estado = 'abierta' AND EXISTS (SELECT 1 FROM mo_llaves z WHERE z.mo_id = m.id)\" : \"\"}) AND e.codigo IN (${ph}) AND o.hechas < o.piezas ORDER BY m.fecha_req IS NULL, m.fecha_req, m.numero`).bind(...cods)",
  },
  {
    marca: MARCA6,
    nombre: "En Habilitado las MO con llave se cuentan en racks",
    viejo: "      piezas: fila.disp,\n      entregadas: 0,\n      hechas: fila.hechas,\n      piezasMO: fila.piezas,",
    nuevo: "      llave: m.llave || \"\",\n      piezas: porBom ? m.cantidad : fila.disp,\n      entregadas: 0,\n      hechas: porBom ? 0 : fila.hechas,\n      piezasMO: porBom ? m.cantidad : fila.piezas,",
  },
  {
    marca: MARCA6,
    nombre: "Sin aviso de un solo item en las MO que se cuentan en racks",
    viejo: "const aviso = fila.disp < fila.piezas ?",
    nuevo: "const porBom = est.nombre === \"Habilitado\" && !!m.llave;\n    const aviso = !porBom && fila.disp < fila.piezas ?",
  },
  {
    marca: MARCA7,
    nombre: "Ajuste por conteo físico: origen Ajuste conteo",
    viejo: "const ev = { id: idE, it, paso, n, est: est.nombre, t:",
    nuevo: "const ev = { id: idE, it, paso, n, est: b.ajuste === true || /^(CONTEO|AJ)/.test(idE) ? \"Ajuste conteo\" : est.nombre /* AJUSTE28DIC */, t:",
  },
  {
    marca: MARCA7,
    nombre: "Ajustes fuera de las piezas del día (GET /comp?d=)",
    viejo: "if (!x.t || horaMX(new Date(x.t)).iso !== d) continue;\n            const k2",
    nuevo: "if (!x.t || horaMX(new Date(x.t)).iso !== d) continue;\n            if (x.est === \"Ajuste conteo\" || /^(CONTEO|AJ)/.test(x.id || \"\")) continue;\n            const k2",
  },
  {
    marca: MARCA7,
    nombre: "Ajustes fuera del Resumen del día (GET /resumen)",
    viejo: "if (!x.t || horaMX(new Date(x.t)).iso !== d) continue;\n          const k2",
    nuevo: "if (!x.t || horaMX(new Date(x.t)).iso !== d) continue;\n          if (x.est === \"Ajuste conteo\" || /^(CONTEO|AJ)/.test(x.id || \"\")) continue;\n          const k2",
  },
  {
    marca: MARCA7,
    nombre: "Ajustes fuera de las piezas de hoy de KDM",
    viejo: "FROM mo_capturas WHERE estacion = ? AND date(fecha, '-6 hours') = ?\").bind(c, hoy)",
    nuevo: "FROM mo_capturas WHERE estacion = ? AND date(fecha, '-6 hours') = ? AND origen NOT LIKE 'Ajuste%'\").bind(c, hoy)",
  },
];

// 27-dic-2026: el 26-dic el servidor se subió por otra vía y se borraron los comentarios que sirven de marca (los cambios siguen ahí).
// Por eso cada grupo también se reconoce por un texto propio de su código.
const HUELLA = {
  [MARCA]: 'rem: lvl("remisiones") > 1',
  [MARCA2]: 'ruta === "/kdm/api/mo/maquina"',
  [MARCA3]: "Elige TM-2P, M65 o Fresadora.",
  [MARCA4]: 'ruta === "/kdm/api/mo/reparto"',
  [MARCA5]: "PLAYKDM",
  [MARCA6]: '"Habilitado": ["R01"',
  [MARCA7]: '"Ajuste conteo" : est.nombre',
};
const tiene = (codigo, marca) => codigo.includes(marca) || codigo.includes(HUELLA[marca]);

function parchar(codigo) {
  const faltan = PARCHES.filter((p) => !tiene(codigo, p.marca || MARCA));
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
if (!Object.keys(HUELLA).every((m) => tiene(despues, m))) throw new Error("Después de subir, el servidor no muestra el cambio.");
const app = await fetch("https://dimaco-estaciones.moises-pena.workers.dev/kdm/app");
console.log("Revisión: el servidor tiene el cambio · /kdm/app responde", app.status);
if (app.status >= 500) throw new Error("La página responde con error " + app.status);
