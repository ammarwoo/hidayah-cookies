/**
 * Extract "YYYY-MM" from an ISO date ("YYYY-MM-DD" or timestamp).
 */
export function monthOf(isoDate: string): string {
  const match = /^(\d{4}-(0[1-9]|1[0-2]))/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid date format: ${isoDate}`);
  }
  return match[1];
}

/**
 * Validate strict calendar YYYY-MM-DD date (rejects e.g. 2026-02-30 or 2026-13-01).
 */
export function isValidISODate(value: string): boolean {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Return today's date in YYYY-MM-DD (Malaysia UTC+8).
 */
export function todayMYT(now: Date = new Date()): string {
  const mytMs = now.getTime() + 8 * 60 * 60 * 1000;
  return new Date(mytMs).toISOString().slice(0, 10);
}
