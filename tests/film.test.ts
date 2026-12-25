import { describe, expect, it } from "vitest";
import { aim, awake, inTurn, toSrt } from "../scripts/lib/edit";
import { PICTURE, WIDTH, type Shot } from "../scripts/lib/film";

const shot = (at: number, seconds: number, box: Shot["box"] = null): Shot => ({ at, seconds, box, closest: 2 });

describe("the camera of the film", () => {
  /** Which part of the page can be seen. */
  const seen = (view: ReturnType<typeof aim>) => ({ left: (0 - view.x) / view.scale, top: (0 - view.y) / view.scale, width: WIDTH / view.scale, height: PICTURE / view.scale });

  it("shows the whole page if it looks at nothing", () => {
    expect(seen(aim(shot(0, 1)))).toEqual({ left: 0, top: 0, width: WIDTH, height: PICTURE });
  });

  it("puts what it looks at in the middle", () => {
    const { left, top, width, height } = seen(aim(shot(0, 1, { x: 900, y: 400, width: 100, height: 40 })));
    expect([left + width / 2, top + height / 2].map(Math.round)).toEqual([950, 420]);
  });

  it("goes as close as it may, but never so close that a part is missing", () => {
    expect(aim(shot(0, 1, { x: 900, y: 400, width: 100, height: 40 })).scale).toBe(2);
    const wide = { x: 400, y: 100, width: 1200, height: 500 };
    const { left, width } = seen(aim(shot(0, 1, wide)));
    expect(left).toBeLessThan(wide.x);
    expect(left + width).toBeGreaterThan(wide.x + wide.width);
  });

  it.each([
    [0, 0],
    [WIDTH - 100, PICTURE - 40],
  ])("never looks past the edge of the page", (x, y) => {
    const { left, top, width, height } = seen(aim(shot(0, 1, { x, y, width: 100, height: 40 })));
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(left + width).toBeLessThanOrEqual(WIDTH + 0.01);
    expect(top + height).toBeLessThanOrEqual(PICTURE + 0.01);
  });

  it("never does two moves at once", () => {
    expect(inTurn([shot(1, 1), shot(1.5, 1), shot(5, 1)]).map((s) => s.at)).toEqual([1, 2, 5]);
  });

  it("cuts exactly when the page has changed, even in the middle of a move", () => {
    expect(inTurn([shot(1, 1), shot(1.4, 0)]).map(({ at, seconds }) => [at, Number(seconds.toFixed(1))])).toEqual([
      [1, 0.4],
      [1.4, 0],
    ]);
  });
});

describe("the pointer of the film", () => {
  it("can be seen while it has something to do, and does not flicker between two moves", () => {
    const moves = [1, 3, 20].map((at) => ({ at, seconds: 0.5, x: 0, y: 0 }));
    const times = awake({ moves, clicks: [3.7] });
    expect(times.map(({ from }) => from)).toEqual([1, 20]);
    expect(times[0]!.to).toBeGreaterThan(3.7);
    expect(times[0]!.to).toBeLessThan(10);
  });
});

it("writes the captions the way YouTube reads them", () => {
  expect(toSrt([{ from: 0.25, to: 9.943, text: "This is a form." }, { from: 61, to: 63.5, text: "The end." }])).toBe(
    "1\n00:00:00,250 --> 00:00:09,943\nThis is a form.\n\n2\n00:01:01,000 --> 00:01:03,500\nThe end.\n",
  );
});
