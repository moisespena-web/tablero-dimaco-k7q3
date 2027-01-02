#!/usr/bin/env python3
"""Piezas Faltantes Mafesa — v6 (5-oct-2026): Propuesta de compra, RFQ Semana 1/2 = MOs por abrir, alerta stock sin respaldo."""
import json, glob, math, re, base64, collections, datetime as dt, sys
from fractions import Fraction
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.drawing.image import Image
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.formatting.rule import DataBarRule, ColorScaleRule
from openpyxl.utils import get_column_letter as CL
from openpyxl.workbook.views import BookView

import os
K=os.environ['KDM_DIR'].rstrip('/')+'/'
INVF=['inv.json']
PLANF=K+'plan/resumen.json'
L=lambda fs:[x for f in fs for x in (lambda d:d['data'] if isinstance(d,dict) else d)(json.load(open(K+f)))]
NOW=os.environ['KDM_NOW']; NOWD=dt.datetime.fromisoformat(NOW)
MESES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']
FECHA=NOWD.strftime('%d/%m/%Y'); FECHAH='Semana %02d · '%NOWD.isocalendar()[1]+NOWD.strftime('%d/%m/%Y %H:%M')   # NUMSEM01ENE
OUT=sys.argv[1]
TVFILE=sys.argv[2]; TVSTAMP=sys.argv[3]
V={v['id']:v for v in L(['var.json'])}
bom={}
for b in L(['bom.json']): bom.setdefault(b['product_variant_id'],(b['ingredient_variant_id'],float(b['quantity'])))
inv={x['variant_id']:float(x['quantity_in_stock'] or 0) for x in L(INVF) if x['location_id']==203281}
mos=L(['mos.json']); ops=L(['ops.json'])
popr={}
for x in L(['pop.json']): popr[x['product_operation_row_id']]=x
pos=L(['po.json'])
def pm(v): return (V.get(v) or {}).get('product_or_material') or {}
def sku(v): return (V.get(v) or {}).get('sku','?')
def nombre(v): return pm(v).get('name','?')
def cat(v): return pm(v).get('category_name') or ''
def es_lam(v): return cat(v)=='Lamina'
# ---------- SO abiertas MAFESA ----------
so=[o for o in L(['so.json']) if o['customer_id']==111818362 and o['status'] in ('NOT_SHIPPED','PARTIALLY_DELIVERED')]
ful=L(['ful.json'])
dl=collections.Counter()
for f in ful:
    if f['status']!='DELIVERED': continue
    for fr in f['sales_order_fulfillment_rows']: dl[fr['fulfilled_row_id']]+=fr['quantity']
lines=[]
for o in so:
    for r in o['sales_order_rows']:
        if r.get('deleted_at'): continue
        e=min(dl[r['id']],r['quantity']); f=r['quantity']-e
        lines.append(dict(so=o['order_no'],cr=(o.get('customer_ref') or '').lstrip('0'),fecha=o['order_created_date'][:10],v=r['variant_id'],qty=r['quantity'],ent=e,falt=f,
            price=float(r['price_per_unit']),deliv=(r.get('delivery_date') or o.get('delivery_date') or '')[:10],status=o['status']))
g={}
for l in lines:
    k=(l['so'],l['v'])
    if k not in g: g[k]=dict(l)
    else:
        g[k]['qty']+=l['qty']; g[k]['ent']+=l['ent']; g[k]['falt']+=l['falt']
        if l['falt']>0 and (not g[k]['deliv'] or l['deliv']<g[k]['deliv']): g[k]['deliv']=l['deliv']
lines=list(g.values())
# ---------- cobertura: almacén, luego MOs abiertas (orden del tablero) ----------
OPEN=('NOT_STARTED','IN_PROGRESS','PARTIALLY_COMPLETED','BLOCKED')
omos=[m for m in mos if m['status'] in OPEN]
tv=json.load(open(K+'out/tv_datos.json')); seq={r['mo']:i for i,r in enumerate(tv['rows'])}
corte={}
for o in ops:
    if o['operation_name']=='Corte': corte[o['manufacturing_order_id']]=o['status']
pool=collections.defaultdict(list)
# cambio 6b (5-oct): producto terminado sin MO terminada reciente (30 dias) que lo respalde -> no cuenta como disponible
hace30=(NOWD-dt.timedelta(days=30)).date().isoformat(); respaldo=collections.Counter()
for m in mos:
    if m['status']=='DONE' and (m.get('done_date') or '')[:10]>=hace30: respaldo[m['variant_id']]+=float(m.get('actual_quantity') or m.get('planned_quantity') or 0)
sinresp=[]
for v in {l['v'] for l in lines}:
    s=inv.get(v,0); ok=min(s,respaldo[v])
    if s>ok: sinresp.append((v,s,s-ok))
    if ok>0: pool[v].append(['En stock',ok,True])
    for m in sorted([m for m in omos if m['variant_id']==v],key=lambda m:(seq.get(m['order_no'],999),m['order_no'])):
        pool[v].append([m['order_no'],float(m['remaining_quantity'] or m['planned_quantity']),corte.get(m['id']) in ('IN_PROGRESS','COMPLETED','PAUSED')])
for l in sorted(lines,key=lambda l:(l['fecha'],l['so'])):
    n=l['falt']; src=[]; cub_sin_mat=0
    for p in pool[l['v']]:
        if n<=0: break
        t=min(n,p[1])
        if t>0:
            src.append('%s (%d)'%(p[0],t)); p[1]-=t; n-=t
            if p[2]: cub_sin_mat+=t
    l['mo']=' · '.join(src) if src else 'Sin MO'
    if n>0 and src: l['mo']+=' · Sin MO (%d)'%n
    l['nuevo']=max(0,l['falt']-cub_sin_mat)
