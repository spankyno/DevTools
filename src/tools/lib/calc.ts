import { tr } from '../../i18n/core';
/**
 * Calculadora científica con analizador de descenso recursivo propio (nunca `eval` ni `new Function`).
 *
 * Gramática (de menor a mayor precedencia):
 *   línea     := IDENT '=' expr | expr
 *   expr      := término (('+' | '-') término)*
 *   término   := unario (('*' | '/' | '%' | implícita) unario)*      ← «2pi», «3(4+5)»: multiplicación implícita, de izquierda a derecha
 *   unario    := ('-' | '+') unario | potencia
 *   potencia  := postfijo ('^' unario)?                              ← asociativa por la derecha: 2^3^2 = 2^9; -2^2 = -4
 *   postfijo  := primario '!'*
 *   primario  := NÚMERO | IDENT | IDENT '(' args ')' | '(' expr ')'
 */
export type CalcOpts = { angle: 'rad' | 'deg'; precision: number };

export const MAX_LINES = 500;
export const MAX_LINE = 2000;
const MAX_DEPTH = 100;

class CalcError extends Error {}
const fail = (msg: string): never => {
  throw new CalcError(msg);
};

type Tok =
  { t: 'num'; v: number; at: number } | { t: 'id'; v: string; at: number } | { t: 'op'; v: string; at: number } | { t: 'end'; at: number };

const NUM = /^(?:0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/;
const ID = /^[A-Za-zπτφ_][A-Za-z0-9_]*/;
const OPS: Record<string, string> = { '×': '*', '·': '*', '÷': '/', '−': '-', '**': '^' };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const rest = src.slice(i, i + 40);
    let m: RegExpExecArray | null;
    if ((m = NUM.exec(rest))) {
      const text = m[0];
      const v = /^0[bB]/.test(text) ? parseInt(text.slice(2), 2) : /^0[oO]/.test(text) ? parseInt(text.slice(2), 8) : Number(text);
      out.push({ t: 'num', v, at: i });
      i += text.length;
      // números largos: la ventana de 40 caracteres podría cortar un literal; se vuelve a leer completo
      if (text.length === 40) fail(tr('El número de la posición {0} es demasiado largo.', i - 39));
    } else if ((m = ID.exec(rest))) {
      out.push({ t: 'id', v: m[0], at: i });
      i += m[0].length;
    } else if (src.startsWith('**', i)) {
      out.push({ t: 'op', v: '^', at: i });
      i += 2;
    } else if ('+-*/%^(),!='.includes(c) || c in OPS) {
      out.push({ t: 'op', v: OPS[c] ?? c, at: i });
      i++;
    } else fail(tr('Carácter no válido «{0}» en la posición {1}.', c, i + 1));
  }
  out.push({ t: 'end', at: src.length });
  return out;
}

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  π: Math.PI,
  e: Math.E,
  tau: 2 * Math.PI,
  τ: 2 * Math.PI,
  phi: (1 + Math.sqrt(5)) / 2,
  φ: (1 + Math.sqrt(5)) / 2,
};

const FACT_MAX = 170;
const fact = (n: number): number => {
  if (!Number.isInteger(n) || n < 0) return fail(tr('El factorial solo está definido para enteros no negativos.'));
  if (n > FACT_MAX) return fail(tr('El factorial de {0} desborda (el máximo es {1}!).', n, FACT_MAX));
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
};
const gcd = (a: number, b: number): number => {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a;
};
const int = (v: number, name: string) => (Number.isInteger(v) ? v : fail(tr('{0} necesita enteros.', name)));

type Fn = { min: number; max: number; f: (a: number[], o: CalcOpts) => number };
const toRad = (x: number, o: CalcOpts) => (o.angle === 'deg' ? (x * Math.PI) / 180 : x);
const fromRad = (x: number, o: CalcOpts) => (o.angle === 'deg' ? (x * 180) / Math.PI : x);
const clean = (x: number) => (Math.abs(x) < 1e-15 ? 0 : x); // sin(pi) = 1.2e-16 → 0
const domain = (cond: boolean, msg: string) => (cond ? undefined : fail(msg));

