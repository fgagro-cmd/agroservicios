'use strict';
/* Pruebas de AgroServicios: que abre, que abre sin conexión, que se actualiza entera y que conserva los datos.
   Se pasan antes de cada subida: node --test --test-reporter=spec test/*.test.js
   Todos los datos son inventados: el repositorio es público. */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { servidor, pagina, guardar, guardado, cerrar, pruebasComunes } = require('./comun.js');
const datos = require('./datos.js');
const DIR = path.join(__dirname, '..'), BASE = 'agroservicios';
const LISTA = "typeof state !== 'undefined' && !!state && !!document.querySelector('#view').children.length";

const sembrar = (p, url, d = datos()) => guardar(p, url, BASE, { state: d });
pruebasComunes(test, { dir: DIR, lista: LISTA, sembrar, zona: '#view' });

test('conserva los datos guardados y todas las pestañas abren con ellos', async () => {
  const s = await servidor(DIR), p = await pagina(), d = datos();
  try {
    await sembrar(p, s.url, d); await p.goto(s.url); await p.waitForFunction(LISTA);
    for (const t of await p.$$eval('.tab', (bs) => bs.map((b) => b.dataset.tab))) {
      await p.click(`.tab[data-tab="${t}"]`);
      const txt = await p.innerText('body');
      assert.ok(!/NaN|undefined|\[object/.test(txt), `en ${t} sale un dato roto: ${(txt.match(/.*(NaN|undefined|\[object).*/) || [])[0]}`);
    }
    await p.click('#btnSettings');
    const g = await guardado(p, BASE, 'state');
    for (const k of ['maquinas', 'mants', 'trabajos', 'tareas']) {
      // Al abrir se añaden sellos y campos nuevos: lo que había tiene que seguir igual
      assert.equal(g[k].length, d[k].length, k);
      d[k].forEach((x, i) => { for (const c of Object.keys(x)) assert.deepEqual(g[k][i][c], x[c], `${k}.${c}`); });
    }
    assert.deepEqual(p.errores, []);
  } finally { await p.context().close(); await s.parar(); }
});

test.after(cerrar);
