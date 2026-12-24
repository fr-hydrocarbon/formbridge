import { readFileSync } from "node:fs";
import path from "node:path";
import type { Browser } from "playwright-core";
import { loadLabels, SAMPLES_DIR } from "./labels";

/**
 * Somebody has already copied the member number from the card, and corrected one digit by writing
 * over it. Often the two readers see different digits there. That is up to them.
 */
export const NUMBER = { field: "member_id", before: "XK 447", first: "7", second: "1", after: " 9920" };
export const NUMBER_IS = NUMBER.before + NUMBER.second + NUMBER.after;

/** A table top, as CSS. */
export const DESK = "background:repeating-linear-gradient(92deg,#6d4a30 0 7px,#75523a 7px 15px,#66452c 15px 21px)";

/** The printed clinic form on a table, seen at an angle, with a shadow. Not one of the samples, so it is really read. */
export async function photographForm(browser: Browser): Promise<Buffer> {
  const { x1, y2 } = loadLabels().find((l) => l.id === "clinic-intake")!.fields.find((f) => f.id === NUMBER.field)!.box!;
  const page = await browser.newPage({ viewport: { width: 828, height: 1104 }, deviceScaleFactor: 2 });
  await page.route("http://photo.local/**", (route) =>
    route.request().url().endsWith(".jpg")
      ? route.fulfill({ body: readFileSync(path.join(SAMPLES_DIR, "forms/clinic-intake.jpg")), contentType: "image/jpeg" })
      : route.fulfill({
          contentType: "text/html",
          body: `<style>body{margin:0;height:100vh;overflow:hidden;display:grid;place-items:center;perspective:2100px;${DESK}}
            .sheet{position:relative;transform:rotateX(7deg) rotateY(3deg) rotateZ(-1.6deg) scale(.95);box-shadow:0 14px 50px #0009}img{display:block;width:800px}
            .hand{position:absolute;left:calc(${x1 * 100}% + 6px);bottom:calc(${(1 - y2) * 100}% + 1px);font:700 19px/1 "Ink Free";color:#1d2c86;white-space:nowrap}
            .fix{position:relative;display:inline-block}.fix b{position:absolute;left:0;top:0;-webkit-text-stroke:.7px #1d2c86}
            .shade{position:absolute;inset:0;background:linear-gradient(160deg,#0000 55%,#00000047)}</style>
            <div class="sheet"><img src="/form.jpg"><span class="hand">${NUMBER.before}<span class="fix">${NUMBER.first}<b>${NUMBER.second}</b></span>${NUMBER.after}</span></div><div class="shade"></div>`,
        }),
  );
  await page.goto("http://photo.local/", { waitUntil: "networkidle" });
  const photo = await page.screenshot({ type: "jpeg", quality: 88 });
  await page.close();
  return photo;
}
