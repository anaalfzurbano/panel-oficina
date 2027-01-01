// Tareas de MN Program a partir de un listado exportado a Excel o CSV.
// MN no documenta ninguna forma de leer tareas en directo, así que se relee el archivo:
// si se vuelve a exportar encima, el panel recoge los cambios. Nunca escribe en él.
const fs = require('fs/promises');
const path = require('path');
const { unzipSync, strFromU8 } = require('fflate');
const { XMLParser } = require('fast-xml-parser');

const MAX_BYTES = 20 * 1024 * 1024;
const FIELDS = {
  title: ['tarea', 'asunto', 'titulo', 'descripcion', 'actuacion', 'concepto', 'trabajo'],
  client: ['cliente', 'contacto', 'empresa', 'razon social'],
  worker: ['trabajador', 'responsable', 'asignado', 'operador', 'usuario', 'empleado', 'profesional'],
  due: ['vencimiento', 'fecha limite', 'fecha fin', 'fecha prevista', 'plazo', 'fecha'],
  status: ['estado', 'situacion', 'realizada', 'finalizada', 'hecha'],
};
const plain = (v) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const list = (v) => (v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v]);

function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}

/** Primera hoja del libro. Las fechas llegan como número de serie y las interpreta `toDate`. */
function parseXlsx(bytes) {
  let size = 0;
  const files = unzipSync(bytes, { filter: (f) => {
    if (!/^xl\/(workbook|sharedStrings|_rels\/workbook|worksheets\/[^/]+)\.xml(\.rels)?$/.test(f.name)) return false;
    size += f.originalSize;
    if (size > 10 * MAX_BYTES) throw new Error('El archivo es demasiado grande.');
    return true;
  } });
  const xml = new XMLParser({ removeNSPrefix: true, ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, trimValues: false, processEntities: true, htmlEntities: true });
  const read = (name) => (files[name] ? xml.parse(strFromU8(files[name])) : {});
  const textOf = (n) => (typeof n === 'object' ? n['#text'] ?? '' : n ?? '');
  const rich = (n) => (n?.r ? list(n.r).map((r) => textOf(r.t)).join('') : textOf(n?.t));
  const shared = list(read('xl/sharedStrings.xml').sst?.si).map(rich);
  const sheet = list(read('xl/workbook.xml').workbook?.sheets?.sheet)[0];
  const rel = list(read('xl/_rels/workbook.xml.rels').Relationships?.Relationship).find((r) => r['@Id'] === sheet?.['@id']);
  const target = rel ? path.posix.join('xl', rel['@Target'].replace(/^\/xl\//, '')) : 'xl/worksheets/sheet1.xml';
  return list(read(target).worksheet?.sheetData?.row).map((row) => {
    const cells = [];
    for (const c of list(row?.c)) {
      const letters = /^[A-Z]+/.exec(c['@r'] || '')?.[0];
      const col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length;
      if (col > 500) continue;
      const v = textOf(c.v);
      cells[col] = c['@t'] === 's' ? shared[Number(v)] ?? '' : c['@t'] === 'inlineStr' ? rich(c.is) : v;
    }
    return Array.from(cells, (v) => String(v ?? ''));
  });
}

function parseRows(name, bytes) {
  const ext = path.extname(name).toLowerCase();
  let rows;
  if (ext === '.csv' || ext === '.txt') {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
    rows = parseCsv(text.replace(/^\uFEFF/, ''));
  } else if (ext === '.xlsx') {
    try { rows = parseXlsx(bytes); } catch { throw new Error('No se puede leer ese Excel. Ábrelo y guárdalo otra vez como .xlsx.'); }
  } else throw new Error('El archivo tiene que ser .xlsx o .csv.');
  // Encima de la cabecera puede haber un título: la cabecera es la fila que más columnas conocidas tiene.
  const score = (r) => Object.values(guess(r)).filter((c) => c).length;
  const top = rows.slice(0, 15);
  const best = top.reduce((b, r, i) => (score(r) > score(top[b]) ? i : b), 0);
  const headers = (rows[best] || []).map((h) => h.trim());
  if (!headers.some(Boolean)) throw new Error('El archivo está vacío.');
  return { headers, rows: rows.slice(best + 1).filter((r) => r.some((c) => c.trim())) };
}

function guess(headers) {
  const names = headers.map(plain), used = new Set(), map = {};
  for (const [field, words] of Object.entries(FIELDS)) {
    const hit = words.flatMap((w) => [names.findIndex((n) => n === w), names.findIndex((n) => n.includes(w))]).find((i) => i >= 0 && !used.has(i));
    map[field] = hit === undefined ? '' : headers[hit];
    if (hit !== undefined) used.add(hit);
  }
  return map;
}

function toDate(v) {
  const t = v.trim();
  const valid = (y, m, d) => { const x = new Date(y, m - 1, d); return x.getMonth() === m - 1 && x.getDate() === d ? x.toISOString() : null; };
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/.exec(t);
  if (m) return valid(Number(m[3]) + (m[3].length === 2 ? 2000 : 0), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d\d)-(\d\d)/.exec(t);
  if (m) return valid(Number(m[1]), Number(m[2]), Number(m[3]));
  if (/^\d{5}(\.\d+)?$/.test(t)) { const x = new Date(Date.UTC(1899, 11, 30 + Math.floor(Number(t)))); return valid(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()); }
  return null;
}

/** ¿Está terminada? Vale tanto "Estado: Finalizada" como "Realizada: Sí". */
function isDone(value, header) {
  const v = plain(value);
  if (/^(no|sin|pendiente|en |por |false|0$)/.test(v)) return false;
  if (/^(hech|realizad|finalizad|terminad|completad|cerrad|anulad|cancelad|resuelt)/.test(v)) return true;
  return /^(si|x|1|true|verdadero)$/.test(v) && /realizad|finalizad|hech|terminad|completad/.test(plain(header));
}

function toTasks({ headers, rows }, map) {
  const at = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, map[f] ? headers.indexOf(map[f]) : -1]));
  if (at.title < 0) throw new Error('El listado de MN Program ya no tiene la columna de la tarea. Vuelve a elegirlo en Ajustes.');
  const get = (r, f) => (at[f] < 0 ? '' : (r[at[f]] ?? '').trim());
  return rows.filter((r) => get(r, 'title') && !isDone(get(r, 'status'), map.status)).map((r, i) => ({
    id: `mn/${i}`, title: get(r, 'title'), client: get(r, 'client'), worker: get(r, 'worker'), due: toDate(get(r, 'due')), source: 'MN Program',
  }));
}

async function readMnFile(file) {
  let stat, bytes;
  try {
    stat = await fs.stat(file);
    if (stat.size > MAX_BYTES) throw new Error('grande');
    bytes = await fs.readFile(file);
  } catch (err) {
    throw new Error(err.message === 'grande' ? 'El archivo es demasiado grande.' : `No se puede abrir el listado de MN Program (${path.basename(file)}). Comprueba que sigue en su sitio.`);
  }
  return { ...parseRows(file, new Uint8Array(bytes)), updated: stat.mtime.toISOString() };
}
module.exports = { readMnFile, parseRows, guess, toTasks, toDate, isDone };
