# M659NOV
# COLOR11OCT
# MSURT7OCT
# PZ6B
import json,sys
from openpyxl import Workbook
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.drawing.image import Image

# COLOR11OCT · color fijo por estación (Moisés 11-oct-2026; tono oscuro para fondo blanco)
CEST_P={"Corte":"#1F6FD1","Taladro":"#6E4BD8","M65":"#A88600","CNC":"#D6337F","Doblez":"#6F8C00","Limpieza & SQA":"#0E9C9C"}
def est_act(r):
    return next((o for o,s in r.get("ops",[]) if s!="COMPLETED"),None)
def col_act(r):
    e=est_act(r); return CEST_P.get(e,"#1B8A4B") if e else "#1B8A4B"
from openpyxl.styles import Side

# PZ6OCT · regla 6-oct-2026 (Moisés): Faltan X de total + N listas

import re
LBL={"Corte":"Corte","Taladro":"Taladro","M65":"M65","CNC":"TM-2P","Doblez":"Doblez","Limpieza & SQA":"Limpieza"}
# PZ7OCT (Moisés, 6-oct-2026 23:06): el número grande es el Remaining de Katana (pend = planeadas − entregadas).
HECHO={"Corte":"cortadas","Taladro":"taladradas","TM-2P":"maquinadas","Doblez":"dobladas","Limpieza":"limpias","Láser":"cortadas en láser","Router":"ruteadas","Armado":"armadas","Pintura":"pintadas","Vestido":"vestidas"}
PORH={"Corte":"por cortar","Taladro":"por taladrar","TM-2P":"por maquinar","Doblez":"por doblar","Limpieza":"por limpiar","Láser":"por cortar en láser","Router":"por rutear","Armado":"por armar","Pintura":"por pintar","Vestido":"por vestir"}
def avN(s):
    m=re.search(r'(\d+)\s*/\s*(\d+)',s or '');return (int(m.group(1)),int(m.group(2))) if m else None
def calc(r):
    av=r.get('av') or {}; y=max([a[1] for a in (avN(v) for v in av.values()) if a] or [0])
    piezas=int(r.get('piezas') or 0); plan=int(r.get('plan') or y or piezas)
    entr=int(r['entr']) if r.get('entr') is not None else max(0,plan-piezas); pend=max(0,plan-entr)
    ops=r.get('ops') or []; est=next((o for o,s in ops if s!='COMPLETED'),None)
    i=[o for o,_ in ops].index(est) if est else -1
    sig=LBL.get(ops[i+1][0],ops[i+1][0]) if est and i+1<len(ops) else ''
    a=avN(av.get(est)) if est else None
    listas=min(pend,max(0,a[0]-entr)) if (est and a) else (0 if est else pend)
    e_=LBL.get(est,est or '')
    return dict(plan=plan,entr=entr,pend=pend,listas=listas,faltan=max(0,pend-listas),est=e_,sig=sig,hecho=HECHO.get(e_,'hechas'),por=PORH.get(e_,'por hacer'))
def listas_op(r,op):
    a=avN((r.get('av') or {}).get(op));
    n=max(0,a[0]-calc(r)['entr']) if a else 0
    return ('%s %s'%(f"{n:,}",HECHO.get(LBL.get(op,op),'hechas'))) if a else ''
def enriquecer(rows,mos):
    """rows de tv_datos.json; mos = lista de MOs de Katana (todas las respuestas). Agrega plan y entr por MO."""
    by={m.get('order_no'):m for m in mos}
    for r in rows:
        m=by.get(r.get('mo'))
        if m: r['plan']=int(m.get('planned_quantity') or 0) or r.get('piezas'); r['entr']=int(m.get('completed_quantity') or 0)
    return rows

D=json.load(open(sys.argv[3] if len(sys.argv)>3 else 'tv_datos.json')); mos=json.load(open(sys.argv[4] if len(sys.argv)>4 else 'k/mos1.json'))['data']
comp={m['order_no']:m['completed_quantity'] or 0 for m in mos}
LOGO='/tmp/dimaco_logo.png'
try:   # logo propio del skill (10-oct-2026: ya no depende de avance-operaciones ni de mafesa-piezas-pendientes)
    from dimaco_brand import logo_bytes as _lb; open(LOGO,'wb').write(_lb())
except Exception as e: print('logo',e)
wb=Workbook(); ws=wb.active; ws.title='MO en proceso'
NAVY='1F3864'; thin=Side(style='thin',color='BFBFBF')
try:
    im=Image(LOGO); r=im.height/im.width; im.width=130; im.height=int(130*r); ws.add_image(im,'A1')
