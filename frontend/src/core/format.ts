/** Small, pure formatting helpers shared by every page. */

/** €1,234.50 */
export const eur = (n: number | string): string =>
  '€' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 14:05 */
export const hhmm = (d: Date = new Date()): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** milliseconds → 03:07 */
export const mmss = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** seconds since the call started → 03:07 */
export const fmtRel = (r: number | undefined): string => mmss(Math.max(0, r || 0) * 1000);

/** "Eleni Michael" → "Eleni" */
export const firstName = (n: string | undefined | null): string => String(n || '').split(' ')[0];

/** T0…T4 → 0…4 */
export const tierN = (t: string | undefined | null): number => Number(String(t || 'T0')[1]) || 0;

/** ws:// or wss:// URL for a path on this host */
export const wsUrl = (path: string): string => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path;
