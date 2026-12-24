import { AppError } from "@/lib/errors";

export type Turn = 90 | 180 | 270;
type HasToTurn = { kind: "turn"; degrees: Turn };

const hasToTurn = (answer: { kind: string }): answer is HasToTurn => answer.kind === "turn";

/**
 * Reads a page that may lie on its side. The first reader says which way it is turned, the app
 * turns it and asks again. Models mix up left and right, and after a wrong turn the page is upside
 * down. So this goes on until every way up has been tried, and never tries the same one twice.
 */
export async function readUpright<Page, Answer extends { kind: string }>(
  original: Page,
  read: (page: Page) => Promise<Answer>,
  turn: (original: Page, clockwise: Turn) => Promise<Page>,
): Promise<{ page: Page; turned: 0 | Turn; answer: Exclude<Answer, HasToTurn> }> {
  const untried = new Set<0 | Turn>([90, 270, 180]); // A photo on its side is more likely than one upside down.
  let page = original;
  let turned: 0 | Turn = 0;
  for (;;) {
    const answer = await read(page);
    if (!hasToTurn(answer)) return { page, turned, answer: answer as Exclude<Answer, HasToTurn> };
    const suggested = ((turned + answer.degrees) % 360) as 0 | Turn;
    const [next] = untried.has(suggested) ? [suggested] : untried;
    if (!next) throw new AppError("sideways");
    untried.delete(next);
    // Always from the original, because a picture loses a little each time it is stored.
    page = await turn(original, next);
    turned = next;
  }
}