const FUNCS: Record<string, Fn> = {
  sin: { min: 1, max: 1, f: ([x], o) => clean(Math.sin(toRad(x, o))) },
  cos: { min: 1, max: 1, f: ([x], o) => clean(Math.cos(toRad(x, o))) },
  tan: {
    min: 1,
    max: 1,
    f: ([x], o) => {
      const r = toRad(x, o);
      domain(Math.abs(Math.cos(r)) > 1e-15, tr('La tangente no está definida en ese ángulo.'));
      return clean(Math.tan(r));
    },
  },
  asin: {
    min: 1,
    max: 1,
    f: ([x], o) => (domain(x >= -1 && x <= 1, tr('asin solo está definida entre -1 y 1.')), fromRad(Math.asin(x), o)),
  },
  acos: {
    min: 1,
    max: 1,
    f: ([x], o) => (domain(x >= -1 && x <= 1, tr('acos solo está definida entre -1 y 1.')), fromRad(Math.acos(x), o)),
  },
  atan: { min: 1, max: 1, f: ([x], o) => fromRad(Math.atan(x), o) },
  atan2: { min: 2, max: 2, f: ([y, x], o) => fromRad(Math.atan2(y, x), o) },
  sinh: { min: 1, max: 1, f: ([x]) => Math.sinh(x) },
  cosh: { min: 1, max: 1, f: ([x]) => Math.cosh(x) },
  tanh: { min: 1, max: 1, f: ([x]) => Math.tanh(x) },
  asinh: { min: 1, max: 1, f: ([x]) => Math.asinh(x) },
  acosh: { min: 1, max: 1, f: ([x]) => (domain(x >= 1, tr('acosh solo está definida para x ≥ 1.')), Math.acosh(x)) },
  atanh: {
    min: 1,
    max: 1,
    f: ([x]) => (domain(x > -1 && x < 1, tr('atanh solo está definida entre -1 y 1 (sin incluirlos).')), Math.atanh(x)),
  },
  sqrt: { min: 1, max: 1, f: ([x]) => (domain(x >= 0, tr('La raíz cuadrada de un número negativo no es real.')), Math.sqrt(x)) },
  cbrt: { min: 1, max: 1, f: ([x]) => Math.cbrt(x) },
  abs: { min: 1, max: 1, f: ([x]) => Math.abs(x) },
  exp: { min: 1, max: 1, f: ([x]) => Math.exp(x) },
  ln: { min: 1, max: 1, f: ([x]) => (domain(x > 0, tr('El logaritmo solo está definido para números positivos.')), Math.log(x)) },
  log: {
    min: 1,
    max: 2,
    f: ([x, b]) => {
      domain(x > 0, tr('El logaritmo solo está definido para números positivos.'));
      if (b === undefined) return Math.log10(x);
      domain(b > 0 && b !== 1, tr('La base del logaritmo debe ser positiva y distinta de 1.'));
      return Math.log(x) / Math.log(b);
    },
  },
  log2: { min: 1, max: 1, f: ([x]) => (domain(x > 0, tr('El logaritmo solo está definido para números positivos.')), Math.log2(x)) },
  log10: { min: 1, max: 1, f: ([x]) => (domain(x > 0, tr('El logaritmo solo está definido para números positivos.')), Math.log10(x)) },
  pow: { min: 2, max: 2, f: ([x, y]) => power(x, y) },
  floor: { min: 1, max: 1, f: ([x]) => Math.floor(x) },
  ceil: { min: 1, max: 1, f: ([x]) => Math.ceil(x) },
  trunc: { min: 1, max: 1, f: ([x]) => Math.trunc(x) },
  sign: { min: 1, max: 1, f: ([x]) => Math.sign(x) },
  round: {
    min: 1,
    max: 2,
    f: ([x, d = 0]) => {
      domain(Number.isInteger(d) && d >= 0 && d <= 15, tr('Los decimales de round deben ser un entero entre 0 y 15.'));
      const k = 10 ** d;
      return Math.sign(x) * (Math.round(Math.abs(x) * k * (1 + Number.EPSILON)) / k); // «half away from zero»: round(2.5) = 3, round(-2.5) = -3
    },
  },
  min: { min: 1, max: 50, f: (a) => Math.min(...a) },
  max: { min: 1, max: 50, f: (a) => Math.max(...a) },
  sum: { min: 1, max: 50, f: (a) => a.reduce((s, x) => s + x, 0) },
  avg: { min: 1, max: 50, f: (a) => a.reduce((s, x) => s + x, 0) / a.length },
  hypot: { min: 1, max: 50, f: (a) => Math.hypot(...a) },
  mod: {
    min: 2,
    max: 2,
    f: ([a, b]) => {
      domain(b !== 0, tr('División entre cero.'));
      return ((a % b) + b) % b; // con el signo del divisor (módulo matemático)
    },
  },
  gcd: { min: 2, max: 2, f: ([a, b]) => gcd(int(a, 'gcd'), int(b, 'gcd')) },
  lcm: { min: 2, max: 2, f: ([a, b]) => (a === 0 || b === 0 ? 0 : Math.abs(int(a, 'lcm') * int(b, 'lcm')) / gcd(a, b)) },
  fact: { min: 1, max: 1, f: ([n]) => fact(n) },
  comb: {
    min: 2,
    max: 2,
    f: ([n, k]) => {
      int(n, 'comb');
      int(k, 'comb');
      domain(n >= 0 && k >= 0 && k <= n, tr('comb(n, k) necesita 0 ≤ k ≤ n.'));
      let r = 1;
      const kk = Math.min(k, n - k);
      for (let i = 1; i <= kk; i++) r = (r * (n - kk + i)) / i; // evita desbordar con factoriales grandes
      return Math.round(r);
    },
  },
  perm: {
    min: 2,
    max: 2,
    f: ([n, k]) => {
      int(n, 'perm');
      int(k, 'perm');
      domain(n >= 0 && k >= 0 && k <= n, tr('perm(n, k) necesita 0 ≤ k ≤ n.'));
      let r = 1;
      for (let i = 0; i < k; i++) r *= n - i;
      return r;
    },
  },
  rad: { min: 1, max: 1, f: ([x]) => (x * Math.PI) / 180 },
  deg: { min: 1, max: 1, f: ([x]) => (x * 180) / Math.PI },
};

