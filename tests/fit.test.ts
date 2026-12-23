import { describe, expect, it } from "vitest";
import { fitForModel, fitsModel, MODEL_IMAGE, renderSizeFor, visualTokens } from "@/lib/image/fit";

describe("page image size", () => {
  it("matches the sizes published in the Claude vision docs", () => {
    expect(fitForModel({ width: 3840, height: 2160 })).toEqual({ width: 2576, height: 1449 });
    expect(fitForModel({ width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1080 });
    expect(fitForModel({ width: 2000, height: 1500 })).toEqual({ width: 2000, height: 1500 });
    expect(visualTokens({ width: 1920, height: 1080 })).toBe(2691);
    expect(visualTokens({ width: 2576, height: 1449 })).toBe(4784);
  });

  it("is limited by the token budget, not the long edge, for a Letter page", () => {
    const scan = fitForModel({ width: 2550, height: 3300 });
    expect(scan.height).toBeLessThan(2300);
    expect(visualTokens(scan)).toBeLessThanOrEqual(MODEL_IMAGE.maxTokens);
    expect(scan.width / scan.height).toBeCloseTo(2550 / 3300, 2);
  });

  it("always returns something that fits, and never enlarges", () => {
    for (const [width, height] of [[1, 1], [4032, 3024], [3024, 4032], [9000, 300], [300, 9000], [2576, 2576], [1700, 2201]]) {
      const size = fitForModel({ width: width!, height: height! });
      expect(fitsModel(size)).toBe(true);
      expect(size.width).toBeLessThanOrEqual(width!);
      expect(size.height).toBeLessThanOrEqual(height!);
      expect(fitForModel(size)).toEqual(size);
    }
  });

  it("draws a PDF page as large as the model can read, whatever its page size", () => {
    const letter = renderSizeFor({ width: 612, height: 792 });
    const poster = renderSizeFor({ width: 1224, height: 1584 });
    expect(letter).toEqual(poster);
    expect(fitsModel(letter)).toBe(true);
    expect(visualTokens(letter)).toBeGreaterThan(MODEL_IMAGE.maxTokens * 0.95);
  });
});
