import { describeCron, nextRuns, parseCron } from './cron';
import { locale, tr } from '../../i18n/core';

/** Constructor de expresiones cron a partir de opciones (el camino inverso de «Cron Helper»). */
export type CronFreq = 'minutes' | 'hours' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly';

export type CronBuild = { freq: CronFreq; interval: number; minute: number; hour: number; days: number[]; dom: number; month: number };

const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DIAS = [tr('domingo'), tr('lunes'), tr('martes'), tr('miércoles'), tr('jueves'), tr('viernes'), tr('sábado')];

const int = (v: unknown, lo: number, hi: number, label: string): number => {
  const n = Number(v);
  if (v === '' || !Number.isInteger(n) || n < lo || n > hi)
    throw new Error(tr('{0} debe ser un número entero entre {1} y {2}.', label, lo, hi));
  return n;
};

/** Agrupa números consecutivos (3 o más) en rangos: [1,2,3,4,5] → «1-5». `name` traduce cada extremo (p. ej. a «MON»). */
export function compact(nums: number[], name: (n: number) => string = String): string {
  const a = [...new Set(nums)].sort((x, y) => x - y);
  const parts: string[] = [];
  for (let i = 0; i < a.length;) {
    let j = i;
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
    if (j - i >= 2) parts.push(`${name(a[i])}-${name(a[j])}`);
    else for (let k = i; k <= j; k++) parts.push(name(a[k]));
    i = j + 1;
  }
  return parts.join(',');
}

export function validate(b: CronBuild): CronBuild {
  const out = { ...b };
  out.minute = int(b.minute, 0, 59, tr('El minuto'));
  out.hour = int(b.hour, 0, 23, tr('La hora'));
  if (b.freq === 'minutes') out.interval = int(b.interval, 1, 59, tr('El intervalo'));
  if (b.freq === 'hours') out.interval = int(b.interval, 1, 23, tr('El intervalo'));
  if (b.freq === 'monthly' || b.freq === 'yearly') out.dom = int(b.dom, 1, 31, tr('El día del mes'));
  if (b.freq === 'yearly') out.month = int(b.month, 1, 12, tr('El mes'));
  if (b.freq === 'weekly' && !b.days.length) throw new Error(tr('Marca al menos un día de la semana.'));
  return out;
}

/** Los cinco campos del cron estándar (minuto hora día-mes mes día-semana). */
export function fields(b: CronBuild): [string, string, string, string, string] {
  const m = String(b.minute);
  const h = String(b.hour);
  switch (b.freq) {
    case 'minutes':
      return [b.interval === 1 ? '*' : `*/${b.interval}`, '*', '*', '*', '*'];
    case 'hours':
      return [m, b.interval === 1 ? '*' : `*/${b.interval}`, '*', '*', '*'];
    case 'daily':
      return [m, h, '*', '*', '*'];
    case 'weekdays':
      return [m, h, '*', '*', '1-5'];
    case 'weekly':
      return [m, h, '*', '*', compact(b.days)];
    case 'monthly':
      return [m, h, String(b.dom), '*', '*'];
    case 'yearly':
      return [m, h, String(b.dom), String(b.month), '*'];
  }
}

/** Quartz / Spring: segundos al principio y «?» en uno de los dos campos de día. */
export function quartz(b: CronBuild): string {
  const [mi, h, dom, mo, dow] = fields(b);
  const names = b.freq === 'weekdays' ? 'MON-FRI' : b.freq === 'weekly' ? compact(b.days, (n) => DOW[n]) : dow;
  const monName = b.freq === 'yearly' ? MON[b.month - 1] : mo;
  const hasDow = b.freq === 'weekdays' || b.freq === 'weekly';
  return ['0', mi, h, hasDow ? '?' : dom, monName, hasDow ? names : '?'].join(' ');
}

/** AWS EventBridge: minutos horas día-mes mes día-semana año (uno de los dos de día debe ser «?»). */
export function aws(b: CronBuild): string {
  const q = quartz(b).split(' ');
  return [...q.slice(1), '*'].join(' ');
}

export function notes(b: CronBuild): string[] {
  const n: string[] = [];
  if ((b.freq === 'monthly' || b.freq === 'yearly') && b.dom > 28) {
    const only =
      b.freq === 'yearly'
        ? tr('solo se ejecuta en los años en que {0} tiene día {1}', MON[b.month - 1], b.dom)
        : tr('los meses que no tienen ese día se omiten');
    n.push(
      tr(
        'El día {0} no existe en todos los meses: {1}. Si quieres «el último día», cron estándar no lo expresa (Quartz usa «L»).',
        b.dom,
        only,
      ),
    );
  }
  if (b.freq === 'yearly' && b.month === 2 && b.dom > 29)
    n.push(tr('El 30 y el 31 de febrero no existen: esta expresión no se ejecutará nunca.'));
  if (b.freq === 'minutes' && 60 % b.interval !== 0)
    n.push(
      tr(
        '60 no es múltiplo de {0}: «cada {1} minutos» se reinicia cada hora (a los minutos {2}).',
        b.interval,
        b.interval,
        seq(60, b.interval),
      ),
    );
  if (b.freq === 'hours' && 24 % b.interval !== 0)
    n.push(tr('24 no es múltiplo de {0}: el intervalo se reinicia cada día (a las horas {1}).', b.interval, seq(24, b.interval)));
  return n;
}
const seq = (max: number, step: number) => {
  const a: number[] = [];
  for (let v = 0; v < max; v += step) a.push(v);
  return a.join(', ');
};

export type { CronBuild as Build };
export { DIAS, DOW };

/** Informe completo (expresión, explicación, variantes y próximas ejecuciones). */
export function cronReport(b0: CronBuild, count: number, utc: boolean, now = new Date()): string {
  const b = validate(b0);
  const expr = fields(b).join(' ');
  const spec = parseCron(expr); // verificación de ida y vuelta: lo construido siempre es válido
  const runs = nextRuns(spec, now, count, utc);
  const f = new Intl.DateTimeFormat(locale(), { dateStyle: 'full', timeStyle: 'short', timeZone: utc ? 'UTC' : undefined });
  const n = notes(b);
  return [
    tr('Expresión: {0}', expr),
    '',
    describeCron(spec),
    ...(n.length ? ['', ...n.map((x) => '⚠ ' + x)] : []),
    '',
    tr('En otros sistemas:'),
    `  crontab, GitHub Actions, Kubernetes CronJob: ${expr}`,
    tr('  Quartz / Spring (con segundos):             {0}', quartz(b)),
    `  AWS EventBridge:                            cron(${aws(b)})`,
    '',
    tr('Próximas ejecuciones ({0}):', utc ? 'UTC' : tr('hora local')),
    ...(runs.length
      ? runs.map((r, i) => `  ${String(i + 1).padStart(2)}. ${f.format(r)}`)
      : [tr('  (no hay ejecuciones en los próximos 8 años)')]),
  ].join('\n');
}
