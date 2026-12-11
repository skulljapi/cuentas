import { type Db, type Valor, tx, una } from './db.ts';
import { migrar } from './esquema.ts';
import { diaDe, esDia, esMes, mesDe, sumarMes, ultimoDia } from './formato.ts';

export type Tipo = 'gasto' | 'ingreso';
export type Entidad = 'movimiento' | 'recurrente';
export type Origen = 'usuario' | 'recurrente' | 'importacion' | 'deshacer';

export interface Categoria { id: string; tipo: Tipo; nombre: string; icono: string; orden: number }

export interface Movimiento {
  id: string; tipo: Tipo; nombre: string; importe_cent: number;
  categoria_id: string; fecha: string; recurrente_id: string | null;
}
export type DatosMovimiento = Omit<Movimiento, 'id' | 'recurrente_id'>;

export interface Recurrente {
  id: string; tipo: Tipo; nombre: string; importe_cent: number;
  categoria_id: string; dia: number; desde: string; activo: 0 | 1;
}
export type DatosRecurrente = Omit<Recurrente, 'id' | 'activo'> & { activo?: 0 | 1 };

export interface Totales { ingresos_cent: number; gastos_cent: number; ahorro_cent: number; n: number }
export interface ResumenMes extends Totales {
  mes: string;
  /** Lo que ya ha pasado (fecha hasta hoy). */
  hasta_hoy: Totales;
  /** Lo que falta por llegar este mes: recurrentes y movimientos con fecha futura. */
  pendiente: Totales;
}

export interface Evento {
  seq: number; id: string; operacion: string; ts: string; dispositivo: string;
  accion: 'crear' | 'cambiar' | 'borrar'; entidad: Entidad; entidad_id: string;
  antes: string | null; despues: string | null; origen: Origen; deshace: number | null;
}

type Estado = Movimiento | Recurrente;

export interface OpcionesRepositorio {
  /** Reloj inyectable para las pruebas (por defecto, la fecha real). */
  reloj?: () => Date;
  /** Generador de identificadores (por defecto, crypto.randomUUID). */
  uuid?: () => string;
}

export class ErrorDatos extends Error {}

// Normaliza una fila a un objeto con las claves siempre en el mismo orden, para
// poder guardarlo en el libro y compararlo después.
const movDe = (r: Movimiento): Movimiento => ({
  id: r.id, tipo: r.tipo, nombre: r.nombre, importe_cent: r.importe_cent,
  categoria_id: r.categoria_id, fecha: r.fecha, recurrente_id: r.recurrente_id ?? null,
});
const recDe = (r: Recurrente): Recurrente => ({
  id: r.id, tipo: r.tipo, nombre: r.nombre, importe_cent: r.importe_cent,
  categoria_id: r.categoria_id, dia: r.dia, desde: r.desde, activo: r.activo,
});
const json = (e: Estado | null) => (e ? JSON.stringify(e) : null);
const leerJson = (s: string | null) => (s ? (JSON.parse(s) as Estado) : null);

const COLS_MOV = 'id, tipo, nombre, importe_cent, categoria_id, fecha, recurrente_id';
const COLS_REC = 'id, tipo, nombre, importe_cent, categoria_id, dia, desde, activo';

export class Repositorio {
  readonly db: Db;
  private reloj: () => Date;
  private uuid: () => string;
  readonly dispositivo: string;
  /** Operación en curso: todos sus eventos comparten identificador. */
  private op: { id: string; origen: Origen } | null = null;

  constructor(db: Db, opciones: OpcionesRepositorio = {}) {
    this.db = db;
    this.reloj = opciones.reloj ?? (() => new Date());
    this.uuid = opciones.uuid ?? (() => crypto.randomUUID());
    migrar(db);
    let disp = this.ajuste('dispositivo');
    if (!disp) { disp = this.uuid(); this.fijarAjuste('dispositivo', disp); }
    this.dispositivo = disp;
  }

  // ---------------------------------------------------------------- fechas
  hoy(): string { return diaDe(this.reloj()); }
  mesActual(): string { return mesDe(this.reloj()); }

  // ---------------------------------------------------------- operaciones
  /** Varios cambios como una sola operación de un origen dado (p. ej. datos de ejemplo). */
  agrupar<T>(origen: Origen, fn: () => T): T { return this.operacion(origen, fn); }