# ---------- estilos ----------
NAVY='1F4E78'; HF=PatternFill('solid',fgColor=NAVY); HFont=Font(name='Arial',bold=True,color='FFFFFF',size=10)
TF=PatternFill('solid',fgColor='E2F0D9'); TFont=Font(name='Arial',bold=True,color='274E13',size=10)
WF=PatternFill('solid',fgColor='FFF2CC'); A=lambda **k:Font(name='Arial',**k)
QTY='#,##0'; MONEY='$#,##0.00;[Red]-$#,##0.00'; PCT='0.0%'; N3='#,##0.000'; KG='#,##0.0" kg"'
thin=Side(style='thin',color='BFBFBF'); BOX=Border(top=thin,bottom=thin,left=thin,right=thin)
LOGO='/tmp/dimaco_logo.png'
try:   # logo propio del skill (10-oct-2026: ya no depende de avance-operaciones ni de mafesa-piezas-pendientes)
    from dimaco_brand import logo_bytes as _lb; open(LOGO,'wb').write(_lb())
except Exception as e: print('logo',e)
def head(ws,t2,t3,t4=None,t5=None):
    im=Image(LOGO); im.width=150; im.height=64; ws.add_image(im,'A1')
    ws['C1']='DIMACO METALMECÁNICA S.A. DE C.V.'; ws['C1'].font=A(bold=True,size=14)
    ws['C2']=t2; ws['C2'].font=A(bold=True,size=12)
    ws['C3']=t3; ws['C3'].font=A(bold=True,size=10,color='C00000') if 'Actualizado' in t3 else A(italic=True,size=10,color='555555')
    if t4: ws['C4']=t4; ws['C4'].font=A(italic=True,size=9,color='555555')
    if t5: ws['C5']=t5; ws['C5'].font=A(italic=True,size=9,color='555555')
def hdr(ws,r,cols,h=34):
    for i,c in enumerate(cols,1):
        x=ws.cell(r,i,c); x.fill=HF; x.font=HFont; x.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True); x.border=BOX
    ws.row_dimensions[r].height=h
def note(ws,r,txt,warn=False,col=1):
    c=ws.cell(r,col,txt); c.font=A(italic=True,size=9,color='9C5700' if warn else '404040')
    if warn: c.fill=WF
def widths(ws,ws_):
    for i,w in enumerate(ws_,1): ws.column_dimensions[CL(i)].width=w
def body(c,fmt=None,blue=False,bold=False):
    c.font=A(size=10,color='0000FF' if blue else '000000',bold=bold); c.border=BOX
    if fmt: c.number_format=fmt
def code(v):
    n=nombre(v); c=cat(v)
    if 'Solera' not in c: return sku(v)
    dim=re.sub(r'^Solera (Aluminio|Cobre)\s*','',n).replace('"','').strip(); dim=re.sub(r'(\d+) (\d+/\d+)',r'\1-\2',dim)
    return ('AL ' if 'Aluminio' in c else 'CU ')+dim
def kg_barra(v):
    n=nombre(v); c=cat(v)
    if c=='Lamina': return 36*120*0.0253*16.387064*8.96/1000
    nums=re.findall(r'(\d+(?:\s+\d+/\d+)?|\d+/\d+)"',n)
    if len(nums)<2: return 0
    fr=lambda s:sum(Fraction(p) for p in s.split())
    e,w=fr(nums[0]),fr(nums[1]); dens=2.70 if 'Aluminio' in c else 8.96
    return float(e*w)*144*16.387064*dens/1000
def precio_barra(v):
    p=float((V.get(v) or {}).get('purchase_price') or 0)
    return round(p if es_lam(v) else p*144,2)
wb=Workbook()
# ===================== Hoja 1: Piezas faltantes =====================
ws=wb.active; ws.title='Piezas faltantes'
head(ws,'MAFESA — Piezas faltantes por OT y SKU','Órdenes de venta abiertas · KDM en vivo · Generado %s h'%FECHAH,
     'MO = qué cubre el faltante, en el orden del tablero: primero producto terminado en almacén ("En stock"), luego MOs abiertas; si nada, "Sin MO".',
     'Pzs a cubrir con material nuevo = faltante − lo cubierto por almacén − lo cubierto por MOs con Corte iniciado o terminado.')
H=['OT','CR','MO','Qty Req','SKU','Nombre','Material','Qty entregada','Qty faltante','% entrega','Pzs a cubrir con material nuevo','Longitud (in/pz; hoja/pz en lámina)','In totales (hojas en lámina)','Tramos 144" (hojas en lámina)']
HR=6; hdr(ws,HR,H,48)
rows=sorted([l for l in lines if l['falt']>0],key=lambda l:(int(l['so'].split('-')[1]),sku(l['v'])))
r=HR; sinbom=set()
for l in rows:
    r+=1; v=l['v']; b=bom.get(v)
    mat=sku(b[0]) if b else 'Sin BOM'
    if not b: sinbom.add(sku(v))
    vals=[l['so'],l['cr'],l['mo'],'=H%d+I%d'%(r,r),sku(v),nombre(v),mat,l['ent'],l['falt'],'=IF(D{0}=0,0,H{0}/D{0})'.format(r),l['nuevo'],b[1] if b else 0,'=K%d*L%d'%(r,r),
          ('=ROUNDUP(M%d,0)'%r) if (b and es_lam(b[0])) else '=ROUNDUP(M%d/144,0)'%r]
    for j,x in enumerate(vals,1):
        c=ws.cell(r,j,x); body(c)
    for j,f in ((4,QTY),(8,QTY),(9,QTY),(10,PCT),(11,QTY),(12,N3),(13,'#,##0.0'),(14,QTY)): ws.cell(r,j).number_format=f
    ws.cell(r,3).alignment=Alignment(wrap_text=True,vertical='center')
