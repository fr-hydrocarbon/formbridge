/** A part of a reading, and whether the other reading has something else in this place. */
export type Piece = { text: string; differs: boolean };

/**
 * Shows where two readings differ, so that nobody has to compare them digit by digit. It marks the words
 * that differ, and of a word only the characters. All pieces of a reading together are the reading again.
 */
export function markDifferences(first: string, second: string): [first: Piece[], second: Piece[]] {
  const [a, b] = [wordsOf(first), wordsOf(second)];
  const marks: [boolean[][], boolean[][]] = [a.map(() => []), b.map(() => [])];
  for (const [i, j] of align(a, b)) {
    const [x, y] = [i === null ? [] : charactersOf(a[i]!), j === null ? [] : charactersOf(b[j]!)];
    const [inFirst, inSecond] = compareWords(x, y);
    if (i !== null) marks[0][i] = inFirst;
    if (j !== null) marks[1][j] = inSecond;
  }
  // Where everything is different, marks everywhere would say nothing.
  if (!marks.flat(2).includes(false)) return [whole(first), whole(second)];
  return [piecesOf(first, marks[0]), piecesOf(second, marks[1])];
}

const whole = (text: string): Piece[] => (text ? [{ text, differs: false }] : []);
const wordsOf = (text: string): string[] => text.match(/\S+/gu) ?? [];
/** An accent belongs to the letter before it. */
const charactersOf = (word: string): string[] => word.match(/\P{M}\p{M}*|\p{M}+/gu) ?? [];
const isSame = (a: string, b: string) => a.normalize("NFKC").toLowerCase() === b.normalize("NFKC").toLowerCase();
/** The dot between two choices, and the like. The black dots stand for hidden characters. */
const isOnlySign = (characters: readonly string[]) => !/[\p{L}\p{N}•]/u.test(characters.join(""));
/** Arabic, Hindi, Bengali and Thai letters lean on each other. A line around one of them would break the word. */
const canBeSplit = (characters: readonly string[]) =>
  characters.every((c) => /^(?:\P{L}|\p{Script=Latin}|\p{Script=Cyrillic}|\p{Script=Greek}|\p{Script=Han}|\p{Script=Hangul})/u.test(c));

/** Which characters of two words that stand in the same place differ. One of the words can be missing. */
function compareWords(x: readonly string[], y: readonly string[]): [boolean[], boolean[]] {
  const all = (word: readonly string[], differs: boolean) => word.map(() => differs);
  if (isSame(x.join(""), y.join(""))) return [all(x, false), all(y, false)];
  if (x.length === 0 || y.length === 0) return [all(x, !isOnlySign(x)), all(y, !isOnlySign(y))];
  const pairs = align(x, y);
  const isChange = ([i, j]: Pair) => i === null || j === null || !isSame(x[i]!, y[j]!);
  // "birth" and "marriage" have some letters in common, but only by chance.
  if (!canBeSplit([...x, ...y]) || pairs.filter(isChange).length * 2 > pairs.length) return [all(x, true), all(y, true)];
  const [inFirst, inSecond] = [all(x, false), all(y, false)];
  for (const pair of pairs.filter(isChange)) {
    if (pair[0] !== null) inFirst[pair[0]] = true;
    if (pair[1] !== null) inSecond[pair[1]] = true;
  }
  return [inFirst, inSecond];
}

type Pair = readonly [first: number | null, second: number | null];

/** Puts two lists next to each other with as few changes as possible. What only one of them has gets no partner. */
function align(a: readonly string[], b: readonly string[]): Pair[] {
  const cost = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  const change = (i: number, j: number) => (isSame(a[i - 1]!, b[j - 1]!) ? 0 : 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      cost[i]![j] = Math.min(cost[i - 1]![j - 1]! + change(i, j), cost[i - 1]![j]! + 1, cost[i]![j - 1]! + 1);
    }
  }
  const pairs: Pair[] = [];
  for (let [i, j] = [a.length, b.length]; i > 0 || j > 0; ) {
    // One digit instead of another is likelier than one too few and one too many.
    if (i > 0 && j > 0 && cost[i]![j] === cost[i - 1]![j - 1]! + change(i, j)) pairs.push([--i, --j]);
    else if (i > 0 && cost[i]![j] === cost[i - 1]![j]! + 1) pairs.push([--i, null]);
    else pairs.push([null, --j]);
  }
  return pairs.reverse();
}

/** Marks that touch become one, over the space between two words as well. */
function piecesOf(text: string, marks: readonly boolean[][]): Piece[] {
  const pieces: Piece[] = [];
  const add = (part: string, differs: boolean) => {
    const last = pieces.at(-1);
    if (last?.differs === differs) last.text += part;
    else if (part) pieces.push({ text: part, differs });
  };
  let word = -1;
  for (const part of text.match(/\s+|\S+/gu) ?? []) {
    if (/^\s/u.test(part)) add(part, Boolean(marks[word]?.at(-1) && marks[word + 1]?.[0]));
    else {
      word++;
      charactersOf(part).forEach((character, i) => add(character, marks[word]![i]!));
    }
  }
  return pieces;
}
