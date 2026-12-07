export function formatRM(sen: number): string {
  const sign = sen < 0 ? '-' : '';
  const abs = Math.abs(sen) / 100;
  return `${sign}RM ${abs.toFixed(2)}`;
}

export function senToInputRM(sen: number): string {
  return (sen / 100).toFixed(2);
}