except Exception as e: print('logo',e)
import datetime as _dt
ws['C1']='MO en proceso · Semana %02d · %s'%(_dt.datetime.strptime(sys.argv[1][:10],'%d/%m/%Y').isocalendar()[1],sys.argv[1]); ws['C1'].font=Font(bold=True,size=16,color=NAVY)
ws['C2']='Cliente: MAFESA · Programa de entregas en orden de ataque (entregas L, Mi y V antes de 14:00)'; ws['C2'].font=Font(size=10,color='595959')
mat=D.get('material') or []
ws['C3']='MATERIAL PARA MOs ABIERTAS: '+('falta '+', '.join('%s %d barras'%(m['sku'],m['barras']) for m in mat)+(' · '+D.get('materialNota','') if D.get('materialNota') else '') if mat else 'Completo')   # cambio 3 (5-oct)
ws['C3'].font=Font(bold=True,color='C00000' if mat else '1E7B34')
al=D.get('alertaLimpieza')
if al: ws['C4']='CYNTHIA: %d órdenes (%d%%) esperan Limpieza & SQA'%(al['n'],al['pct']); ws['C4'].font=Font(bold=True,color='B42318')

def leyenda(r):
    P=calc(r); s=[]
    if P['entr']: s.append(f"{P['entr']:,} entregadas")
    if P['listas']: s.append(f"{P['listas']:,} ya "+P['hecho']+((' → '+P['sig']) if P['sig'] else ' → entregar'))
    s.append(f"{P['faltan']:,} "+P['por'])
    return ' · '.join(s)

from openpyxl.cell.rich_text import CellRichText,TextBlock
from openpyxl.cell.text import InlineFont
def barra_xl(x,N=20):
    P=calc(x); T=P['plan'] or 1; e=round(N*P['entr']/T); l=round(N*P['listas']/T); e=min(e,N); l=min(l,N-e); f=N-e-l
    parts=[TextBlock(InlineFont(color=c_,sz=11),'█'*n_) for n_,c_ in ((e,'1F7A3A'),(l,'3E8FD8'),(f,'D9DEE5')) if n_>0]
    return CellRichText(*parts)
H=['#','MO','# OC','Está en','SKU','Nombre','Faltan (de total)','Corte','Taladro','TM-2P','Doblez','Limpieza & SQA','Entrega','Qty en TE','Avance','Desglose']
HR=5
for i,h in enumerate(H,1):
    c=ws.cell(HR,i,h); c.font=Font(bold=True,color='FFFFFF'); c.fill=PatternFill('solid',fgColor=NAVY); c.alignment=Alignment(horizontal='center',vertical='center',wrap_text=True); c.border=Border(top=thin,bottom=thin,left=thin,right=thin)
ws.row_dimensions[HR].height=30
for o_,j_ in (('Corte',8),('Taladro',9),('CNC',10),('Doblez',11),('Limpieza & SQA',12)): ws.cell(HR,j_).fill=PatternFill('solid',fgColor=CEST_P[o_][1:])
SYM={'COMPLETED':'✔ Completada','IN_PROGRESS':'◐ En proceso','PAUSED':'◐ En proceso','NOT_STARTED':'— No iniciada'}
COLS={'Corte':8,'Taladro':9,'CNC':10,'Doblez':11,'Limpieza & SQA':12}
MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic']
r=HR; OCW=[]
nl=[q for q in D['rows'] if q.get('grp')=='limp']
for i,x in enumerate(D['rows'],1):
    if x.get('grp')=='limp' and (i==1 or D['rows'][i-2].get('grp')!='limp'):
        r+=1; ws.cell(r,1,'SOLO FALTA LIMPIEZA & SQA · CYNTHIA · %d órdenes · %s pz (no ocupan máquina; no cuentan en las 19 MOs)'%(len(nl),f"{sum(q['piezas'] for q in nl):,}"))
        for j in range(1,15): c=ws.cell(r,j); c.fill=PatternFill('solid',fgColor='F7E2DC'); c.font=Font(bold=True,color='B42318')
    r+=1; e=x.get('entrega','')
    occ=', '.join('%s (%s)'%(o,('%s ✔'%f'{n:,}') if n>=t else '%s de %s'%(f'{n:,}',f'{t:,}')) for o,n,t in (x.get('ocCob') or [])) or x.get('ocs','')   # cambio 4 (5-oct): cobertura por OC, solo Excel
    OCW.append(len(occ))
    vals=[i,x['mo']+(' (URGE)' if x.get('prio') else (' (CU)' if x.get('cu') else '')),occ,{'CNC':'TM-2P','Limpieza & SQA':'Limpieza'}.get(est_act(x),est_act(x) or 'Terminada'),x['sku'],x['nombre'],calc(x)['pend'],None,None,None,None,None,'%s-%s'%(e[8:10],MES[int(e[5:7])-1]) if e else '',None]   # regla 4-oct: columna N (Qty en TE) sin datos
    for j,v in enumerate(vals,1): ws.cell(r,j,v)
    for op,s in x['ops']:
        if op=='M65': ws.cell(r,9,'M65 · '+SYM.get(s,s))   # M65 comparte la columna de Taladro
        if op in COLS:
            t=SYM.get(s,s); av=(x.get('av') or {}).get(op)
            if av and s in('IN_PROGRESS','PAUSED'): t='◐ '+(listas_op(x,op) or av)
            ws.cell(r,COLS[op],t)
    for j in range(1,15):
        c=ws.cell(r,j); c.border=Border(top=thin,bottom=thin,left=thin,right=thin)
        c.alignment=Alignment(horizontal='left' if j in(2,3,4,5,6) else 'center',vertical='center',wrap_text=(j==3))
        if x.get('prio'): c.fill=PatternFill('solid',fgColor='F7E2DC'); c.font=Font(bold=True)
    ws.cell(r,4).font=Font(bold=True,color=col_act(x)[1:]); ws.cell(r,4).border=Border(top=thin,bottom=thin,right=thin,left=Side(style='thick',color=col_act(x)[1:]))
    ws.cell(r,5).fill=PatternFill('solid',fgColor='DCE8F5'); ws.cell(r,5).font=Font(name='Consolas',bold=True)
    ws.cell(r,15).value=barra_xl(x); ws.cell(r,16,leyenda(x)); ws.cell(r,15).alignment=Alignment(horizontal='left',vertical='center'); ws.cell(r,16).alignment=Alignment(horizontal='left',vertical='center',wrap_text=True)
    for j_ in (15,16): ws.cell(r,j_).border=Border(top=thin,bottom=thin,left=thin,right=thin)
    ws.cell(r,7).number_format='#,##0" de %s"'%f"{calc(x)['plan']:,}"; ws.cell(r,14).number_format='#,##0'
