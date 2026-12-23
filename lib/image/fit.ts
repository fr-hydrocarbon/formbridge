/**
 * How large a page image can be before Claude shrinks it.
 *
 * There are two limits and both apply: the long edge (2,576 px) and the number of
 * 28 px patches (4,784). For a Letter or A4 page the patch limit is reached first, at
 * roughly 1,700 x 2,200 px. Sending a 2,576 px page would be silently downscaled and
 * every box the model returns would be off, so the page is resized to the exact size
 * the model works at. The boxes it returns then map straight onto the image we hold.
 *
 * Reference: https://platform.claude.com/docs/en/build-with-claude/vision-coordinates
 */
export const MODEL_IMAGE = { maxEdge: 2576, maxTokens: 4784, patch: 28 } as const;

export type Size = { width: number; height: number };

/** Visual tokens an image costs: one for each 28 x 28 patch it touches. */
export function visualTokens({ width, height }: Size): number {
  return Math.ceil(width / MODEL_IMAGE.patch) * Math.ceil(height / MODEL_IMAGE.patch);
}

/** Halves go to the even neighbour, as the API does. Math.round would differ on some sizes. */
function roundTiesToEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

export function fitsModel(size: Size): boolean {
  const { maxEdge, maxTokens, patch } = MODEL_IMAGE;
  return (
    Math.ceil(size.width / patch) * patch <= maxEdge &&
    Math.ceil(size.height / patch) * patch <= maxEdge &&
    visualTokens(size) <= maxTokens
  );
}

/** The largest size with the same proportions that the model reads without shrinking it. */
export function fitForModel(size: Size): Size {
  if (fitsModel(size)) return { ...size };
  if (size.height > size.width) {
    const turned = fitForModel({ width: size.height, height: size.width });
    return { width: turned.height, height: turned.width };
  }

  const aspect = size.width / size.height;
  let fits = 1;
  let tooBig = size.width;
  while (fits + 1 < tooBig) {
    const middle = Math.floor((fits + tooBig) / 2);
    const height = Math.max(roundTiesToEven(middle / aspect), 1);
    if (fitsModel({ width: middle, height })) fits = middle;
    else tooBig = middle;
  }
  return { width: fits, height: Math.max(roundTiesToEven(fits / aspect), 1) };
}

/**
 * The size to render a vector page at. A PDF page has no pixels of its own, so it is
 * drawn as large as the model can read. Aims at Letter/A4 detail for any page size.
 */
export function renderSizeFor(pagePoints: Size): Size {
  const longEdge = Math.max(pagePoints.width, pagePoints.height);
  const scale = (MODEL_IMAGE.maxEdge * 2) / longEdge;
  return fitForModel({
    width: Math.max(1, Math.round(pagePoints.width * scale)),
    height: Math.max(1, Math.round(pagePoints.height * scale)),
  });
}
