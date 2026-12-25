import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CDPSession, Locator, Page } from "playwright-core";

/**
 * Records a browser page: every picture Chrome draws, with its time. Waiting can be cut out. Where
 * the pointer goes, what the camera looks at and what is said is only written down here. The film
 * is made from that later, in edit.ts. Needs ffmpeg.
 */

/** The film is 1920 x 1080. The lowest 120 pixels belong to the captions. */
export const WIDTH = 1920;
export const PICTURE = 960;
export const HEIGHT = 1080;
/** The page is recorded twice as large as the film, so that the camera can go closer and it stays sharp. */
const SHARP = 2;
/** The browser that is filmed. A simulated screen would not do: Chrome records that one in its normal size. */
export const CAMERA = { channel: "chrome", args: [`--force-device-scale-factor=${SHARP}`, "--hide-scrollbars"] };

export type Cue = { from: number; to: number; text: string };
export type Box = { x: number; y: number; width: number; height: number };
/** The camera goes to this part of the page and arrives some seconds later. Without a part it shows all. */
export type Shot = { at: number; seconds: number; box: Box | null; closest: number };
export type Move = { at: number; seconds: number; x: number; y: number };
export type Scene = { seconds: number; cues: Cue[]; notes: Cue[]; shots: Shot[]; moves: Move[]; clicks: number[] };

/** If somebody has recorded the sentences already, the film gives each one the seconds that it really takes. */
const RECORDED = path.resolve(import.meta.dirname, "../../.cache/voice/seconds.json");
const SPOKEN: Record<string, number> = existsSync(RECORDED) ? JSON.parse(readFileSync(RECORDED, "utf8")) : {};
/** Without a recording: about 13 characters a second are easy to read, and comfortable to speak. */
export const secondsToSay = (text: string): number => SPOKEN[text] ?? Math.max(2, text.length / 13);

/** Letters a good quarter larger than normal, so that they can be read on a phone too. */
const LARGER = `addEventListener("DOMContentLoaded", () => {
  const larger = document.createElement("style");
  larger.textContent = "html{font-size:140%!important}";
  document.documentElement.append(larger);
})`;

export class Film {
  private readonly frames: { name: string; at: number }[] = [];
  private readonly scene: Scene = { seconds: 0, cues: [], notes: [], shots: [], moves: [], clicks: [] };
  private session!: CDPSession;
  private begun = 0;
  /** Seconds that were cut out so far, and since when the camera is off. */
  private missing = 0;
  private offSince: number | null = null;
  private pointer = { x: WIDTH * 0.6, y: PICTURE * 0.6 };

  private constructor(
    readonly page: Page,
    private readonly folder: string,
  ) {}