last=r; r+=1
ws.cell(r,1,'TOTAL'); ws.cell(r,7,'=SUBTOTAL(109,G%d:G%d)'%(HR+1,last)); ws.cell(r,14,'=SUBTOTAL(109,N%d:N%d)'%(HR+1,last))
for j in range(1,15):
    c=ws.cell(r,j); c.font=Font(bold=True); c.fill=PatternFill('solid',fgColor='D9E1F2'); c.border=Border(top=thin,bottom=thin,left=thin,right=thin); c.number_format='#,##0'
ws.auto_filter.ref='A%d:P%d'%(HR,last); ws.freeze_panes='A%d'%(HR+1)
for k,w in zip('ABCDEFGHIJKLMNOP',[5,16,min(60,max(12,max(OCW or [10])+2)),9,17,30,18,14,14,14,14,16,10,11,24,52]): ws.column_dimensions[k].width=w   # cambio 5: # OC al ancho del texto (tope 60, luego ajusta renglón)
# MATCORTE15OCT: sin Material a utilizar (va en la hoja de avance de Corte)
ws.page_setup.orientation='landscape'; ws.page_setup.fitToWidth=1; ws.sheet_properties.pageSetUpPr.fitToPage=True; ws.page_setup.fitToHeight=0
sc_=D.get('soCruce') or []
if sc_:
    w2=wb.create_sheet('Cruce SO'); w2['A1']='Cruce de órdenes de venta abiertas contra MOs · %s'%sys.argv[1]; w2['A1'].font=Font(bold=True,size=14,color=NAVY)
    sin=[x for x in sc_ if not x['mos']]
    w2['A2']='%d SO abiertas · %d con MO · sin MO: %s'%(len(sc_),len(sc_)-len(sin),', '.join(x['so'] for x in sin) or 'ninguna'); w2['A2'].font=Font(color='595959')
    for j,h in enumerate(['SO','CR','Pz pendientes','MOs que la surten'],1):
        c=w2.cell(4,j,h); c.font=Font(bold=True,color='FFFFFF'); c.fill=PatternFill('solid',fgColor=NAVY); c.border=Border(top=thin,bottom=thin,left=thin,right=thin)
    rr=4
    for x in sc_:
        rr+=1; vals=[x['so'],x['cr'],x['pend'],' · '.join(x['mos']) if x['mos'] else 'SIN MO']
        for j,v in enumerate(vals,1):
            c=w2.cell(rr,j,v); c.border=Border(top=thin,bottom=thin,left=thin,right=thin)
            if not x['mos']: c.fill=PatternFill('solid',fgColor='FDECEC'); c.font=Font(bold=True,color='B42318')
        w2.cell(rr,3).number_format='#,##0'
    rr+=1; w2.cell(rr,1,'TOTAL').font=Font(bold=True); c=w2.cell(rr,3,'=SUM(C5:C%d)'%(rr-1)); c.font=Font(bold=True); c.number_format='#,##0'
    w2.auto_filter.ref='A4:D%d'%(rr-1); w2.freeze_panes='A5'
    for k,w in zip('ABCD',[10,10,15,90]): w2.column_dimensions[k].width=w
wb.save(sys.argv[2]); print('ok',last-HR,'rows')
