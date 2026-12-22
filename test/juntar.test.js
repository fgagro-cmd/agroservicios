const test = require('node:test'), assert = require('node:assert'), JU = require('../juntar.js'), datos = require('./datos.js');
const c = structuredClone, base = () => JU.prepararSellos(JU.migrar(datos()), 1);
const cambia = (st, f, t) => { const n = c(st); f(n); JU.recalcular(n); JU.sellar(st, n, t); return n; };
const parte = (id, maq, horas) => ({ id, ts: 1, maq, fecha: '2026-12-20', horas, nota: '' });
const h = (st, id) => st.maquinas.find((m) => m.id === id).horas;
test('migrar v3 → v4: totales iguales, clases y nada más cambia', () => {
  const a = datos(), b = JU.migrar(datos());
  assert.deepStrictEqual(b.maquinas.map((m) => m.horas), a.maquinas.map((m) => m.horas)); assert.deepStrictEqual(b.maquinas.map((m) => m.clase), ['tractor', 'tractor', 'apero', 'apero', 'apero', 'suelta', 'tractor']);
  for (const k of ['mants', 'trabajos', 'tareas', 'hechas', 'settings']) assert.deepStrictEqual(b[k], a[k]);
  assert.deepStrictEqual(JU.migrar(c(b)), b);
});
test('horas en dos aparatos a la vez: se suman las dos', () => {
  const A = cambia(base(), (s) => s.partes.push(parte('a', 'm1', 3)), 100), B = cambia(base(), (s) => s.partes.push(parte('b', 'm1', 2.5)), 200);
  const x = JU.fusionar(A, B), y = JU.fusionar(B, A); assert.strictEqual(h(x.st, 'm1'), 593.5); assert.strictEqual(JU.huella(x.st), JU.huella(y.st)); assert.strictEqual(x.n, 1);
});
test('gana lo último; lo borrado no vuelve, y si se cambió después sí', () => {
  const A = cambia(base(), (s) => { s.trabajos[0].cobrado = true; }, 100), B = cambia(base(), (s) => { s.trabajos[0].horas = 9; }, 200);
  assert.strictEqual(JU.fusionar(A, B).st.trabajos.find((t) => t.id === 't1').horas, 9);
  const D = cambia(base(), (s) => { s.trabajos = s.trabajos.filter((t) => t.id !== 't1'); }, 150);
  assert.ok(!JU.fusionar(A, D).st.trabajos.some((t) => t.id === 't1')); assert.ok(!JU.fusionar(base(), D).st.trabajos.some((t) => t.id === 't1')); assert.ok(JU.fusionar(D, B).st.trabajos.some((t) => t.id === 't1'));
});
test('reloj atrasado: el cambio nuevo gana igual', () => { const A = cambia(base(), (s) => { s.trabajos[0].horas = 7; }, 5000), B = cambia(A, (s) => { s.trabajos[0].horas = 8; }, 10); assert.strictEqual(JU.fusionar(A, B).st.trabajos.find((t) => t.id === 't1').horas, 8); });
test('restaurar una copia manda en todos', () => {
  const A = cambia(base(), (s) => s.partes.push(parte('a', 'm1', 3)), 100), R = JU.adoptar(A, JU.migrar(datos()), 300);
  const f = JU.fusionar(A, R).st; assert.strictEqual(f.partes.length, 0); assert.strictEqual(h(f, 'm1'), 588);
});
test('huella: no depende del orden y es estable al guardar y leer', () => { const A = base(), B = JSON.parse(JSON.stringify(A)); B.trabajos.reverse(); assert.strictEqual(JU.huella(A), JU.huella(B)); });
