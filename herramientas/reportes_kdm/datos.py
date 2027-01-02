"""Adaptador KDM -> formato que ya usan los reportes de MAFESA (antes salía de Katana). Solo lee.

foto(d)  : d = JSON de consulta.sql -> dict con so, ful, mos, ops, inv, bom, morr, var, pop, po
Reglas (22-dic-2026):
- El avance sale de mo_operaciones (hechas / piezas), que es lo que capturan las estaciones.
- KDM registra las entregas por partida de OT, no por MO. Una MO viva cuenta completa como pendiente de entregar;
  solo si las MOs vivas de una partida suman más que su pendiente, el exceso se toma como ya entregado (MO más vieja
  primero, hasta lo inspeccionado).
- Material que falta consumir = BOM x piezas sin cortar (misma fórmula de "Necesidades de material" de KDM).
- "Comprometido" = eso + partidas pendientes sin MO x BOM. "En camino" = requisiciones pendientes/cotizando/pedidas.
"""
import collections, re
EST = {'M01': ('Corte', 'Corte Mafesa'), 'M02': ('Taladro', 'Taladro Mafesa'), 'M03': ('Doblez', 'Dobladora'),
       'M04': ('CNC', 'TM-2P'), 'M05': ('Limpieza & SQA', 'Limpieza'), 'M06': ('Limpieza & SQA', 'Inspección'), 'M08': ('M65', 'M65')}
ETQ = {'M01': 'Corte', 'M02': 'Taladro', 'M03': 'Doblez', 'M04': 'TM-2P', 'M05': 'Limpieza', 'M06': 'Limpieza', 'M08': 'M65'}
P, A = 1000000, 2000000   # para que un producto y un artículo con el mismo id no choquen
MAFESA, LOC = 111818362, 203281


def nombre_mat(a):
    """'Solera de cobre C110 1/4" x 2"' -> 'Solera Cobre 1/4" x 2"' (los reportes parten tipo y medida así)."""
    m = re.match(r'(Solera|Lámina) de (cobre|aluminio)\s+(?:C110|6061)?\s*(.*)', a['nombre'], re.I)
    return '%s %s %s' % (m.group(1).title(), m.group(2).title(), m.group(3)) if m else a['nombre']


def cat_mat(a):
    f = (a['fam'] or '').lower()
    return 'Solera Cobre' if f == 'solera de cobre' else 'Solera Aluminio' if f == 'solera de aluminio' else 'Lamina' if f.startswith('lámina de cobre') else (a['fam'] or '')


