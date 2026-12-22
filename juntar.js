'use strict';
/* AgroServicios · juntar lo anotado en varios aparatos y por voz (desde 1.4.0). Lógica pura: se prueba en Node.
   Cada registro lleva en st.sello la hora de su último cambio (ms) y los borrados la suya en st.borrados.
   Gana el más reciente; si empatan, la hoja. El total de horas de una máquina no viaja: sale de h0 + sus partes. */
const JU = (() => {
  const COL = { maquinas: 'm', mants: 'k', trabajos: 't', partes: 'p', tareas: 'o', hechas: 'h', mxPend: 'x' };
  const idDe = (col, x) => (col === 'mxPend' ? x.ref : x.id);
  const r2 = (n) => Math.round((n + Number.EPSILON * Math.sign(n)) * 100) / 100;
  const sumaPartes = (st, id) => r2((st.partes || []).reduce((s, p) => s + (p.maq === id ? Number(p.horas) || 0 : 0), 0));

  /** Tractor, apero (va con un tractor) o suelta (va sola). Primera propuesta por el nombre; se cambia en la ficha. */
  function claseDe(nombre) {
    const n = String(nombre || '').toLowerCase();
    if (/tractor/.test(n)) return 'tractor';
    return /stihl|motosierra|generador|genergy|desbrozadora de mano|cortasetos|vibrador/.test(n) ? 'suelta' : 'apero';
  }
  /** El total de horas = horas de partida + partes. */
  function recalcular(st) { for (const m of st.maquinas) m.horas = r2((Number(m.h0) || 0) + sumaPartes(st, m.id)); return st; }

  function migrar(s) {
    if (!s) return s;
    if (!Array.isArray(s.mxPend)) s.mxPend = [];
    if (s.settings.mxEnlazado === undefined) s.settings.mxEnlazado = false;
    for (const t of s.trabajos) if (t.mid === undefined) t.mid = '';
    if (!Array.isArray(s.tareas)) s.tareas = [];
    if (!Array.isArray(s.hechas)) s.hechas = [];
    // v3 → v4: partes de horas, clase de máquina y sellos. El total de cada máquina queda igual (h0 = lo que llevaba).
    if (!Array.isArray(s.partes)) s.partes = [];
    for (const m of s.maquinas) {
      if (typeof m.h0 !== 'number') m.h0 = r2((Number(m.horas) || 0) - sumaPartes(s, m.id));
      if (!m.clase) m.clase = claseDe(m.nombre);
    }
    if (!s.sello || typeof s.sello !== 'object') s.sello = {};
    if (!s.borrados || typeof s.borrados !== 'object') s.borrados = {};
    s.v = 4;
    return recalcular(s);
  }

  function aplanar(st) {
    const f = new Map();
    for (const [col, p] of Object.entries(COL)) for (const x of st[col] || []) {
      if (!x || !idDe(col, x)) continue;
      if (col === 'maquinas') { const { horas, ...r } = x; f.set(p + '|' + x.id, r); } else f.set(p + '|' + idDe(col, x), x);
    }
    for (const [k, v] of Object.entries(st.settings || {})) f.set('s|' + k, v);
    return f;
  }
  function reconstruir(f, sello, borrados) {
    const st = { v: 4, settings: {}, sello, borrados };
    for (const col of Object.keys(COL)) st[col] = [];
    const porP = Object.fromEntries(Object.entries(COL).map(([c, p]) => [p, c]));
    for (const [k, v] of f) { const p = k.slice(0, 1); if (p === 's') st.settings[k.slice(2)] = v; else st[porP[p]].push(structuredClone(v)); }
    return recalcular(st);
  }
  const igual = (a, b) => canon(a) === canon(b);
  function canon(v) {
    if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
    if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
    return JSON.stringify(v === undefined ? null : v);
  }
  const virgen = (st) => !st || !['maquinas', 'mants', 'trabajos', 'partes', 'tareas', 'hechas'].some((c) => (st[c] || []).length);
  function prepararSellos(st, t) { for (const k of aplanar(st).keys()) if (!(st.sello[k] > 0)) st.sello[k] = t; return st; }

  /** Pone hora a lo que ha cambiado entre dos momentos. Siempre mayor que la que tenía, aunque el reloj vaya atrasado. */
  function sellar(prev, next, ahora) {
    const a = aplanar(prev), b = aplanar(next); let n = 0;
    for (const [k, v] of b) if (!a.has(k) || !igual(a.get(k), v)) { next.sello[k] = Math.max(ahora, (next.sello[k] || 0) + 1, (next.borrados[k] || 0) + 1); delete next.borrados[k]; n++; }
    for (const k of a.keys()) if (!b.has(k)) { next.borrados[k] = Math.max(ahora, (next.sello[k] || 0) + 1); delete next.sello[k]; n++; }
    return n;
  }
  /** Restaurar una copia: lo restaurado manda en todos los aparatos. */
  function adoptar(prev, copia, ahora) { copia.sello = { ...prev.sello }; copia.borrados = { ...prev.borrados }; sellar(prev, copia, ahora); return copia; }

  /** Junta L (este aparato) con R (la hoja). n = registros que cambian aquí. */
  function fusionar(L, R) {
    const fl = aplanar(L), fr = aplanar(R), out = new Map(), sello = {}, borrados = {}; let n = 0;
    for (const k of new Set([...fr.keys(), ...fl.keys(), ...Object.keys(L.borrados || {}), ...Object.keys(R.borrados || {})])) {
      const tl = fl.has(k) ? Number(L.sello[k]) || 0 : -1, tr = fr.has(k) ? Number(R.sello[k]) || 0 : -1;
      const tb = Math.max(Number((L.borrados || {})[k]) || 0, Number((R.borrados || {})[k]) || 0);
      const s = Math.max(tl, tr);
      if (s < 0 || tb > s) { if (tb) borrados[k] = tb; if (fl.has(k)) n++; continue; }
      const v = tr >= tl ? fr.get(k) : fl.get(k);
      out.set(k, v); sello[k] = s;
      if (!fl.has(k) || !igual(fl.get(k), v)) n++;
    }
    return { st: reconstruir(out, sello, borrados), n };
  }
  /** Texto que identifica el contenido: si dos copias dan lo mismo, no hay nada que enviar. */
  function huella(st) {
    const f = aplanar(st);
    return canon([...f.keys()].sort().map((k) => [k, f.get(k), (st.sello || {})[k] || 0])) + canon(st.borrados || {});
  }
  return { migrar, recalcular, sumaPartes, claseDe, aplanar, virgen, prepararSellos, sellar, adoptar, fusionar, huella };
})();
if (typeof module !== 'undefined') module.exports = JU;
