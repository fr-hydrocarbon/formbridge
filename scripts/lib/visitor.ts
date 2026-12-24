import type { Locator } from "playwright-core";
import { sayingFor, type Person } from "./people";
import type { Label } from "./labels";
import { similarity } from "./scoring";

/** What a person in front of the screen would do. Shared by the browser tests and the film. */

/** The button for the reading that matches the paper. */
export async function rightButton(decision: Locator, label: Label): Promise<Locator> {
  const cards = decision.locator(".reading-card");
  if ((await cards.count()) !== 2) return decision.locator(".row button").first();
  const second = await cards.nth(1).locator("b").innerText();
  const isOnPaper = label.fields.some(
    (f) => f.value === second || (f.value && /[•*]/.test(second) && f.value.endsWith(second.slice(-4))) || similarity(f.label, second) > 0.9,
  );
  return cards.nth(isOnPaper ? 1 : 0).getByRole("button");
}

/** The labelled field that a printed question on the screen belongs to. */
export const fieldFor = (label: Label, printed: string): Label["fields"][number] =>
  [...label.fields].sort((a, b) => similarity(b.label, printed) - similarity(a.label, printed))[0]!;

/** Remembers how often each question came up, because people answer differently the second time. */
export function answersOf(label: Label, person: Person | null) {
  const asked = new Map<string, number>();
  return (printed: string): { field: Label["fields"][number]; says: string; times: number } => {
    const field = fieldFor(label, printed);
    const fact = person?.facts[field.id];
    const times = asked.get(field.id) ?? 0;
    asked.set(field.id, times + 1);
    if (times > 4) throw new Error(`Asked about "${printed}" again and again`);
    return { field, says: fact ? sayingFor(fact, times) : plainAnswer(field.type, field.options), times };
  };
}

/** For forms without a made-up person: something valid of the right kind. */
function plainAnswer(type: string, options: readonly string[]): string {
  if (options.length) return options[0]!;
  const answers: Record<string, string> = {
    date: "1990-05-12",
    phone: "503 555 0199",
    email: "sample@example.com",
    money: "850",
    number: "3",
    id_number: "4471 0092",
    checkbox: "yes",
    address: "18 Pier Street",
  };
  return answers[type] ?? "Sample answer";
}