last=r; r+=1
ws.cell(r,1,'TOTAL (filas visibles)')
for j in (4,8,9,11,13,14): ws.cell(r,j,'=SUBTOTAL(109,%s%d:%s%d)'%(CL(j),HR+1,CL(j),last))
ws.cell(r,10,'=IF(D{0}=0,0,H{0}/D{0})'.format(r))
for j in range(1,15):
    c=ws.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX
    c.number_format={10:PCT,13:'#,##0.0'}.get(j,QTY)
TOT1=r
ws.auto_filter.ref='A%d:N%d'%(HR,last)
ws.conditional_formatting.add('J%d:J%d'%(HR+1,last),ColorScaleRule(start_type='num',start_value=0,start_color='F8696B',mid_type='num',mid_value=0.5,mid_color='FFEB84',end_type='num',end_value=1,end_color='63BE7B'))
ws.freeze_panes='A%d'%(HR+1)
widths(ws,[8,8,30,9,16,30,14,10,10,9,12,12,12,11])
# Material a comprar (regla 4-oct: solo lo que falta para las MOs abiertas)
r=TOT1+3; ws.cell(r,1,'MATERIAL PARA MOs ABIERTAS: '+('Completo' if not any(x['s1']+x['s2'] for x in tv.get('materialDet',[])) else 'falta material')+' (lo que hay en almacén o viene en OC no se compra)').font=A(bold=True,size=12); r+=1
MH=['Material','Nombre','Requerido MOs abiertas (tramos)','Inventario KDM (tramos)','En camino OC (tramos)','A comprar (tramos)']
for i,c in enumerate(MH,1):
    x=ws.cell(r,i+5,c); x.fill=HF; x.font=HFont; x.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True); x.border=BOX
ws.row_dimensions[r].height=34; mh=r
SK2={sku(v):v for v in V}
for x in tv.get('materialDet',[]):
    r+=1; v=SK2.get(x['sku'])
    vals=[x['sku'],nombre(v) if v else '',round(x['req1']+x['req2'],2),x['inv'],x['exp'],x['s1']+x['s2']]
    for j,y in enumerate(vals,6):
        c=ws.cell(r,j,y); body(c,blue=(j in (9,10)),bold=(j==11))
        if j>=8: c.number_format='#,##0.00' if j<11 else QTY
mlast=r; r+=1
ws.cell(r,6,'Total tramos a comprar'); ws.cell(r,11,'=SUM(K%d:K%d)'%(mh+1,max(mlast,mh+1)))
for j in range(6,12): c=ws.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX; c.number_format=QTY
mats=[x['sku'] for x in tv.get('materialDet',[])]
r+=3
note(ws,r,'Fuente: KDM en vivo, %s h (OT, entregas, MOs, operaciones, recetas e inventario).'%FECHAH); r+=1
if sinbom: note(ws,r,'SKU sin BOM en KDM (no suman material): '+', '.join(sorted(sinbom)),True); r+=1
if sinresp:
    for v,s,x in sinresp: note(ws,r,'⚠ Stock sin respaldo: %s tiene %d pz en KDM sin MO terminada en los últimos 30 días; %d pz NO se cuentan como disponibles (revisar conteo).'%(sku(v),s,x),True); r+=1
else: note(ws,r,'Stock sin respaldo: ninguno (todo el producto terminado en KDM tiene MO terminada reciente o es 0).'); r+=1
# ===================== Detalle por SKU =====================
ws2=wb.create_sheet('Detalle por SKU')
head(ws2,'MAFESA — Detalle por SKU (pendiente por entregar)','Órdenes de venta abiertas · Generado %s'%FECHA)
H2=['Orden','Referencia cliente','SKU','Cantidad pendiente','Precio unitario (USD)','Valor pendiente (USD)','Fecha de entrega comprometida','Entregadas / SO']
hdr(ws2,6,H2); r=6
for l in sorted(rows,key=lambda l:(l['deliv'] or '9999',int(l['so'].split('-')[1]),sku(l['v']))):
    r+=1
    for j,x in enumerate([l['so'],l['cr'],sku(l['v']),l['falt'],round(l['price'],4),'=D%d*E%d'%(r,r),l['deliv'],'%d/%d'%(l['ent'],l['qty'])],1):
        c=ws2.cell(r,j,x); body(c,blue=(j==5))
    ws2.cell(r,4).number_format=QTY; ws2.cell(r,5).number_format='$#,##0.0000'; ws2.cell(r,6).number_format=MONEY
d2=r; r+=1; ws2.cell(r,1,'TOTAL'); ws2.cell(r,4,'=SUM(D7:D%d)'%d2); ws2.cell(r,6,'=SUM(F7:F%d)'%d2)
for j in range(1,9): c=ws2.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX; c.number_format=MONEY if j==6 else QTY
ws2.add_table(Table(displayName='TablaDetalleSKU',ref='A6:H%d'%d2,tableStyleInfo=TableStyleInfo(name='TableStyleLight1',showRowStripes=False)))
ws2.freeze_panes='A7'; widths(ws2,[9,12,16,12,12,14,14,20])
# ===================== PROPUESTA DE COMPRA DE SOLERAS (cambios 7, 8, 9 · 5-oct-2026) =====================
# Faltante KDM = comprometido en KDM (receta restante de MOs abiertas + SO sin MO) − existencia − OC en camino.
# Se listan todas las soleras con existencia o faltante (aunque el requerido sea 0).
invrow={x['variant_id']:x for x in L(INVF) if x['location_id']==203281}
def _fr(t):
    return float(sum(Fraction(p) for p in t.strip().split()))
