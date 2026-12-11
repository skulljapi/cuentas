import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dbNode, relojFijo, uuids } from './dbNode.ts';
import { Repositorio } from '../src/datos/repositorio.ts';
import { aCentimos, euros, sumarMes, ultimoDia } from '../src/datos/formato.ts';

const nuevo = (iso = '2026-12-11T10:00:00') => {
  const reloj = relojFijo(iso);
  return { r: new Repositorio(dbNode(), { reloj, uuid: uuids() }), reloj };
};
const gasto = (nombre: string, cent: number, fecha: string, categoria_id = 'comida') =>
  ({ tipo: 'gasto' as const, nombre, importe_cent: cent, categoria_id, fecha });
const nomina = { tipo: 'ingreso' as const, nombre: 'Nómina', importe_cent: 185000, categoria_id: 'nomina', dia: 28 };

test('formato: céntimos, meses y euros', () => {
  assert.equal(aCentimos('1.234,56'), 123456);
  assert.equal(aCentimos('12,5'), 1250);
  assert.equal(aCentimos(19.99), 1999);
  assert.equal(aCentimos('7.50'), 750);
  assert.equal(sumarMes('2026-12', 1), '2027-01');
  assert.equal(sumarMes('2026-01', -1), '2025-12');
  assert.equal(ultimoDia('2028-02'), 29);
  assert.equal(euros(185000).replace(/\s/g, ' '), '1.850,00 €');
});

test('las sumas son exactas al céntimo', () => {
  const { r } = nuevo();
  for (let i = 0; i < 1000; i++) r.crearMovimiento(gasto('Café', aCentimos(0.1), '2026-12-01'));
  assert.equal(r.resumenMes('2026-12').gastos_cent, 10000); // 100,00 € justos
});

test('crear, cambiar y borrar quedan en el libro', () => {
  const { r } = nuevo();
  const m = r.crearMovimiento(gasto('Mercadona', 4230, '2026-12-10'));
  r.cambiarMovimiento(m.id, { importe_cent: 4500 });
  r.borrarMovimiento(m.id);
  assert.deepEqual(r.historialDe('movimiento', m.id).map((e) => e.accion), ['borrar', 'cambiar', 'crear']);
  assert.equal(r.ultimos().length, 0);
  assert.ok(r.comprobarLibro().ok);
});

test('valida antes de guardar', () => {
  const { r } = nuevo();
  assert.throws(() => r.crearMovimiento(gasto('', 100, '2026-12-01')), /concepto/);
  assert.throws(() => r.crearMovimiento(gasto('x', 0, '2026-12-01')), /mayor que 0/);
  assert.throws(() => r.crearMovimiento(gasto('x', 100, '2026-02-30')), /Fecha/);
  assert.throws(() => r.crearMovimiento(gasto('x', 100, '2026-12-01', 'nomina')), /no es de gastos/);
  assert.equal(r.ultimos().length, 0);
});

test('deshacer revierte en orden, varias veces seguidas', () => {
  const { r } = nuevo();
  const a = r.crearMovimiento(gasto('A', 100, '2026-12-01'));
  r.cambiarMovimiento(a.id, { nombre: 'A cambiado' });
  r.borrarMovimiento(a.id);
  assert.equal(r.queDeshacer()?.accion, 'borrar');
  assert.ok(r.deshacer());
  assert.equal(r.ultimos()[0].nombre, 'A cambiado');
  assert.ok(r.deshacer());
  assert.equal(r.ultimos()[0].nombre, 'A');
  assert.ok(r.deshacer());
  assert.equal(r.ultimos().length, 0);
  assert.equal(r.deshacer(), false);
  assert.ok(r.comprobarLibro().ok);
});

test('deshacer un recurrente nuevo quita también los movimientos que generó', () => {
  const { r } = nuevo();
  r.crearRecurrente({ ...nomina, desde: '2026-10' });
  assert.equal(r.ultimos().length, 3); // octubre, noviembre y diciembre
  assert.ok(r.deshacer());
  assert.equal(r.ultimos().length, 0);
  assert.equal(r.recurrentes().length, 0);
  r.ponerAlDia();
  assert.equal(r.ultimos().length, 0, 'un recurrente deshecho no vuelve a generar');
  assert.ok(r.comprobarLibro().ok);
});

