import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CDPSession, Locator, Page } from "playwright-core";

/**
 * Films a browser page: every picture Chrome draws, with its time. Waiting can be cut out, and the
 * spoken text becomes captions under the picture, so they never cover the app. Needs ffmpeg.
 */

/** The film is 1920 x 1080. The lowest 120 pixels belong to the captions. */
const WIDTH = 1920;
const PICTURE = 960;
const HEIGHT = 1080;
/** One dot of the page is one dot of the film. */
export const VIEWPORT = { width: WIDTH, height: PICTURE };

type Cue = { from: number; to: number; text: string };

/** If somebody has recorded the sentences already, the film gives each one the seconds that it really takes. */
const RECORDED = path.resolve(import.meta.dirname, "../../.cache/voice/seconds.json");
const SPOKEN: Record<string, number> = existsSync(RECORDED) ? JSON.parse(readFileSync(RECORDED, "utf8")) : {};

/** A pointer that can be seen, and letters a quarter larger than normal, so that they can be read on a phone too. */
const PROPS = `(() => {
  const begin = () => {
    const larger = document.createElement("style");
    larger.textContent = "html{font-size:140%!important}";
    document.documentElement.append(larger);
    const pointer = document.createElement("div");
    pointer.id = "film-pointer";
    pointer.style.cssText = "position:fixed;left:-60px;top:0;z-index:2147483647;pointer-events:none;width:33px;height:43px;filter:drop-shadow(0 2px 3px #0007)";
    pointer.innerHTML = '<svg viewBox="0 0 26 34" width="33" height="43"><path d="M2 2v25l6.4-5.6 4.4 10 4.7-2-4.4-9.8H22z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg>';
    document.documentElement.append(pointer);
    addEventListener("mousemove", (e) => { pointer.style.left = e.clientX - 2 + "px"; pointer.style.top = e.clientY - 2 + "px"; }, true);
    addEventListener("mousedown", (e) => {
      const ring = document.createElement("div");
      ring.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;border:3px solid #1f3fbf;border-radius:50%;width:12px;height:12px;left:" + (e.clientX - 9) + "px;top:" + (e.clientY - 9) + "px";
      document.documentElement.append(ring);
      ring.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(4)", opacity: 0 }], { duration: 450, easing: "ease-out" }).onfinish = () => ring.remove();
    }, true);
  };
  if (document.documentElement) begin(); else addEventListener("DOMContentLoaded", begin);
})();`;

export class Film {
  private readonly frames: { name: string; at: number }[] = [];
  private readonly cues: Cue[] = [];
  /** The honest small print: what was cut out. It stands beside the captions, so it covers nothing. */
  private readonly notes: Cue[] = [];
  private session!: CDPSession;
  private begun = 0;
  /** Seconds that were cut out so far, and since when the camera is off. */
  private missing = 0;
  private offSince: number | null = null;
  private pointer = { x: VIEWPORT.width * 0.6, y: VIEWPORT.height * 0.6 };

  private constructor(
    readonly page: Page,
    private readonly folder: string,
  ) {}

