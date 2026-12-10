export type ScreenplayToolsMode =
  | 'convert'
  | 'timer'
  | 'compare'
  | 'watermark'
  | 'sides'
  | 'reports'
  | 'character-names';

export const MODE_ROUTES: Record<ScreenplayToolsMode, string> = {
  convert: '/convert',
  timer: '/script-timer',
  compare: '/compare',
  watermark: '/watermark',
  sides: '/sides',
  reports: '/reports',
  'character-names': '/character-names',
};

const QUERY_ALIASES: Record<string, ScreenplayToolsMode> = {
  convert: 'convert',
  converter: 'convert',
  'script-timer': 'timer',
  timer: 'timer',
  compare: 'compare',
  diff: 'compare',
  watermark: 'watermark',
  sides: 'sides',
  reports: 'reports',
  'character-names': 'character-names',
  names: 'character-names',
};

const UTILITY_PREFIXES = ['/convert', '/script-timer', '/tools', '/compare', '/watermark', '/sides', '/reports', '/character-names'];

export function resolveToolFromSearch(search: string): ScreenplayToolsMode | null {
  const raw = new URLSearchParams(search).get('tool')?.trim().toLowerCase() ?? '';
  return QUERY_ALIASES[raw] ?? null;
}

export function isUtilityLocation(pathname: string, search: string): boolean {
  if (pathname === '/' && resolveToolFromSearch(search) !== null) return true;
  return UTILITY_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}