  /** Agrupa varios cambios en una operación (se deshacen juntos) y una transacción. */
  private operacion<T>(origen: Origen, fn: () => T): T {
    if (this.op) return fn();
    return tx(this.db, () => {
      this.op = { id: this.uuid(), origen };
      try { return fn(); } finally { this.op = null; }
    });
  }

  private anotar(accion: Evento['accion'], entidad: Entidad, id: string,
    antes: Estado | null, despues: Estado | null, origen?: Origen, deshace: number | null = null) {
    if (!this.op) throw new Error('anotar fuera de una operación');
    this.db.run(
      `INSERT INTO evento (id, operacion, ts, dispositivo, accion, entidad, entidad_id, antes, despues, origen, deshace)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [this.uuid(), this.op.id, this.reloj().toISOString(), this.dispositivo, accion, entidad, id,
        json(antes), json(despues), origen ?? this.op.origen, deshace],
    );
  }

  /** Escribe el estado de una entidad en su tabla (null = borrada). */
  private aplicar(entidad: Entidad, id: string, e: Estado | null) {
    if (entidad === 'movimiento') {
      if (!e) { this.db.run('DELETE FROM movimiento WHERE id = ?', [id]); return; }
      const m = e as Movimiento;
      this.db.run(
        `INSERT INTO movimiento (${COLS_MOV}) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET tipo = excluded.tipo, nombre = excluded.nombre,
           importe_cent = excluded.importe_cent, categoria_id = excluded.categoria_id,
           fecha = excluded.fecha, recurrente_id = excluded.recurrente_id`,
        [m.id, m.tipo, m.nombre, m.importe_cent, m.categoria_id, m.fecha, m.recurrente_id],
      );
    } else {
      if (!e) { this.db.run('UPDATE recurrente SET borrado = 1 WHERE id = ?', [id]); return; }
      const r = e as Recurrente;
      this.db.run(
        `INSERT INTO recurrente (${COLS_REC}, borrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT (id) DO UPDATE SET tipo = excluded.tipo, nombre = excluded.nombre,
           importe_cent = excluded.importe_cent, categoria_id = excluded.categoria_id,
           dia = excluded.dia, desde = excluded.desde, activo = excluded.activo, borrado = 0`,
        [r.id, r.tipo, r.nombre, r.importe_cent, r.categoria_id, r.dia, r.desde, r.activo],
      );
    }
  }

  private leer(entidad: Entidad, id: string): Estado | null {
    if (entidad === 'movimiento') {
      const r = una<Movimiento>(this.db, `SELECT ${COLS_MOV} FROM movimiento WHERE id = ?`, [id]);
      return r ? movDe(r) : null;
    }
    const r = una<Recurrente>(this.db, `SELECT ${COLS_REC} FROM recurrente WHERE id = ? AND borrado = 0`, [id]);
    return r ? recDe(r) : null;
  }

  /** Cambio registrado: lee el estado anterior, aplica el nuevo y lo anota. */
  private guardar(entidad: Entidad, id: string, despues: Estado | null, origen?: Origen): void {
    const antes = this.leer(entidad, id);
    const accion = !antes ? 'crear' : !despues ? 'borrar' : 'cambiar';
    if (!antes && !despues) throw new ErrorDatos('No existe');
    if (antes && despues && json(antes) === json(despues)) return; // sin cambios
    this.aplicar(entidad, id, despues);
    this.anotar(accion, entidad, id, antes, despues, origen);
  }

  // ----------------------------------------------------------- validación
  private validar(d: { tipo: Tipo; nombre: string; importe_cent: number; categoria_id: string }) {
    if (d.tipo !== 'gasto' && d.tipo !== 'ingreso') throw new ErrorDatos('Tipo no válido');
    if (!d.nombre?.trim()) throw new ErrorDatos('Escribe un concepto');
    if (!Number.isInteger(d.importe_cent) || d.importe_cent <= 0) throw new ErrorDatos('El importe tiene que ser mayor que 0');
    const c = una<{ tipo: Tipo }>(this.db, 'SELECT tipo FROM categoria WHERE id = ?', [d.categoria_id]);
    if (!c) throw new ErrorDatos('Categoría desconocida');
    if (c.tipo !== d.tipo) throw new ErrorDatos(`La categoría no es de ${d.tipo === 'gasto' ? 'gastos' : 'ingresos'}`);
  }

  // ---------------------------------------------------------- movimientos
  crearMovimiento(d: DatosMovimiento, extra: { id?: string; recurrente_id?: string | null; origen?: Origen } = {}): Movimiento {
    this.validar(d);
    if (!esDia(d.fecha)) throw new ErrorDatos('Fecha no válida');
    const m = movDe({ ...d, nombre: d.nombre.trim(), id: extra.id ?? this.uuid(), recurrente_id: extra.recurrente_id ?? null });
    this.operacion(extra.origen ?? 'usuario', () => this.guardar('movimiento', m.id, m));
    return m;
  }

  cambiarMovimiento(id: string, cambios: Partial<DatosMovimiento>): Movimiento {
    return this.operacion('usuario', () => {
      const antes = this.leer('movimiento', id) as Movimiento | null;
      if (!antes) throw new ErrorDatos('Ese movimiento ya no existe');
      const m = movDe({ ...antes, ...cambios, id });
      m.nombre = m.nombre.trim();
      this.validar(m);
      if (!esDia(m.fecha)) throw new ErrorDatos('Fecha no válida');
      this.guardar('movimiento', id, m);
      return m;
    });
  }

  borrarMovimiento(id: string): void {
    this.operacion('usuario', () => {
      if (!this.leer('movimiento', id)) throw new ErrorDatos('Ese movimiento ya no existe');
      this.guardar('movimiento', id, null);
    });
  }

  // ---------------------------------------------------------- recurrentes
  crearRecurrente(d: DatosRecurrente, extra: { id?: string; origen?: Origen; generar?: boolean } = {}): Recurrente {
    this.validar(d);
    if (!Number.isInteger(d.dia) || d.dia < 1 || d.dia > 31) throw new ErrorDatos('Día no válido');
    if (!esMes(d.desde)) throw new ErrorDatos('Mes de inicio no válido');
    const r = recDe({ ...d, nombre: d.nombre.trim(), activo: d.activo ?? 1, id: extra.id ?? this.uuid() });
    this.operacion(extra.origen ?? 'usuario', () => {
      this.guardar('recurrente', r.id, r);
      if (extra.generar !== false) this.generarRecurrentes(r.id);
    });
    return r;
  }

  cambiarRecurrente(id: string, cambios: Partial<DatosRecurrente>, opciones: { aEsteMes?: boolean } = {}): Recurrente {
    return this.operacion('usuario', () => {
      const antes = this.leer('recurrente', id) as Recurrente | null;
      if (!antes) throw new ErrorDatos('Ese recurrente ya no existe');
      const r = recDe({ ...antes, ...cambios, id });
      r.nombre = r.nombre.trim();
      this.validar(r);
      if (!esMes(r.desde)) throw new ErrorDatos('Mes de inicio no válido');
      // Al reactivar un recurrente pausado no se rellenan los meses en que
      // estuvo en pausa: empieza a contar desde este mes.
      if (antes.activo === 0 && r.activo === 1 && r.desde < this.mesActual()) r.desde = this.mesActual();
      this.guardar('recurrente', id, r);
      // El cambio también se aplica al movimiento de este mes, si ya existe.
      const inst = opciones.aEsteMes ? this.instanciaDelMes(id) : null;
      if (inst) {
        const fecha = `${this.mesActual()}-${String(Math.min(r.dia, ultimoDia(this.mesActual()))).padStart(2, '0')}`;
        this.guardar('movimiento', inst.id, movDe({ ...inst, nombre: r.nombre, importe_cent: r.importe_cent, categoria_id: r.categoria_id, fecha }));
      }
      this.generarRecurrentes(id);
      return r;
    });
  }

  /** Movimiento de este mes generado por un recurrente. */
  instanciaDelMes(id: string): Movimiento | null {
    const m = una<Movimiento>(this.db, `SELECT ${COLS_MOV} FROM movimiento WHERE recurrente_id = ? AND mes = ? ORDER BY fecha LIMIT 1`, [id, this.mesActual()]);
    return m ? movDe(m) : null;
  }

  /** Movimiento de este mes de un recurrente que todavía no ha llegado. */
  instanciaPendiente(id: string): Movimiento | null {
    const m = this.instanciaDelMes(id);
    return m && m.fecha > this.hoy() ? m : null;
  }

  /**
   * Edición desde la hoja de un movimiento: cambia sus datos y, según el
   * interruptor "Se repite todos los meses", crea, reactiva o pausa su
   * recurrente. Todo en una operación (se deshace de una vez).
   */
  editarMovimiento(id: string, cambios: Partial<DatosMovimiento>, repetir: boolean): Movimiento {
    return this.operacion('usuario', () => {
      const m = this.cambiarMovimiento(id, cambios);
      const r = m.recurrente_id ? (this.leer('recurrente', m.recurrente_id) as Recurrente | null) : null;
      if (repetir && !(r && r.activo)) {
        if (r) this.cambiarRecurrente(r.id, { activo: 1 });
        else {
          const nuevo = this.crearRecurrente(
            { tipo: m.tipo, nombre: m.nombre, importe_cent: m.importe_cent, categoria_id: m.categoria_id, dia: Number(m.fecha.slice(8)), desde: m.fecha.slice(0, 7) },
            { generar: false });
          // este movimiento es la entrega de su mes
          this.db.run('INSERT OR IGNORE INTO recurrente_generado (recurrente_id, mes) VALUES (?, ?)', [nuevo.id, m.fecha.slice(0, 7)]);
          this.guardar('movimiento', m.id, movDe({ ...m, recurrente_id: nuevo.id }));
          this.generarRecurrentes(nuevo.id);
          return { ...m, recurrente_id: nuevo.id };
        }
      } else if (!repetir && r && r.activo) {
        this.cambiarRecurrente(r.id, { activo: 0 });
      }
      return m;
    });
  }

  borrarRecurrente(id: string): void {
    this.operacion('usuario', () => {
      if (!this.leer('recurrente', id)) throw new ErrorDatos('Ese recurrente ya no existe');
      const pendiente = this.instanciaPendiente(id);
      if (pendiente) this.guardar('movimiento', pendiente.id, null);
      this.guardar('recurrente', id, null);
    });
  }

  recurrentes(): Recurrente[] {
    return this.db.all<Recurrente>(`SELECT ${COLS_REC} FROM recurrente WHERE borrado = 0 ORDER BY activo DESC, tipo DESC, dia, nombre`).map(recDe);
  }

  /** Crea los movimientos de los recurrentes que falten hasta el mes actual. */
  private generarRecurrentes(soloId: string | null = null): number {
    const pendientes = this.db.all<{ id: string; tipo: Tipo; nombre: string; importe_cent: number; categoria_id: string; mes: string; fecha: string }>(
      `WITH RECURSIVE meses (recurrente_id, mes) AS (
         SELECT id, desde FROM recurrente
         WHERE activo = 1 AND borrado = 0 AND desde <= ? AND (? IS NULL OR id = ?)
         UNION ALL
         SELECT recurrente_id, strftime('%Y-%m', mes || '-01', '+1 month') FROM meses WHERE mes < ?
       )
       SELECT r.id, r.tipo, r.nombre, r.importe_cent, r.categoria_id, m.mes,
              m.mes || '-' || printf('%02d', min(r.dia, CAST(strftime('%d', m.mes || '-01', '+1 month', '-1 day') AS INTEGER))) AS fecha
       FROM meses m JOIN recurrente r ON r.id = m.recurrente_id
       WHERE NOT EXISTS (SELECT 1 FROM recurrente_generado g WHERE g.recurrente_id = m.recurrente_id AND g.mes = m.mes)
       ORDER BY fecha, r.nombre`,
      [this.mesActual(), soloId, soloId, this.mesActual()],
    );
    for (const p of pendientes) {
      this.db.run('INSERT INTO recurrente_generado (recurrente_id, mes) VALUES (?, ?)', [p.id, p.mes]);
      const m = movDe({ id: this.uuid(), tipo: p.tipo, nombre: p.nombre, importe_cent: p.importe_cent,
        categoria_id: p.categoria_id, fecha: p.fecha, recurrente_id: p.id });
      this.guardar('movimiento', m.id, m, 'recurrente');
    }
    return pendientes.length;
  }

  /**
   * Se llama al abrir la app y al volver a ella: genera los recurrentes del mes
   * y cierra los meses terminados. Devuelve el último mes recién cerrado, para
   * enseñar su resumen.
   */
  ponerAlDia(): { generados: number; mesCerrado: string | null } {
    return this.operacion('recurrente', () => {
      const generados = this.generarRecurrentes();
      const nuevos = this.db.all<{ mes: string }>(
        `SELECT mes FROM v_totales_mes WHERE mes < ? AND mes NOT IN (SELECT mes FROM cierre_mes) ORDER BY mes`,
        [this.mesActual()],
      );
      for (const { mes } of nuevos) {
        this.db.run('INSERT INTO cierre_mes (mes, cerrado_en, visto) VALUES (?, ?, 0)', [mes, this.reloj().toISOString()]);
      }
      return { generados, mesCerrado: nuevos.at(-1)?.mes ?? null };
    });
  }

  marcarCierreVisto(mes: string): void {
    this.db.run('UPDATE cierre_mes SET visto = 1 WHERE mes = ?', [mes]);
  }

  /** Último mes cerrado cuyo resumen aún no se ha enseñado. */
  cierrePendiente(): (Totales & { mes: string }) | null {
    return una<Totales & { mes: string }>(this.db,
      `SELECT c.mes, t.ingresos_cent, t.gastos_cent, t.ahorro_cent, t.n
       FROM cierre_mes c JOIN v_totales_mes t USING (mes)
       WHERE c.visto = 0 ORDER BY c.mes DESC LIMIT 1`) ?? null;
  }

  // -------------------------------------------------------------- deshacer
  /** Descripción de lo que se desharía, o null si no hay nada. */
  queDeshacer(): { operacion: string; accion: string; entidad: Entidad; nombre: string } | null {
    const e = this.ultimaOperacionUsuario();
    if (!e) return null;
    const estado = leerJson(e.despues) ?? leerJson(e.antes);
    return { operacion: e.operacion, accion: e.accion, entidad: e.entidad, nombre: (estado as Movimiento | null)?.nombre ?? '' };
  }

  private ultimaOperacionUsuario(): Evento | undefined {
    return una<Evento>(this.db,
      `SELECT * FROM evento e
       WHERE origen = 'usuario' AND NOT EXISTS (SELECT 1 FROM evento d WHERE d.deshace = e.seq)
       ORDER BY seq DESC LIMIT 1`);
  }

  /** Deshace la última operación del usuario (y lo que generó). */
  deshacer(): boolean {
    const ultima = this.ultimaOperacionUsuario();
    if (!ultima) return false;
    this.operacion('deshacer', () => {
      const eventos = this.db.all<Evento>('SELECT * FROM evento WHERE operacion = ? ORDER BY seq DESC', [ultima.operacion]);
      for (const e of eventos) {
        const actual = this.leer(e.entidad, e.entidad_id);
        if (json(actual) !== e.despues) {
          throw new ErrorDatos('No se puede deshacer: ese dato ha cambiado después');
        }
        const objetivo = leerJson(e.antes);
        this.aplicar(e.entidad, e.entidad_id, objetivo);
        const accion = !actual ? 'crear' : !objetivo ? 'borrar' : 'cambiar';
        this.anotar(accion, e.entidad, e.entidad_id, actual, objetivo, 'deshacer', e.seq);
      }
    });
    return true;
  }

  /** Todos los cambios de un movimiento o recurrente, del más reciente al más antiguo. */
  historialDe(entidad: Entidad, id: string): Evento[] {
    return this.db.all<Evento>('SELECT * FROM evento WHERE entidad = ? AND entidad_id = ? ORDER BY seq DESC', [entidad, id]);
  }

  /**
   * Comprobación de integridad: reproduce el libro de eventos desde cero y lo
   * compara con las tablas. Si coinciden, el libro está completo.
   */
  comprobarLibro(): { ok: boolean; diferencias: string[] } {
    const estado = new Map<string, string | null>();
    for (const e of this.db.all<Pick<Evento, 'entidad' | 'entidad_id' | 'despues'>>('SELECT entidad, entidad_id, despues FROM evento ORDER BY seq')) {
      estado.set(`${e.entidad}|${e.entidad_id}`, e.despues);
    }
    const tablas = new Map<string, string>();
    for (const m of this.db.all<Movimiento>(`SELECT ${COLS_MOV} FROM movimiento`)) tablas.set(`movimiento|${m.id}`, json(movDe(m))!);
    for (const r of this.db.all<Recurrente>(`SELECT ${COLS_REC} FROM recurrente WHERE borrado = 0`)) tablas.set(`recurrente|${r.id}`, json(recDe(r))!);
    const diferencias: string[] = [];
    for (const [k, v] of estado) if ((tablas.get(k) ?? null) !== v) diferencias.push(k);
    for (const k of tablas.keys()) if (!estado.has(k)) diferencias.push(k);
    return { ok: diferencias.length === 0, diferencias };
  }

  // --------------------------------------------------------------- consultas
  categorias(tipo?: Tipo): Categoria[] {
    return this.db.all<Categoria>(
      'SELECT id, tipo, nombre, icono, orden FROM categoria WHERE ? IS NULL OR tipo = ? ORDER BY orden',
      [tipo ?? null, tipo ?? null]);
  }

  /** Últimos movimientos; con `hasta`, solo los de esa fecha o anteriores. */
  ultimos(n = 5, hasta: string | null = null): Movimiento[] {
    return this.db.all<Movimiento>(
      `SELECT ${COLS_MOV} FROM movimiento WHERE ? IS NULL OR fecha <= ? ORDER BY fecha DESC, rowid DESC LIMIT ?`,
      [hasta, hasta, n]).map(movDe);
  }

  estadisticas(): { movimientos: number; recurrentes: number; eventos: number; primer_mes: string | null } {
    return una(this.db,
      `SELECT (SELECT count(*) FROM movimiento) AS movimientos,
              (SELECT count(*) FROM recurrente WHERE borrado = 0) AS recurrentes,
              (SELECT count(*) FROM evento) AS eventos,
              (SELECT min(mes) FROM movimiento) AS primer_mes`)!;
  }

  /** Totales de todos los meses con movimientos. */
  totalesMeses(): (Totales & { mes: string })[] {
    return this.db.all('SELECT mes, ingresos_cent, gastos_cent, ahorro_cent, n FROM v_totales_mes ORDER BY mes DESC');
  }

  /** Cuántos movimientos de cada mes coinciden con el texto (concepto o categoría). */
  coincidencias(texto: string): { mes: string; n: number }[] {
    const t = texto.trim().replace(/[\\%_]/g, (c) => '\\' + c);
    if (!t) return [];
    return this.db.all(
      `SELECT m.mes, count(*) AS n FROM movimiento m JOIN categoria c ON c.id = m.categoria_id
       WHERE m.nombre LIKE '%' || ? || '%' ESCAPE '\\' OR c.nombre LIKE '%' || ? || '%' ESCAPE '\\'
       GROUP BY m.mes`, [t, t]);
  }

  movimientosMes(mes: string): Movimiento[] {
    return this.db.all<Movimiento>(`SELECT ${COLS_MOV} FROM movimiento WHERE mes = ? ORDER BY fecha DESC, rowid DESC`, [mes]).map(movDe);
  }

  buscar(texto: string, limite = 100): Movimiento[] {
    const t = texto.trim().replace(/[\\%_]/g, (c) => '\\' + c);
    if (!t) return [];
    return this.db.all<Movimiento>(
      `SELECT ${COLS_MOV} FROM movimiento WHERE nombre LIKE '%' || ? || '%' ESCAPE '\\' ORDER BY fecha DESC LIMIT ?`,
      [t, limite]).map(movDe);
  }

  /** Conceptos ya usados, los más frecuentes primero, con su última categoría e importe. */
  sugerencias(tipo: Tipo, limite = 20): { nombre: string; categoria_id: string; importe_cent: number; veces: number }[] {
    return this.db.all(
      `SELECT nombre, categoria_id, importe_cent, veces FROM (
         SELECT nombre, categoria_id, importe_cent,
                count(*) OVER (PARTITION BY lower(nombre)) AS veces,
                row_number() OVER (PARTITION BY lower(nombre) ORDER BY fecha DESC, rowid DESC) AS orden
         FROM movimiento WHERE tipo = ?)
       WHERE orden = 1 ORDER BY veces DESC, nombre LIMIT ?`, [tipo, limite]);
  }

  /** Totales del mes, separando lo que ya ha pasado de lo que falta por llegar. */
  resumenMes(mes: string): ResumenMes {
    const hoy = this.hoy();
    const fila = una<Record<string, number>>(this.db,
      `SELECT
         coalesce(sum(CASE WHEN tipo = 'ingreso' THEN importe_cent END), 0) AS ing,
         coalesce(sum(CASE WHEN tipo = 'gasto'   THEN importe_cent END), 0) AS gas,
         count(*) AS n,
         coalesce(sum(CASE WHEN tipo = 'ingreso' AND fecha <= ? THEN importe_cent END), 0) AS ing_hoy,
         coalesce(sum(CASE WHEN tipo = 'gasto'   AND fecha <= ? THEN importe_cent END), 0) AS gas_hoy,
         count(CASE WHEN fecha <= ? THEN 1 END) AS n_hoy
       FROM movimiento WHERE mes = ?`, [hoy, hoy, hoy, mes])!;
    const t = (i: number, g: number, n: number): Totales => ({ ingresos_cent: i, gastos_cent: g, ahorro_cent: i - g, n });
    return {
      mes,
      ...t(fila.ing, fila.gas, fila.n),
      hasta_hoy: t(fila.ing_hoy, fila.gas_hoy, fila.n_hoy),
      pendiente: t(fila.ing - fila.ing_hoy, fila.gas - fila.gas_hoy, fila.n - fila.n_hoy),
    };
  }

  /** Totales de los últimos n meses, con los meses vacíos a 0. */
  historial(meses = 12): (Totales & { mes: string })[] {
    const fin = this.mesActual(), ini = sumarMes(fin, -(meses - 1));
    return this.db.all(
      `WITH RECURSIVE m (mes) AS (SELECT ? UNION ALL SELECT strftime('%Y-%m', mes || '-01', '+1 month') FROM m WHERE mes < ?)
       SELECT m.mes, coalesce(t.ingresos_cent, 0) AS ingresos_cent, coalesce(t.gastos_cent, 0) AS gastos_cent,
              coalesce(t.ahorro_cent, 0) AS ahorro_cent, coalesce(t.n, 0) AS n
       FROM m LEFT JOIN v_totales_mes t USING (mes) ORDER BY m.mes`, [ini, fin]);
  }

  resumenAnio(anio: number): Totales {
    return una<Totales>(this.db,
      `SELECT coalesce(sum(ingresos_cent), 0) AS ingresos_cent, coalesce(sum(gastos_cent), 0) AS gastos_cent,
              coalesce(sum(ahorro_cent), 0) AS ahorro_cent, coalesce(sum(n), 0) AS n
       FROM v_totales_mes WHERE substr(mes, 1, 4) = ?`, [String(anio)])!;
  }

  /** Meses con movimientos, del más reciente al más antiguo. */
  meses(): string[] {
    return this.db.all<{ mes: string }>('SELECT DISTINCT mes FROM movimiento ORDER BY mes DESC').map((r) => r.mes);
  }

  gastoPorCategoria(mes: string): (Categoria & { gasto_cent: number; n: number })[] {
    return this.db.all(
      `SELECT c.id, c.tipo, c.nombre, c.icono, c.orden, g.gasto_cent, g.n
       FROM v_gasto_categoria_mes g JOIN categoria c ON c.id = g.categoria_id
       WHERE g.mes = ? ORDER BY g.gasto_cent DESC`, [mes]);
  }

  /**
   * Categorías del mes comparadas con su media de los 12 meses anteriores.
   * Solo cuenta categorías con al menos 3 meses de historia.
   */
  categoriasVsMedia(mes: string): { categoria_id: string; nombre: string; gasto_cent: number; media_12m_cent: number; variacion: number | null }[] {
    return this.db.all(
      `SELECT v.categoria_id, c.nombre, v.gasto_cent, v.media_12m_cent,
              CASE WHEN v.media_12m_cent > 0 THEN round(100.0 * (v.gasto_cent - v.media_12m_cent) / v.media_12m_cent, 1) END AS variacion
       FROM v_categoria_vs_media v JOIN categoria c ON c.id = v.categoria_id
       WHERE v.mes = ? AND v.meses_previos >= 3 AND (v.gasto_cent > 0 OR v.media_12m_cent > 0)
       ORDER BY abs(v.gasto_cent - v.media_12m_cent) DESC`, [mes]);
  }

  // ---------------------------------------------------------------- ajustes
  ajuste(clave: string): string | null {
    return una<{ valor: string | null }>(this.db, 'SELECT valor FROM ajuste WHERE clave = ?', [clave])?.valor ?? null;
  }
  fijarAjuste(clave: string, valor: Valor): void {
    this.db.run('INSERT INTO ajuste (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor',
      [clave, valor === null ? null : String(valor)]);
  }

  vacio(): boolean {
    return !una(this.db, 'SELECT 1 FROM movimiento UNION ALL SELECT 1 FROM recurrente LIMIT 1');
  }
}
