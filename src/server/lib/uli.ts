/**
 * Calculate suggested uli count (rounded up) for a given balang quantity.
 * Example: 30 balang at 15 balang/uli = 2 uli; 16 balang at 15 balang/uli = 2 uli.
 */
export function suggestedUli(totalBalang: number, balangPerUli: number): number {
  if (!Number.isInteger(balangPerUli) || balangPerUli <= 0) {
    throw new Error(`Invalid balang_per_uli: ${balangPerUli}`);
  }
  if (!Number.isFinite(totalBalang) || totalBalang < 0) {
    throw new Error(`Invalid totalBalang: ${totalBalang}`);
  }
  if (totalBalang === 0) return 0;
  return Math.ceil(totalBalang / balangPerUli);
}

/**
 * Calculate estimated ingredient cost per balang in integer sen.
 */
export function costPerBalangSen(costPerUliSen: number, balangPerUli: number): number {
  if (!Number.isInteger(balangPerUli) || balangPerUli <= 0) {
    throw new Error(`Invalid balang_per_uli: ${balangPerUli}`);
  }
  if (!Number.isFinite(costPerUliSen) || costPerUliSen < 0) {
    throw new Error(`Invalid cost_per_uli_sen: ${costPerUliSen}`);
  }
  return Math.round(costPerUliSen / balangPerUli);
}

/**
 * Parse comma- or newline-separated ingredient names into a clean string array.
 */
export function parseIngredientsList(ingredientsText: string): string[] {
  return ingredientsText
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * Normalize an array or string of ingredient names into a clean comma-separated string.
 */
export function normalizeIngredientsText(input: string | string[] | undefined): string {
  if (!input) return '';
  const list = Array.isArray(input)
    ? input.flatMap((entry) => parseIngredientsList(String(entry)))
    : parseIngredientsList(String(input));
  return list.join(', ');
}