test('los recurrentes no se duplican y respetan el último día del mes', () => {
  const { r, reloj } = nuevo('2027-01-05T09:00:00');
  r.crearRecurrente({ tipo: 'gasto', nombre: 'Alquiler', importe_cent: 70000, categoria_id: 'casa', dia: 31, desde: '2026-11' });
  r.ponerAlDia(); r.ponerAlDia();
  assert.deepEqual(r.ultimos(10).map((m) => m.fecha).sort(), ['2026-11-30', '2026-12-31', '2027-01-31']);
  reloj.ir('2027-02-01T09:00:00');
  r.ponerAlDia(); r.ponerAlDia();
  assert.equal(r.movimientosMes('2027-02')[0].fecha, '2027-02-28');
  assert.equal(r.ultimos(10).length, 4);
});

test('un movimiento generado que borras no vuelve a aparecer', () => {
  const { r } = nuevo();
  r.crearRecurrente({ ...nomina, desde: '2026-12' });
  r.borrarMovimiento(r.ultimos()[0].id);
  r.ponerAlDia();
  assert.equal(r.ultimos().length, 0);
});

test('pausar y reactivar no rellena los meses de pausa', () => {
  const { r, reloj } = nuevo('2026-10-01T09:00:00');
  const rec = r.crearRecurrente({ ...nomina, desde: '2026-10' });
  r.cambiarRecurrente(rec.id, { activo: 0 });
  reloj.ir('2027-01-10T09:00:00');
  r.ponerAlDia();
  assert.equal(r.ultimos(10).length, 1); // solo octubre
  r.cambiarRecurrente(rec.id, { activo: 1 });
  assert.deepEqual(r.ultimos(10).map((m) => m.fecha), ['2027-01-28', '2026-10-28']);
});

test('cambio de mes: cierra una sola vez y avisa del último mes', () => {
  const { r, reloj } = nuevo('2026-11-15T09:00:00');
  r.crearMovimiento(gasto('Súper', 5000, '2026-11-15'));
  reloj.ir('2026-12-01T08:00:00');
  assert.equal(r.ponerAlDia().mesCerrado, '2026-11');
  assert.equal(r.ponerAlDia().mesCerrado, null);
  assert.equal(r.cierrePendiente()?.gastos_cent, 5000);
  r.marcarCierreVisto('2026-11');
  assert.equal(r.cierrePendiente(), null);
  // un gasto añadido tarde a noviembre cambia su total: sale de la vista, no de una copia
  r.crearMovimiento(gasto('Olvidado', 1000, '2026-11-20'));
  assert.equal(r.historial(2)[0].gastos_cent, 6000);
});

test('el balance separa lo que ya ha pasado de lo que falta por llegar', () => {
  const { r } = nuevo('2026-12-11T10:00:00');
  r.crearRecurrente({ ...nomina, desde: '2026-12' });
  r.crearMovimiento(gasto('Gasolina', 6000, '2026-12-05', 'transporte'));
  const s = r.resumenMes('2026-12');
  assert.equal(s.ahorro_cent, 179000);
  assert.equal(s.hasta_hoy.ahorro_cent, -6000);
  assert.equal(s.pendiente.ingresos_cent, 185000);
});

test('historial con meses vacíos a 0 y resumen del año', () => {
  const { r } = nuevo('2026-12-11T10:00:00');
  r.crearMovimiento(gasto('A', 100, '2026-10-01'));
  r.crearMovimiento(gasto('B', 200, '2026-12-01'));
  const h = r.historial(4);
  assert.deepEqual(h.map((x) => [x.mes, x.gastos_cent]), [['2026-09', 0], ['2026-10', 100], ['2026-11', 0], ['2026-12', 200]]);
  assert.equal(r.resumenAnio(2026).gastos_cent, 300);
});

