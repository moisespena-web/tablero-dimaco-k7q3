"""Paso 5 de la página de Racks (lo corre grupo.py después de madre_unidad.py).
BOMVIVO8DIC (Moisés, 8-dic-2026): la MO que se captura con la pantalla BOM (app-componentes) muestra el avance de esa
pantalla, no el de las notas de Katana (la pantalla BOM le manda 0 piezas a Katana mientras no haya un rack completo).
 - Cada minuto se lee GET /comp?p=<clave> del worker dimaco-estaciones (los mismos conteos que ve la pantalla BOM).
 - En el renglón de la MO: Corte = juegos con todos sus cortes (Sierra/Plasma/Cizalla/Láser), Doblez = juegos con
   todos sus dobleces, Armado = low profile armados. Solo cuentan los items del low profile (sin sub), igual que la pantalla BOM.
 - AVANCE POR PROCESO suma esos números en lugar de los de las notas.
OJO: BOMV.items es copia de ITEMS de app-componentes (it, por rack, ruta). Si allá cambia la ruta o el "por rack", cambiarlo aquí."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)

JS = r'''/* BOMVIVO8DIC: avance en vivo de la pantalla BOM (ver herramientas/racks/bom_vivo.py) */
var BOMV=[{sku:'2636LP01',clave:'2636LP',racks:417,items:[
 {it:'1',q:1,ruta:['Sierra','Plasma']},{it:'1B',q:1,ruta:['Sierra','Plasma']},{it:'2',q:2,ruta:['Sierra']},{it:'3',q:2,ruta:['Sierra']},
 {it:'8',q:8,ruta:['Sierra']},{it:'12',q:2,ruta:['Sierra']},{it:'20',q:1,ruta:['Láser','Doblez']},{it:'21',q:2,ruta:['Láser','Doblez']},
 {it:'22',q:2,ruta:['Cizalla','Doblez']}],arma:['LP','Armado']},
{sku:'2639LP01',clave:'2639LP3',racks:11,items:[
 {it:'3',q:5,ruta:['Sierra']},{it:'4',q:2,ruta:['Sierra']},{it:'5',q:15,ruta:['Sierra']},{it:'6',q:16,ruta:['Sierra']},
 {it:'22',q:2,ruta:['Cizalla']},{it:'23',q:4,ruta:['Sierra','Doblez']}],arma:['LP','Armado']}];
/* LOTE23DIC (Moy): cada MO 2639 / LP / N lee el conteo de SU lote (antes todas mostraban el del lote 3). Lote nuevo = agregar su número aquí */
BOMV=BOMV.reduce(function(a,b){return a.concat(b.sku==='2639LP01'?[1,2,3,4,5].map(function(n){return {sku:b.sku,mo:'2639 / LP / '+n,clave:'2639LP'+n,racks:b.racks,items:b.items,arma:b.arma};}):[b]);},[]);   /* VW38LP10DIC: base VW38 lote vigente (LOTE16DIC: lote 3, MO 2639 / LP / 3) */
var BOMW='https://dimaco-estaciones.moises-pena.workers.dev',BOMC={},BOMPRIMERA=true;
function bomJuegos(b,cnt,paso){var m=Infinity,hay=false;b.items.forEach(function(x){var i=-1;
   x.ruta.forEach(function(r,k){if(paso==='Doblez'?r==='Doblez':r!=='Doblez')i=k;});if(i<0)return;hay=true;
   m=Math.min(m,Math.floor((cnt[x.it+'|'+x.ruta[i]]||0)/x.q));});
 return hay?Math.max(0,Math.min(m,b.racks)):null;}
function bomAplica(D){if(!D||!D.rows)return;window.__RKD=D;
 if(!D.__apOrig)D.__apOrig=JSON.parse(JSON.stringify(D.avProc||[]));var ap=JSON.parse(JSON.stringify(D.__apOrig)),PK={Corte:'CORTE',Doblez:'DOBLEZ',Armado:'ARMADO'};
 D.rows.forEach(function(r){var b=null;BOMV.forEach(function(x){if(x.sku===r.sku&&(!x.mo||x.mo===r.mo))b=x;});if(!b)return;
  if(!r.__avNota){r.__avNota=JSON.parse(JSON.stringify(r.av||{}));r.__opsNota=JSON.parse(JSON.stringify(r.ops||[]));}
  var cnt=BOMC[b.clave];r.av=JSON.parse(JSON.stringify(r.__avNota));r.ops=JSON.parse(JSON.stringify(r.__opsNota));if(!cnt)return;
  var v={Corte:bomJuegos(b,cnt,'Corte'),Doblez:bomJuegos(b,cnt,'Doblez'),Armado:Math.min(b.racks,cnt[b.arma.join('|')]||0)};
  r.ops.forEach(function(o){var k=o[0];if(!(k in v)||v[k]==null)return;
   var vie=avN(r.__avNota[k]),h0=vie?vie[0]:0;r.av[k]=v[k]+'/'+b.racks;
   if(v[k]>0&&o[1]!=='COMPLETED'&&o[1]!=='PAUSED')o[1]='IN_PROGRESS';
   ap.forEach(function(a){if(a.p===PK[k]){a.h=Math.max(0,a.h-h0+v[k]);a.pct=a.t?Math.floor(a.h*100/a.t):0;}});});});
 D.avProc=ap;}
function bomCargar(){BOMV.forEach(function(b){var x=new XMLHttpRequest();
 x.open('GET',BOMW+'/comp?p='+encodeURIComponent(b.clave)+'&_='+Date.now());x.timeout=20000;
 x.onload=function(){try{var j=JSON.parse(x.responseText);if(j&&j.ok&&j.cnt){BOMC[b.clave]=j.cnt;
   if(BOMPRIMERA&&window.__RKD){BOMPRIMERA=false;render(window.__RKD);}}}catch(e){}};x.send();});}
bomCargar();setInterval(bomCargar,60000);
function render(D){try{bomAplica(D);}catch(e){}try{setOps(D);'''

rep('function render(D){try{setOps(D);', JS)
s = s.replace('<span class="build">r2026-12-01</span>', '<span class="build">r2026-12-08</span>')
open(p, 'w').write(s); print('bom_vivo ok')
