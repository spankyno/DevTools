/** Resultado de procesar un archivo: texto y, opcionalmente, archivos para descargar. */
export type FileResult = { text: string; files?: { name: string; blob: Blob }[] };

export type OptionValue = string | number | boolean;
export type Opts = Record<string, OptionValue>;

export type OptionDef = {
  id: string;
  label: string;
  type: 'select' | 'number' | 'text' | 'checkbox';
  default: OptionValue;
  choices?: { value: string; label: string }[];
  min?: number;
  max?: number;
};

/** Contexto de una ejecución: permite cancelarla (botón «Cancelar») en las herramientas que corren en un Worker. */
export type RunCtx = { signal?: AbortSignal };

export type ToolDef = {
  id: string;
  name: string;
  desc: string;
  category: string;
  icon: string;
  /** Orden dentro de la categoría (por defecto 50, después por nombre). */
  order?: number;
  sample: string;
  /** Etiqueta sobre el área de entrada (útil cuando hay dos campos). */
  inputLabel?: string;
  secondLabel?: string;
  secondSample?: string;
  /** Oculta el área de entrada (herramientas controladas solo por opciones). */
  noInput?: boolean;
  options?: OptionDef[];
  /** Cómo se muestra el resultado. */
  view?: 'text' | 'html' | 'tree' | 'sandbox';
  /** Extensión y tipo MIME al exportar el resultado (por defecto .txt). */
  export?: { ext: string; mime: string };
  runLabel?: string;
  tip?: string;
  /** Aviso fijo bajo la entrada (privacidad, CORS, etc.). */
  hint?: string;
  /** Vista previa visual (HTML aislado) que se muestra bajo el resultado. */
  preview?: (output: string, input: string, extra: string, opts: Opts) => string;
  /** Re-ejecuta la herramienta cada N milisegundos mientras está abierta. */
  live?: number;
  /** Maneja credenciales o secretos: nunca se guarda en historial ni snippets. Por defecto lo son las de la categoría «Seguridad». */
  sensitive?: boolean;
  /** Necesita APIs del navegador (DOM, red): se excluye de las pruebas en Node. */
  browserOnly?: boolean;
  fileInput?: { label: string; accept?: string };
  /** Corre en un Worker con tiempo máximo: la interfaz ofrece «Cancelar» mientras se ejecuta. */
  cancelable?: boolean;
  run: (input: string, extra: string, opts: Opts, ctx?: RunCtx) => string | FileResult | Promise<string | FileResult>;
  runFile?: (file: File, opts: Opts) => Promise<string | FileResult>;
};

/** Campos con los que se lista y se busca una herramienta (los cumplen tanto `ToolMeta` como `ToolDef`). */
export type ToolListing = Pick<ToolDef, 'id' | 'name' | 'desc' | 'category' | 'icon'>;

/**
 * Lo mínimo que la interfaz necesita para LISTAR una herramienta (buscador, tarjetas, paleta, barra lateral).
 * Vive en el trozo de entrada y se genera con `npm run gen:index`; la definición completa (`ToolDef`: muestra, opciones, `run`…)
 * se carga bajo demanda con `loadTool` al abrir la herramienta.
 */
export type ToolMeta = Pick<ToolDef, 'id' | 'name' | 'desc' | 'category' | 'icon' | 'order' | 'sensitive'> & {
  /** Archivo de `src/tools/defs/` (sin extensión) que contiene la definición. */
  file: string;
};

export const CATEGORY_ORDER = [
  'JSON, XML y YAML',
  'Codificación',
  'Seguridad',
  'Generadores',
  'Texto',
  'Fecha y hora',
  'Conversión y cálculo',
  'HTML, CSS y JS',
  'Red y HTTP',
  'Diseño',
  'Bases de datos',
  'Git y desarrollo',
] as const;
