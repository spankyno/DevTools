import { tr } from '../../i18n/core';
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MES_ES = [
  tr('enero'),
  tr('febrero'),
  tr('marzo'),
  tr('abril'),
  tr('mayo'),
  tr('junio'),
  tr('julio'),
  tr('agosto'),
  tr('septiembre'),
  tr('octubre'),
  tr('noviembre'),
  tr('diciembre'),
];
const DIA_ES = [tr('domingo'), tr('lunes'), tr('martes'), tr('miércoles'), tr('jueves'), tr('viernes'), tr('sábado')];

const ALIASES: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

export type CronSpec = {
  raw: string[];
  minutes: number[];
  hours: number[];
  days: number[];
  months: number[];
  dows: number[];
  domRestricted: boolean;
  dowRestricted: boolean;
};

function parseField(raw: string, min: number, max: number, names: string[] | null, nameBase: number, label: string): number[] {
  const set = new Set<number>();
  const val = (t: string): number => {
    if (names) {
      const i = names.indexOf(t.toUpperCase());
      if (i !== -1) return i + nameBase;
    }
    if (!/^\d+$/.test(t)) throw new Error(tr('Valor no válido en {0}: «{1}»', label, t));
    return Number(t);
  };
  for (const part of raw.replace('?', '*').split(',')) {
    if (!part) throw new Error(tr('Lista vacía en {0}', label));
    const [range, stepStr, extra] = part.split('/');
    if (extra !== undefined) throw new Error(tr('Demasiadas «/» en {0}: «{1}»', label, part));
    const step = stepStr === undefined ? 1 : val(stepStr);
    if (step < 1) throw new Error(tr('El paso en {0} debe ser 1 o mayor', label));
    let lo: number, hi: number;
    if (range === '*') {
      lo = min;
      hi = max;
    } else if (range.includes('-')) {
      const [a, b] = range.split('-');
      lo = val(a);
      hi = val(b);
    } else {
      lo = val(range);
      hi = stepStr === undefined ? lo : max;
    }
    if (lo < min || hi > max || lo > hi) throw new Error(tr('Fuera de rango en {0}: «{1}» (permitido {2}-{3})', label, part, min, max));
    for (let v = lo; v <= hi; v += step) set.add(v);
  }
  return [...set].sort((a, b) => a - b);
}

export function parseCron(expr: string): CronSpec {
  const e = expr.trim();
  const full = ALIASES[e.toLowerCase()] ?? e;
  const f = full.split(/\s+/);
  if (f.length !== 5) throw new Error(tr('Una expresión cron estándar tiene 5 campos: minuto hora día-mes mes día-semana.'));
  const dows = parseField(f[4], 0, 7, DOWS, 0, tr('día de la semana')).map((d) => d % 7);
  return {
    raw: f,
    minutes: parseField(f[0], 0, 59, null, 0, tr('minuto')),
    hours: parseField(f[1], 0, 23, null, 0, tr('hora')),
    days: parseField(f[2], 1, 31, null, 0, tr('día del mes')),
    months: parseField(f[3], 1, 12, MONTHS, 1, 'mes'),
    dows: [...new Set(dows)].sort((a, b) => a - b),
    domRestricted: !f[2].startsWith('*') && f[2] !== '?',
    dowRestricted: !f[4].startsWith('*') && f[4] !== '?',
  };
}

export function nextRuns(spec: CronSpec, from: Date, count: number, utc: boolean): Date[] {
  const out: Date[] = [];
  const y0 = utc ? from.getUTCFullYear() : from.getFullYear();
  const m0 = utc ? from.getUTCMonth() : from.getMonth();
  const d0 = utc ? from.getUTCDate() : from.getDate();
  for (let off = 0; off < 366 * 8 && out.length < count; off++) {
    const day = utc ? new Date(Date.UTC(y0, m0, d0 + off)) : new Date(y0, m0, d0 + off);
    const y = utc ? day.getUTCFullYear() : day.getFullYear();
    const mo = utc ? day.getUTCMonth() : day.getMonth();
    const dom = utc ? day.getUTCDate() : day.getDate();
    const dow = utc ? day.getUTCDay() : day.getDay();
    if (!spec.months.includes(mo + 1)) continue;
    const domOk = spec.days.includes(dom),
      dowOk = spec.dows.includes(dow);
    const dayOk = spec.domRestricted && spec.dowRestricted ? domOk || dowOk : domOk && dowOk;
    if (!dayOk) continue;
    for (const h of spec.hours)
      for (const mi of spec.minutes) {
        const t = utc ? new Date(Date.UTC(y, mo, dom, h, mi)) : new Date(y, mo, dom, h, mi);
        if (t.getTime() > from.getTime()) {
          out.push(t);
          if (out.length >= count) return out;
        }
      }
  }
  return out;
}