def dims(v):
    m=re.match(r'Solera (Aluminio|Cobre) (\S+)" x (.+)"$',nombre(v) or '')
    if not m: return None
    return m.group(1)[:2].upper().replace('CO','CU'),m.group(2),m.group(3).strip(),_fr(m.group(2)),_fr(m.group(3))
prop=[]
for v,x in invrow.items():
    d=dims(v)
    if not d: continue
    st=float(x['quantity_in_stock'] or 0); cm=float(x.get('quantity_committed') or 0); ex=float(x.get('quantity_expected') or 0)
    falt=max(0.0,cm-st-ex)
    if st<=0 and falt<=0: continue
    prop.append(dict(v=v,d=d,falt=falt,st=st,cm=cm,ex=ex,p=float((V.get(v) or {}).get('purchase_price') or 0)))
prop.sort(key=lambda r:(0 if r['d'][0]=='AL' else 1,r['d'][3],r['d'][4]))
ws3=wb.create_sheet('Propuesta de compra')
head(ws3,'PROPUESTA DE COMPRA DE SOLERAS – MAFESA','Faltante según KDM (comprometido − existencia − OC en camino) · Generado %s h'%FECHAH,
     'Comprometido = material que aún consumen las MOs abiertas (receta) + lo que piden las SO que todavía no tienen MO (BOM).',
     'La columna amarilla “Tramos a comprar” es EDITABLE: propone el 100% del faltante; al cambiarla se recalculan peso, subtotal, IVA y total.')
R0=7; ws3.cell(R0,1,'RESUMEN'); ws3.cell(R0,2,'VALOR')
for j in (1,2): c=ws3.cell(R0,j); c.fill=HF; c.font=HFont; c.border=BOX
HR3=R0+7
H3=['Material','SKU','Medida','Espesor (in)','Ancho (in)','Faltante KDM (in)','Tramos p/cubrir 100%','Tramos a comprar (EDITABLE)','Peso kg / tramo','Peso total kg','Precio MXN / in','Precio MXN / tramo','Subtotal MXN','IVA 16%','Total MXN']
hdr(ws3,HR3,H3,48); r=HR3
YF=PatternFill('solid',fgColor='FFF2CC')
for it in prop:
    r+=1; mt,e_t,w_t,e,w=it['d']; dens=2.70 if mt=='AL' else 8.96
    vals=['Aluminio' if mt=='AL' else 'Cobre',sku(it['v']),'%s" x %s"'%(e_t,w_t),e,w,round(it['falt'],2),'=ROUNDUP(F%d/144,0)'%r,'=G%d'%r,
          '=D{0}*E{0}*144*16.387064*{1}/1000'.format(r,dens),'=H%d*I%d'%(r,r),it['p'],'=K%d*144'%r,'=H%d*L%d'%(r,r),'=M%d*0.16'%r,'=M%d+N%d'%(r,r)]
    for j,x in enumerate(vals,1):
        c=ws3.cell(r,j,x); body(c,blue=(j in (6,11)),bold=(j in (2,8)))
        if j==8: c.fill=YF; c.alignment=Alignment(horizontal='center')
    for j,f in ((4,'0.000'),(5,'0.000'),(6,'#,##0.00'),(7,QTY),(8,QTY),(9,'#,##0.00'),(10,'#,##0.0'),(11,'$#,##0.0000'),(12,'$#,##0.00'),(13,'$#,##0.00'),(14,'$#,##0.00'),(15,'$#,##0.00')): ws3.cell(r,j).number_format=f
d3=r
# regla 5-oct (Moisés): fila 14 con filtro; se ocultan las soleras que no necesitan tramos para cubrir (G = 0)
from openpyxl.worksheet.filters import FilterColumn, CustomFilters, CustomFilter
ws3.auto_filter.ref='A%d:O%d'%(HR3,d3)
ws3.auto_filter.filterColumn.append(FilterColumn(colId=6,customFilters=CustomFilters(customFilter=[CustomFilter(operator='notEqual',val='0')])))
for i,it in enumerate(prop):
    if math.ceil(round(it['falt'],2)/144-1e-9)<=0: ws3.row_dimensions[HR3+1+i].hidden=True
r+=1; ws3.cell(r,1,'TOTAL')
for j,f in ((6,'#,##0.00'),(7,QTY),(8,QTY),(10,'#,##0.0'),(13,'$#,##0.00'),(14,'$#,##0.00'),(15,'$#,##0.00')):
    ws3.cell(r,j,'=SUM(%s%d:%s%d)'%(CL(j),HR3+1,CL(j),d3)).number_format=f
