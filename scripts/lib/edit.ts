import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Card, Drawing } from "./cards";
import { COLOURS, ffmpeg, HEIGHT, PICTURE, WIDTH, type Cue, type Scene, type Shot } from "./film";

/**
 * Makes the film out of its scenes. The camera goes close to what is spoken about, the pointer is
 * drawn, and the captions stand under the picture. HyperFrames turns it into pictures, on this
 * computer: https://github.com/heygen-com/hyperframes (Apache 2.0). Its usage statistics are off.
 */
const HYPERFRAMES = "hyperframes@0.10.71";
const GSAP = "https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"; // HyperFrames brings its own copy of this.

/** Seconds in which the next scene slides over the last one, like a sheet of paper. */
const SLIDE = 0.7;
/** The film is made in pieces of at most so many seconds. One browser is as fast as three, and needs less memory. */
const PIECE = 24;
/** The pointer goes away if it has nothing to do for so long. Otherwise it covers what one should read. */
const IDLE = 1.8;

const num = (n: number) => Number(n.toFixed(3));
const inFrames = (seconds: number) => Math.round(seconds * 30) / 30;

/** Where the page has to be for this shot. The camera never looks past its edge. */
export function aim({ box, closest }: Pick<Shot, "box" | "closest">): { x: number; y: number; scale: number } {
  if (!box) return { x: 0, y: 0, scale: 1 };
  const room = 36;
  const scale = Math.max(1, Math.min(closest, WIDTH / (box.width + 2 * room), PICTURE / (box.height + 2 * room)));
  const place = (size: number, middle: number) => num(Math.min(0, Math.max(size - size * scale, size / 2 - middle * scale)));
  return { x: place(WIDTH, box.x + box.width / 2), y: place(PICTURE, box.y + box.height / 2), scale: num(scale) };
}

/** One camera move after the other. A move waits for the one before it, and a cut ends the one before it. */
export function inTurn(shots: readonly Shot[]): Shot[] {
  const result: Shot[] = [];
  for (const shot of shots) {
    const last = result.at(-1);
    const end = last ? last.at + last.seconds : 0;
    if (last && shot.at < end && shot.seconds === 0) last.seconds = Math.max(0, shot.at - last.at);
    result.push({ ...shot, at: shot.seconds === 0 ? shot.at : Math.max(shot.at, end) });
  }
  return result;
}

/** When the pointer can be seen: from a little before it moves until it has rested for a while. */
export function awake({ moves, clicks }: Pick<Scene, "moves" | "clicks">): { from: number; to: number }[] {
  const busy = [...moves.map((m) => ({ from: m.at, to: m.at + m.seconds + IDLE })), ...clicks.map((at) => ({ from: at, to: at + IDLE }))];
  const result: { from: number; to: number }[] = [];
  for (const { from, to } of busy.sort((a, b) => a.from - b.from)) {
    const last = result.at(-1);
    if (last && from - last.to < 0.8) last.to = Math.max(last.to, to);
    else result.push({ from, to });
  }
  return result;
}

