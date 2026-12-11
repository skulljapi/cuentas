// Fechas como texto ISO en hora local ('2026-12-11', '2026-12') e importes en
// céntimos enteros: 12,50 € se guarda como 1250. Así no hay errores de redondeo
// al sumar (0,1 + 0,2 no da 0,3 con decimales de JavaScript).

const pad = (n: number) => String(n).padStart(2, '0');

export const diaDe = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const mesDe = (d: Date) => diaDe(d).slice(0, 7);

export function sumarMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

export function ultimoDia(mes: string): number {
  const [a, m] = mes.split('-').map(Number);
  return new Date(a, m, 0).getDate();
}

export const esMes = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function esDia(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [a, m, d] = s.split('-').map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= ultimoDia(`${a}-${pad(m)}`);
}

/** Convierte euros (número o texto con coma o punto decimal) a céntimos. */
export function aCentimos(euros: number | string): number {
  let n: number;
  if (typeof euros === 'number') n = euros;
  else {
    let t = euros.replace(/[€\s]/g, '');
    // "1.234,56" -> "1234.56"; "12,5" -> "12.5"; "12.50" se deja igual
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    n = Number(t);
  }
  if (!Number.isFinite(n)) throw new Error('Importe no válido');
  return Math.round(n * 100);
}

const fmt = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', useGrouping: 'always' } as Intl.NumberFormatOptions);
export const euros = (cent: number) => fmt.format(cent / 100);
