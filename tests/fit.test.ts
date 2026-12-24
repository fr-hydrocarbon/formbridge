import { describe, expect, it } from "vitest";
import { fitForModel, fitsModel, PAGE_IMAGE, renderSizeFor } from "@/lib/image/fit";

describe("page image size", () => {
  it("leaves small pictures alone and shrinks large ones without bending them", () => {
    expect(fitForModel({ width: 1700, height: 2200 })).toEqual({ width: 1700, height: 2200 });
    const scan = fitForModel({ width: 2550, height: 3300 });
    expect(scan.width / scan.height).toBeCloseTo(2550 / 3300, 2);
    expect(scan.height).toBeGreaterThan(2150);
    expect(scan.height).toBeLessThan(2250);
  });

  it("measures an opened picture, which has a width and a height but lists neither as its own", () => {
    class OpenedPicture {
      get width() {
        return 1200;
      }
      get height() {
        return 1600;
      }
    }
    expect(fitForModel(new OpenedPicture())).toEqual({ width: 1200, height: 1600 });
  });

  it("always returns something that fits, and never enlarges", () => {
    for (const [width, height] of [[1, 1], [4032, 3024], [3024, 4032], [9000, 300], [300, 9000], [2576, 2576], [1, 90_000]]) {
      const size = fitForModel({ width: width!, height: height! });
      expect(fitsModel(size)).toBe(true);
      expect(size.width).toBeLessThanOrEqual(width!);
      expect(size.height).toBeLessThanOrEqual(height!);
      expect(fitForModel(size)).toEqual(size);
    }
  });

  it("draws a PDF page as large as allowed, whatever its page size", () => {
    const letter = renderSizeFor({ width: 612, height: 792 });
    expect(renderSizeFor({ width: 1224, height: 1584 })).toEqual(letter);
    expect(fitsModel(letter)).toBe(true);
    expect(letter.width * letter.height).toBeGreaterThan(PAGE_IMAGE.maxPixels * 0.99);
  });
});