for j in range(1,16): c=ws3.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX
ws3.cell(r,8).fill=YF
TT=r
for i,(k,f,fm) in enumerate([('Tramos a comprar','=H%d'%TT,QTY),('Peso total estimado (kg)','=J%d'%TT,'#,##0.0'),('Subtotal MXN','=M%d'%TT,'$#,##0.00'),('IVA 16%','=N%d'%TT,'$#,##0.00'),('Total con IVA','=O%d'%TT,'$#,##0.00'),('Soleras listadas',len(prop),QTY)],1):
    a=ws3.cell(R0+i,1,k); b=ws3.cell(R0+i,2,f); b.number_format=fm; a.border=BOX; b.border=BOX; a.font=A(size=10); b.font=A(size=10,bold=True)
    if k=='Total con IVA': a.font=A(bold=True); b.font=A(bold=True,size=12,color='C00000'); a.fill=YF; b.fill=YF
r+=2; ws3.cell(r,1,'RESUMEN POR MATERIAL').font=A(bold=True,size=11); r+=1
for j,c0 in enumerate(['Material','Tramos','Peso kg','Subtotal MXN','IVA 16%','Total MXN'],1):
    c=ws3.cell(r,j,c0); c.fill=HF; c.font=HFont; c.border=BOX; c.alignment=Alignment(horizontal='center')
rm=r
rng=lambda col:'%s%d:%s%d'%(col,HR3+1,col,d3)
for mt in ('Aluminio','Cobre'):
    r+=1; ws3.cell(r,1,mt)
    for j,col,f in ((2,'H',QTY),(3,'J','#,##0.0'),(4,'M','$#,##0.00'),(5,'N','$#,##0.00'),(6,'O','$#,##0.00')):
        ws3.cell(r,j,'=SUMIF(%s,A%d,%s)'%(rng('A'),r,rng(col))).number_format=f
    for j in range(1,7): ws3.cell(r,j).border=BOX; ws3.cell(r,j).font=A(size=10)
r+=1; ws3.cell(r,1,'TOTAL')
for j,f in ((2,QTY),(3,'#,##0.0'),(4,'$#,##0.00'),(5,'$#,##0.00'),(6,'$#,##0.00')): ws3.cell(r,j,'=SUM(%s%d:%s%d)'%(CL(j),rm+1,CL(j),r-1)).number_format=f
for j in range(1,7): c=ws3.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX
r+=2; c=ws3.cell(r,1,'IMPORTANTE: “Tramos a comprar” propone el 100% del faltante de KDM (tramo = 144"). Puedes bajarlo o subirlo; los totales se recalculan solos. No incluye kerf.')
c.font=A(bold=True,size=10,color='9C5700'); c.fill=WF
for v_,x_ in invrow.items():   # la tabla es de soleras; la lámina que falta se avisa aquí
    f_=float(x_.get('quantity_committed') or 0)-float(x_['quantity_in_stock'] or 0)-float(x_.get('quantity_expected') or 0) if es_lam(v_) else 0
    if f_>0: r+=1; note(ws3,r,'APARTE, LÁMINA: faltan %d hojas de %s (%s). No está sumada en esta tabla.'%(math.ceil(f_-1e-9),sku(v_),nombre(v_)),True)
