import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dbNode } from './dbNode.ts';
import { MIGRACIONES, migrar, versionDe, VERSION_ESQUEMA } from '../src/datos/esquema.ts';

test('crea el esquema desde cero y deja la versión', () => {
  const db = dbNode();
  assert.deepEqual(migrar(db), [1]);
  assert.equal(versionDe(db), VERSION_ESQUEMA);
  assert.equal(db.all('SELECT * FROM categoria').length, 17);
});

test('volver a migrar no hace nada', () => {
  const db = dbNode();
  migrar(db);
  assert.deepEqual(migrar(db), []);
});

test('aplica solo las migraciones que faltan, en orden', () => {
  const db = dbNode();
  migrar(db);
  const extra = [...MIGRACIONES, { version: 2, descripcion: 'prueba', sql: 'ALTER TABLE movimiento ADD COLUMN nota TEXT;' }];
  assert.deepEqual(migrar(db, extra), [2]);
  assert.equal(versionDe(db), 2);
  assert.ok(db.all<{ name: string }>('PRAGMA table_info(movimiento)').some((c) => c.name === 'nota'));
});

test('una migración que falla no deja nada a medias', () => {
  const db = dbNode();
  migrar(db);
  const mala = [...MIGRACIONES, { version: 2, descripcion: 'mala', sql: 'CREATE TABLE x (a); ESTO NO ES SQL;' }];
  assert.throws(() => migrar(db, mala));
  assert.equal(versionDe(db), 1);
  assert.equal(db.all("SELECT name FROM sqlite_master WHERE name = 'x'").length, 0);
});

test('rechaza una copia de una versión más nueva', () => {
  const db = dbNode();
  migrar(db);
  db.exec('PRAGMA user_version = 99');
  assert.throws(() => migrar(db), /versión más nueva/);
});

test('la base de datos rechaza datos imposibles', () => {
  const db = dbNode();
  migrar(db);
  const ins = (fecha: string, cent: number, cat = 'comida') => db.run(
    `INSERT INTO movimiento (id, tipo, nombre, importe_cent, categoria_id, fecha) VALUES (?, 'gasto', 'x', ?, ?, ?)`,
    [crypto.randomUUID(), cent, cat, fecha]);
  ins('2026-12-11', 100);
  assert.throws(() => ins('2026-02-30', 100), /CHECK/);
  assert.throws(() => ins('11/12/2026', 100), /CHECK/);
  assert.throws(() => ins('2026-12-11', 0), /CHECK/);
  assert.throws(() => ins('2026-12-11', 12.5), /cannot store REAL value in INTEGER column|CHECK|datatype/i);
  assert.throws(() => ins('2026-12-11', 100, 'no-existe'), /FOREIGN KEY/);
});

test('el libro de eventos no se puede modificar ni borrar', () => {
  const db = dbNode();
  migrar(db);
  db.run(`INSERT INTO evento (id, operacion, ts, dispositivo, accion, entidad, entidad_id, despues, origen)
          VALUES ('e1', 'o1', '2026-12-11', 'd', 'crear', 'movimiento', 'm1', '{}', 'usuario')`);
  assert.throws(() => db.run("UPDATE evento SET origen = 'deshacer'"), /no se puede modificar/);
  assert.throws(() => db.run('DELETE FROM evento'), /no se puede borrar/);
});
