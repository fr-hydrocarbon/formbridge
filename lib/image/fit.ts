/**
 * How large a page picture is when it is sent.
 *
 * Large enough to read 8-point print, small enough to upload from a phone: at most 2,576 px
 * on the long edge and 3.76 million pixels, which is about 1,700 x 2,200 px for a Letter or
 * A4 page. Positions come back as thousandths of the page, so they fit the paper whatever
 * size the model works at inside.
 */
export const PAGE_IMAGE = { maxEdge: 2576, maxPixels: 3_760_000 } as const;

export type Size = { width: number; height: number };

export const fitsModel = ({ width, height }: Size): boolean =>
  Math.max(width, height) <= PAGE_IMAGE.maxEdge && width * height <= PAGE_IMAGE.maxPixels;

/** The largest size with the same proportions that is still allowed. Never enlarges. */
export function fitForModel(size: Size): Size {
  const { width, height } = size;
  // Not { ...size }: an opened picture has a width and a height, but a copy made that way has neither.
  if (fitsModel(size)) return { width, height };
  const scale = Math.min(PAGE_IMAGE.maxEdge / Math.max(width, height), Math.sqrt(PAGE_IMAGE.maxPixels / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/** A PDF page has no pixels of its own, so it is drawn as large as allowed, whatever its page size. */
export function renderSizeFor(pagePoints: Size): Size {
  const scale = (PAGE_IMAGE.maxEdge * 2) / Math.max(pagePoints.width, pagePoints.height);
  return fitForModel({ width: pagePoints.width * scale, height: pagePoints.height * scale });
}
