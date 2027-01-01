const test = require('node:test');
const assert = require('node:assert');
const { zipSync, strToU8 } = require('fflate');
const { parseRows, guess, toTasks, toDate, isDone } = require('../src/sources/mn');
const day = (iso) => { const d = new Date(iso); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'); };

test('CSV de Excel en español: punto y coma, acentos antiguos, comillas y título encima', () => {
  const text = 'Listado de tareas;;;;\r\nAsunto;Cliente;Responsable;Fecha límite;Estado\r\n"Llamar; urgente";Peña "SL";Luis;05/01/2027;Pendiente\r\nVieja;Otro;Ana;01/12/2026;Finalizada\r\n;;;;\r\n';
  const t = parseRows('x.csv', Uint8Array.from(Buffer.from(text, 'latin1')));
  const map = guess(t.headers);
  assert.deepEqual(map, { title: 'Asunto', client: 'Cliente', worker: 'Responsable', due: 'Fecha límite', status: 'Estado' });
  const tasks = toTasks(t, map);
  assert.equal(tasks.length, 1);
  assert.deepEqual([tasks[0].title, tasks[0].client, tasks[0].worker, day(tasks[0].due)], ['Llamar; urgente', 'Peña "SL"', 'Luis', '2027-1-5']);
});

test('Excel: textos compartidos, celdas vacías y fecha como número', () => {
  const x = (s) => strToU8(`<?xml version="1.0"?>${s}`);
  const bytes = zipSync({
    'xl/workbook.xml': x('<workbook xmlns:r="r"><sheets><sheet name="A" sheetId="1" r:id="rId3"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': x('<Relationships><Relationship Id="rId3" Target="worksheets/hoja.xml"/></Relationships>'),
    'xl/sharedStrings.xml': x('<sst><si><t>Tarea</t></si><si><t>Fecha</t></si><si><r><t>Pedir </t></r><r><t>A &amp; B</t></r></si></sst>'),
    'xl/worksheets/hoja.xml': x('<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row><c r="A2" t="s"><v>2</v></c><c r="C2"><v>46392</v></c></row></sheetData></worksheet>'),
  });
  const t = parseRows('x.xlsx', bytes);
  const [task] = toTasks(t, guess(t.headers));
  assert.deepEqual([task.title, day(task.due)], ['Pedir A & B', '2027-1-5']);
});

test('estados y fechas dudosas', () => {
  assert.equal(isDone('No realizada', 'Estado'), false);
  assert.equal(isDone('Sí', 'Realizada'), true);
  assert.equal(isDone('Sí', 'Urgente'), false);
  assert.equal(isDone('En curso', 'Estado'), false);
  assert.equal(toDate('31/02/2027'), null);
  assert.equal(toDate(''), null);
  assert.throws(() => parseRows('x.xls', new Uint8Array()), /\.xlsx o \.csv/);
});