function power(x: number, y: number): number {
  if (x === 0 && y < 0) return fail(tr('División entre cero.'));
  const r = Math.pow(x, y);
  if (Number.isNaN(r)) return fail(tr('El resultado no es un número real (base negativa con exponente fraccionario).'));
  return r;
}

const check = (r: number): number => {
  if (Number.isNaN(r)) return fail(tr('El resultado no está definido.'));
  if (!Number.isFinite(r)) return fail(tr('El resultado desborda (es demasiado grande para representarse).'));
  return r;
};

class Parser {
  private p = 0;
  private depth = 0;
  constructor(
    private toks: Tok[],
    private vars: Map<string, number>,
    private o: CalcOpts,
  ) {}

  private get cur() {
    return this.toks[this.p];
  }
  private isOp(v: string) {
    const c = this.cur;
    return c.t === 'op' && c.v === v;
  }
  private enter() {
    if (++this.depth > MAX_DEPTH) fail(tr('La expresión está anidada a demasiada profundidad.'));
  }

  line(): { name?: string; value: number } {
    const [a, b] = this.toks;
    if (a.t === 'id' && b.t === 'op' && b.v === '=') {
      if (a.v in CONSTANTS || a.v in FUNCS || a.v === 'ans') fail(tr('«{0}» está reservado y no se puede reasignar.', a.v));
      this.p = 2;
      const value = this.expr();
      this.end();
      return { name: a.v, value };
    }
    const value = this.expr();
    this.end();
    return { value };
  }
  private end() {
    const c = this.cur;
    if (c.t === 'end') return;
    fail(
      c.t === 'op' && c.v === ')'
        ? tr('Paréntesis de cierre sin abrir en la posición {0}.', c.at + 1)
        : tr('Sobra «{0}» en la posición {1}.', String(c.v), c.at + 1),
    );
  }

