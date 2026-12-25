import { secondsToSay, WIDTH, type Cue, type Scene } from "./film";
import { DESK } from "./photo";

/**
 * The scenes of the film that do not show the app. They are drawn, so they can be changed without
 * filming anything again. `motion` moves the elements with `tl`, a GSAP timeline.
 */
export type Drawing = { css: string; html: string; motion: string; pictures: Record<string, string> };
export type Card = { scene: Scene; drawing: Drawing };

/** What is said during a drawn scene. Nobody has to wait for it here, so the time is only counted. */
class Telling {
  readonly cues: Cue[] = [];
  time = 0;

  /** Says this, then waits a little. Returns when it begins. */
  say(text: string, pause = 0.4): number {
    const from = this.time;
    const to = from + secondsToSay(text);
    this.cues.push({ from, to, text });
    this.time = to + pause;
    return from;
  }

  card(drawing: Drawing): Card {
    return { scene: { seconds: this.time, cues: this.cues, notes: [], shots: [], moves: [], clicks: [] }, drawing };
  }
}

const seconds = (s: number) => Number(s.toFixed(2));

/** A sheet of paper lies on the desk. Puts the point (across, down) of the sheet in the middle of the picture, or beside it. */
const sheetAt = (sheet: { width: number; height: number }, across: number, down: number, scale: number, middle = WIDTH / 2) =>
  `x: ${Math.round(middle - across * sheet.width * scale)}, y: ${Math.round(480 - down * sheet.height * scale)}, scale: ${scale}`;

/** The problem: a form on a table, closer and closer to the hard parts. */
export function paper(form: string): Card {
  const told = new Telling();
  told.say("This is a form from a clinic. If you read slowly, or are still learning English, this page can stand between you and a doctor.", 0);
  const fact = told.say("In a KFF survey, 34% of adults with limited English said that made health forms hard to fill out.");
  const sheet = { width: 690, height: 893 };
  return told.card({
    pictures: { "form.jpg": form },
    css: `#paper-desk{position:absolute;inset:0;${DESK}}
      #paper-sheet{position:absolute;left:0;top:0;width:${sheet.width}px;height:${sheet.height}px;transform-origin:0 0;box-shadow:0 14px 50px rgb(0 0 0 / .6)}
      #paper-fact{position:absolute;right:70px;top:170px;width:610px;padding:44px 50px 40px;border-radius:10px;background:#14203a;color:#fff;box-shadow:0 24px 60px rgb(0 0 0 / .45)}
      #paper-fact b{display:block;font-size:210px;line-height:.95;font-weight:750;letter-spacing:-.03em;color:#ffe884}
      #paper-fact p{margin-top:22px;font-size:41px;line-height:1.24;font-weight:550}
      #paper-fact small{display:block;margin-top:26px;font-size:25px;line-height:1.3;color:#c9d3e8}`,
    html: `<div id="paper-desk"></div><img id="paper-sheet" src="assets/form.jpg" alt="">
      <div id="paper-fact"><b>34%</b><p>of adults with limited English said it made health forms hard to fill out</p><small>KFF Survey on Racism, Discrimination and Health, 2023</small></div>`,
    motion: `gsap.set("#paper-sheet", { ${sheetAt(sheet, 0.5, 0.5, 1)}, rotation: -1.2 });
      gsap.set("#paper-fact", { x: 760 });
      tl.to("#paper-sheet", { ${sheetAt(sheet, 0.5, 0.235, 2.35)}, duration: 2.8, ease: "power2.inOut" }, 1.1);
      tl.to("#paper-sheet", { ${sheetAt(sheet, 0.5, 0.56, 2.35)}, duration: ${seconds(fact - 4.5)}, ease: "sine.inOut" }, 4.1);
      tl.to("#paper-sheet", { ${sheetAt(sheet, 0.36, 0.785, 2)}, x: ${Math.round(620 - 0.36 * sheet.width * 2)}, duration: 1.5, ease: "power2.inOut" }, ${seconds(fact - 0.3)});
      tl.to("#paper-fact", { x: 0, duration: 0.9, ease: "power3.out" }, ${seconds(fact + 0.55)});`,
  });
}

/** What she gets: her form, and the sheet that says what is left to do. */
export function result(sheets: readonly [string, string]): Card {
  const told = new Telling();
  told.say(
    "The result is her own form, ready to print and sign, and a sheet in Spanish that says what is left to do. It is made on her device. Nothing is sent to the office.",
    0.6,
  );
  const said = told.time - 0.6;
  const sheet = { width: 684, height: 885 };
  const gap = 56;
  const world = { width: sheet.width * 2 + gap, height: sheet.height };
  const second = (across: number) => (sheet.width + gap + across * sheet.width) / world.width;
  const first = (across: number) => (across * sheet.width) / world.width;
  return told.card({
    pictures: { "sheet-1.png": sheets[0], "sheet-2.png": sheets[1] },
    css: `#result-desk{position:absolute;inset:0;background:#e6ebf3}
      #result-sheets{position:absolute;left:0;top:0;width:${world.width}px;height:${world.height}px;transform-origin:0 0}
      #result-sheets img{position:absolute;top:0;width:${sheet.width}px;height:${sheet.height}px;object-fit:cover;object-position:top;background:#fff;box-shadow:0 1px 0 #b9c4d6,0 18px 32px -14px rgb(20 32 58 / .5)}
      #result-first{left:0}#result-second{right:0}`,
    html: `<div id="result-desk"></div><div id="result-sheets"><img id="result-first" src="assets/sheet-1.png" alt=""><img id="result-second" src="assets/sheet-2.png" alt=""></div>`,
    motion: `gsap.set("#result-sheets", { ${sheetAt(world, first(0.5), 0.5, 1)} });
      tl.to("#result-sheets", { ${sheetAt(world, first(0.5), 0.25, 2.1)}, duration: 1.3, ease: "power2.inOut" }, 0.7);
      tl.fromTo("#result-second", { x: 420, opacity: 0 }, { x: 0, opacity: 1, duration: 1.3, ease: "power2.out" }, ${seconds(said * 0.32)});
      tl.to("#result-sheets", { ${sheetAt(world, second(0.5), 0.25, 2.1)}, duration: 1.4, ease: "power2.inOut" }, ${seconds(said * 0.32)});
      tl.to("#result-sheets", { ${sheetAt(world, 0.5, 0.5, 1)}, duration: 1.4, ease: "power2.inOut" }, ${seconds(said * 0.64)});`,
  });
}