  static async start(page: Page, folder: string): Promise<Film> {
    const film = new Film(page, folder);
    rmSync(path.join(folder, "frames"), { recursive: true, force: true });
    mkdirSync(path.join(folder, "frames"), { recursive: true });
    await page.addInitScript(PROPS);
    film.session = await page.context().newCDPSession(page);
    film.session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      void film.session.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
      if (film.offSince !== null || !film.begun) return;
      const name = `${String(film.frames.length).padStart(6, "0")}.jpg`;
      writeFileSync(path.join(folder, "frames", name), Buffer.from(data, "base64"));
      film.frames.push({ name, at: Math.max(0, (metadata.timestamp ?? Date.now() / 1000) - film.begun - film.missing) });
    });
    await film.session.send("Page.startScreencast", { format: "jpeg", quality: 94, maxWidth: WIDTH, maxHeight: PICTURE, everyNthFrame: 1 });
    return film;
  }

  /** From here on the film counts. Everything before was preparation. */
  async action(): Promise<void> {
    this.begun = Date.now() / 1000;
    await this.repaint();
  }

  /** Seconds since the start of the film, without what was cut out. */
  get time(): number {
    return (this.offSince ?? Date.now() / 1000) - this.begun - this.missing;
  }

  /** Shows a caption from now on. It ends when the next one starts, at the latest. */
  say(text: string): void {
    const last = this.cues.at(-1);
    if (last && last.to > this.time) last.to = this.time;
    // Without a recording: about 13 characters a second are easy to read, and comfortable to speak.
    this.cues.push({ from: this.time, to: this.time + (SPOKEN[text] ?? Math.max(2, text.length / 13)), text });
  }

  /** Waits until everything said so far has been said, and a little longer. */
  async finishSpeaking(extra = 0.4): Promise<void> {
    await this.hold((this.cues.at(-1)?.to ?? 0) - this.time + extra);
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

  /** What is missing, for a few seconds. */
  note(text: string, seconds = 3.5): void {
    const last = this.notes.at(-1);
    if (last && this.time - last.from < 0.5) this.notes.pop(); // Both speak of the same cut, and this one says more.
    else if (last && last.to > this.time) last.to = this.time;
    this.notes.push({ from: this.time, to: this.time + seconds, text });
  }

  /** Moves the pointer the way a hand does: quickly in the middle, slowly at both ends. */
  async pointAt(target: Locator, seconds = 0.7): Promise<void> {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error("The camera cannot find this place");
    const to = { x: box.x + Math.min(box.width / 2, 200), y: box.y + box.height / 2 };
    const from = this.pointer;
    const steps = Math.max(8, Math.round(seconds * 60));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const eased = t * t * (3 - 2 * t);
      await this.page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
      await this.page.waitForTimeout(1000 / 75);
    }
    this.pointer = to;
  }

  async click(target: Locator): Promise<void> {
    await this.pointAt(target);
    await this.hold(0.15);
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

  /** Writes this scene without captions, and next to it what is said in it. Returns its length in seconds. */
  async finish(): Promise<number> {
    const end = this.time;
    await this.session.send("Page.stopScreencast").catch(() => {});
    const { folder, frames, cues, notes } = this;
    if (frames.length === 0) throw new Error("Nothing was filmed");
    const list = frames.map(({ name, at }, i) => {
      const next = frames[i + 1]?.at ?? end;
      return `file 'frames/${name}'\nduration ${Math.max(0.001, next - (i === 0 ? 0 : at)).toFixed(4)}`;
    });
    writeFileSync(path.join(folder, "frames.txt"), `${list.join("\n")}\nfile 'frames/${frames.at(-1)!.name}'\n`);
    const colours = "in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv"; // From pictures to film.
    ffmpeg(folder, [
      ...["-f", "concat", "-safe", "0", "-i", "frames.txt", "-t", end.toFixed(3)],
      ...["-vf", `fps=30,scale=${WIDTH}:${PICTURE}:flags=lanczos:${colours}`, ...COLOURS],
      ...["-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "scene.mp4"],
    ]);
    writeFileSync(path.join(folder, "scene.json"), JSON.stringify({ seconds: end, cues, notes } satisfies Scene));
    rmSync(path.join(folder, "frames"), { recursive: true, force: true });
    rmSync(path.join(folder, "frames.txt"));
    return end;
  }
}

type Scene = { seconds: number; cues: Cue[]; notes?: Cue[] };

const COLOURS = ["-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709"];

const ffmpeg = (cwd: string, args: readonly string[]) => execFileSync("ffmpeg", ["-y", "-v", "error", ...args], { cwd, stdio: ["ignore", "inherit", "inherit"] });

/** Puts the scenes together and adds the captions. They are also written as a file for YouTube, and as a text to speak. */
export function joinScenes(folder: string, scenes: readonly string[], name: string, preset: "medium" | "ultrafast"): { file: string; seconds: number } {
  const cues: Cue[] = [];
  const notes: Cue[] = [];
  let seconds = 0;
  for (const scene of scenes) {
    const part = JSON.parse(readFileSync(path.join(folder, scene, "scene.json"), "utf8")) as Scene;
    const inFilm = ({ from, to, text }: Cue): Cue => ({ from: from + seconds, to: Math.min(to, part.seconds) + seconds, text });
    cues.push(...part.cues.map(inFilm));
    notes.push(...(part.notes ?? []).map(inFilm));
    seconds += part.seconds;
  }
  // A folder of its own, so that two runs at the same time cannot write into the same film.
  const work = path.join(folder, `join-${process.pid}`);
  mkdirSync(work);
  writeFileSync(path.join(work, "scenes.txt"), scenes.map((scene) => `file '../${scene}/scene.mp4'\n`).join(""));
  writeFileSync(path.join(work, "captions.ass"), toAss(cues, notes));
  ffmpeg(work, [
    ...["-f", "concat", "-safe", "0", "-i", "scenes.txt"],
    ...["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest"], // Some editors refuse a film without a sound track.
    ...["-vf", `pad=${WIDTH}:${HEIGHT}:0:0:color=0x14203a,ass=captions.ass`, ...COLOURS],
    ...["-c:v", "libx264", "-preset", preset, "-crf", "18", "-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "film.mp4"],
  ]);
  const file = path.join(folder, `${name}.mp4`);
  renameSync(path.join(work, "film.mp4"), file);
  rmSync(work, { recursive: true });
  writeFileSync(path.join(folder, `${name}.srt`), toSrt(cues));
  writeFileSync(path.join(folder, `${name}-to-speak.txt`), cues.map((c) => `${clock(c.from, ".").slice(3, 8)}  ${c.text}`).join("\n\n"));
  return { file, seconds };
}
/** 12.5 becomes 00:00:12,500. */
function clock(seconds: number, comma: string): string {
  const ms = Math.round(seconds * 1000);
  const part = (n: number, digits = 2) => String(n).padStart(digits, "0");
  return `${part(Math.floor(ms / 3_600_000))}:${part(Math.floor(ms / 60_000) % 60)}:${part(Math.floor(ms / 1000) % 60)}${comma}${part(ms % 1000, 3)}`;
}

export const toSrt = (cues: readonly Cue[]): string =>
  cues.map((c, i) => `${i + 1}\n${clock(c.from, ",")} --> ${clock(c.to, ",")}\n${c.text}\n`).join("\n");

/** Captions stand in the middle of the dark bar, notes in its upper right corner. */
function toAss(cues: readonly Cue[], notes: readonly Cue[]): string {
  const time = (s: number) => clock(s, ".").slice(1, 11);
  const line = (style: string) => (c: Cue) => `Dialogue: 0,${time(c.from)},${time(c.to)},${style},,0,0,0,,${c.text.replace(/\n/g, "\\N")}`;
  const styles = `Style: Default,Segoe UI Semibold,35,&H00FFFFFF,&H00FFFFFF,&H003A2014,&H003A2014,0,0,0,0,100,100,0,0,1,0,0,2,120,120,18,1
Style: Note,Segoe UI Semibold,25,&H0084E8FF,&H0084E8FF,&H003A2014,&H003A2014,0,0,0,0,100,100,0,0,1,0,0,9,24,28,${PICTURE + 8},1`;
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${WIDTH}
PlayResY: ${HEIGHT}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${[...cues.map(line("Default")), ...notes.map(line("Note"))].join("\n")}
`;
}