const pad = (n: number | string) => String(n).padStart(2, '0');
const isNum = (s: string) => /^\d+$/.test(s);
const dowName = (t: string) => DIA_ES[(isNum(t) ? Number(t) : DOWS.indexOf(t.toUpperCase())) % 7];
const monName = (t: string) => MES_ES[(isNum(t) ? Number(t) : MONTHS.indexOf(t.toUpperCase()) + 1) - 1];
const joinEs = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`);

function describeTime(min: string, hour: string): string {
  if (min === '*' && hour === '*') return tr('Cada minuto');
  if (/^\*\/\d+$/.test(min) && hour === '*') return tr('Cada {0} minutos', min.slice(2));
  if (isNum(min) && isNum(hour)) return tr('A las {0}:{1}', pad(hour), pad(min));
  if (isNum(min) && hour === '*') return tr('En el minuto {0} de cada hora', min);
  if (isNum(min) && /^\*\/\d+$/.test(hour)) return tr('En el minuto {0}, cada {1} horas', min, hour.slice(2));
  if (isNum(min) && /^\d+-\d+$/.test(hour)) {
    const [a, b] = hour.split('-');
    return tr('Al minuto {0} de cada hora, de {1}:00 a {2}:59', min, pad(a), pad(b));
  }
  if (isNum(min) && /^\d+(,\d+)+$/.test(hour)) return tr('A las {0}', joinEs(hour.split(',').map((h) => `${pad(h)}:${pad(min)}`)));
  if (/^\*\/\d+$/.test(min) && /^\d+-\d+$/.test(hour)) {
    const [a, b] = hour.split('-');
    return tr('Cada {0} minutos, de {1}:00 a {2}:59', min.slice(2), pad(a), pad(b));
  }
  return tr('Minutos «{0}», horas «{1}»', min, hour);
}

function describeDow(f: string): string | null {
  if (f === '*' || f === '?') return null;
  if (/^[\w]+-[\w]+$/.test(f)) {
    const [a, b] = f.split('-');
    return tr('de {0} a {1}', dowName(a), dowName(b));
  }
  if (/^[\w]+(,[\w]+)*$/.test(f)) return tr('los {0}', joinEs(f.split(',').map(dowName)));
  return tr('día de la semana «{0}»', f);
}
function describeDom(f: string): string | null {
  if (f === '*' || f === '?') return null;
  if (/^\*\/\d+$/.test(f)) return tr('cada {0} días', f.slice(2));
  if (isNum(f)) return tr('el día {0} del mes', f);
  if (/^\d+-\d+$/.test(f)) return tr('del día {0} al {1} del mes', f.split('-')[0], f.split('-')[1]);
  if (/^\d+(,\d+)+$/.test(f)) return tr('los días {0} del mes', joinEs(f.split(',')));
  return tr('día del mes «{0}»', f);
}
function describeMonth(f: string): string | null {
  if (f === '*') return null;
  if (/^\*\/\d+$/.test(f)) return tr('cada {0} meses', f.slice(2));
  if (/^\w+-\w+$/.test(f)) return tr('de {0} a {1}', monName(f.split('-')[0]), monName(f.split('-')[1]));
  if (/^\w+(,\w+)*$/.test(f)) return tr('en {0}', joinEs(f.split(',').map(monName)));
  return `mes «${f}»`;
}

export function describeCron(spec: CronSpec): string {
  const [min, hour, dom, mon, dow] = spec.raw;
  const parts = [describeTime(min, hour)];
  const d = describeDom(dom),
    w = describeDow(dow),
    m = describeMonth(mon);
  if (!d && !w && !m) parts.push(tr('todos los días'));
  else {
    if (d && w) parts.push(`${d} o ${w}`);
    else if (d || w) parts.push((d || w) as string);
    if (m) parts.push(m);
  }
  let text = parts.join(', ');
  if (d && w) text += tr(' (cron ejecuta cuando coincide el día del mes O el día de la semana)');
  return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}