/** A recorded scene: the page in front of a camera, and the pointer on it. */
export function recorded(name: string, folder: string): Card {
  const scene = JSON.parse(readFileSync(path.join(folder, "scene.json"), "utf8")) as Scene;
  const camera = `#${name}-camera`;
  const pointer = `#${name}-pointer`;
  /** On the screen the pointer grows a little when the camera is close, but not as much as the page. */
  const size = (scale: number) => num((1.1 + 0.35 * (scale - 1)) / scale);
  const lines = [`gsap.set("${camera}", { x: 0, y: 0, scale: 1 });`, `gsap.set("${pointer}", { x: ${WIDTH * 0.6}, y: ${PICTURE * 0.6}, scale: ${size(1)}, opacity: 0 });`];
  for (const shot of inTurn(scene.shots)) {
    const to = aim(shot);
    const how = shot.seconds ? `duration: ${num(shot.seconds)}, ease: "power2.inOut"` : "duration: 0";
    lines.push(`tl.to("${camera}", { x: ${to.x}, y: ${to.y}, scale: ${to.scale}, ${how} }, ${num(shot.at)});`);
    lines.push(`tl.to("${pointer}", { scale: ${size(to.scale)}, ${how} }, ${num(shot.at)});`);
  }
  for (const move of scene.moves) lines.push(`tl.to("${pointer}", { x: ${num(move.x - 2)}, y: ${num(move.y - 2)}, duration: ${num(move.seconds)}, ease: "sine.inOut" }, ${num(move.at)});`);
  for (const { from, to } of awake(scene)) {
    lines.push(`tl.to("${pointer}", { opacity: 1, duration: 0.15 }, ${num(from)});`);
    if (to < scene.seconds) lines.push(`tl.to("${pointer}", { opacity: 0, duration: 0.3 }, ${num(to)});`);
  }
  for (const at of scene.clicks) {
    lines.push(`tl.to("${pointer} path", { scale: 0.78, transformOrigin: "0 0", duration: 0.08, ease: "power2.out" }, ${num(Math.max(0, at - 0.08))});`);
    lines.push(`tl.to("${pointer} path", { scale: 1, duration: 0.18, ease: "power2.out" }, ${num(at + 0.02)});`);
  }
  const all = num(scene.seconds + SLIDE);
  return {
    scene,
    drawing: {
      pictures: { [`${name}.mp4`]: path.join(folder, "scene.mp4") },
      css: `${camera}{position:absolute;left:0;top:0;width:${WIDTH}px;height:${PICTURE}px;transform-origin:0 0;will-change:transform}
        #${name}-page{position:absolute;left:0;top:0;width:${WIDTH}px;height:${PICTURE}px}
        ${pointer}{position:absolute;left:0;top:0;width:33px;height:43px;transform-origin:2px 2px;overflow:visible}`,
      html: `<div id="${name}-camera" data-layout-allow-overflow>
        <video id="${name}-page" class="clip" data-start="0" data-duration="${all}" data-track-index="0" src="assets/${name}.mp4" muted playsinline></video>
        <svg id="${name}-pointer" viewBox="0 0 26 34"><path d="M3 4v25l6.4-5.6 4.4 10 4.7-2-4.4-9.8H23z" fill="#000" stroke="#000" stroke-width="3.4" stroke-linejoin="round" opacity=".22"/>
        <path d="M2 2v25l6.4-5.6 4.4 10 4.7-2-4.4-9.8H22z" fill="#111" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></div>`,
      motion: lines.join("\n"),
    },
  };
}

export type Part = Card & { name: string };
/** Its name changes whenever something in it changes. So a piece that is there already can be used again. */
type Piece = { from: number; to: number; file: string };

/**
 * Puts the parts one after the other. Writes the film, and the captions as a file for YouTube and as a text to speak.
 * To "look" is quick: it only writes two pictures for every sentence.
 */
