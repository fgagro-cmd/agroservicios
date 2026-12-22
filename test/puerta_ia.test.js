const test = require('node:test'), assert = require('node:assert'), JU = require('../juntar.js'), datos = require('./datos.js'), { crear } = require('./google_falso.js');
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date());
const nuevo = (o) => { const g = crear(o), st = JU.prepararSellos(JU.migrar(datos()), 1); g.poner(st, 5); g.ini = st; return g; };
const mal = (r, re) => { assert.strictEqual(r.ok, false, JSON.stringify(r)); assert.match(r.error, re); return r; };
const bien = (r) => { assert.strictEqual(r.ok, true, JSON.stringify(r)); return r; };
/* Lo que recibe el móvil al juntar */
const movil = (g) => JU.fusionar(g.ini, JU.migrar(g.est())).st;
test('clave propia; no puede bajar, subir ni borrar, ni ver el valor de compra', () => {
  const g = nuevo(); bien(g.ia('probar'));
  mal(g.ia('probar', {}, 'principal-123'), /^clave$/); mal(g.ia('probar', {}, ''), /^clave$/); mal(nuevo({ claveIA: 'corta' }).ia('probar'), /cerrada/); mal(nuevo({ claveIA: null }).ia('probar', {}, 'CAMBIA-ESTA-OTRA-CLAVE'), /cerrada/);
  for (const a of ['bajar', 'subir', 'sincronizar', 'estado', 'borrar', 'constructor', '__proto__', 'toString', '']) { const r = mal(g.ia(a, { base: 5, estado: '{}' }), /desconocida/); assert.strictEqual(r.estado, undefined); }
  assert.strictEqual(g.rev(), 5); assert.ok(!/compra|residual|5000/.test(JSON.stringify(g.ia('maquinas')))); assert.strictEqual(g.app('bajar').rev, 5);
});
test('horas: pregunta el tractor, suma a los dos y no duplica', () => {
  const g = nuevo(); let r = mal(g.ia('horas', { maquina: 'la desbrozadora', horas: 3 }), /qué tractor/); assert.deepStrictEqual(r.opciones, ['Tractor Uno 85', 'Tractor Dos 100']); assert.strictEqual(g.rev(), 5);
  r = bien(g.ia('horas', { maquina: 'la desbrozadora', horas: '2,5', tractor: 'el 100' })); assert.deepStrictEqual(r.apuntado.map((x) => [x.maquina, x.total]), [['Desbrozadora Pérez', 145.5], ['Tractor Dos 100', 81.5]]);
  assert.strictEqual(r.apuntado[1].avisos[0].estado, 'Próximo');
  assert.strictEqual(g.ia('horas', { maquinas: ['desbrozadora', 'tractor dos'], horas: 2.5 }).repetida, true); bien(g.ia('horas', { maquinas: ['desbrozadora', 'tractor dos'], horas: 2.5, otra: true })); assert.strictEqual(g.est().partes.length, 4);
  bien(g.ia('horas', { maquina: 'stihl', horas: 1 })); bien(g.ia('horas', { maquina: 'desbrozadora', horas: 1, sin_tractor: true })); bien(g.ia('horas', { maquinas: 'tractor uno', horas: 1 }));
  const m = movil(g); assert.strictEqual(m.maquinas.find((x) => x.id === 'm3').horas, 149); assert.strictEqual(m.partes.length, 7);
});
test('horas: dos aperos seguidos con el mismo tractor no son una repetición', () => {
  const g = nuevo(); for (const m of ['desbrozadora', 'pulverizador 500']) assert.ok(!bien(g.ia('horas', { maquina: m, tractor: 'uno', horas: 1 })).repetida);
  assert.strictEqual(movil(g).maquinas[0].horas, 590); assert.strictEqual(g.ia('horas', { maquina: 'desbrozadora', tractor: 'uno', horas: 1 }).repetida, true); assert.ok(!g.ia('horas', { maquina: 'desbrozadora', tractor: 'uno', horas: 1, nota: 'Otra finca' }).repetida);
});
test('horas: máquina dudosa, desconocida o vendida, y datos imposibles', () => {
  const g = nuevo(); assert.strictEqual(mal(g.ia('horas', { maquina: 'pulverizador', horas: 1 }), /varias/).opciones.length, 2); mal(g.ia('horas', { maquina: 'tractor', horas: 1 }), /varias/); mal(g.ia('horas', { maquina: 'cosechadora', horas: 1 }), /No conozco/); mal(g.ia('horas', { maquina: 'tractor viejo', horas: 1 }), /No conozco/);
  mal(g.ia('horas', { maquina: 'uno', horas: 30 }), /válido/); mal(g.ia('horas', { maquina: 'uno', horas: '-2' }), /válido/); mal(g.ia('horas', { maquina: 'uno' }), /Falta/); mal(g.ia('horas', { maquina: 'uno', horas: 2, fecha: '2099-01-01' }), /no ha llegado/); mal(g.ia('horas', { maquina: 'uno', horas: 2, fecha: '22/12/2026' }), /AAAA/); assert.strictEqual(g.rev(), 5);
  bien(g.ia('horas', { maquina: 'pulverizador de 400', horas: 1, tractor: 'uno' }));
});
test('trabajos: cliente, precio, importe, deudas y cobro', () => {
  const g = nuevo(); mal(g.ia('trabajo', { cliente: 'pepe', horas: 5, descripcion: 'Oliva 2' }), /última vez.*40 €\/h/); assert.strictEqual(mal(g.ia('trabajo', { cliente: 'Marciano', horas: 5, precio: 20 }), /nuevo/).opciones.length, 2);
  let r = bien(g.ia('trabajo', { cliente: 'pepe', horas: 5, precio: '44,5', descripcion: 'Oliva 2' })); assert.strictEqual(r.trabajo.importe, 222.5); assert.strictEqual(r.trabajo.cliente, 'Pepe Pruebas'); assert.match(r.pregunta, /amortización/);
  assert.strictEqual(g.ia('trabajo', { cliente: 'pepe', horas: 5, precio: 44.5, descripcion: 'oliva 2' }).repetida, true);
  bien(g.ia('corregir', { id: r.trabajo.id, otros: 60, amortizacion: 3 })); assert.strictEqual(g.est().trabajos.at(-1).otros, 60);
  assert.match(bien(g.ia('trabajo', { cliente: 'Marciano', horas: 1, precio: 20, nuevo: true, cobrado: true })).aviso, /maestro/);
  const d = g.ia('deudas'); assert.deepStrictEqual(d.clientes, [{ cliente: 'Pepe Pruebas', debe: 566.5, trabajos: 3 }]);
  mal(g.ia('cobrar', { cliente: 'pepe' }), /3 trabajos/); assert.strictEqual(bien(g.ia('cobrar', { id: 't1' })).importe, 264); bien(g.ia('cobrar', { cliente: 'pepe', todos: true })); assert.strictEqual(g.ia('deudas').total, 0);
  bien(g.ia('cobrar', { id: 't1', cobrado: false })); assert.strictEqual(movil(g).trabajos.find((t) => t.id === 't1').cobrado, false); assert.strictEqual(g.ia('trabajos', { cliente: 'ana' }).numero, 1);
});
test('mantenimientos: coste obligatorio, horómetro y próximo aviso', () => {
  const g = nuevo(); mal(g.ia('mantenimiento', { maquina: 'dos', tipo: 'cambio de aceite' }), /coste/); assert.strictEqual(mal(g.ia('mantenimiento', { maquina: 'dos', tipo: 'pintura', coste: 1 }), /tipo/).opciones.length, 7);
  const r = bien(g.ia('mantenimiento', { maquina: 'dos', tipo: 'cambio de aceite', coste: '120,50', horometro: 7085, cada: 250 })); assert.strictEqual(r.mantenimiento.proximo_a_las_horas, 7335);
  const m = movil(g), t = m.maquinas.find((x) => x.id === 'm2'); assert.strictEqual(t.horas + t.horoOff, 7085); assert.strictEqual(t.horas, 79); assert.deepStrictEqual(g.ia('mantenimientos', { maquina: 'dos' }).avisos.map((a) => a.faltan), [250]);
});
test('tareas: apuntar en su domingo, calendario, terminar, repetir y cerrar con el trabajo', () => {
  const g = nuevo(); mal(g.ia('tarea', { tarea: 'Engrasar', categoria: 'mantenimiento' }), /máquina/); mal(g.ia('tarea', { tarea: 'x' }), /categoría/);
  let r = bien(g.ia('tarea', { tarea: 'Engrasar', categoria: 'mantenimiento', maquina: 'uno', semana: '2026-12-29' })); assert.strictEqual(r.tarea.fecha_limite, '2027-01-03'); assert.strictEqual(r.calendario, true); assert.deepStrictEqual(g.eventos.map((e) => e.dia), ['2027-01-03']);
  bien(g.ia('corregir', { id: r.tarea.id, fecha: '2027-01-05' })); assert.deepStrictEqual(g.eventos.map((e) => e.dia), ['2027-01-05']);
  r = bien(g.ia('terminar', { id: 'o1' })); assert.strictEqual(r.siguiente, '2027-12-27'); mal(g.ia('terminar', { id: 'o1' }), /No encuentro/);
  mal(g.ia('terminar', { id: 'o2' }), /trabajo/); r = bien(g.ia('trabajo', { tarea: 'o2', horas: 4, precio: 30 })); assert.strictEqual(r.trabajo.cliente, 'Ana Ficticia'); assert.strictEqual(r.trabajo.descripcion, 'Oliva de Ana');
  const m = movil(g); assert.deepStrictEqual(m.hechas.map((x) => x.id).sort(), ['o1', 'o2']); assert.ok(m.tareas.some((t) => t.id === 'o1~2027-12-27')); assert.ok(!m.tareas.some((t) => t.id === 'o1' || t.id === 'o2'));
});
test('corregir horas; copia vieja, vacía o dañada no se toca', () => {
  const g = nuevo(), r = g.ia('horas', { maquina: 'uno', horas: 3 }), id = r.apuntado[0].id; bien(g.ia('corregir', { id, horas: 2 })); assert.strictEqual(movil(g).maquinas[0].horas, 590); mal(g.ia('corregir', { id }), /qué corregir/); mal(g.ia('corregir', { id: 'm1', horas: 1 }), /No encuentro/);
  const v = crear(); mal(v.ia('probar'), /no se puede leer/); v.poner(datos()); mal(v.ia('horas', { maquina: 'uno', horas: 1 }), /1\.4\.0/); v.poner('{"v":4', 3); mal(v.ia('probar'), /no se puede leer/); assert.strictEqual(v.rev(), 3);
});
test('subir: revisión, conflicto y apps antiguas', () => {
  const g = nuevo(), e = JSON.stringify(g.est()); assert.strictEqual(g.app('subir', { base: 4, estado: e }).conflicto, true); assert.strictEqual(g.app('subir', { base: 5, estado: e }).rev, 6); mal(g.app('subir', { base: 6, estado: '{}' }), /no es válida/); mal(g.app('sincronizar', { estado: e }), /Actualiza/); assert.strictEqual(g.rev(), 6);
  const v = crear(); assert.strictEqual(v.app('sincronizar', { estado: '{"a":1}' }).ok, true); assert.strictEqual(v.rev(), 0);
});