  private expr(): number {
    let v = this.term();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.cur as { v: string }).v;
      this.p++;
      const r = this.term();
      v = check(op === '+' ? v + r : v - r);
    }
    return v;
  }

  private startsOperand() {
    const c = this.cur;
    return c.t === 'num' || c.t === 'id' || (c.t === 'op' && c.v === '(');
  }

  private term(): number {
    let v = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/') || this.isOp('%')) {
        const op = (this.cur as { v: string }).v;
        this.p++;
        const r = this.unary();
        if (op === '*') v = check(v * r);
        else if (r === 0) fail(op === '/' ? tr('División entre cero.') : tr('Resto con divisor cero.'));
        else v = check(op === '/' ? v / r : v % r);
      } else if (this.startsOperand())
        v = check(v * this.unary()); // multiplicación implícita
      else return v;
    }
  }

  private unary(): number {
    if (this.isOp('-')) {
      this.p++;
      this.enter();
      const v = -this.unary();
      this.depth--;
      return v;
    }
    if (this.isOp('+')) {
      this.p++;
      this.enter();
      const v = this.unary();
      this.depth--;
      return v;
    }
    return this.power();
  }

  private power(): number {
    const base = this.postfix();
    if (this.isOp('^')) {
      this.p++;
      this.enter();
      const exp = this.unary();
      this.depth--;
      return check(power(base, exp));
    }
    return base;
  }

  private postfix(): number {
    let v = this.primary();
    while (this.isOp('!')) {
      this.p++;
      v = fact(v);
    }
    return v;
  }

  private primary(): number {
    const c = this.cur;
    if (c.t === 'num') {
      this.p++;
      return check(c.v);
    }
    if (c.t === 'id') {
      this.p++;
      const fn = FUNCS[c.v];
      if (fn && this.isOp('(')) return this.call(c.v, fn);
      if (fn) return fail(tr('«{0}» es una función: escribe {1}(…).', c.v, c.v));
      if (c.v in CONSTANTS) return CONSTANTS[c.v];
      const v = this.vars.get(c.v);
      if (v === undefined)
        return fail(c.v === 'ans' ? tr('Todavía no hay un resultado anterior («ans»).') : tr('«{0}» no está definido.', c.v));
      return v;
    }
    if (c.t === 'op' && c.v === '(') {
      this.p++;
      this.enter();
      const v = this.expr();
      this.depth--;
      if (!this.isOp(')')) fail(tr('Falta cerrar el paréntesis abierto en la posición {0}.', c.at + 1));
      this.p++;
      return v;
    }
    if (c.t === 'end') return fail(tr('La expresión está incompleta.'));
    return fail(tr('No se esperaba «{0}» en la posición {1}.', String(c.v), c.at + 1));
  }

  private call(name: string, fn: Fn): number {
    const open = this.cur.at;
    this.p++; // «(»
    this.enter();
    const args: number[] = [];
    if (!this.isOp(')')) {
      for (;;) {
        args.push(this.expr());
        if (this.isOp(',')) {
          this.p++;
          continue;
        }
        break;
      }
    }
    this.depth--;
    if (!this.isOp(')')) fail(tr('Falta cerrar el paréntesis de {0}( abierto en la posición {1}.', name, open + 1));
    this.p++;
    if (args.length < fn.min || args.length > fn.max)
      fail(tr('{0} espera {1} argumento(s) y recibió {2}.', name, fn.min === fn.max ? fn.min : `${fn.min} a ${fn.max}`, args.length));
    return check(fn.f(args, this.o));
  }
}

/** Número con `precision` cifras significativas, sin ceros de relleno ni ruido de coma flotante (0.1+0.2 → 0.3). */
export function formatNumber(x: number, precision: number): string {
  if (x === 0) return '0';
  const p = Math.min(17, Math.max(1, Math.round(precision)));
  const n = Number(x.toPrecision(p));
  const abs = Math.abs(n);
  if (abs >= 1e21 || abs < 1e-6) return n.toExponential().replace('e+', 'e');
  return String(n);
}

export type CalcLine = { source: string; text: string; ok: boolean; assign?: boolean };

export function evaluate(input: string, o: CalcOpts): CalcLine[] {
  const lines = input.split(/\r?\n/);
  const vars = new Map<string, number>();
  const out: CalcLine[] = [];
  let shown = 0;
  for (const raw of lines) {
    const src = raw.trim();
    if (!src || src.startsWith('#') || src.startsWith('//')) continue;
    if (++shown > MAX_LINES) {
      out.push({ source: '', text: tr('… (se calculan como máximo {0} líneas)', MAX_LINES), ok: false });
      break;
    }
    try {
      if (src.length > MAX_LINE) fail(tr('La línea es demasiado larga (máximo {0} caracteres).', MAX_LINE));
      const { name, value } = new Parser(tokenize(src), vars, o).line();
      vars.set('ans', value);
      if (name) vars.set(name, value);
      out.push({ source: src, text: formatNumber(value, o.precision), ok: true, assign: !!name });
    } catch (e) {
      if (e instanceof CalcError) out.push({ source: src, text: e.message, ok: false });
      else if (e instanceof RangeError)
        out.push({ source: src, text: tr('La expresión está anidada a demasiada profundidad.'), ok: false });
      else throw e;
    }
  }
  return out;
}

export const FUNCTION_NAMES = Object.keys(FUNCS);