r+=1; note(ws3,r,'Peso kg/tramo = espesor × ancho × 144 × 16.387064 × densidad / 1000 (Al 2.70, Cu 8.96). Precio = precio vigente en KDM (MXN por pulgada) × 144.')
r+=1; note(ws3,r,'Fuente: KDM en vivo, %s h (existencia, comprometido y pedidos en camino).'%FECHAH)
ws3.freeze_panes='C%d'%(HR3+1); widths(ws3,[12,15,14,9,9,13,11,13,10,11,11,12,15,14,15])
# ===================== RFQ SEMANA 1 y 2 · MOs POR ABRIR (cambio 10 · 5-oct-2026) =====================
PLAN=json.load(open(PLANF)); SUG=PLAN['sugeridas']
_b=NOWD.date()
while _b.weekday()>=5: _b+=dt.timedelta(days=1)
LUN=_b-dt.timedelta(days=_b.weekday())
WK=[(LUN+dt.timedelta(days=7*k),LUN+dt.timedelta(days=7*k+4)) for k in range(3)]
fd=lambda d:'%d-%s'%(d.day,MESES[d.month-1])
urg=[x for x in SUG if WK[0][0].isoformat()<=x['entrega']<=WK[0][1].isoformat() and x['falta_in']>0]
def rfq_week(k):
    a,b=WK[k]; rows_=[x for x in SUG if a.isoformat()<=x['entrega']<=b.isoformat()]
    ws=wb.create_sheet('RFQ Semana %d'%k)
    head(ws,'RFQ SEMANA %d · MOs POR ABRIR (entregas %s al %s) – MAFESA'%(k,fd(a),fd(b)),'Actualizado: %s h · se regenera en cada corrida'%FECHAH,
         'Material para las MOs que se abrirán con entrega del %s al %s (todavía NO están abiertas en KDM).'%(fd(a),fd(b)),
         'Stock libre = inventario KDM − lo que ya ocupan las MOs abiertas y las semanas anteriores. Sin kerf.')
    ws['C3'].font=A(bold=True,size=10,color='C00000')
    ag=collections.OrderedDict()
    for x in sorted(rows_,key=lambda x:x['material']):
        g=ag.setdefault(x['mid'],dict(mos=0,bar=0.0,fal=0.0)); g['mos']+=1; g['bar']+=x['barras']; g['fal']+=x['falta_in']/144
    R0=7; ws.cell(R0,1,'RESUMEN'); ws.cell(R0,2,'VALOR')
    for j in (1,2): c=ws.cell(R0,j); c.fill=HF; c.font=HFont; c.border=BOX
    HRw=R0+8
    H=['Material','SKU','Medida','MOs','Barras necesarias','Stock libre (barras)','En camino OC (barras)','Faltante (barras)','Tramos a comprar (EDITABLE)','Peso kg / tramo','Peso total kg','Precio MXN / tramo','Subtotal MXN','IVA 16%','Total MXN']
    hdr(ws,HRw,H,48); r=HRw; ocultar=[]
    for m,g in ag.items():
        lam=es_lam(m); d=dims(m) or (('CU','','',0.0253,36.0) if lam else None)   # lámina: por hoja 3'x10'
        if not d: continue
        r+=1; mt,e_t,w_t,e,w=d; dens=2.70 if mt=='AL' else 8.96; ex=float((invrow.get(m) or {}).get('quantity_expected') or 0)/(1 if lam else 144)
        fal=max(0.0,g['fal']-ex)
        if math.ceil(round(fal,2)-1e-9)<=0: ocultar.append(r)
        vals=['Aluminio' if mt=='AL' else 'Cobre',sku(m),'Hoja 3\' x 10\'' if lam else '%s" x %s"'%(e_t,w_t),g['mos'],round(g['bar'],2),round(max(0,g['bar']-g['fal']),2),round(ex,2),round(fal,2),
              '=ROUNDUP(H%d,0)'%r,round(e*w*(120 if lam else 144)*16.387064*dens/1000,4),'=I%d*J%d'%(r,r),precio_barra(m),'=I%d*L%d'%(r,r),'=M%d*0.16'%r,'=M%d+N%d'%(r,r)]
        for j,x in enumerate(vals,1):
            c=ws.cell(r,j,x); body(c,blue=(j in (6,7,12)),bold=(j in (2,9)))
            if j==9: c.fill=YF; c.alignment=Alignment(horizontal='center')
        if fal>0: ws.cell(r,8).font=A(size=10,bold=True,color='C00000')
        for j,f in ((4,QTY),(5,'#,##0.00'),(6,'#,##0.00'),(7,'#,##0.00'),(8,'#,##0.00'),(9,QTY),(10,'#,##0.00'),(11,'#,##0.0'),(12,'$#,##0.00'),(13,'$#,##0.00'),(14,'$#,##0.00'),(15,'$#,##0.00')): ws.cell(r,j).number_format=f
    d=r
    # regla 5-oct (Moisés): igual que Propuesta de compra: filtro en encabezados y ocultas las soleras sin tramos a comprar
    if d>HRw:
        from openpyxl.worksheet.filters import FilterColumn, CustomFilters, CustomFilter
        ws.auto_filter.ref='A%d:O%d'%(HRw,d)
        ws.auto_filter.filterColumn.append(FilterColumn(colId=8,customFilters=CustomFilters(customFilter=[CustomFilter(operator='notEqual',val='0')])))
        for rr_ in ocultar: ws.row_dimensions[rr_].hidden=True
    r+=1; ws.cell(r,1,'TOTAL')
    for j,f in ((4,QTY),(5,'#,##0.00'),(8,'#,##0.00'),(9,QTY),(11,'#,##0.0'),(13,'$#,##0.00'),(14,'$#,##0.00'),(15,'$#,##0.00')):
        ws.cell(r,j,('=SUM(%s%d:%s%d)'%(CL(j),HRw+1,CL(j),d)) if d>HRw else 0).number_format=f
    for j in range(1,16): c=ws.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX
    ws.cell(r,9).fill=YF; TT=r
    for i,(kk,f,fm) in enumerate([('MOs por abrir',len(rows_),QTY),('Piezas',sum(x['piezas'] for x in rows_),QTY),('Tramos a comprar','=I%d'%TT,QTY),('Peso total estimado (kg)','=K%d'%TT,'#,##0.0'),('Subtotal MXN','=M%d'%TT,'$#,##0.00'),('IVA 16%','=N%d'%TT,'$#,##0.00'),('Total con IVA','=O%d'%TT,'$#,##0.00')],1):
        a_=ws.cell(R0+i,1,kk); b_=ws.cell(R0+i,2,f); b_.number_format=fm; a_.border=BOX; b_.border=BOX; a_.font=A(size=10); b_.font=A(size=10,bold=True)
        if kk=='Total con IVA': a_.font=A(bold=True); b_.font=A(bold=True,size=12,color='C00000'); a_.fill=YF; b_.fill=YF
    r+=2
    if not rows_:
        note(ws,r,'Sin MOs por abrir con entrega en esta semana: el pendiente de las SO ya queda cubierto por las MOs abiertas y las semanas anteriores.',True); r+=2
    else:
        ws.cell(r,1,'DETALLE · MOs QUE SE ABRIRÁN').font=A(bold=True,size=11); r+=1
        hdr(ws,r,['Entrega','SKU','Nombre','Piezas','# OC','Solera','Barras','Material'],30)
        for x in sorted(rows_,key=lambda x:(x['entrega'],x['material'])):
            r+=1; e_=dt.date.fromisoformat(x['entrega'])
            ocs=', '.join('%s (%d)'%(o.lstrip('0'),n) for o,n in x['oc'])
            st='Falta %.2f barras'%(x['falta_in']/144) if x['falta_in']>0 else '✔ En stock'
            for j,y in enumerate([fd(e_),x['sku'],x['nombre'],x['piezas'],ocs,x['material'],x['barras'],st],1):
                c=ws.cell(r,j,y); body(c)
            ws.cell(r,4).number_format=QTY; ws.cell(r,7).number_format='#,##0.00'
            ws.cell(r,5).alignment=Alignment(wrap_text=True,vertical='center')
            ws.cell(r,8).font=A(size=10,bold=True,color='C00000' if x['falta_in']>0 else '2E7D32')
        r+=2
    c=ws.cell(r,1,'IMPORTANTE: “Tramos a comprar” es editable; propone el 100% del faltante. Al cambiarla se recalculan peso, subtotal, IVA y total.'); c.font=A(bold=True,size=10,color='9C5700'); c.fill=WF
    r+=1; note(ws,r,'Las MOs por abrir salen del planeador de entregas (L, Mi, V) con la meta semanal por ruta; no se topan por material. Fuente: KDM en vivo, %s h.'%FECHAH)
    if k==1 and urg:
        r+=2; c=ws.cell(r,1,'⚠ URGENTE · SEMANA ACTUAL (%s al %s): falta material para MOs por abrir — no es RFQ, se resuelve ya:'%(fd(WK[0][0]),fd(WK[0][1]))); c.font=A(bold=True,size=11,color='C00000'); c.fill=PatternFill('solid',fgColor='FDECEC')
        for x in urg:
            r+=1; note(ws,r,'%s · %s · %d pz · %s · faltan %.2f barras'%(fd(dt.date.fromisoformat(x['entrega'])),x['sku'],x['piezas'],x['material'],x['falta_in']/144),True)
    ws.freeze_panes='C%d'%(HRw+1); widths(ws,[12,16,26,9,26,12,12,12,13,10,11,12,15,14,15])
