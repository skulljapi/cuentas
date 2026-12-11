import { type Db, tx, una } from './db.ts';

// Cada migración lleva un número. La versión aplicada se guarda en
// PRAGMA user_version, dentro del propio archivo .sqlite. Al abrir la app (o al
// restaurar una copia antigua) se aplican, en orden y en una sola transacción,
// las que falten. Una migración publicada no se edita nunca: los cambios van en
// una nueva.

export interface Migracion { version: number; descripcion: string; sql: string }

// Categorías de la v1, con los mismos identificadores para que la importación
// sea directa.
const CATEGORIAS: [string, 'gasto' | 'ingreso', string, string][] = [
  ['casa', 'gasto', 'Casa', 'home'], ['comida', 'gasto', 'Comida', 'cart'],
  ['transporte', 'gasto', 'Transporte', 'car'], ['suministros', 'gasto', 'Luz, agua, gas', 'flash'],
  ['ocio', 'gasto', 'Ocio', 'game-controller'], ['restaurantes', 'gasto', 'Restaurantes', 'restaurant'],
  ['salud', 'gasto', 'Salud', 'medkit'], ['compras', 'gasto', 'Compras', 'bag-handle'],
  ['suscripciones', 'gasto', 'Suscripciones', 'tv'], ['deporte', 'gasto', 'Deporte', 'football'],
  ['otros_g', 'gasto', 'Otros', 'ellipsis-horizontal'],
  ['nomina', 'ingreso', 'Nómina', 'briefcase'], ['extra', 'ingreso', 'Extra', 'sparkles'],
  ['ventas', 'ingreso', 'Ventas', 'pricetag'], ['regalos', 'ingreso', 'Regalos', 'gift'],
  ['devoluciones', 'ingreso', 'Devoluciones', 'return-down-back'], ['otros_i', 'ingreso', 'Otros', 'ellipsis-horizontal'],
];
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const insertCategorias = CATEGORIAS
  .map(([id, tipo, nombre, icono], i) => `(${lit(id)}, ${lit(tipo)}, ${lit(nombre)}, ${lit(icono)}, ${i})`)
  .join(',\n  ');

const MES = `GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]'`;