export type Measured = { forms: string; found: string; rows: readonly (readonly [number: string, what: string])[]; note: string };

/** What was measured. */
export function numbers({ forms, found, rows, note }: Measured): Card {
  const told = new Telling();
  told.say(`On ${forms} test forms it found ${found} questions. What it got wrong is in the repository too.`, 0.5);
  return told.card({
    pictures: {},
    css: `#numbers-desk{position:absolute;inset:0;background:#e6ebf3}
      #numbers-all{position:absolute;left:150px;right:150px;top:84px;color:#14203a}
      #numbers-all h1{font-size:66px;line-height:1.1;font-weight:700;letter-spacing:-.01em}
      #numbers-all p{display:grid;grid-template-columns:560px 1fr;align-items:baseline;margin-top:34px;font-size:43px;line-height:1.2}
      #numbers-all b{font-size:104px;line-height:1;font-weight:750;letter-spacing:-.02em;color:#1f3fbf}
      #numbers-all small{display:block;margin-top:46px;font-size:29px;line-height:1.35;color:#4d5970}`,
    html: `<div id="numbers-desk"></div><div id="numbers-all"><h1>Measured, with every mistake</h1>
      ${rows.map(([number, what], i) => `<p id="numbers-row-${i}"><b>${number}</b><span>${what}</span></p>`).join("")}<small id="numbers-note">${note}</small></div>`,
    motion: rows
      .map((_, i) => `tl.fromTo("#numbers-row-${i}", { opacity: 0, x: -26 }, { opacity: 1, x: 0, duration: 0.55, ease: "power3.out" }, ${seconds(0.45 + i * 0.6)});`)
      .concat(`tl.fromTo("#numbers-note", { opacity: 0 }, { opacity: 1, duration: 0.5 }, ${seconds(0.6 + rows.length * 0.6)});`)
      .join("\n"),
  });
}

/** Whom it could help, and where to find it. The addresses stay until the end, so that there is time to read them. */
export function goodbye(site: string, repository: string): Card {
  const told = new Telling();
  told.say("About 26 million people in the United States speak English less than very well.");
  const name = told.say("FormBridge. Paper forms, in your language.", 2.6);
  return told.card({
    pictures: {},
    css: `#goodbye-night{position:absolute;inset:0;background:#14203a}
      .goodbye-top{position:absolute;left:0;right:0;top:128px;height:470px;display:grid;align-content:center;justify-items:center;color:#fff;text-align:center}
      #goodbye-people i{font-size:52px;font-style:normal;font-weight:550}
      #goodbye-people b{font-size:216px;line-height:1;font-weight:750;letter-spacing:-.03em;color:#ffe884}
      #goodbye-people p{margin-top:30px;font-size:52px;line-height:1.25;font-weight:550}
      #goodbye-people small{margin-top:20px;font-size:27px;color:#c9d3e8}
      #goodbye-name div{display:flex;align-items:center;gap:46px;font-size:150px;line-height:1;font-weight:750;letter-spacing:-.02em}
      #goodbye-name svg{width:236px;height:auto}
      #goodbye-name p{margin-top:44px;font-size:60px;font-weight:550}
      #goodbye-links{position:absolute;left:0;right:0;top:664px;text-align:center;font-size:48px;line-height:1.5;font-weight:600;color:#ffe884}
      #goodbye-links small{display:block;margin-top:30px;font-size:27px;font-weight:400;color:#c9d3e8}`,
    html: `<div id="goodbye-night"></div>
      <div id="goodbye-people" class="goodbye-top"><i>About</i><b>26 million</b><p>people in the United States<br>speak English less than very well</p><small>KFF, 2024</small></div>
      <div id="goodbye-name" class="goodbye-top"><div>
        <svg viewBox="2 4 36 22"><path d="M3 9h11v16H3z" fill="#fff"/><path d="M26 9h11v16H26z" fill="#ffe884"/><path d="M8.5 15C12 1.5 28 1.5 31.5 15" fill="none" stroke="#8fa8ff" stroke-width="2.6" stroke-linecap="round"/><path d="M6 18.5h5M6 21.5h5M29 18.5h5M29 21.5h5" stroke="#14203a" stroke-width="1.4" stroke-linecap="round" opacity=".55"/></svg>
        <span>FormBridge</span></div><p>Paper forms, in your language.</p></div>
      <div id="goodbye-links">${site}<br>${repository}<small>FormBridge runs on free AI models. This is not legal, medical, or immigration advice.</small></div>`,
    motion: `gsap.set("#goodbye-name", { opacity: 0, scale: 0.94 });
      tl.fromTo("#goodbye-people", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.7, ease: "power3.out" }, 0.25);
      tl.to("#goodbye-people", { opacity: 0, y: -24, duration: 0.35, ease: "power2.in" }, ${seconds(name - 0.45)});
      tl.to("#goodbye-name", { opacity: 1, scale: 1, duration: 0.7, ease: "power3.out" }, ${seconds(name - 0.1)});`,
  });
}
