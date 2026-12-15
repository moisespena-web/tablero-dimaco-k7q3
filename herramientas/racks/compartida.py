"""Paso 8 de la página de Racks (lo corre grupo.py al final).
SOLO15DIC (Moisés, 15-dic-2026): "duplica las páginas para que se vean igual siempre". Las hojas de proyecto de la TV
"MO en proceso Racks" (D2UC y Antolin VW38) ya no se dibujan aquí: muestran la MISMA hoja del tablero "DIMACO en vivo"
(oficina/?hoja=4 y ?hoja=5, modo ?solo=1 sin rotar). Lo que se cambie en DIMACO en vivo sale igual en las dos TV.
visita_d2uc.py / visita_vw38.py se quedan como respaldo (sus funciones se reemplazan aquí)."""
p = 'racks/index.html'; s = open(p).read()
def rep(old, new):
    global s
    assert s.count(old) == 1, ('NO ENCONTRADO/UNICO', old[:70]); s = s.replace(old, new)
JS = r'''/* SOLO15DIC: hojas de proyecto = la misma hoja de DIMACO en vivo (ver herramientas/racks/compartida.py) */
var HVIVO={};   /* un iframe fijo por hoja dentro de #stage, encima del hueco de la hoja: no se recarga con cada render */
function hojaVivo(n){return '<div class="hvivo" data-n="'+n+'"></div>';}
function hvivoPon(){var st=document.getElementById('stage');if(!st)return;var sr=st.getBoundingClientRect(),k=sr.width/(st.offsetWidth||1920)||1,vis={};
 [].forEach.call(document.querySelectorAll('div.hvivo[data-n]'),function(d){var r=d.getBoundingClientRect();if(r.width<10||r.height<10)return;var n=d.getAttribute('data-n'),f=HVIVO[n];
  if(!f){f=HVIVO[n]=document.createElement('iframe');f.src='../oficina/index.html?hoja='+n+'&solo=1';f.title='DIMACO en vivo · hoja '+n;
   f.style.cssText='position:absolute;border:0;border-radius:12px;background:#0A1018;z-index:5';st.appendChild(f);}
  f.style.left=((r.left-sr.left)/k)+'px';f.style.top=((r.top-sr.top)/k)+'px';f.style.width=(r.width/k)+'px';f.style.height=(r.height/k)+'px';f.style.display='block';vis[n]=1;});
 Object.keys(HVIVO).forEach(function(n){if(!vis[n])HVIVO[n].style.display='none';});}
setInterval(hvivoPon,300);
visPagina=function(){return hojaVivo(4);};vwPagina=function(){return hojaVivo(5);};
function render(D){try{bomAplica(D);}'''
rep('function render(D){try{bomAplica(D);}', JS)
i = s.rfind('</style>')
s = s[:i] + '.pvis{padding:0!important}.pvis .hvivo{flex:1;width:100%;min-height:0}\n' + s[i:]
open(p, 'w').write(s); print('compartida ok')
