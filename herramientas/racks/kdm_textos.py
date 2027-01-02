"""Paso 9 de la página de Racks (lo corre grupo.py al final). TVRACKSKDM02ENE
2-ene-2027 (Moisés): la TV de Racks lee KDM (scripts/kdm-racks.mjs, cada 5 min), ya no Katana.
Cambia los textos que decían Katana y SO (en KDM es OT), y pone "Sin fecha" cuando la MO y la OT no tienen fecha."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70], s.count(old)); s = s.replace(old, new)
rep('"Datos de Katana: "', '"Datos de KDM: "')
rep('"En vivo · Katana "', '"En vivo · KDM "')
rep('data-s="katana">Capturar en Katana<', 'data-s="katana">Capturar en KDM<')
rep('" minutos para capturar el avance en Katana"', '" minutos para capturar el avance en KDM"')
rep('"Hora de capturar el avance en Katana"', '"Hora de capturar el avance en KDM"')
# en KDM el SKU interno (SE-0001) y la OT (ya va en el número de MO) no dicen nada en la TV: su lugar es para el nombre y el aviso CERRAR MO
rep("esc(r.nombre)+(r.sku&&r.sku!==r.nombre?'<small>'+esc(r.sku)+'</small>':'')+(so?'<small>SO '+esc(so)+'</small>':'')",
    "esc(String(r.nombre).replace(' ('+so+')',''))+(r.sku&&r.sku!==r.nombre&&!/^SE-/.test(r.sku)?'<small>'+esc(r.sku)+'</small>':'')+(so&&String(r.mo).indexOf(so)!==0?'<small>OT '+esc(so)+'</small>':'')")
rep("'<span class=\"rkrt\">'+ch+'</span>'", "'<span class=\"rkrt'+((r.ops||[]).length>3?' muchas':'')+'\">'+ch+'</span>'")
rep(".rkrt{display:flex;gap:5px;overflow:hidden}", ".rkrt{display:flex;gap:5px;overflow:hidden}\n.rkrt.muchas{gap:3px}.rkrt.muchas .rkc{font-size:11px;padding:6px 4px;letter-spacing:-.2px}")
rep('RACK · SKU · SO<', 'RACK · SKU · OT<')
rep("' SO SIN MO</div>", "' OT SIN MO</div>")
rep("(v?'VENCIDA ':'')+fmtF(r.entrega||r.deadline)+'</span>'+\n   '<span class=\"rkf\">", "(v?'VENCIDA ':'')+(fmtF(r.entrega||r.deadline)||'Sin fecha')+'</span>'+\n   '<span class=\"rkf\">")
rep('fase(r)==="listo")b+=\'<span class="bdg">CERRAR MO</span>\';\n  var so', 'fase(r)==="listo")b+=\'<span class="bdg">CERRAR</span>\';\n  var so')   # cabe completo junto al nombre
s = s.replace('<span class="build">r2026-12-23</span>', '<span class="build">r2027-01-02</span>')
open(p, 'w').write(s); print('kdm_textos ok')