test('compara cada categoría con su media de 12 meses', () => {
  const { r } = nuevo('2026-12-11T10:00:00');
  for (let m = 1; m <= 11; m++) r.crearMovimiento(gasto('Restaurante', 10000, `2026-${String(m).padStart(2, '0')}-10`, 'restaurantes'));
  r.crearMovimiento(gasto('Restaurante', 13500, '2026-12-10', 'restaurantes'));
  const v = r.categoriasVsMedia('2026-12').find((x) => x.categoria_id === 'restaurantes')!;
  assert.equal(v.media_12m_cent, 10000);
  assert.equal(v.variacion, 35);
});

test('buscar y sugerencias', () => {
  const { r } = nuevo();
  r.crearMovimiento(gasto('Gasolina Repsol', 6000, '2026-12-01', 'transporte'));
  r.crearMovimiento(gasto('gasolina repsol', 5500, '2026-12-08', 'transporte'));
  r.crearMovimiento(gasto('Descuento 100%', 100, '2026-12-09'));
  assert.equal(r.buscar('GASOLINA').length, 2);
  assert.equal(r.buscar('100%').length, 1);
  assert.equal(r.buscar('%').length, 1, 'el % se busca literal, no como comodín');
  const s = r.sugerencias('gasto');
  assert.equal(s[0].veces, 2);
  assert.equal(s[0].importe_cent, 5500, 'propone el último importe');
});

test('editar un movimiento y activar "se repite" lo convierte en recurrente (y se deshace de una vez)', () => {
  const { r, reloj } = nuevo('2026-12-11T10:00:00');
  const m = r.crearMovimiento(gasto('Gimnasio', 3200, '2026-12-03', 'deporte'));
  const e = r.editarMovimiento(m.id, { importe_cent: 3500 }, true);
  assert.ok(e.recurrente_id);
  assert.equal(r.recurrentes()[0].importe_cent, 3500);
  assert.equal(r.movimientosMes('2026-12').length, 1, 'no duplica el mes del propio movimiento');
  reloj.ir('2027-01-04T10:00:00');
  r.ponerAlDia();
  assert.equal(r.movimientosMes('2027-01')[0].fecha, '2027-01-03');
  r.editarMovimiento(m.id, {}, false);
  assert.equal(r.recurrentes()[0].activo, 0, 'desactivar el interruptor lo pausa');
  r.deshacer(); r.deshacer();
  assert.equal(r.recurrentes().length, 0, 'el segundo deshacer quita el recurrente que creó la edición');
  assert.equal(r.movimientosMes('2026-12')[0].importe_cent, 3200);
  assert.ok(r.comprobarLibro().ok);
});

test('cambiar un recurrente puede aplicar el cambio al movimiento de este mes', () => {
  const { r } = nuevo('2026-12-11T10:00:00');
  const rec = r.crearRecurrente({ tipo: 'gasto', nombre: 'Luz', importe_cent: 5800, categoria_id: 'suministros', dia: 8, desde: '2026-11' });
  r.cambiarRecurrente(rec.id, { importe_cent: 6100, dia: 20 }, { aEsteMes: true });
  assert.deepEqual([r.movimientosMes('2026-12')[0].importe_cent, r.movimientosMes('2026-12')[0].fecha], [6100, '2026-12-20']);
  assert.equal(r.movimientosMes('2026-11')[0].importe_cent, 5800, 'los meses anteriores no cambian');
});

test('borrar un recurrente quita la entrega de este mes que aún no ha llegado', () => {
  const { r } = nuevo('2026-12-11T10:00:00');
  const rec = r.crearRecurrente({ ...nomina, desde: '2026-11' });
  assert.equal(r.instanciaPendiente(rec.id)?.fecha, '2026-12-28');
  r.borrarRecurrente(rec.id);
  assert.deepEqual(r.ultimos(10).map((m) => m.fecha), ['2026-11-28']);
  r.deshacer();
  assert.equal(r.ultimos(10).length, 2);
});

test('coincidencias por mes, por concepto o por categoría', () => {
  const { r } = nuevo();
  r.crearMovimiento(gasto('Repsol', 5000, '2026-11-02', 'transporte'));
  r.crearMovimiento(gasto('Cepsa', 5000, '2026-12-02', 'transporte'));
  assert.deepEqual(r.coincidencias('repsol'), [{ mes: '2026-11', n: 1 }]);
  assert.equal(r.coincidencias('transporte').length, 2);
});
