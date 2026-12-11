import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dbNode, relojFijo, uuids } from './dbNode.ts';
import { Repositorio } from '../src/datos/repositorio.ts';
import { importarV1 } from '../src/datos/importarV1.ts';

// Estado con la misma forma que guardaba la v1.
const estadoV1 = () => ({
  v: 1,
  recs: [
    { id: 'r1', tipo: 'ingreso', nombre: 'Nómina', cantidad: 1850, cat: 'nomina', dia: 28, desde: '2026-10', activo: true },
    { id: 'r2', tipo: 'gasto', nombre: 'Netflix', cantidad: 12.99, cat: 'suscripciones', dia: 5, desde: '2026-10', activo: false },
  ],
  generados: { 'r1|2026-10': true, 'r1|2026-11': true, 'r1|2026-12': true, 'r2|2026-10': true, 'zz|2026-10': true },
  movs: [
    { id: 'm1', tipo: 'ingreso', nombre: 'Nómina', cantidad: 1850, cat: 'nomina', fecha: '2026-10-28', rec: 'r1' },
    { id: 'm2', tipo: 'ingreso', nombre: 'Nómina', cantidad: 1850, cat: 'nomina', fecha: '2026-11-28', rec: 'r1' },
    { id: 'm3', tipo: 'ingreso', nombre: 'Nómina', cantidad: 1850, cat: 'nomina', fecha: '2026-12-28', rec: 'r1' },
    { id: 'm4', tipo: 'gasto', nombre: 'Netflix', cantidad: 12.99, cat: 'suscripciones', fecha: '2026-10-05', rec: 'r2' },
    { id: 'm5', tipo: 'gasto', nombre: 'Mercadona', cantidad: 42.3, cat: 'comida', fecha: '2026-11-03' },
    { id: 'm6', tipo: 'gasto', nombre: 'Café', cantidad: 0.1 + 0.2, cat: 'comida', fecha: '2026-12-02' },
    { id: 'm7', tipo: 'gasto', nombre: 'Rara', cantidad: 5, cat: 'inventada', fecha: '2026-12-03' },
    { id: 'm8', tipo: 'gasto', nombre: 'Mala fecha', cantidad: 5, cat: 'comida', fecha: '2026-02-30' },
    { id: 'm9', tipo: 'gasto', nombre: 'Huérfano', cantidad: 9, cat: 'comida', fecha: '2026-12-04', rec: 'borrado' },
  ],
  cierres: { '2026-10': { ing: 1850, gas: 12.99, cerrado: '2026-11-01T08:00:00.000Z', visto: true }, '2026-11': { cerrado: '2026-12-01T08:00:00.000Z', visto: false } },
  ultimaCopia: '2026-12-01T10:00:00.000Z',
});

const repo = () => new Repositorio(dbNode(), { reloj: relojFijo('2026-12-11T10:00:00'), uuid: uuids() });

test('importa la v1 y los totales cuadran al céntimo', () => {
  const r = repo();
  const inf = importarV1(r, estadoV1());
  assert.equal(inf.movimientos, 8);
  assert.equal(inf.recurrentes, 2);
  assert.equal(inf.cierres, 2);
  assert.equal(inf.mesesComprobados, 3);
  assert.equal(inf.avisos.length, 3); // categoría inventada, fecha imposible y recurrente borrado
  assert.equal(r.resumenMes('2026-12').gastos_cent, 30 + 500 + 900);
  assert.equal(r.resumenMes('2026-10').gastos_cent, 1299);
  assert.equal(r.ajuste('ultima_copia'), '2026-12-01T10:00:00.000Z');
  assert.equal(r.cierrePendiente()?.mes, '2026-11');
  assert.ok(r.comprobarLibro().ok);
});

test('tras importar, ponerse al día no duplica nada', () => {
  const r = repo();
  importarV1(r, estadoV1());
  assert.deepEqual(r.ponerAlDia(), { generados: 0, mesCerrado: null });
  assert.equal(r.movimientosMes('2026-12').length, 4);
  assert.equal(r.queDeshacer(), null, 'lo importado no se deshace');
});

test('acepta la copia como texto JSON y envuelta', () => {
  const r = repo();
  const inf = importarV1(r, JSON.stringify({ estado: estadoV1() }));
  assert.equal(inf.movimientos, 8);
});

test('solo se importa una vez', () => {
  const r = repo();
  importarV1(r, estadoV1());
  assert.throws(() => importarV1(r, estadoV1()), /solo se hace una vez/);
});

test('un archivo que no es una copia no toca nada', () => {
  const r = repo();
  assert.throws(() => importarV1(r, '{"hola": 1}'), /no es una copia/);
  assert.throws(() => importarV1(r, 'no es json'), /no es una copia/);
  assert.ok(r.vacio());
});

test('datos de ejemplo: completos, sin nada que deshacer y con el libro cuadrado', async () => {
  const { crearDatosEjemplo } = await import('../src/datos/ejemplo.ts');
  const r = repo();
  crearDatosEjemplo(r);
  assert.ok(r.estadisticas().movimientos > 150);
  assert.equal(r.recurrentes().length, 7);
  assert.equal(r.queDeshacer(), null);
  assert.equal(r.cierrePendiente(), null);
  assert.ok(r.comprobarLibro().ok);
});
