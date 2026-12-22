// Ejecuta google-sheets/Codigo.gs de verdad, con dobles de Sheets y Calendar. Como módulo (tests) o como servidor (node test/google_falso.js 8790).
const fs = require('fs'), vm = require('vm'), path = require('path');
const TZ = 'Europe/Madrid';
function crear({ clave = 'principal-123', claveIA = 'ClaveDeVozDePrueba1', codigo } = {}) {
  const pest = {}, eventos = [];
  const cad = new Proxy({}, { get: () => () => cad });
  const pestana = () => { const c = {}; return { c, clear: () => Object.keys(c).forEach((k) => delete c[k]), getLastRow: () => Math.max(0, ...Object.keys(c).filter((k) => c[k] !== '').map((k) => +k.split(',')[0])), setFrozenRows() {}, autoResizeColumns() {}, hideSheet() {},
    getRange: (r, k, nr, nc) => ({ setValues: (v) => { v.forEach((f, i) => { if (f.length !== nc) throw new Error('columnas'); f.forEach((y, j) => { c[(r + i) + ',' + (k + j)] = y; }); }); return cad; }, getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => c[(r + i) + ',' + (k + j)] ?? '')), getValue: () => c[r + ',' + k] ?? '', setNumberFormat: () => cad }) }; };
  const libro = { getSheetByName: (n) => pest[n] || null, insertSheet: (n) => (pest[n] = pestana()), getSpreadsheetTimeZone: () => TZ };
  const p = (d) => { const o = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map((x) => [x.type, x.value])); return o.year + '-' + o.month + '-' + o.day; };
  const ev = (titulo, dia, o) => { const e = { titulo, dia: p(dia), desc: o.description, avisos: [], getDescription: () => e.desc, getTitle: () => e.titulo, setTitle: (t) => { e.titulo = t; }, setDescription: (d) => { e.desc = d; }, isAllDayEvent: () => true, getAllDayStartDate: () => new Date(e.dia + 'T12:00:00Z'), setAllDayDate: (d) => { e.dia = p(d); }, deleteEvent: () => eventos.splice(eventos.indexOf(e), 1), removeAllReminders: () => { e.avisos = []; }, addPopupReminder: (m) => e.avisos.push(m) }; eventos.push(e); return e; };
  const ctx = { SpreadsheetApp: { getActiveSpreadsheet: () => libro }, Session: { getScriptTimeZone: () => TZ }, Logger: { log() {} },
    CalendarApp: { getCalendarsByName: () => [{ isOwnedByMe: () => true, getEvents: () => eventos.slice(), createAllDayEvent: ev, getName: () => 'AgroServicios' }] },
    Utilities: { formatDate: (d) => p(d), parseDate: (s) => { if (!/^\d{4}-\d\d-\d\d$/.test(s)) throw new Error('fecha ' + s); return new Date(s + 'T12:00:00Z'); } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: { JSON: 'j' }, createTextOutput: (t) => ({ setMimeType: () => t }) } };
  vm.createContext(ctx);
  let g = codigo || fs.readFileSync(path.join(__dirname, '../google-sheets/Codigo.gs'), 'utf8');
  g = g.replace("'CAMBIA-ESTA-CLAVE'", JSON.stringify(clave)); if (claveIA !== null) g = g.replace("'CAMBIA-ESTA-OTRA-CLAVE'", JSON.stringify(claveIA));
  vm.runInContext(g + '\nthis.F = { doPost, guardarCopia, leerEstado, leerRev: typeof leerRev === "function" ? leerRev : () => 0 };', ctx);
  const post = (parameter, contents) => JSON.parse(ctx.F.doPost({ parameter, postData: { contents } }));
  return { app: (accion, x) => post({}, JSON.stringify({ accion, clave, ...x })), ia: (accion, x, k = claveIA) => post({ clave: k }, JSON.stringify({ accion, ...x })), post, eventos,
    poner: (st, rev, fecha) => ctx.F.guardarCopia(typeof st === 'string' ? st : JSON.stringify(st), fecha || new Date().toISOString(), rev), est: () => JSON.parse(ctx.F.leerEstado().estado), rev: () => ctx.F.leerRev(),
    filas: (n) => { const s = pest[n]; if (!s) return null; const out = []; for (const k of Object.keys(s.c)) { const [r, c] = k.split(',').map(Number); (out[r - 1] = out[r - 1] || [])[c - 1] = s.c[k]; } return out; } };
}
module.exports = { crear };
if (require.main === module) {
  const viejo = process.argv[3]; let G = crear({ codigo: viejo ? fs.readFileSync(viejo, 'utf8') : undefined });
  require('http').createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
    const u = new URL(q.url, 'http://x'); let out;
    try {
      if (u.pathname === '/control') { const c = JSON.parse(b); if (c.script) G = Object.assign(crear({ codigo: c.script === 'nuevo' ? undefined : fs.readFileSync(c.script, 'utf8') }), {}); if (c.poner !== undefined) G.poner(c.poner, c.rev, c.fecha); out = c.ia ? G.ia(...c.ia) : { rev: G.rev(), est: (() => { try { return G.est(); } catch (_) { return null; } })(), eventos: G.eventos.map((e) => [e.titulo, e.dia]), filas: c.filas ? G.filas(c.filas) : null }; }
      else out = G.post(Object.fromEntries(u.searchParams), b);
    } catch (e) { out = { ok: false, error: 'FALLO ' + e.stack }; }
    r.setHeader('access-control-allow-origin', '*'); r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(out)); }); }).listen(Number(process.argv[2]));
}
