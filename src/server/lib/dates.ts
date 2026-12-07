/**
 * Extract "YYYY-MM" from an ISO date ("YYYY-MM-DD" or timestamp).
 */
export function monthOf(isoDate: string): string {
  const match = /^(\d{4}-\d{2})/.exec(isoDate.trim());
  if (!match) {
    throw new Error(`Invalid date format: ${isoDate}`);
  }
  return match[1];
}

/**
 * Return today's date in YYYY-MM-DD (Malaysia UTC+8).
 */
export function todayMYT(now: Date = new Date()): string {
  const mytMs = now.getTime() + 8 * 60 * 60 * 1000;
  return new Date(mytMs).toISOString().slice(0, 10);
}