def foto(d):
    prod = {p['id']: p for p in d['prod']}; art = {a['id']: a for a in d['art']}
    bom = collections.defaultdict(list)
    for b in d['bom']: bom[(b['pid'], b['rev'])].append(b)
    cu = lambda pid: any('cobre' in (art[b['a']]['fam'] or '').lower() for b in bom[(pid, prod[pid]['rev'])])
    ent = collections.Counter()
    for e in d['ent']: ent[e['op']] += e['q']
    ot = {o['num']: o for o in d['ot']}; op = {x['id']: x for x in d['op']}
    # ---- órdenes (una OT cerrada o cancelada ya no tiene pendiente) ----
    so = []
    for o in d['ot']:
        rs = [x for x in d['op'] if x['ot'] == o['num']]
        ab = o['estado'] == 'abierta'
        falta = sum(max(0, x['q'] - ent[x['id']]) for x in rs) if ab else 0
        so.append(dict(customer_id=MAFESA, order_no='OT-%d' % o['num'], customer_ref=o['oc'], order_created_date=o['fecha'],
            status='DELIVERED' if falta <= 0 else ('PARTIALLY_DELIVERED' if any(ent[x['id']] for x in rs) else 'NOT_SHIPPED'),
            sales_order_rows=[dict(id=x['id'], variant_id=P + x['pid'], quantity=x['q'] if ab else min(x['q'], ent[x['id']]),
                price_per_unit=x['precio'] or 0, delivery_date=x['prog']) for x in rs]))
    ful = [dict(status='DELIVERED', picked_date=e['fecha'] + 'T18:00:00',
        sales_order_fulfillment_rows=[dict(fulfilled_row_id=e['op'], sales_order_row_id=e['op'], quantity=e['q'])]) for e in d['ent']]
    # ---- MOs ----
    ops = collections.defaultdict(list)
    for x in d['ops']: ops[x['mo']].append(x)
    for l in ops.values(): l.sort(key=lambda x: (x['ord'], x['sec']))
    vivas = [m for m in d['mo'] if m['estado'] in ('abierta', 'liberada')]
    exceso = collections.Counter()
    for m in vivas: exceso[m['op']] += m['q']
    for k in exceso: exceso[k] = max(0, exceso[k] - max(0, op[k]['q'] - ent[k])) if k in op else 0
    mos, morr, rop = [], [], []
    for m in sorted(d['mo'], key=lambda m: m['id']):
        l = ops[m['id']]; viva = m in vivas; e = 0
        if viva and l and exceso[m['op']] > 0:
            e = min(exceso[m['op']], min(l[-1]['h'], m['q'])); exceso[m['op']] -= e
        ini = any(x['h'] > 0 or x['act'] for x in l)
        av = collections.OrderedDict()   # avance por estación: 'Limpieza' = lo menos avanzado entre M05 y M06
        for x in l:
            k = ETQ[x['est']]; h = min(x['h'], x['p']); av[k] = min(av[k], h) if k in av else h
        info = ('PRIORIDAD\n' if 'prioridad' in (m['notas'] or '').lower() else '') + '\n'.join('%s: %d/%d' % (k, h, m['q']) for k, h in av.items() if h > 0)
        mos.append(dict(id=m['id'], order_no=m['num'], variant_id=P + m['pid'], planned_quantity=m['q'], completed_quantity=e if viva else (m['term'] or m['q']),
            remaining_quantity=m['q'] - e if viva else 0, actual_quantity=m['term'] or m['q'], done_date=m['fin'], additional_info=info, pausa=m['pausa'],
            production_deadline_date=m['fecha'], status=('IN_PROGRESS' if ini else 'NOT_STARTED') if viva else 'DONE'))
        for i, x in enumerate(l):
            n, r = EST[x['est']]
            st = 'COMPLETED' if x['h'] >= x['p'] else 'IN_PROGRESS' if x['h'] > 0 or x['act'] else 'NOT_STARTED'
            rop.append(dict(manufacturing_order_id=m['id'], operation_name=n, resource_name=r, status=st, rank=i, est=x['est'], h=min(x['h'], x['p']), seg=(x['min'] or 0) * 60))
        if not viva: continue
        for b in bom[(m['pid'], m['rev'])]:
            c = next((x for x in l if x['item'] == b['item']), None)
            sin = m['q'] - min(m['q'], c['h'] / c['ppz'] if c else 0)
            morr.append(dict(manufacturing_order_id=m['id'], variant_id=A + b['a'], total_remaining_quantity=b['q'] * sin, por_pieza=b['q']))
    # ---- inventario ----
    hechas = collections.Counter({h['op']: h['q'] for h in d.get('hechas', [])})   # ya fabricadas, falta entregarlas (2-ene-2027)
    com = collections.Counter()
    for r in morr: com[r['variant_id']] += r['total_remaining_quantity']
    enmo = collections.Counter()
    for m in vivas: enmo[m['op']] += m['q']
    for x in d['op']:
        if ot[x['ot']]['estado'] != 'abierta': continue
        n = max(0, max(0, x['q'] - ent[x['id']]) - enmo[x['id']] - hechas[x['id']])
        for b in bom[(x['pid'], prod[x['pid']]['rev'])]: com[A + b['a']] += n * b['q']
    cam = collections.Counter()
    for q in d['req']:
        if q['estado'] in ('pendiente', 'cotizando', 'pedido'): cam[A + q['a']] += max(0, q['q'] - q['rec'])
    inv = [dict(variant_id=A + a['id'], location_id=LOC, quantity_in_stock=a['stock'] or 0, quantity_committed=com[A + a['id']], quantity_expected=cam[A + a['id']]) for a in d['art']]
    pt = collections.Counter()   # producto terminado sin embarcar
    for m in d['mo']:
        if m['estado'] == 'cerrada' and not m['emb']: pt[P + m['pid']] += m['term'] or m['q']
    inv += [dict(variant_id=v, location_id=LOC, quantity_in_stock=n, quantity_committed=0, quantity_expected=0) for v, n in pt.items()]
    var = [dict(id=P + p['id'], sku=p['sku'], type='product', cu=cu(p['id']), product_or_material=dict(name=p['nombre'], category_name='')) for p in d['prod']]
    var += [dict(id=A + a['id'], sku=a['sku'], type='material', purchase_price=a['precio'], product_or_material=dict(name=nombre_mat(a), category_name=cat_mat(a))) for a in d['art']]
    pop = [dict(product_operation_row_id='%d-%d' % (r['pid'], r['sec']), product_variant_id=P + r['pid'],
        planned_cost_per_unit=None if r['min'] is None or r['th'] is None else r['min'] / 60 * r['th']) for r in d['ruta']]
    po = [dict(order_no=q['pp'] or 'REQ-%s' % q['folio'], supplier_name=q['prov'] or '—', order_created_date=q['pidio'], expected_arrival_date=q['fecha'],
        purchase_order_rows=[dict(variant_id=A + q['a'], quantity=round(q['q'] / 144, 2) if (art.get(q['a']) or {}).get('un') == 'in' else q['q'],
            price_per_unit=((art.get(q['a']) or {}).get('precio') or 0) * (144 if (art.get(q['a']) or {}).get('un') == 'in' else 1),
            received_date=(q['llego'] or 'sí') if q['estado'] == 'recibido' else None)]) for q in d['req'] if q['estado'] != 'cancelado' and q['a'] in art]
    # solo la receta vigente de cada producto
    bm = [dict(product_variant_id=P + b['pid'], ingredient_variant_id=A + b['a'], quantity=b['q']) for b in d['bom'] if b['rev'] == prod[b['pid']]['rev']]
    # rutas de productos que aún no tienen MO: el planeador las necesita para saber a qué máquina van
    rutas = collections.defaultdict(list)
    for r in sorted(d['ruta'], key=lambda r: r['sec']): rutas[P + r['pid']].append(EST[r['est']][0])
    return dict(so=so, ful=ful, mos=mos, ops=rop, inv=inv, bom=bm, morr=morr, var=var, pop=pop, po=po, rutas=dict(rutas))