export const MIGRACIONES: Migracion[] = [
  {
    version: 1,
    descripcion: 'Esquema inicial: categorías, movimientos, recurrentes, cierres y libro de eventos',
    sql: `
CREATE TABLE categoria (
  id      TEXT PRIMARY KEY,
  tipo    TEXT NOT NULL CHECK (tipo IN ('gasto','ingreso')),
  nombre  TEXT NOT NULL,
  icono   TEXT NOT NULL,
  orden   INTEGER NOT NULL
) STRICT;

INSERT INTO categoria (id, tipo, nombre, icono, orden) VALUES
  ${insertCategorias};

CREATE TABLE recurrente (
  id            TEXT PRIMARY KEY,
  tipo          TEXT NOT NULL CHECK (tipo IN ('gasto','ingreso')),
  nombre        TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
  importe_cent  INTEGER NOT NULL CHECK (importe_cent > 0),
  categoria_id  TEXT NOT NULL REFERENCES categoria(id),
  dia           INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31),
  desde         TEXT NOT NULL CHECK (desde ${MES}),
  activo        INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
  -- Un recurrente borrado se queda marcado, no se elimina: así, si deshaces el
  -- borrado, no vuelve a generar los meses que ya generó.
  borrado       INTEGER NOT NULL DEFAULT 0 CHECK (borrado IN (0,1))
) STRICT;

CREATE TABLE movimiento (
  id            TEXT PRIMARY KEY,
  tipo          TEXT NOT NULL CHECK (tipo IN ('gasto','ingreso')),
  nombre        TEXT NOT NULL CHECK (length(trim(nombre)) > 0),
  importe_cent  INTEGER NOT NULL CHECK (importe_cent > 0),
  categoria_id  TEXT NOT NULL REFERENCES categoria(id),
  fecha         TEXT NOT NULL CHECK (date(fecha) IS fecha),
  mes           TEXT GENERATED ALWAYS AS (substr(fecha, 1, 7)) VIRTUAL,
  recurrente_id TEXT REFERENCES recurrente(id)
) STRICT;
CREATE INDEX ix_movimiento_fecha  ON movimiento (fecha);
CREATE INDEX ix_movimiento_mes    ON movimiento (mes, tipo, categoria_id, importe_cent);
CREATE INDEX ix_movimiento_nombre ON movimiento (nombre COLLATE NOCASE);

-- Qué meses ya generó cada recurrente. Si borras un movimiento generado, no
-- vuelve a aparecer.
CREATE TABLE recurrente_generado (
  recurrente_id TEXT NOT NULL REFERENCES recurrente(id),
  mes           TEXT NOT NULL CHECK (mes ${MES}),
  PRIMARY KEY (recurrente_id, mes)
) STRICT, WITHOUT ROWID;

-- Meses cerrados. Los totales no se copian aquí: salen siempre de la vista
-- v_totales_mes, así nunca quedan desfasados.
CREATE TABLE cierre_mes (
  mes         TEXT PRIMARY KEY CHECK (mes ${MES}),
  cerrado_en  TEXT NOT NULL,
  visto       INTEGER NOT NULL DEFAULT 0 CHECK (visto IN (0,1))
) STRICT;

-- Libro de eventos: cada alta, cambio o borrado queda anotado con el estado de
-- antes y el de después. Solo se añaden filas, nunca se modifican. Sirve para
-- deshacer, para ver el historial de cambios y, en la fase 3, para sincronizar.
CREATE TABLE evento (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  id           TEXT NOT NULL UNIQUE,
  -- Una acción del usuario puede generar varios eventos (crear un recurrente y
  -- su movimiento de este mes). Deshacer revierte la operación entera.
  operacion    TEXT NOT NULL,
  ts           TEXT NOT NULL,
  dispositivo  TEXT NOT NULL,
  accion       TEXT NOT NULL CHECK (accion IN ('crear','cambiar','borrar')),
  entidad      TEXT NOT NULL CHECK (entidad IN ('movimiento','recurrente')),
  entidad_id   TEXT NOT NULL,
  antes        TEXT CHECK (antes IS NULL OR json_valid(antes)),
  despues      TEXT CHECK (despues IS NULL OR json_valid(despues)),
  origen       TEXT NOT NULL CHECK (origen IN ('usuario','recurrente','importacion','deshacer')),
  deshace      INTEGER REFERENCES evento(seq)
) STRICT;
CREATE INDEX ix_evento_entidad  ON evento (entidad, entidad_id, seq);
CREATE INDEX ix_evento_operacion ON evento (operacion);
CREATE INDEX ix_evento_deshace  ON evento (deshace) WHERE deshace IS NOT NULL;

CREATE TRIGGER evento_no_se_modifica BEFORE UPDATE ON evento
BEGIN SELECT RAISE(ABORT, 'El libro de eventos no se puede modificar'); END;
CREATE TRIGGER evento_no_se_borra BEFORE DELETE ON evento
BEGIN SELECT RAISE(ABORT, 'El libro de eventos no se puede borrar'); END;

CREATE TABLE ajuste (
  clave  TEXT PRIMARY KEY,
  valor  TEXT
) STRICT;

-- ---------- Vistas de análisis ----------

CREATE VIEW v_totales_mes AS
SELECT mes,
       sum(CASE WHEN tipo = 'ingreso' THEN importe_cent ELSE 0 END)  AS ingresos_cent,
       sum(CASE WHEN tipo = 'gasto'   THEN importe_cent ELSE 0 END)  AS gastos_cent,
       sum(CASE WHEN tipo = 'ingreso' THEN importe_cent ELSE -importe_cent END) AS ahorro_cent,
       count(*) AS n
FROM movimiento
GROUP BY mes;

CREATE VIEW v_gasto_categoria_mes AS
SELECT mes, categoria_id, sum(importe_cent) AS gasto_cent, count(*) AS n
FROM movimiento
WHERE tipo = 'gasto'
GROUP BY mes, categoria_id;

-- Gasto de cada categoría frente a su media de los 12 meses anteriores.
-- Rejilla completa de meses x categorías para que los meses sin gasto cuenten
-- como 0 en la media.
CREATE VIEW v_categoria_vs_media AS
WITH RECURSIVE rango(mes) AS (
  SELECT min(mes) FROM movimiento HAVING min(mes) IS NOT NULL
  UNION ALL
  SELECT strftime('%Y-%m', mes || '-01', '+1 month') FROM rango
  WHERE mes < (SELECT max(mes) FROM movimiento)
),
rejilla AS (
  SELECT r.mes, c.id AS categoria_id, coalesce(g.gasto_cent, 0) AS gasto_cent
  FROM rango r
  CROSS JOIN categoria c
  LEFT JOIN v_gasto_categoria_mes g ON g.mes = r.mes AND g.categoria_id = c.id
  WHERE c.tipo = 'gasto'
)
SELECT mes, categoria_id, gasto_cent,
       CAST(round(avg(gasto_cent) OVER doce) AS INTEGER) AS media_12m_cent,
       count(*) OVER doce AS meses_previos
FROM rejilla
WINDOW doce AS (PARTITION BY categoria_id ORDER BY mes ROWS BETWEEN 12 PRECEDING AND 1 PRECEDING);
`,
  },
];

export const VERSION_ESQUEMA = MIGRACIONES.at(-1)!.version;

export function versionDe(db: Db): number {
  return una<{ user_version: number }>(db, 'PRAGMA user_version')!.user_version;
}

/** Aplica las migraciones que falten. Devuelve la lista de versiones aplicadas. */
export function migrar(db: Db, migraciones: Migracion[] = MIGRACIONES): number[] {
  db.exec('PRAGMA foreign_keys = ON');
  const actual = versionDe(db);
  const ultima = migraciones.at(-1)!.version;
  if (actual > ultima) {
    throw new Error(`Esta copia es de una versión más nueva de la app (esquema ${actual}). Actualiza la app antes de abrirla.`);
  }
  const pendientes = migraciones.filter((m) => m.version > actual);
  if (!pendientes.length) return [];
  tx(db, () => {
    for (const m of pendientes) {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
    }
    const fallos = db.all<{ parent: string }>('PRAGMA foreign_key_check');
    if (fallos.length) throw new Error(`Migración incorrecta: ${fallos.length} referencias rotas`);
  });
  return pendientes.map((m) => m.version);
}