  static async start(page: Page, folder: string): Promise<Film> {
    const film = new Film(page, folder);
    rmSync(path.join(folder, "frames"), { recursive: true, force: true });
    mkdirSync(path.join(folder, "frames"), { recursive: true });
    await page.addInitScript(LARGER);
    film.session = await page.context().newCDPSession(page);
    await film.fitWindow();
    film.session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      void film.session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      if (film.offSince !== null || !film.begun) return;
      const name = `${String(film.frames.length).padStart(6, "0")}.jpg`;
      writeFileSync(path.join(folder, "frames", name), Buffer.from(data, "base64"));
      film.frames.push({ name, at: Math.max(0, (metadata.timestamp ?? Date.now() / 1000) - film.begun - film.missing) });
    });
    await film.session.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: WIDTH * SHARP, maxHeight: PICTURE * SHARP, everyNthFrame: 1 });
    return film;
  }

  /** Makes the inside of the window exactly as large as the picture. */
  private async fitWindow(): Promise<void> {
    const inside = () => this.page.evaluate(() => ({ width: innerWidth, height: innerHeight, sharp: devicePixelRatio }));
    const { windowId, bounds } = await this.session.send("Browser.getWindowForTarget");
    const now = await inside();
    await this.session.send("Browser.setWindowBounds", {
      windowId,
      bounds: { width: bounds.width! + WIDTH - now.width, height: bounds.height! + PICTURE - now.height },
    });
    for (let i = 0; i < 40; i++) {
      const { width, height, sharp } = await inside();
      if (width === WIDTH && height === PICTURE && sharp === SHARP) return;
      await this.page.waitForTimeout(50);
    }
    throw new Error("The window does not have the size of the film. Start the browser with CAMERA, and the page without a viewport");
  }

  /** From here on the film counts. Everything before was preparation. */
  async action(): Promise<void> {
    this.begun = Date.now() / 1000;
    await this.repaint();
  }

  /** Seconds since the start of the scene, without what was cut out. */
  get time(): number {
    return (this.offSince ?? Date.now() / 1000) - this.begun - this.missing;
  }

  /** Shows a caption from now on. It ends when the next one starts, at the latest. */
  say(text: string): void {
    const last = this.scene.cues.at(-1);
    if (last && last.to > this.time) last.to = this.time;
    this.scene.cues.push({ from: this.time, to: this.time + secondsToSay(text), text });
  }

  /** Waits until everything said so far has been said, and a little longer. */
  async finishSpeaking(extra = 0.4): Promise<void> {
    await this.hold((this.scene.cues.at(-1)?.to ?? 0) - this.time + extra);
  }

  async hold(seconds: number): Promise<void> {
    if (seconds > 0) await this.page.waitForTimeout(seconds * 1000);
  }

  /** Runs something slow with the camera off. If it took long, a note says how much is missing. */
  async cut(wait: () => Promise<unknown>): Promise<void> {
    const seconds = await this.behindTheScenes(wait);
    if (seconds > 2) this.note(`Cut: ${Math.round(seconds)} seconds of waiting`);
  }

  /** Prepares the next picture with the camera off. Nobody waits for this in the app, so there is no note. */
  async behindTheScenes(work: () => Promise<unknown>): Promise<number> {
    this.offSince = Date.now() / 1000;
    await work();
    const seconds = Date.now() / 1000 - this.offSince;
    this.missing += seconds;
    this.offSince = null;
    await this.repaint();
    return seconds;
  }

  /** What is missing, for a few seconds. It stands beside the captions, so it covers nothing. */
  note(text: string, seconds = 3.5): void {
    const { notes } = this.scene;
    const last = notes.at(-1);
    if (last && this.time - last.from < 0.5) notes.pop(); // Both speak of the same cut, and this one says more.
    else if (last && last.to > this.time) last.to = this.time;
    notes.push({ from: this.time, to: this.time + seconds, text });
  }

  /** The camera goes closer from now on, until these parts of the page fill the picture. The scene goes on meanwhile. */
  async lookAt(parts: Locator | readonly Locator[], closest = 2, seconds = 1.1): Promise<void> {
    const boxes: Box[] = [];
    for (const part of [parts].flat()) {
      await part.first().waitFor();
      for (const one of await part.all()) boxes.push(...[await one.boundingBox()].filter((box) => box !== null));
    }
    const left = Math.max(0, Math.min(...boxes.map((b) => b.x)));
    const top = Math.max(0, Math.min(...boxes.map((b) => b.y)));
    const width = Math.min(WIDTH, Math.max(...boxes.map((b) => b.x + b.width))) - left;
    const height = Math.min(PICTURE, Math.max(...boxes.map((b) => b.y + b.height))) - top;
    if (!boxes.length || width <= 0 || height <= 0) throw new Error("The camera cannot find this place");
    this.scene.shots.push({ at: this.time, seconds, box: { x: left, y: top, width, height }, closest });
  }

  /** The camera shows the whole page again. With 0 seconds that is a cut. */
  lookAtAll(seconds = 1.1): void {
    this.scene.shots.push({ at: this.time, seconds, box: null, closest: 1 });
  }

  /** Moves the pointer the way a hand does: quickly in the middle, slowly at both ends. */
  async pointAt(target: Locator, seconds = 0.7): Promise<void> {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("The pointer cannot find this place");
    const to = { x: box.x + Math.min(box.width / 2, 200), y: box.y + box.height / 2 };
    const from = this.pointer;
    const at = this.time;
    for (let t = 0; t < 1; ) {
      t = Math.min(1, (this.time - at) / seconds);
      const eased = t * t * (3 - 2 * t);
      await this.page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
      await this.page.waitForTimeout(1000 / 75);
    }
    this.scene.moves.push({ at, seconds: this.time - at, ...to });
    this.pointer = to;
  }

  async click(target: Locator): Promise<void> {
    await this.pointAt(target);
    await this.hold(0.15);
    this.scene.clicks.push(this.time);
    await this.page.mouse.down();
    await this.page.mouse.up();
  }

  async type(target: Locator, text: string): Promise<void> {
    await this.click(target);
    await target.pressSequentially(text, { delay: 48 });
    await this.hold(0.3);
  }

  /** Scrolls smoothly, so that the eye can follow. */
  async scrollTo(target: Locator, seconds = 1): Promise<void> {
    await target.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "smooth" }));
    await this.hold(seconds);
  }

  private async repaint(): Promise<void> {
    await this.page.evaluate(
      () =>
        new Promise<void>((done) => {
          document.documentElement.style.outline = "1px solid transparent";
          requestAnimationFrame(() => {
            document.documentElement.style.outline = "";
            done();
          });
        }),
    );
  }

  /** Writes the pictures as scene.mp4, and next to it everything that was written down. Returns the length in seconds. */
  async finish(): Promise<number> {
    const end = this.time;
    await this.session.send("Page.stopScreencast").catch(() => {});
    const { folder, frames } = this;
    if (frames.length === 0) throw new Error("Nothing was filmed");
    const list = frames.map(({ name, at }, i) => {
      const next = frames[i + 1]?.at ?? end;
      return `file 'frames/${name}'\nduration ${Math.max(0.001, next - (i === 0 ? 0 : at)).toFixed(4)}`;
    });
    writeFileSync(path.join(folder, "frames.txt"), `${list.join("\n")}\nfile 'frames/${frames.at(-1)!.name}'\n`);
    const colours = "in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv"; // From pictures to film.
    ffmpeg(folder, [
      ...["-f", "concat", "-safe", "0", "-t", end.toFixed(3), "-i", "frames.txt"],
      ...["-vf", `fps=30,scale=${WIDTH * SHARP}:${PICTURE * SHARP}:${colours},tpad=stop_mode=clone:stop_duration=1`, ...COLOURS],
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "14", "-g", "30", "scene.mp4"],
    ]);
    writeFileSync(path.join(folder, "scene.json"), JSON.stringify({ ...this.scene, seconds: end } satisfies Scene, null, 1));
    rmSync(path.join(folder, "frames"), { recursive: true, force: true });
    rmSync(path.join(folder, "frames.txt"));
    return end;
  }
}

export const COLOURS = ["-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];

export const ffmpeg = (cwd: string, args: readonly string[]) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args], { cwd, stdio: ["ignore", "inherit", "inherit"] });
