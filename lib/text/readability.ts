/**
 * Flesch-Kincaid grade level, for English only. A grade of 6 means a typical American
 * 11 to 12 year old can read it. Syllables are estimated, so treat one sentence as a hint
 * and an average over many as a measurement.
 */
export function readingGrade(text: string): number {
  const sentences = Math.max(1, (text.match(/[.!?]+(?=\s|$|["')\]])/g) ?? []).length);
  const words = text.match(/[A-Za-z]+(?:['’][A-Za-z]+)*/g) ?? [];
  if (words.length === 0) return 0;
  const syllables = words.reduce((sum, word) => sum + countSyllables(word), 0);
  return 0.39 * (words.length / sentences) + 11.8 * (syllables / words.length) - 15.59;
}

export function countSyllables(word: string): number {
  const plain = word.toLowerCase().replace(/[^a-z]/g, "");
  if (plain.length <= 3) return 1;
  const groups = plain
    .replace(/(?:[^laeiouy]es|[^laeiouydt]ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups?.length ?? 1);
}

export function averageGrade(texts: readonly string[]): number {
  const grades = texts.filter((t) => t.trim()).map(readingGrade);
  return grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : 0;
}
