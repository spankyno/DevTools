import type { ToolDef } from '../types';

const tools: ToolDef[] = [
  {
    id: 'sql',
    name: 'SQL Formatter',
    desc: 'Formatea consultas SQL con el dialecto que elijas.',
    category: 'Bases de datos',
    icon: '▤',
    sample: 'select id, name from users where active = true order by id desc;',
    options: [
      { id: 'dialect', label: 'Dialecto', type: 'select', default: 'sql', choices: [
        { value: 'sql', label: 'SQL estándar' }, { value: 'postgresql', label: 'PostgreSQL' }, { value: 'mysql', label: 'MySQL' },
        { value: 'sqlite', label: 'SQLite' }, { value: 'transactsql', label: 'SQL Server' } ] },
      { id: 'upper', label: 'Palabras clave en mayúsculas', type: 'checkbox', default: true },
    ],
    async run(input, _e, o) {
      const { format } = await import('sql-formatter'); // carga diferida: solo al ejecutar
      return format(input, { language: o.dialect as 'sql', keywordCase: o.upper ? 'upper' : 'preserve' });
    },
  },
  {
    id: 'sql-play',
    name: 'SQL Playground',
    desc: 'Consola SQL demostrativa (aún no ejecuta SQL real).',
    category: 'Bases de datos',
    icon: '⌘',
    sample: 'SELECT * FROM users;',
    tip: 'Esta consola es demostrativa y no ejecuta SQL.',
    run: (input) => 'Demo: no ejecuta SQL ni se conecta a una base de datos.\nConsulta recibida:\n' + input,
  },
];
export default tools;
