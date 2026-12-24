import { readFileSync } from "node:fs";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { describe, expect, it } from "vitest";
import { isHeic, isPdf, maybeSeeThrough, probeImage } from "@/lib/image/probe";

const picture = () => sharp({ create: { width: 321, height: 123, channels: 3, background: "#fff" } });
const sample = (name: string) => new Uint8Array(readFileSync(path.join(process.cwd(), "samples", name)));

describe("file detection", () => {
  it.each([
    ["image/png", () => picture().png()],
    ["image/jpeg", () => picture().jpeg()],
    ["image/jpeg", () => picture().jpeg({ progressive: true })],
    ["image/gif", () => picture().gif()],
    ["image/webp", () => picture().webp()],
    ["image/webp", () => picture().webp({ lossless: true })],
    ["image/webp", () => picture().ensureAlpha(0.5).webp()],
  ])("reads type and size of %s from the bytes", async (type, make) => {
    expect(probeImage(new Uint8Array(await make().toBuffer()))).toEqual({ type, width: 321, height: 123, orientation: 1 });
  });

  it("reads the note a phone leaves when it was held sideways", async () => {
    const turned = await picture().jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect(probeImage(new Uint8Array(turned))).toMatchObject({ width: 321, height: 123, orientation: 6 });
  });

  it("notices a PNG that can be see-through, in each of the ways a PNG can say so", async () => {
    const see = async (make: Sharp) => maybeSeeThrough(new Uint8Array(await make.toBuffer()));
    expect(await see(picture().png())).toBe(false);
    expect(await see(picture().png({ palette: true }))).toBe(false);
    expect(await see(picture().ensureAlpha(0.5).png())).toBe(true);
    expect(await see(picture().ensureAlpha(0.5).png({ palette: true }))).toBe(true);
    expect(await see(picture().jpeg())).toBe(false);
    expect(maybeSeeThrough(new Uint8Array())).toBe(false);
  });

  it("knows a PDF and an iPhone photo, whatever the file name says", () => {
    expect(isPdf(sample("forms/tax-w4.pdf"))).toBe(true);
    expect(isPdf(sample("forms/clinic-intake.jpg"))).toBe(false);
    const heic = new TextEncoder().encode("\0\0\0\x18ftypheic\0\0\0\0mif1heic");
    expect(isHeic(heic)).toBe(true);
    expect(isHeic(sample("forms/clinic-intake.jpg"))).toBe(false);
  });

  it("returns null for anything else, and for files that stop too early", async () => {
    expect(probeImage(new Uint8Array())).toBeNull();
    expect(probeImage(new TextEncoder().encode("just some text"))).toBeNull();
    const jpeg = new Uint8Array(await picture().jpeg().toBuffer());
    for (const length of [1, 2, 3, 11, 40]) expect(probeImage(jpeg.slice(0, length))).toBeNull();
    const png = new Uint8Array(await picture().png().toBuffer());
    expect(probeImage(png.slice(0, 20))).toBeNull();
  });
});