rfq_week(1); rfq_week(2)

# ===================== Costo de operaciones =====================
ws4=wb.create_sheet('Costo de operaciones')
head(ws4,'MAFESA — Costo de operaciones del pendiente','Costo planeado por pieza (suma de la ruta) · Generado %s'%FECHA)
cost=collections.defaultdict(float); nulls=set(); hasops=set()
for x in popr.values():
    hasops.add(x['product_variant_id'])
    if x.get('planned_cost_per_unit') is None: nulls.add(x['product_variant_id'])
    cost[x['product_variant_id']]+=float(x.get('planned_cost_per_unit') or 0)
pend=collections.Counter()
for l in rows: pend[l['v']]+=l['falt']
hdr(ws4,6,['SKU','Cantidad pendiente','Costo de operación unitario (MXN)','Importe (MXN)']); r=6; sinops=[]
for v in sorted(pend,key=sku):
    if v not in hasops: sinops.append(sku(v)); continue
    r+=1
    for j,x in enumerate([sku(v),pend[v],round(cost[v],4),'=B%d*C%d'%(r,r)],1):
        c=ws4.cell(r,j,x); body(c,blue=(j==3))
    ws4.cell(r,2).number_format=QTY; ws4.cell(r,3).number_format='$#,##0.0000'; ws4.cell(r,4).number_format=MONEY
d4=r; r+=1; ws4.cell(r,1,'Total'); ws4.cell(r,2,'=SUM(B7:B%d)'%d4).number_format=QTY; ws4.cell(r,4,'=SUM(D7:D%d)'%d4).number_format=MONEY
for j in range(1,5): c=ws4.cell(r,j); c.fill=TF; c.font=TFont; c.border=BOX
t4=r; ws4.add_table(Table(displayName='TablaCostoOperaciones',ref='A6:D%d'%d4,tableStyleInfo=TableStyleInfo(name='TableStyleLight1',showRowStripes=False)))
r+=2; ws4.cell(r,3,'Costo total estimado de operaciones:').font=A(bold=True); ws4.cell(r,3).fill=WF
c=ws4.cell(r,4,'=D%d'%t4); c.font=A(bold=True,size=12,color='C00000'); c.fill=WF; c.number_format=MONEY
if sinops: r+=2; note(ws4,r,'SKU sin ruta de operaciones en KDM: '+', '.join(sinops),True)
nn=[sku(v) for v in pend if v in nulls]
if nn: r+=1; note(ws4,r,'SKU con alguna operación sin tarifa capturada (cuenta como $0): '+', '.join(sorted(nn)),True)
r+=1; note(ws4,r,'Fuente: KDM en vivo (tiempos de la ruta × tarifa por hora de cada estación), %s h.'%FECHAH)
widths(ws4,[18,14,18,16])
# ===================== RFQ =====================
STAMPTXT='Actualizado: %s h · se regenera en cada corrida dentro de Piezas Faltantes'%FECHAH
SKU2V={sku(v):v for v in V}
def rfq_sheet(title,tname,crit,items,extra_notes,lead_cols=None):
    ws=wb.create_sheet(title)
    head(ws,'RFQ Soleras — '+title.replace('RFQ ',''),STAMPTXT,crit,'Proveedor de referencia: METALES VALLEJO, S.A. DE C.V. · Unidad: barra de 144" (lámina: hoja 3\' x 10\') · Moneda: MXN')
    ws['C3'].font=A(bold=True,size=10,color='C00000')
    lead=lead_cols or []
    cols=[c for c,_ in lead]+['SKU material','Nombre del material','Cantidad','Precio unitario (MXN)','Importe (MXN)','Peso (kg)']
    hdr(ws,7,cols); r=7; n0=len(lead)
    for it in items:
        r+=1; v=it['v']
        vals=[x for _,x in it.get('lead',[])]+[sku(v),nombre(v),it['q'],it.get('price',precio_barra(v)),'=%s%d*%s%d'%(CL(n0+3),r,CL(n0+4),r),'=%s%d*%s'%(CL(n0+3),r,round(it.get('kgpu',kg_barra(v)),4))]
        for j,x in enumerate(vals,1):
            c=ws.cell(r,j,x); body(c,blue=(j==n0+4))
            if it.get('fill'): c.fill=PatternFill('solid',fgColor=it['fill'])
        ws.cell(r,n0+3).number_format=QTY; ws.cell(r,n0+4).number_format='$#,##0.00'; ws.cell(r,n0+5).number_format='$#,##0.00'; ws.cell(r,n0+6).number_format=KG
        for j,f in it.get('fmts',{}).items(): ws.cell(r,j).number_format=f
    d=r
    if d>7: ws.add_table(Table(displayName=tname,ref='A7:%s%d'%(CL(len(cols)),d),tableStyleInfo=TableStyleInfo(name='TableStyleLight1',showRowStripes=False)))
    qc,ic,kc=CL(n0+3),CL(n0+5),CL(n0+6)
    r=d+1; ws.cell(r,n0+2,'Suma de importes:')
    ws.cell(r,n0+3,'=SUM(%s8:%s%d)'%(qc,qc,max(d,8))).number_format=QTY; ws.cell(r,n0+5,'=SUM(%s8:%s%d)'%(ic,ic,max(d,8))).number_format='$#,##0.00'; ws.cell(r,n0+6,'=SUM(%s8:%s%d)'%(kc,kc,max(d,8))).number_format=KG
    for j in range(1,len(cols)+1): c=ws.cell(r,j); c.fill=TF; c.font=TFont
    ws.cell(r+1,n0+2,'IVA 16%:'); ws.cell(r+1,n0+5,'=%s%d*0.16'%(ic,r)).number_format='$#,##0.00'
    ws.cell(r+2,n0+2,'TOTAL:'); c=ws.cell(r+2,n0+5,'=%s%d+%s%d'%(ic,r,ic,r+1)); c.number_format='$#,##0.00'
    for j in range(1,len(cols)+1):
        c=ws.cell(r+2,j); c.fill=WF; c.font=A(bold=True,size=12,color='C00000')
    rr=r+4
    for tx,w in extra_notes: note(ws,rr,tx,w); rr+=1
    note(ws,rr,'Peso: kg por barra = espesor × ancho × 144 in × 16.387064 cm³/in³ × densidad / 1000 (Al 2.70, Cu 8.96 g/cm³). Lámina Cu cal. 22 (3\'x10\'): espesor 0.0253" ≈ 16.05 kg/hoja.'); rr+=1
    note(ws,rr,'Precio = precio vigente en KDM × 144 (precio por barra). Fuente: KDM en vivo, %s h.'%FECHAH)
    ws.freeze_panes='A8'; widths(ws,[w for w in ([12,26,12,14,14]+[10]*10)][:n0]+[14,32,10,14,14,12])
    return ws,ic,r
