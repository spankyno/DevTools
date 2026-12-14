import type { ToolDef } from '../types';
import { DAY, DIAS, addDays, addMonths, dayOfYear, fmtYmd, isLeap, isoWeek, parseYmd, validZone, zonedTimeToUtc } from '../lib/dates';
import { describeCron, nextRuns, parseCron } from '../lib/cron';
import type { CronFreq } from '../lib/cronbuild'; // el constructor se carga bajo demanda (ver run)

// ───────────── dates ─────────────
const longDate = (d: Date) => new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeZone: 'UTC' }).format(d);
const pad = (n: number) => String(n).padStart(2, '0');
const wk = (d: Date) => {
  const w = isoWeek(d);
  return `${w.year}-W${pad(w.week)}-${w.weekday}`;
};

function offsetLabel(zone: string, at: Date) {
  return (
    new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
      .formatToParts(at)
      .find((p) => p.type === 'timeZoneName')?.value ?? ''
  );
}

const tools0: ToolDef[] = [
  {
    id: 'date-calc',
    name: 'Date Calculator',
    desc: 'Suma o resta días, semanas, meses o años a una fecha.',
    category: 'Fecha y hora',
    icon: '±d',
    sample: '2026-01-31',
    inputLabel: 'Fecha de partida (AAAA-MM-DD; vacío = hoy)',
    options: [
      {
        id: 'op',
        label: 'Operación',
        type: 'select',
        default: 'add',
        choices: [
          { value: 'add', label: 'Sumar' },
          { value: 'sub', label: 'Restar' },
        ],
      },
      { id: 'amount', label: 'Cantidad', type: 'number', default: 1, min: 0 },
      {
        id: 'unit',
        label: 'Unidad',
        type: 'select',
        default: 'months',
        choices: [
          { value: 'days', label: 'Días' },
          { value: 'weeks', label: 'Semanas' },
          { value: 'months', label: 'Meses' },
          { value: 'years', label: 'Años' },
        ],
      },
    ],
    tip: 'Al sumar meses, si el día no existe se usa el último del mes (31 ene + 1 mes = 28 feb).',
    run(input, _e, o) {
      const d = parseYmd(input),
        n = (o.op === 'sub' ? -1 : 1) * Math.floor(Number(o.amount) || 0);
      const r =
        o.unit === 'days'
          ? addDays(d, n)
          : o.unit === 'weeks'
            ? addDays(d, n * 7)
            : o.unit === 'months'
              ? addMonths(d, n)
              : addMonths(d, n * 12);
      const today = parseYmd('');
      const diff = Math.round((r.getTime() - today.getTime()) / DAY);
      return [
        `Resultado:   ${fmtYmd(r)}`,
        `             ${longDate(r)}`,
        `Semana ISO:  ${wk(r)}`,
        `Día del año: ${dayOfYear(r)}`,
        `Respecto a hoy: ${diff === 0 ? 'es hoy' : diff > 0 ? `dentro de ${diff} días` : `hace ${-diff} días`}`,
      ].join('\n');
    },
  },
  {
    id: 'date-diff',
    name: 'Date Difference',
    desc: 'Diferencia entre dos fechas en días, semanas, meses y años.',
    category: 'Fecha y hora',
    icon: 'Δd',
    sample: '2026-01-15',
    inputLabel: 'Fecha inicial',
    secondLabel: 'Fecha final',
    secondSample: '2026-11-26',
    tip: 'Los meses se cuentan como en un calendario: se suman todos los meses completos posibles (31 ene + 1 mes = 28 feb) y el resto son días.',
    run(input, extra) {
      const a = parseYmd(input),
        b = parseYmd(extra);
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      const days = Math.round((hi.getTime() - lo.getTime()) / DAY);
      // Meses completos = los máximos que se pueden sumar a la fecha inicial sin pasarse; el resto son días.
      let total = (hi.getUTCFullYear() - lo.getUTCFullYear()) * 12 + (hi.getUTCMonth() - lo.getUTCMonth());
      if (addMonths(lo, total) > hi) total--;
      const y = Math.floor(total / 12),
        m = total % 12,
        d = Math.round((hi.getTime() - addMonths(lo, total).getTime()) / DAY);
      return [
        `Diferencia:  ${y} años, ${m} meses, ${d} días`,
        `Días totales: ${days}`,
        `Semanas:      ${Math.floor(days / 7)} semanas y ${days % 7} días`,
        `Horas:        ${days * 24}`,
        '',
        a > b ? 'La fecha inicial es posterior a la final.' : a < b ? 'La fecha final es posterior a la inicial.' : 'Son la misma fecha.',
      ].join('\n');
    },
  },
  {
    id: 'timezone',
    name: 'Timezone Converter',
    desc: 'Convierte una hora entre zonas horarias (con horario de verano).',
    category: 'Fecha y hora',
    icon: '🌐',
    sample: '2026-11-26 12:00',
    inputLabel: 'Fecha y hora (AAAA-MM-DD HH:mm; vacío = ahora)',
    options: [
      { id: 'from', label: 'Zona de origen', type: 'text', default: 'Europe/Madrid' },
      {
        id: 'to',
        label: 'Zonas de destino (separadas por comas)',
        type: 'text',
        default: 'UTC, America/New_York, America/Mexico_City, Asia/Tokyo',
      },
    ],
    tip: 'Usa nombres IANA: Europe/Madrid, America/Bogota, Asia/Kolkata, UTC…',
    run(input, _e, o) {
      const from = String(o.from).trim(),
        tos = String(o.to)
          .split(',')
          .map((z) => z.trim())
          .filter(Boolean);
      for (const z of [from, ...tos]) if (!validZone(z)) throw new Error(`Zona horaria no válida: «${z}».`);
      let ms: number;
      if (!input.trim()) ms = Date.now();
      else {
        const m = /^\s*(\d{4})-(\d{2})-(\d{2})[T\s]+(\d{1,2}):(\d{2})\s*$/.exec(input);
        if (!m) throw new Error('Formato: AAAA-MM-DD HH:mm, por ejemplo 2026-11-26 12:00.');
        parseYmd(`${m[1]}-${m[2]}-${m[3]}`);
        if (+m[4] > 23 || +m[5] > 59) throw new Error('Hora no válida.');
        ms = zonedTimeToUtc(+m[1], +m[2], +m[3], +m[4], +m[5], from);
      }
      const at = new Date(ms);
      const show = (z: string) =>
        `${new Intl.DateTimeFormat('sv-SE', { timeZone: z, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)}  (${offsetLabel(z, at)})`;
      return [
        `Origen   ${from.padEnd(30)} ${show(from)}`,
        '',
        ...tos.map((z) => `Destino  ${z.padEnd(30)} ${show(z)}`),
        '',
        `UTC: ${at.toISOString()}`,
      ].join('\n');
    },
  },
  {
    id: 'iso8601',
    name: 'ISO 8601 Tool',
    desc: 'Valida y convierte fechas, horas, semanas, ordinales y duraciones ISO 8601.',
    category: 'Fecha y hora',
    icon: '8601',
    sample: '2026-11-26T09:30:00+01:00',
    tip: 'Admite 2026-11-26, 2026-11-26T09:30Z, 2026-W48-4, 2026-330 y duraciones como P1Y2M3DT4H5M6S.',
    run(input) {
      const s = input.trim();
      if (!s) throw new Error('Introduce un valor ISO 8601.');
      if (/^P/i.test(s)) {
        const m =
          /^P(?:(\d+(?:[.,]\d+)?)Y)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)W)?(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/i.exec(
            s,
          );
        if (!m || s.toUpperCase() === 'P' || /T$/i.test(s)) throw new Error('Duración ISO 8601 no válida (ejemplo: P1Y2M3DT4H5M6S).');
        const [y, mo, w, d, h, mi, se] = m.slice(1).map((x) => (x ? Number(x.replace(',', '.')) : 0));
        const total = y * 365.2425 * 86400 + mo * 30.436875 * 86400 + w * 604800 + d * 86400 + h * 3600 + mi * 60 + se;
        return [
          `Duración: ${[y && `${y} años`, mo && `${mo} meses`, w && `${w} semanas`, d && `${d} días`, h && `${h} h`, mi && `${mi} min`, se && `${se} s`].filter(Boolean).join(', ')}`,
          `Total aproximado: ${Math.round(total).toLocaleString('es-ES')} segundos`,
          '(años y meses se aproximan a 365,24 y 30,44 días)',
        ].join('\n');
      }
      let d: Date | null = null,
        kind = '';
      let r: RegExpExecArray | null;
      if ((r = /^(\d{4})-?W(\d{2})(?:-?([1-7]))?$/i.exec(s))) {
        const [y, w, wd] = [+r[1], +r[2], +(r[3] ?? 1)];
        const jan4 = new Date(Date.UTC(y, 0, 4));
        const mon1 = addDays(jan4, -((jan4.getUTCDay() + 6) % 7));
        d = addDays(mon1, (w - 1) * 7 + (wd - 1));
        if (w < 1 || w > 53 || isoWeek(d).year !== y) throw new Error(`El año ${y} no tiene semana ${w}.`);
        kind = 'fecha de semana';
      } else if ((r = /^(\d{4})-(\d{3})$/.exec(s))) {
        const y = +r[1],
          n = +r[2];
        if (n < 1 || n > (isLeap(y) ? 366 : 365)) throw new Error(`El año ${y} no tiene día ${n}.`);
        d = new Date(Date.UTC(y, 0, n));
        kind = 'fecha ordinal';
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        d = parseYmd(s);
        kind = 'fecha';
      } else if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i.test(s)) {
        parseYmd(s.slice(0, 10));
        const t = new Date(/[Zz]|[+-]\d{2}:?\d{2}$/.test(s) ? s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2') : s);
        if (isNaN(t.getTime())) throw new Error('Fecha y hora no válidas.');
        d = t;
        kind = /[Zz]|[+-]\d{2}:?\d{2}$/.test(s)
          ? 'fecha y hora con zona'
          : 'fecha y hora SIN zona (se interpreta en la hora local del navegador)';
      } else throw new Error('Formato ISO 8601 no reconocido.');
      const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
      return [
        `✓ Válido: ${kind}`,
        '',
        `UTC:           ${d.toISOString()}`,
        `Fecha:         ${fmtYmd(day)}  (${DIAS[day.getUTCDay()]})`,
        `Semana ISO:    ${wk(day)}`,
        `Ordinal:       ${day.getUTCFullYear()}-${String(dayOfYear(day)).padStart(3, '0')}`,
        `Unix (s):      ${Math.floor(d.getTime() / 1000)}`,
      ].join('\n');
    },
  },
  {
    id: 'unix-now',
    name: 'Unix Time Now',
    desc: 'Hora Unix actual en tiempo real.',
    category: 'Fecha y hora',
    icon: '⏱',
    sample: '',
    noInput: true,
    live: 1000,
    run() {
      const n = new Date();
      return [
        `Unix (s):   ${Math.floor(n.getTime() / 1000)}`,
        `Unix (ms):  ${n.getTime()}`,
        `ISO (UTC):  ${n.toISOString()}`,
        `Local:      ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeStyle: 'medium' }).format(n)}`,
        `Zona:       ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
      ].join('\n');
    },
    tip: 'Se actualiza cada segundo mientras esta herramienta está abierta.',
  },
  {
    id: 'working-days',
    name: 'Working Days Calculator',
    desc: 'Cuenta los días laborables entre dos fechas, con festivos.',
    category: 'Fecha y hora',
    icon: '🗓',
    sample: '2026-11-02',
    inputLabel: 'Fecha inicial',
    secondLabel: 'Fecha final',
    secondSample: '2026-11-30',
    options: [
      {
        id: 'weekend',
        label: 'Fin de semana',
        type: 'select',
        default: 'sat-sun',
        choices: [
          { value: 'sat-sun', label: 'Sábado y domingo' },
          { value: 'fri-sat', label: 'Viernes y sábado' },
          { value: 'sun', label: 'Solo domingo' },
          { value: 'none', label: 'Ninguno' },
        ],
      },
      { id: 'holidays', label: 'Festivos (AAAA-MM-DD, separados por comas)', type: 'text', default: '2026-11-09' },
      { id: 'includeEnd', label: 'Incluir fecha final', type: 'checkbox', default: true },
    ],
    run(input, extra, o) {
      let a = parseYmd(input),
        b = parseYmd(extra);
      if (a > b) [a, b] = [b, a];
      if ((b.getTime() - a.getTime()) / DAY > 366 * 100) throw new Error('Rango demasiado grande (máx. 100 años).');
      const off = { 'sat-sun': [0, 6], 'fri-sat': [5, 6], sun: [0], none: [] }[String(o.weekend)] ?? [0, 6];
      const hol = new Set(
        String(o.holidays)
          .split(/[,;\s]+/)
          .filter(Boolean)
          .map((h) => fmtYmd(parseYmd(h))),
      );
      let work = 0,
        weekend = 0,
        holiday = 0,
        total = 0;
      for (let t = a.getTime(); t <= b.getTime() - (o.includeEnd ? 0 : DAY); t += DAY) {
        const d = new Date(t);
        total++;
        if (off.includes(d.getUTCDay())) weekend++;
        else if (hol.has(fmtYmd(d))) holiday++;
        else work++;
      }
      return [
        `Días laborables: ${work}`,
        '',
        `Días naturales:   ${total}`,
        `Fines de semana:  ${weekend}`,
        `Festivos (en día laborable): ${holiday}`,
      ].join('\n');
    },
  },
  {
    id: 'leap-year',
    name: 'Leap Year Checker',
    desc: 'Comprueba años bisiestos o lista los de un rango.',
    category: 'Fecha y hora',
    icon: '366',
    sample: '2028',
    tip: 'Escribe un año (2028), un rango (2000-2040) o déjalo vacío para el año actual.',
    run(input) {
      const s = input.trim() || String(new Date().getFullYear());
      const r = /^(\d{1,4})\s*[-–]\s*(\d{1,4})$/.exec(s);
      if (r) {
        const [a, b] = [Math.min(+r[1], +r[2]), Math.max(+r[1], +r[2])];
        if (b - a > 2000) throw new Error('Rango demasiado grande (máx. 2000 años).');
        const list: number[] = [];
        for (let y = Math.max(a, 1); y <= b; y++) if (isLeap(y)) list.push(y);
        return `${list.length} años bisiestos entre ${a} y ${b}:\n\n${list.join(', ')}`;
      }
      if (!/^\d{1,4}$/.test(s) || +s < 1) throw new Error('Introduce un año entre 1 y 9999.');
      const y = +s;
      const why =
        y % 400 === 0
          ? 'divisible entre 400'
          : y % 100 === 0
            ? 'divisible entre 100 pero no entre 400'
            : y % 4 === 0
              ? 'divisible entre 4 y no entre 100'
              : 'no es divisible entre 4';
      let next = y + 1;
      while (!isLeap(next)) next++;
      let prev = y - 1;
      while (prev > 0 && !isLeap(prev)) prev--;
      return [
        `${y}: ${isLeap(y) ? '✓ es bisiesto' : '✗ no es bisiesto'}  (${why})`,
        `Días del año: ${isLeap(y) ? 366 : 365}  ·  Febrero: ${isLeap(y) ? 29 : 28} días`,
        `Bisiesto anterior: ${prev > 0 ? prev : '–'}  ·  siguiente: ${next}`,
      ].join('\n');
    },
  },
];

// ───────────── datetime ─────────────
const ZONES = [
  'local',
  'UTC',
  'Europe/Madrid',
  'Europe/London',
  'America/New_York',
  'America/Mexico_City',
  'America/Argentina/Buenos_Aires',
  'America/Los_Angeles',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Australia/Sydney',
];

function relative(ms: number): string {
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const s = Math.round(ms / 1000);
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(s, 'second');
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (abs < 86400 * 60) return rtf.format(Math.round(s / 86400), 'day');
  if (abs < 86400 * 730) return rtf.format(Math.round(s / (86400 * 30.44)), 'month');
  return rtf.format(Math.round(s / (86400 * 365.25)), 'year');
}

const tools1: ToolDef[] = [
  {
    id: 'timestamp',
    name: 'Timestamp Converter',
    desc: 'Convierte timestamps Unix (s/ms) y fechas, con zonas horarias.',
    category: 'Fecha y hora',
    icon: '◷',
    sample: String(Math.floor(Date.now() / 1000)),
    options: [
      {
        id: 'unit',
        label: 'Unidad',
        type: 'select',
        default: 'auto',
        choices: [
          { value: 'auto', label: 'Detectar' },
          { value: 's', label: 'Segundos' },
          { value: 'ms', label: 'Milisegundos' },
        ],
      },
      {
        id: 'zone',
        label: 'Zona horaria',
        type: 'select',
        default: 'local',
        choices: ZONES.map((z) => ({ value: z, label: z === 'local' ? 'Local del navegador' : z })),
      },
    ],
    tip: 'Acepta números (s o ms) o fechas como 2026-11-26 09:30. Si lo dejas vacío usa la hora actual.',
    run(input, _e, o) {
      const t = input.trim();
      let ms: number;
      if (!t) ms = Date.now();
      else if (/^-?\d+(\.\d+)?$/.test(t)) {
        const n = Number(t);
        ms = o.unit === 's' ? n * 1000 : o.unit === 'ms' ? n : Math.abs(n) >= 1e11 ? n : n * 1000;
      } else ms = new Date(t).getTime();
      if (!Number.isFinite(ms)) throw new Error('Fecha o timestamp no válido.');
      const d = new Date(ms);
      if (isNaN(d.getTime())) throw new Error('Fuera del rango de fechas representable.');
      const tz = o.zone === 'local' ? undefined : String(o.zone);
      const fmt = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeStyle: 'long', timeZone: tz }).format(d);
      const unit =
        !t || !/^-?\d+(\.\d+)?$/.test(t)
          ? ''
          : o.unit === 'auto'
            ? Math.abs(Number(t)) >= 1e11
              ? ' (interpretado como milisegundos)'
              : ' (interpretado como segundos)'
            : '';
      return [
        `ISO 8601 (UTC): ${d.toISOString()}`,
        `${(tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone).padEnd(15)} ${fmt}`,
        `Unix (s):       ${Math.floor(ms / 1000)}`,
        `Unix (ms):      ${Math.floor(ms)}`,
        `Relativo:       ${relative(ms - Date.now())}${unit}`,
      ].join('\n');
    },
  },
  {
    id: 'cron',
    name: 'Cron Helper',
    desc: 'Explica expresiones cron en español y calcula las próximas ejecuciones.',
    category: 'Fecha y hora',
    icon: '◴',
    sample: '0 9 * * 1-5',
    options: [
      { id: 'count', label: 'Próximas', type: 'number', default: 5, min: 1, max: 20 },
      {
        id: 'tz',
        label: 'Hora',
        type: 'select',
        default: 'local',
        choices: [
          { value: 'local', label: 'Local del navegador' },
          { value: 'utc', label: 'UTC' },
        ],
      },
    ],
    tip: 'Formato: minuto hora día-mes mes día-semana. También admite @daily, @hourly, @weekly, @monthly y @yearly.',
    run(input, _e, o) {
      const spec = parseCron(input);
      const utc = o.tz === 'utc';
      const n = Math.min(20, Math.max(1, Math.floor(Number(o.count)) || 5));
      const runs = nextRuns(spec, new Date(), n, utc);
      const f = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeStyle: 'short', timeZone: utc ? 'UTC' : undefined });
      return [
        describeCron(spec),
        '',
        `Expresión: ${spec.raw.join(' ')}`,
        '',
        `Próximas ejecuciones (${utc ? 'UTC' : 'hora local'}):`,
        ...(runs.length
          ? runs.map((r, i) => `  ${String(i + 1).padStart(2)}. ${f.format(r)}`)
          : ['  (no hay ejecuciones en los próximos 8 años)']),
      ].join('\n');
    },
  },
  {
    id: 'cron-builder',
    name: 'Cron Expression Builder',
    desc: 'Construye una expresión cron eligiendo la frecuencia; la explica y da las variantes Quartz y AWS.',
    category: 'Fecha y hora',
    icon: '◵',
    sample: '',
    noInput: true,
    options: [
      {
        id: 'freq',
        label: 'Frecuencia',
        type: 'select',
        default: 'weekdays',
        choices: [
          { value: 'minutes', label: 'Cada N minutos' },
          { value: 'hours', label: 'Cada N horas (en el minuto indicado)' },
          { value: 'daily', label: 'Cada día' },
          { value: 'weekdays', label: 'De lunes a viernes' },
          { value: 'weekly', label: 'Días de la semana a elegir' },
          { value: 'monthly', label: 'Un día de cada mes' },
          { value: 'yearly', label: 'Un día de cada año' },
        ],
      },
      { id: 'interval', label: 'Cada N (minutos u horas)', type: 'number', default: 15, min: 1, max: 59 },
      { id: 'hour', label: 'Hora (0–23)', type: 'number', default: 9, min: 0, max: 23 },
      { id: 'minute', label: 'Minuto (0–59)', type: 'number', default: 0, min: 0, max: 59 },
      { id: 'd1', label: 'Lunes', type: 'checkbox', default: true },
      { id: 'd2', label: 'Martes', type: 'checkbox', default: false },
      { id: 'd3', label: 'Miércoles', type: 'checkbox', default: false },
      { id: 'd4', label: 'Jueves', type: 'checkbox', default: false },
      { id: 'd5', label: 'Viernes', type: 'checkbox', default: false },
      { id: 'd6', label: 'Sábado', type: 'checkbox', default: false },
      { id: 'd0', label: 'Domingo', type: 'checkbox', default: false },
      { id: 'dom', label: 'Día del mes (1–31)', type: 'number', default: 1, min: 1, max: 31 },
      {
        id: 'month',
        label: 'Mes',
        type: 'select',
        default: '1',
        choices: [
          'Enero',
          'Febrero',
          'Marzo',
          'Abril',
          'Mayo',
          'Junio',
          'Julio',
          'Agosto',
          'Septiembre',
          'Octubre',
          'Noviembre',
          'Diciembre',
        ].map((label, i) => ({
          value: String(i + 1),
          label,
        })),
      },
      { id: 'count', label: 'Próximas', type: 'number', default: 5, min: 1, max: 20 },
      {
        id: 'tz',
        label: 'Hora',
        type: 'select',
        default: 'local',
        choices: [
          { value: 'local', label: 'Local del navegador' },
          { value: 'utc', label: 'UTC' },
        ],
      },
    ],
    tip: 'Solo cuentan las opciones de la frecuencia elegida (p. ej. «Cada N» solo para minutos u horas). Para analizar una expresión que ya tienes, usa Cron Helper.',
    async run(_i, _e, o) {
      const { cronReport } = await import('../lib/cronbuild');
      const count = Math.min(20, Math.max(1, Math.floor(Number(o.count)) || 5));
      const days = [1, 2, 3, 4, 5, 6, 0].filter((d) => o['d' + d]);
      return cronReport(
        {
          freq: o.freq as CronFreq,
          interval: Number(o.interval),
          minute: Number(o.minute),
          hour: Number(o.hour),
          days,
          dom: Number(o.dom),
          month: Number(o.month),
        },
        count,
        o.tz === 'utc',
      );
    },
  },
];

export default [...tools0, ...tools1] as ToolDef[];
