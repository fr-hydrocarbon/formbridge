import type { Gray } from "@/lib/image/snap";
import type { PageDraft } from "./pages";

export type PagePicture = Pick<PageDraft, "bytes" | "type">;

/** A page as plain brightness, to look for printed lines and tick boxes. Works on the page and in a worker. */
export async function grayOf({ bytes, type }: PagePicture): Promise<Gray> {
  const picture = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const { width, height } = picture;
  const canvas =
    typeof OffscreenCanvas === "undefined"
      ? Object.assign(document.createElement("canvas"), { width, height })
      : new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  context.drawImage(picture, 0, 0);
  picture.close();
  const colours = context.getImageData(0, 0, width, height).data;
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) data[i] = (colours[i * 4]! * 77 + colours[i * 4 + 1]! * 150 + colours[i * 4 + 2]! * 29) >> 8;
  return { width, height, data };
}