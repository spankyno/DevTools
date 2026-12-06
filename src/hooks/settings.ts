export type Settings = { theme: 'system' | 'dark' | 'light'; recordHistory: boolean };
export const DEFAULT_SETTINGS: Settings = { theme: 'system', recordHistory: true };

export function validateSettings(v: unknown): Settings | null {
  if (!v || typeof v !== 'object') return null;
  const s = v as Record<string, unknown>;
  return {
    theme: s.theme === 'dark' || s.theme === 'light' || s.theme === 'system' ? s.theme : DEFAULT_SETTINGS.theme,
    recordHistory: typeof s.recordHistory === 'boolean' ? s.recordHistory : DEFAULT_SETTINGS.recordHistory,
  };
}