# PO KDM
porows=[]
for p in pos:
    if p.get('deleted_at'): continue
    for rw in p['purchase_order_rows']:
        if rw.get('deleted_at'): continue
        v=rw['variant_id']; c=cat(v)
        if not (c in ('Solera Aluminio','Solera Cobre') or (c=='Lamina' and 'Cobre' in nombre(v).title()) or sku(v).startswith('LAMCU')): continue
        rec=rw.get('received_date')
        porows.append(dict(v=v,q=rw['quantity'],price=float(rw['price_per_unit']),fill=None if rec else 'FFF2CC',
            lead=[('PO',p['order_no']),('Proveedor',p['supplier_name']),('Estado','Entregada' if rec else 'Por llegar'),
                  ('Fecha esperada',(rw.get('arrival_date') or p.get('expected_arrival_date') or '')[:10]),('Fecha recibida',(rec or '')[:10])],
            key=(0 if rec else 1,p['order_created_date'],p['order_no'],sku(v))))
porows.sort(key=lambda x:x['key'])
ws,ic,sr=rfq_sheet('Compras KDM','TablaComprasKDM','Trazabilidad: requisiciones y pedidos de KDM de Solera Aluminio, Solera Cobre y Lámina de cobre. Amarillo = por llegar.',porows,
    [('Importes sin IVA, al precio vigente del catálogo de KDM. Una compra recibida a medias sigue como Por llegar.',False)],
    lead_cols=[('PO',0),('Proveedor',0),('Estado',0),('Fecha esperada',0),('Fecha recibida',0)])
r=sr+len([1])+12
ws.cell(r,1,'Resumen de trazabilidad').font=A(bold=True,size=11)
n=len(porows)+7
for i,est in enumerate(('Entregada','Por llegar')):
    ws.cell(r+1+i,1,est); ws.cell(r+1+i,2,'=COUNTIF(C8:C%d,"%s")'%(n,est)); ws.cell(r+1+i,3,'=SUMIF(C8:C%d,"%s",J8:J%d)'%(n,est,n)).number_format='$#,##0.00'
ws.cell(r+3,1,'TOTAL invertido en material Mafesa').font=A(bold=True); c=ws.cell(r+3,3,'=SUM(C%d:C%d)'%(r+1,r+2)); c.number_format='$#,##0.00'; c.font=A(bold=True,color='C00000')
_o=['Piezas faltantes','Detalle por SKU','Propuesta de compra','Costo de operaciones','RFQ Semana 1','RFQ Semana 2','Compras KDM']
wb._sheets=[wb[n] for n in _o]
wb._views=[BookView(windowWidth=28800,windowHeight=17640)]
wb.save(OUT)
print('lineas',len(rows),'prop',len(prop),'sinresp',sinresp,'urg',len(urg),'sem',[(a.isoformat(),b.isoformat()) for a,b in WK],'PO rows',len(porows),'hojas',wb.sheetnames)
