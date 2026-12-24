import { describe, expect, it } from "vitest";
import { readUpright, type Turn } from "@/lib/image/upright";

/** A page is a number here: how far it still has to be turned to stand upright. */
const turn = async (original: number, clockwise: Turn) => (original - clockwise + 360) % 360;

/** A reader that recognises an upright page. For any other it gives the next of these answers. */
function reader(...answers: Turn[]) {
  const seen: number[] = [];
  const read = async (page: number) => {
    seen.push(page);
    return page === 0 ? { kind: "read" as const, text: "ok" } : { kind: "turn" as const, degrees: answers.shift() ?? 90 };
  };
  return { read, seen };
}

describe("turning a page upright", () => {
  it("reads an upright page once", async () => {
    const { read, seen } = reader();
    expect(await readUpright(0, read, turn)).toEqual({ page: 0, turned: 0, answer: { kind: "read", text: "ok" } });
    expect(seen).toHaveLength(1);
  });

  it("turns once if the reader is right", async () => {
    for (const degrees of [90, 180, 270] as const) {
      const { read, seen } = reader(degrees);
      expect(await readUpright(degrees, read, turn)).toMatchObject({ page: 0, turned: degrees });
      expect(seen).toHaveLength(2);
    }
  });

  // This happened in the first full measurement: "turned right" for a page turned left, then rightly "upside down".
  it("goes on after a wrong turn", async () => {
    const { read, seen } = reader(270, 180);
    expect(await readUpright(90, read, turn)).toMatchObject({ page: 0, turned: 90 });
    expect(seen).toEqual([90, 180, 0]);
  });

  it("does not go back to a way up that was wrong", async () => {
    const { read, seen } = reader(270, 90); // The second answer would lead back to the start.
    expect(await readUpright(90, read, turn)).toMatchObject({ page: 0, turned: 90 });
    expect(seen).toEqual([90, 180, 0]);
  });

  it("finds the right way up whatever the reader says, in four readings at most", async () => {
    const all = [90, 180, 270] as const;
    for (const needed of all) {
      for (const first of all) for (const second of all) for (const third of all) {
        const { read, seen } = reader(first, second, third);
        expect(await readUpright(needed, read, turn)).toMatchObject({ page: 0, turned: needed });
        expect(seen.length).toBeLessThanOrEqual(4);
        expect(new Set(seen).size).toBe(seen.length);
      }
    }
  });

  it("gives up after every way up has been tried", async () => {
    let readings = 0;
    const never = async () => ({ kind: "turn" as const, degrees: 90 as const, reading: ++readings });
    await expect(readUpright(0, never, turn)).rejects.toMatchObject({ code: "sideways" });
    expect(readings).toBe(4);
  });
});