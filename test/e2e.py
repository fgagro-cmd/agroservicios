# Recorrido completo: móvil que viene de la 1.3.1, script viejo → nuevo, voz, tablet, sin conexión. Con el Codigo.gs de verdad.
import json, os, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright, expect
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT=os.environ.get('OUT','/tmp'); VIEJO=os.environ.get('VIEJO')
URL='https://script.google.com/macros/s/PRUEBA/exec'; K='principal-123'
def pide(path, o):
    q=urllib.request.Request('http://localhost:8790'+path, data=(o if isinstance(o,str) else json.dumps(o)).encode()); return json.loads(urllib.request.urlopen(q).read())
ctl=lambda **k: pide('/control', k)
ia=lambda a, **k: ctl(ia=[a,k])
ps=[subprocess.Popen(['node',R+'/test/google_falso.js','8790']), subprocess.Popen([sys.executable,'-m','http.server','8791','-d',R],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)]
time.sleep(1.2); errs=[]
datos=json.loads(subprocess.check_output(['node','-e',"console.log(JSON.stringify(require('"+R+"/test/datos.js')()))"]))
def abre(b, w, h, estado=None, sync=None, cola=None):
    c=b.new_context(viewport={'width':w,'height':h}, locale='es-ES', timezone_id='Europe/Madrid', service_workers='block')
    c.route(URL+'*', lambda r: r.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin':'*'}, body=json.dumps(pide('/', r.request.post_data))))
    p=c.new_page(); p.on('pageerror', lambda e: errs.append(str(e))); p.on('dialog', lambda d: d.accept())
    p.goto('http://localhost:8791/style.css')
    p.evaluate('''async([e,s])=>{const d=await new Promise(r=>{const q=indexedDB.open('agroservicios',1);q.onupgradeneeded=()=>q.result.createObjectStore('kv');q.onsuccess=()=>r(q.result)});await new Promise(r=>{const t=d.transaction('kv','readwrite');if(e)t.objectStore('kv').put(e,'state');if(s)t.objectStore('kv').put(s,'sync');t.oncomplete=r});d.close()}''',[estado,sync])
    p.goto('http://localhost:8791/'); p.wait_for_timeout(1500); return c,p
S=lambda p: p.evaluate('JSON.parse(JSON.stringify(state))'); Y=lambda p: p.evaluate('sync')
H=lambda p,i: [m for m in S(p)['maquinas'] if m['id']==i][0]['horas']
def tab(p,t): p.click(f'[data-tab={t}]'); p.wait_for_timeout(150)
def junta(p): p.evaluate('runSync()'); p.wait_for_timeout(900)
def sumar(p, n, nota=''): tab(p,'maquinas'); p.locator('.mrow',has_text='Desbrozadora').locator('[data-act=sumar]').click(); p.fill('#hQ',n); p.fill('#hN',nota); p.click('#hSave'); p.wait_for_timeout(300)
try:
  with sync_playwright() as pw:
    b=pw.chromium.launch(args=['--no-sandbox']); fecha='2026-12-19T10:51:47.526Z'
    sy=dict(url=URL,clave=K,enabled=True,dirty=False,lastOk='2026-12-19T10:51:48.000Z',lastError='')
    if VIEJO: ctl(script=VIEJO)
    ctl(poner=datos, rev=0, fecha=fecha)
    # 1) Móvil que se actualiza: totales iguales; con el script viejo sigue enviando y lo avisa
    cm,m=abre(b,390,844,datos,sy); assert [x['horas'] for x in S(m)['maquinas']]==[x['horas'] for x in datos['maquinas']]
    sumar(m,'1,5','Parcela norte'); assert H(m,'m3')==144.5; m.wait_for_timeout(3200)
    if VIEJO:
        assert Y(m)['viejo'] is True and not Y(m)['lastError'], Y(m); expect(m.locator('#syncStatus')).to_contain_text('falta actualizar el script'); cop=ctl(); assert len(cop['est']['partes'])==1
        ctl(script='nuevo', poner=cop['est'], rev=0, fecha=fecha)  # Francis pega el script nuevo
        junta(m)
    c=ctl(filas='Horas'); assert c['rev']>=1 and not Y(m)['viejo'], (c['rev'],Y(m)); assert c['filas'][1][1:4]==['Desbrozadora Pérez',1.5,'Parcela norte'], c['filas']
    r0=c['rev']; junta(m); junta(m); assert ctl()['rev']==r0, 'sube sin parar'
    # 2) Voz: horas, trabajo, mantenimiento y tarea llegan al móvil y ponen al día las pestañas
    assert ia('horas',maquina='desbrozadora',horas=3,tractor='el 100',nota='Limoneros')['ok']; assert ia('trabajo',cliente='pepe',horas=5,precio=44,descripcion='Oliva 9')['ok']
    assert ia('mantenimiento',maquina='dos',tipo='cambio de aceite',coste=120,cada=250)['ok']; assert ia('tarea',tarea='Comprar cuchillas',categoria='reparaciones y compras',maquina='desbrozadora')['ok']
    r1=ctl()['rev']; junta(m); s=S(m); assert (H(m,'m3'),H(m,'m2'))==(147.5,82) and len(s['partes'])==3 and len(s['trabajos'])==4 and len(s['mants'])==2 and len(s['tareas'])==3
    expect(m.locator('#toast')).to_contain_text('🎙'); c=ctl(filas='Trabajos externos'); assert c['rev']==r1+1, (r1,c['rev']); assert any('Oliva 9' in f for f in c['filas']); assert 'ia' not in c['est'] and len(c['eventos'])==3, c['eventos']
    junta(m); assert ctl()['rev']==r1+1
    tab(m,'maquinas'); expect(m.locator('#parList li')).to_have_count(3); m.screenshot(path=OUT+'/agro-maquinas.png',full_page=True); tab(m,'trabajos'); expect(m.locator('.trow',has_text='Oliva 9')).to_contain_text('🎙')
    # 3) Tablet nueva, vacía: copia dirección y clave del móvil y se queda con todo
    ct,t=abre(b,1000,1500); t.click('#btnSettings'); t.fill('#syU',URL); t.fill('#syK',K); t.click('#syOn'); t.wait_for_timeout(1500); t.keyboard.press('Escape'); t.click('.sheet .x'); assert len(S(t)['partes'])==3 and H(t,'m3')==147.5; assert ctl()['rev']==r1+1, 'una tablet vacía no debe subir'
    tab(t,'maquinas'); t.screenshot(path=OUT+'/agro-tablet.png')
    # 4) Los dos apuntan a la vez, el móvil sin conexión: se suman las horas
    cm.set_offline(True); sumar(m,'2'); sumar(t,'4'); t.wait_for_timeout(3200); m.wait_for_timeout(2800); assert H(m,'m3')==149.5
    cm.set_offline(False); m.wait_for_timeout(1500); junta(m); junta(t); assert H(m,'m3')==H(t,'m3')==153.5,(H(m,'m3'),H(t,'m3'))
    # 5) Corregir y borrar un parte; total a mano; y se ve en el otro
    tab(m,'maquinas'); m.locator('#parList .row',has_text='Limoneros').first.click(); m.fill('#pH','1'); m.click('#pSave'); m.wait_for_timeout(300); assert H(m,'m2')+H(m,'m3')==233.5
    p=[x for x in S(m)['partes'] if x['maq']=='m3' and x['horas']==2][0]['id']; m.locator(f'#parList [data-id="{p}"]').click(); m.click('#pDel'); m.click('#pDel'); m.wait_for_timeout(300)
    m.locator('.mrow',has_text='Desbrozadora').locator('[data-act=total]').click(); m.fill('#tH','200'); m.click('#tSave'); m.wait_for_timeout(3300); junta(t); assert H(t,'m3')==200 and not any(x['id']==p for x in S(t)['partes'])
    # 6) Tarea que se repite, terminada en los dos sin haberse juntado: una sola siguiente
    ct.set_offline(True); cm.set_offline(True)
    for q in (m,t): tab(q,'org'); q.locator('#orgList .row',has_text='ITV').click(); q.click('#oFin'); q.wait_for_timeout(300)
    ct.set_offline(False); cm.set_offline(False); junta(m); junta(t); junta(m); assert [x['limite'] for x in S(m)['tareas'] if 'ITV' in x['texto']]==['2027-12-27'], S(m)['tareas']; assert m.evaluate('JU.huella(state)')==t.evaluate('JU.huella(state)')
    # 7) Ficha de máquina, formularios y pestañas sin errores
    tab(m,'maquinas'); m.locator('.mrow',has_text='Stihl').locator('[data-act=ver]').click(); expect(m.locator('#mCl [aria-pressed=true]')).to_have_text('Va sola'); m.click('#mSave'); m.wait_for_timeout(300); assert H(m,'m6')==247
    for x in ('inicio','maquinas','mant','trabajos','org'): tab(m,x); tab(t,x)
    # 8) Copia dañada: se rehace; app antigua: el script la frena
    n=len(S(m)['trabajos']); ctl(poner='{"v":4,"maq', rev=90); junta(m); c=ctl(); assert len(c['est']['trabajos'])==n and c['rev']==91
    assert 'Actualiza' in pide('/',dict(accion='sincronizar',clave=K,estado='{}'))['error']
    r=ctl()['rev']; [junta(q) for q in (m,t,m,t)]; assert ctl()['rev']==r, 'no paran'
    m.reload(); m.wait_for_timeout(1500); assert H(m,'m3')==200
    print('errores',errs); assert not errs; print('OK agroservicios', '(desde script viejo)' if VIEJO else '')
finally:
    for x in ps: x.terminate()