export function editFilm(root: string, folder: string, parts: readonly Part[], name: string, quality: "draft" | "delivery" | "look"): { file: string; seconds: number } {
  const work = path.join(folder, "edit");
  mkdirSync(work, { recursive: true });
  // Windows does not delete a folder that is open somewhere, but it does empty it.
  for (const old of readdirSync(work)) rmSync(path.join(work, old), { recursive: true, force: true });
  for (const part of ["assets", "compositions"]) mkdirSync(path.join(work, part));
  const letters = appLetters(root, path.join(work, "assets"));

  const cues: Cue[] = [];
  const notes: Cue[] = [];
  const hosts: string[] = [];
  const pieces: Piece[] = [];
  const style = captionsFile([], [], letters);
  let before = "";
  let at = 0;
  parts.forEach(({ name: part, scene, drawing }, i) => {
    const seconds = inFrames(scene.seconds);
    const inFilm = ({ from, to, text }: Cue): Cue => ({ from: at + from, to: at + Math.min(to, seconds), text });
    cues.push(...scene.cues.map(inFilm));
    notes.push(...scene.notes.map(inFilm));
    writeFileSync(path.join(work, "compositions", `${part}.html`), sceneFile(part, drawing, letters, i > 0));
    let looks = `${seconds} ${sceneFile(part, drawing, letters, false)}`;
    for (const [file, source] of Object.entries(drawing.pictures)) {
      copyFileSync(source, path.join(work, "assets", file));
      looks += ` ${file} ${statSync(source).size} ${statSync(source).mtimeMs}`;
    }
    const count = Math.max(1, Math.ceil(seconds / PIECE));
    for (let n = 0; n < count; n++) {
      const [from, to] = [inFrames((seconds * n) / count), inFrames((seconds * (n + 1)) / count)];
      // The end of the scene before it can still be seen while the first piece slides in.
      const shows = [quality, style, from, to, looks, n === 0 ? `${sceneFile(part, drawing, letters, i > 0)} ${before}` : "", JSON.stringify([scene.cues, scene.notes])].join("\n");
      pieces.push({ from: at + from, to: at + to, file: `${part}-${n + 1}-${createHash("sha1").update(shows).digest("hex").slice(0, 12)}.mp4` });
    }
    before = looks;
    const isLast = i === parts.length - 1;
    hosts.push(
      `<div id="${part}" data-composition-id="${part}" data-composition-src="compositions/${part}.html" data-start="${num(at)}" data-duration="${num(seconds + (isLast ? 0 : SLIDE))}" data-track-index="${i % 2}" data-track-kind="graphics" data-width="${WIDTH}" data-height="${HEIGHT}" style="z-index:${i + 1}"></div>`,
    );
    at += seconds;
  });
  const total = num(at);
  writeFileSync(path.join(work, "compositions/captions.html"), captionsFile(cues, notes, letters));
  hosts.push(
    `<div id="captions" data-composition-id="captions" data-composition-src="compositions/captions.html" data-start="0" data-duration="${total}" data-track-index="2" data-track-kind="captions" data-width="${WIDTH}" data-height="${HEIGHT}" style="z-index:${parts.length + 1}"></div>`,
  );
  writeFileSync(path.join(work, "hyperframes.json"), JSON.stringify({ name }));
  writeFileSync(
    path.join(work, "index.html"),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>FormBridge</title>
<script src="${GSAP}"></script>
<style>*{box-sizing:border-box;margin:0}body{width:${WIDTH}px;height:${HEIGHT}px;overflow:hidden;background:#14203a}#root{position:relative;width:${WIDTH}px;height:${HEIGHT}px;background:#14203a}</style>
</head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="${WIDTH}" data-height="${HEIGHT}" data-fps="30">
${hosts.join("\n")}
</div>
<script>
window.__timelines = window.__timelines || {};
window.__timelines["main"] = gsap.timeline({ paused: true });
</script>
</body>
</html>
`,
  );

  if (quality === "look") {
    const times = cues.flatMap(({ from, to }) => [from + (to - from) * 0.4, to - 0.2]).map((time) => time.toFixed(1));
    hyperframes(work, ["snapshot", "--no-end", "--at", times.join(","), "-o", "look"]);
    return { file: path.join(work, "look"), seconds: total };
  }

  const made = path.join(folder, "pieces");
  mkdirSync(made, { recursive: true });
  for (const [i, { from, to, file }] of pieces.entries()) {
    if (!existsSync(path.join(made, file))) {
      hyperframes(work, ["render", "--quality", quality, "--workers", "1", "--start", String(num(from)), "--end", String(num(to)), "-o", "piece.mp4"]);
      copyFileSync(path.join(work, "piece.mp4"), path.join(made, file));
    }
    console.log(`piece ${i + 1} of ${pieces.length}: ${file}`);
  }
  for (const old of readdirSync(made)) if (!pieces.some(({ file }) => file === old)) rmSync(path.join(made, old));
  writeFileSync(path.join(work, "pieces.txt"), pieces.map(({ file }) => `file '../pieces/${file}'\n`).join(""));
  // Some editors refuse a film without a sound track.
  const silence = ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest", "-map", "0:v", "-map", "1:a", "-c:a", "aac", "-b:a", "64k"];
  ffmpeg(work, ["-f", "concat", "-safe", "0", "-i", "pieces.txt", ...silence, "-c:v", "copy", ...COLOURS.slice(2), "-movflags", "+faststart", `../${name}.mp4`]);
  writeFileSync(path.join(folder, `${name}.srt`), toSrt(cues));
  writeFileSync(path.join(folder, `${name}-to-speak.txt`), cues.map((c) => `${clock(c.from, ".").slice(3, 8)}  ${c.text}`).join("\n\n"));
  return { file: path.join(folder, `${name}.mp4`), seconds: total };
}

/** Runs HyperFrames without installing it into this project, and without its usage statistics. What it reports goes to edit/log.txt. */
function hyperframes(cwd: string, args: readonly string[]): void {
  const log = openSync(path.join(cwd, "log.txt"), "a");
  execFileSync("npx", ["--yes", HYPERFRAMES, ...args], {
    cwd,
    stdio: ["ignore", log, log],
    shell: process.platform === "win32", // npx is a script there. No word in here has a space.
    env: { ...process.env, HYPERFRAMES_NO_TELEMETRY: "1", DO_NOT_TRACK: "1", npm_config_ignore_scripts: "true" },
  });
}

/** The letters of the app, for everything that is written in the film. */
function appLetters(root: string, assets: string): string {
  const chunks = path.join(root, ".next/static/chunks");
  const css = readdirSync(chunks).filter((file) => file.endsWith(".css")).map((file) => readFileSync(path.join(chunks, file), "utf8")).join("\n");
  const faces = [...new Set(css.match(/@font-face\{font-family:Atkinson Hyperlegible Next;[^}]*\}/g))];
  if (!faces.length) throw new Error("The letters of the app are not in the build");
  return faces
    .map((face) =>
      face.replace(/url\(([^)]*\/)?([^)/]+)\)/, (_, __, file: string) => {
        copyFileSync(path.join(root, ".next/static/media", file), path.join(assets, file));
        return `url(assets/${file})`;
      }),
    )
    .join("\n");
}

const LETTERS = `font-family:"Atkinson Hyperlegible Next",sans-serif`;

function sceneFile(name: string, { css, html, motion }: Drawing, letters: string, slides: boolean): string {
  return `<template>
<style>
${letters}
#root{position:absolute;inset:0;${LETTERS}}
#root *{box-sizing:border-box;margin:0}
#${name}-stage{position:absolute;left:0;top:0;width:${WIDTH}px;height:${PICTURE}px;overflow:hidden;box-shadow:0 0 50px rgb(20 32 58 / .45)}
${css}
</style>
<div id="root" data-composition-id="${name}" data-width="${WIDTH}" data-height="${HEIGHT}">
<div id="${name}-stage" data-layout-allow-overflow>
${html}
</div>
</div>
<script>
(() => {
const tl = gsap.timeline({ paused: true });
${slides ? `tl.fromTo("#${name}-stage", { x: ${WIDTH + 60} }, { x: 0, duration: ${SLIDE}, ease: "power3.inOut" }, 0);` : ""}
${motion}
window.__timelines["${name}"] = tl;
})();
</script>
</template>
`;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** Captions stand in the middle of the dark bar. What was cut out is said on a small label above it. */
function captionsFile(cues: readonly Cue[], notes: readonly Cue[], letters: string): string {
  const clip = (kind: string) => ({ from, to, text }: Cue, i: number) =>
    `<p id="${kind}-${i + 1}" class="clip ${kind}" data-start="${num(from)}" data-duration="${num(to - from)}" data-track-index="${kind === "say" ? 0 : 1}"><span>${escape(text)}</span></p>`;
  return `<template>
<style>
${letters}
#root{position:absolute;inset:0;${LETTERS}}
#captions-bar{position:absolute;left:0;right:0;bottom:0;height:${HEIGHT - PICTURE}px;background:#14203a}
.say{position:absolute;left:150px;right:150px;bottom:0;height:${HEIGHT - PICTURE}px;margin:0;display:grid;place-items:center;color:#fff;font-size:37px;line-height:1.24;font-weight:550;text-align:center}
.say span{text-wrap:balance}
.note{position:absolute;right:36px;bottom:${HEIGHT - PICTURE - 1}px;margin:0;padding:9px 20px 7px;border-radius:9px 9px 0 0;background:#14203a;color:#ffe884;font-size:27px;line-height:1.2;font-weight:550}
</style>
<div id="root" data-composition-id="captions" data-width="${WIDTH}" data-height="${HEIGHT}">
<div id="captions-bar"></div>
${cues.map(clip("say")).join("\n")}
${notes.map(clip("note")).join("\n")}
</div>
<script>
window.__timelines["captions"] = gsap.timeline({ paused: true });
</script>
</template>
`;
}

/** 12.5 becomes 00:00:12,500. */
function clock(seconds: number, comma: string): string {
  const ms = Math.round(seconds * 1000);
  const part = (n: number, digits = 2) => String(n).padStart(digits, "0");
  return `${part(Math.floor(ms / 3_600_000))}:${part(Math.floor(ms / 60_000) % 60)}:${part(Math.floor(ms / 1000) % 60)}${comma}${part(ms % 1000, 3)}`;
}

export const toSrt = (cues: readonly Cue[]): string =>
  cues.map((c, i) => `${i + 1}\n${clock(c.from, ",")} --> ${clock(c.to, ",")}\n${c.text}\n`).join("\n");
