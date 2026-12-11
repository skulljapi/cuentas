import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statSync, rmSync } from 'node:fs';
import { dbNode, relojFijo } from './dbNode.ts';
import { Repositorio } from '../src/datos/repositorio.ts';
import { sumarMes } from '../src/datos/formato.ts';
import { tx } from '../src/datos/db.ts';

// 10 años con 150 movimientos al mes: tamaño del archivo y velocidad de las consultas.
test('10 años de datos: tamaño y velocidad', () => {
  const ruta = '/tmp/cuentas-volumen.sqlite';
  rmSync(ruta, { force: true });
  const db = dbNode(ruta);
  const r = new Repositorio(db, { reloj: relojFijo('2026-12-11T10:00:00') });
  const cats = ['comida', 'transporte', 'ocio', 'restaurantes', 'compras', 'casa'];
  const nombres = ['Mercadona', 'Gasolina Repsol', 'Cine', 'Bar Manolo', 'Amazon', 'Ferretería'];
  let mes = '2017-01', n = 0;
  tx(db, () => { while (mes <= '2026-12') {
    for (let i = 0; i < 150; i++) {
      const k = (i * 7 + n) % cats.length;
      r.crearMovimiento({ tipo: 'gasto', nombre: nombres[k], importe_cent: 100 + ((i * 3797 + n) % 9000), categoria_id: cats[k], fecha: `${mes}-${String((i % 28) + 1).padStart(2, '0')}` });
      n++;
    }
    mes = sumarMes(mes, 1);
  } });
  db.exec('VACUUM');
  const mb = statSync(ruta).size / 1024 / 1024;
  const t = (fn: () => unknown) => { const a = performance.now(); fn(); return performance.now() - a; };
  const tiempos = {
    resumenMes: t(() => r.resumenMes('2026-12')),
    historial12: t(() => r.historial(12)),
    movimientosMes: t(() => r.movimientosMes('2020-06')),
    buscar: t(() => r.buscar('repsol')),
    vsMedia: t(() => r.categoriasVsMedia('2026-12')),
    sugerencias: t(() => r.sugerencias('gasto')),
  };
  console.log(`  ${n} movimientos, ${mb.toFixed(1)} MB (${(mb / 10).toFixed(2)} MB/año)`);
  for (const [k, v] of Object.entries(tiempos)) console.log(`  ${k}: ${v.toFixed(1)} ms`);
  assert.ok(mb < 15);
  assert.ok(Object.values(tiempos).every((v) => v < 200));
  db.cerrar();
});
