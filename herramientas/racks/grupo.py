"""Paso 2 de la página de Racks (después de mk_html.py): agrupa por cliente con encabezado de cliente.
Pedido de Moisés (6-oct-2026). Si el cliente no cabe en una página, la siguiente repite el encabezado "(continúa)"."""
p='racks/index.html'; s=open(p).read()
def rep(old,new):
    global s
    assert s.count(old)==1,('NO ENCONTRADO/UNICO',old[:70]); s=s.replace(old,new)
rep('paginar(items,"PROGRAMA DE ENTREGAS","");',r'''function paginarCli(xs){
      if(!xs.length)return;
      ROWH_=ROWH+5;var SEPH=44,cabPx=hDisp-CAB,tot={},pages=[],cur=[],used=0,last=null;
      xs.forEach(function(r){var c=r.cliente||"";tot[c]=tot[c]||{n:0,pz:0};tot[c].n++;tot[c].pz+=r.piezas;});
      function cab(c,cont,col){var t=tot[c];return {sep:c.toUpperCase()+" · "+t.n+" MO"+(t.n>1?"s":"")+" · "+t.pz.toLocaleString("en-US")+" pz"+(cont?"  (continúa)":""),color:col};}
      xs.forEach(function(r){var c=r.cliente||"",nuevo=c!==last;
        if(cur.length&&used+altoR(r)+(nuevo?SEPH:0)>cabPx){pages.push(cur);cur=[];used=0;nuevo=true;}
        if(nuevo){cur.push(cab(c,c===last,r.color));used+=SEPH;}
        cur.push(r);used+=altoR(r);last=c;});
      if(cur.length)pages.push(cur);
      pages.forEach(function(pg,i){bloques.push(["PROGRAMA DE ENTREGAS"+(pages.length>1?" · "+(i+1)+"/"+pages.length:""),pg,null,""]);});
    }
    if(D.proyecto==="racks")paginarCli(items);else paginar(items,"PROGRAMA DE ENTREGAS","");''')
rep("""'<div class="sep'+(x.limp?' limp':'')+'">'+esc(x.sep)+'</div>'""",
    """'<div class="sep cli'+(x.limp?' limp':'')+'"'+(x.color?' style="border-left-color:'+x.color+'"':'')+'>'+esc(x.sep)+'</div>'""")
rep('#pages.compacto .tipo.soc{font-size:16px}','#pages.compacto .tipo.soc{font-size:16px}\n'
    '#pages.compacto .sep.cli{flex:none;height:36px;border-left:10px solid #8A93A6;background:#132233;border-radius:6px;'
    'padding:4px 14px 0;margin-top:4px;font-size:21px;letter-spacing:1.5px}')
open(p,'w').write(s); print('grupo ok')
# no dejar que una copia vieja de datos.json (caché de GitHub) pise los datos incrustados más nuevos
s=open(p).read()
old='RAWG="https://raw.githubusercontent.com/moisespena-web/tablero-dimaco-k7q3/main/",ultStamp="";'
assert s.count(old)==1
s=s.replace(old,'RAWG="https://raw.githubusercontent.com/moisespena-web/tablero-dimaco-k7q3/main/",ultStamp=(window.__DATOS__&&window.__DATOS__.stamp)||"";')
open(p,'w').write(s); print('stamp ok')
# 15-oct-2026 (Moisés): paso 3 automático — diseño ORDEN DE ATAQUE de la página de producción (diseno_tv.py, en esta misma carpeta)
import os, runpy
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'diseno_tv.py'))
# 2-dic-2026 (Moisés): paso 4 — MO madre arriba y en dorado + unidad (pz, kit) junto a FALTAN (madre_unidad.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'madre_unidad.py'))
# 8-dic-2026 (Moisés): paso 5 — avance en vivo de la pantalla BOM en la MO 2636 / 1 / 1 (bom_vivo.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'bom_vivo.py'))
# 8-dic-2026 (Moisés): paso 6 — hoja VISITA D2UC para la visita del cliente de USA (visita_d2uc.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'visita_d2uc.py'))
# 10-dic-2026 (Moisés): paso 6b — hoja BASE VW38 · ANTOLIN con dibujos y avance del BOM (visita_vw38.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'visita_vw38.py'))
# 8-dic-2026 (Moisés): paso 7 — alarma con sirena a las 8:00 "Mario, no olvides darle play a los procesos" (alarma_play.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'alarma_play.py'))
# 10-dic-2026 (Moisés): paso 7b — fanfarria y voz al prender el TV: 113 racks de Grupo Antolin (alarma_antolin.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'alarma_antolin.py'))

# 15-dic-2026 (Moisés): paso 8 — hojas de proyecto compartidas con DIMACO en vivo (compartida.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'compartida.py'))

# 2-ene-2027 (Moisés): paso 9 — la TV lee KDM: textos Katana -> KDM y SO -> OT (kdm_textos.py)
runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'kdm_textos.py'))