def estaciones(f, tv):
    """Datos por estación para las hojas de avance: {'app-corte': [...], 'app-taladro': [...], 'app-tm2p': [...], 'app-m65': [...]}"""
    V = {v['id']: v for v in f['var']}; M = {m['order_no']: m for m in f['mos']}
    O = collections.defaultdict(list); R = {}
    for o in f['ops']: O[o['manufacturing_order_id']].append(o)
    for r in f['morr']: R.setdefault(r['manufacturing_order_id'], r)
    out = {}
    for app, est in (('app-corte', 'M01'), ('app-taladro', 'M02'), ('app-tm2p', 'M04'), ('app-m65', 'M08')):
        l = []
        for sec, t in enumerate(tv['rows'], 1):
            m = M[t['mo']]; ops = O[m['id']]; yo = next((o for o in ops if o['est'] == est), None)
            if not yo or yo['status'] == 'COMPLETED': continue
            rr = R.get(m['id']); mat = V.get(rr['variant_id']) if rr else None
            s = {'COMPLETED': 'done', 'IN_PROGRESS': 'pausa' if m['pausa'] else 'prog', 'NOT_STARTED': None}
            l.append(dict(mo=t['mo'], sec=sec, sku=t['sku'], nombre=t['nombre'], piezas=int(m['planned_quantity']), entregadas=int(m['completed_quantity']), hechas=int(yo['h']),
                ent=t['entrega'], prio=t['prio'], cu=t['cu'], paso=ETQ[est], notas='', ruta=[[ETQ[o['est']], s[o['status']] or 'none', o is yo] for o in ops if o['est'] != 'M06'],
                ingSku=mat['sku'] if mat else '', ingNombre=mat['product_or_material']['name'] if mat else '', ingTot=rr['por_pieza'] * m['planned_quantity'] if rr else 0,
                ingUom='in' if mat and mat['product_or_material']['category_name'].startswith('Solera') else 'hoja'))
        out[app] = l
    return out


def dibujos(f):
    """MOs vivas para dibujos_mo.py (operación, recurso, seg/pz, estado)."""
    V = {v['id']: v for v in f['var']}; O = collections.defaultdict(list)
    for o in f['ops']: O[o['manufacturing_order_id']].append(o)
    NOM = {'M04': 'CNC', 'M05': 'Limpieza', 'M06': 'Inspección'}
    return [dict(mo=m['order_no'], id=m['id'], sku=V[m['variant_id']]['sku'], falt=int(m['remaining_quantity']), tot=int(m['planned_quantity']),
        ops=[[NOM.get(o['est'], o['operation_name']), o['resource_name'], o['seg'], o['status']] for o in O[m['id']]]) for m in f['mos'] if m['status'] != 'DONE']
