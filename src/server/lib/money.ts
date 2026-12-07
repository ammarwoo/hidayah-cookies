/**
 * Convert an RM value (number or string like "25.50") into integer sen.
 */
export function toSen(rm: number | string): number {
  const num = typeof rm === 'string' ? Number(rm.trim()) : rm;
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid RM amount: ${rm}`);
  }
  return Math.round(num * 100);
}

/**
 * Convert integer sen into decimal RM number (e.g. 2550 -> 25.5).
 */
export function fromSen(sen: number): number {
  return sen / 100;
}

/**
 * Format integer sen as "RM 25.50".
 */
export function formatRM(sen: number): string {
  const sign = sen < 0 ? '-' : '';
  const abs = Math.abs(sen) / 100;
  return `${sign}RM ${abs.toFixed(2)}`;
}
