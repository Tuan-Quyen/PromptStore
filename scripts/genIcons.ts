/**
 * Generates the icon data and motion CSS from the vendored, trimmed "Lucide icon motion" source.
 *
 *   npm run icons:gen                 source.json -> src/components/icons/data.ts + motion.css
 *   npm run icons:gen -- --trim <dir> <dir>/{data.json,fill.json,mapping.tsv} -> scripts/icons/source.json
 *
 * Lucide v1.87.0 shapes (ISC), fill roles and CSS animations come from the artifact; the animation, fill and vivid
 * effect logic (`genAnim`, `css`, `ride`, `sparkOf`, `sparkCss`, `shineCss`) is a port of the artifact's page script,
 * restricted to the verbs, particle kinds and shapes the vendored icons use (anything else throws).
 * See src/components/icons/LICENSE.
 *
 * Fill roles, one letter per element: F filled + cut by the mask, G filled (sits in a hole), H hole (cut, black in
 * the mask), K line cut out of a fill, X line that keeps its ink and also cuts a wider gap, S plain stroke.
 *
 * Vivid effects, all of them only while an <Icon play="hover|once|loop"> plays:
 *   sparks  particles around the icon (`fx`: kind, loop seconds, peak percent, direction); colours are --icon-* tokens
 *   props   a few icons act out a small scene with extra shapes (`scenes`)
 *   shine   a band of light crossing a filled icon, a rect inside its mask
 *   once    play="once" is the artifact's "On toggle" mode: a pop, the sparks and the shine once; no verb, no props
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

type SpecRow = [
  name: string,
  verb: string,
  targets: number[] | 0,
  noun: string,
  dir: string,
  bb?: number[],
];
/** [particle kind, loop length in seconds, the moment they go off in percent, direction x, direction y] */
type Fx = [
  kind: string,
  seconds: number,
  at?: number,
  dx?: number,
  dy?: number,
];
type Attrs = Record<string, string>;
/** A scene prop: [tag, attributes, colour token]. The colour token is the part after --icon-. */
type PropPart = [tag: string, attrs: Attrs, color?: string];
type Source = {
  ver: string;
  icons: Record<string, { els: string[]; fill: string; fx: Fx }>;
  /** Hand-tuned rows carry their CSS template; spec rows are turned into CSS by `genAnim`. */
  anim: Record<string, { css: string } | { spec: SpecRow }>;
  /** Icons that act out a scene: its props, its CSS (appended to the icon's animation) and the particles that go with it. */
  scenes: Record<string, { props: PropPart[]; css: string; fx: Fx }>;
};
type Element = [tag: string, attrs: Record<string, string>];

const root = resolve(import.meta.dirname, "..");
const sourcePath = resolve(root, "scripts/icons/source.json");
const dataPath = resolve(root, "src/components/icons/data.ts");
const cssPath = resolve(root, "src/components/icons/motion.css");

const r2 = (q: number) => +q.toFixed(2);

// ---- animation verbs --------------------------------------------------------------------------------------------
// "@" is the scope selector, "%" the keyframe name prefix.
function genAnim(
  [, verb, tg, noun, dirS, bb]: SpecRow,
  elementCount: number,
): string {
  const t = tg && tg.length ? tg : null;
  const S = t ? `@ :is(${t.map((i) => ".e" + i).join(",")})` : "@>*";
  const ids = t || [];
  const box = (o?: string) =>
    t && bb
      ? `transform-origin:${bb[0]}px ${o === "b" ? bb[3] : o === "t" ? bb[2] : bb[1]}px;`
      : t
        ? `transform-box:fill-box;transform-origin:${o === "b" ? "50% 100%" : o === "t" ? "50% 0" : "center"};`
        : `transform-origin:${o === "b" ? "12px 22px" : o === "t" ? "12px 2px" : "12px 12px"};`;
  const own = (o?: string) =>
    `transform-box:fill-box;transform-origin:${o === "b" ? "50% 100%" : "center"};`;
  const [dx, dy] = dirS ? dirS.split(",").map(Number) : [0, -1];
  // The artifact staggers up to 24 elements; rules for elements an icon does not have are dead, so stop at its own count.
  const stag = (k: number, n = elementCount, tail = "") =>
    Array.from({ length: t ? ids.length : n }, (_, i) =>
      i
        ? `@ .e${t ? ids[i] : i + 1}{animation-delay:${(i * k).toFixed(2)}s${tail}}`
        : "",
    ).join("");
  const T = (x: number, y?: number) =>
    `translate(${+(dx * x).toFixed(2)}px,${+(dy * (y === undefined ? x : y)).toFixed(2)}px)`;
  // squash along the direction of travel, stretch across it, and the other way round
  const sq = (k: number) =>
    `scale(${+(1 + (dx ? k : -k * 0.6)).toFixed(3)},${+(1 + (dy ? k : -k * 0.6)).toFixed(3)})`;
  switch (verb) {
    case "draw": {
      const rest = !t
        ? ""
        : noun === "slash"
          ? `@>*{transform-origin:12px 12px;animation:%o 2.4s ease-in-out infinite}@keyframes %o{0%,34%{opacity:1;transform:none}40%{transform:translateX(-.7px) rotate(-2deg)}46%{transform:translateX(.6px) rotate(2deg)}52%{transform:none;opacity:.4}88%{opacity:.4}100%{opacity:1}}`
          : `@>*{transform-origin:12px 12px;animation:%o 2.4s ease-in-out infinite}@keyframes %o{0%,36%,62%,100%{transform:none}46%{transform:scale(1.08,.94)}54%{transform:scale(.97,1.03)}}`;
      return `${rest}${S}{stroke-dasharray:1 2;animation:%d 2.4s cubic-bezier(.6,0,.2,1) infinite both}${stag(0.12)}@keyframes %d{0%,10%{stroke-dashoffset:1.02;stroke-width:.4}40%{stroke-dashoffset:0}46%{stroke-width:3.4}58%,100%{stroke-dashoffset:0}}`;
    }
    case "sketch":
      return `${S}{stroke-dasharray:1 2;transform-origin:12px 12px;animation:%d 2.8s ease-in-out infinite both,%j 2.8s ease-in-out infinite}${stag(0.1, elementCount, ",0s")}@keyframes %d{0%{stroke-dashoffset:1.02}50%,100%{stroke-dashoffset:0}}@keyframes %j{0%,56%,84%,100%{transform:none}64%{transform:scale(1.07,.93)}72%{transform:scale(.96,1.05)}78%{transform:scale(1.02,.99)}}`;
    case "ink":
      return `${S}{stroke-dasharray:1 2;animation:%i 3s ease-in-out infinite both}${stag(0.14)}@keyframes %i{0%{stroke-dashoffset:1.02;stroke-width:.4}34%{stroke-dashoffset:0}42%{stroke-width:3.8}50%{stroke-width:1}60%,100%{stroke-dashoffset:0}}`;
    case "turn":
      return t
        ? `${S}{${box()}animation:%t 2s ease-in-out infinite}@keyframes %t{0%{transform:rotate(0) scale(1)}12%{transform:rotate(-28deg) scale(.88)}36%{transform:rotate(108deg) scale(1.22)}46%{transform:rotate(82deg) scale(.97)}54%{transform:rotate(93deg)}62%,100%{transform:rotate(90deg)}}`
        : `${S}{${box()}animation:%t 3s ease-in-out infinite}@keyframes %t{0%{transform:rotate(0)}10%{transform:rotate(-22deg)}58%{transform:rotate(378deg)}68%{transform:rotate(354deg)}76%,100%{transform:rotate(360deg)}}`;
    case "pulse":
      return `${S}{${box()}animation:%p 1.8s ease-in-out infinite}@keyframes %p{0%,58%,100%{transform:scale(1)}12%{transform:scale(1.28,1.2)}22%{transform:scale(.9,.94)}32%{transform:scale(1.12)}44%{transform:scale(.98)}}`;
    case "deal":
      return `@>*{--x:-6px;--r:-28deg}@>:nth-child(even){--x:6px;--r:28deg}${S}{${own()}animation:%d 2.8s ease-out infinite both}${stag(0.09)}@keyframes %d{0%{transform:translate(var(--x),-8px) rotate(var(--r)) scale(.5);opacity:0}20%{transform:translate(0,.8px) rotate(calc(var(--r)*-.12)) scale(1.06,.92);opacity:1}28%{transform:translateY(-.4px) scale(.98,1.03)}34%,100%{transform:none;opacity:1}}`;
    case "stack":
      return `${S}{${own("b")}animation:%s 2.8s ease-in infinite both}${stag(0.16)}@keyframes %s{0%{transform:translateY(-10px);opacity:0}16%{transform:translateY(0);opacity:1}21%{transform:scale(1.14,.8)}28%{transform:scale(.95,1.07)}34%,100%{transform:none;opacity:1}}`;
    case "roll":
      return `${S}{transform-origin:12px 12px;animation:%r 2.8s ease-out infinite both}@keyframes %r{0%{transform:translateX(-19px) rotate(-420deg)}48%{transform:translateX(2px) rotate(26deg)}62%{transform:translateX(-.9px) rotate(-12deg)}74%{transform:translateX(.3px) rotate(4deg)}84%,100%{transform:none}}`;
    case "boot":
      return `${S}{transform-origin:12px 11px;animation:%b 3s ease-out infinite both}@keyframes %b{0%{transform:scale(0,.03);opacity:1}9%{transform:scale(1.05,.03)}20%{transform:scale(1,1.08)}25%{transform:none;opacity:1}28%{opacity:.35}31%{opacity:1}34%{opacity:.6}37%,100%{opacity:1;transform:none}}`;
    case "burst":
      return `${S}{${own()}animation:%c 2.6s ease-out infinite}@keyframes %c{0%,8%{transform:scale(0)}15%{transform:scale(1.28)}20%{transform:scale(.88)}25%{transform:scale(1.07)}30%,90%{transform:none}97%,100%{transform:scale(0)}}`;
    case "jelly":
      return `${S}{${box("b")}animation:%j 2.2s ease-in-out infinite}@keyframes %j{0%,62%,100%{transform:none}10%{transform:scale(1.16,.82)}22%{transform:scale(.88,1.14)}34%{transform:scale(1.08,.93)}44%{transform:scale(.96,1.04)}53%{transform:scale(1.02,.99)}}`;
    case "drop":
      return `${S}{${box("b")}animation:%d 2.2s ease-in infinite both}@keyframes %d{0%{transform:translateY(-9px) scale(.95,1.1);opacity:0}10%{opacity:1}26%{transform:translateY(0) scale(1.14,.82)}38%{transform:translateY(-1.6px) scale(.97,1.05)}50%{transform:translateY(0) scale(1.04,.96)}58%,100%{transform:none;opacity:1}}`;
    case "emote":
      return `${S}{transform-origin:12px 20px;animation:%e 2.6s ease-in-out infinite}@keyframes %e{0%,90%,100%{transform:none}8%{transform:scale(1.1,.88)}18%{transform:translateY(-2.6px) scale(.95,1.08)}28%{transform:scale(1.06,.94)}36%{transform:none}52%{transform:rotate(-10deg)}66%{transform:rotate(9deg)}78%{transform:rotate(-3deg)}}`;
    case "nudge":
      return `${S}{${box()}animation:%n 1.9s ease-in-out infinite}@keyframes %n{0%,66%,100%{transform:none}14%{transform:${T(-2)} ${sq(-0.14)}}30%{transform:${T(4.2)} ${sq(0.22)}}42%{transform:${T(-1.1)} ${sq(-0.08)}}52%{transform:${T(0.5)}}}`;
    case "shoot":
      return `${S}{transform-origin:12px 12px;animation:%s 2s ease-in infinite}@keyframes %s{0%,8%{transform:none;opacity:1}20%{transform:${T(-2.2)} ${sq(-0.16)}}42%{transform:${T(13)} ${sq(0.5)};opacity:0}43%{transform:${T(-13)} ${sq(0.5)};opacity:0}62%{transform:${T(1.4)} ${sq(0.12)};opacity:1}72%{transform:${T(-0.5)} ${sq(-0.06)}}82%,100%{transform:none;opacity:1}}`;
    case "spread":
      return `${S}{transform-origin:12px 12px;animation:%s 2.2s ease-out infinite both}@keyframes %s{0%{transform:scale(.45) rotate(-12deg);opacity:.2}28%{transform:scale(1.16) rotate(3deg);opacity:1}40%{transform:scale(.94)}50%{transform:scale(1.03)}58%,100%{transform:none;opacity:1}}`;
    case "spin":
      return `${S}{${box()}animation:%s 1.8s ease-in-out infinite}@keyframes %s{0%{transform:rotate(0)}10%{transform:rotate(${dx < 0 ? 18 : -18}deg)}62%{transform:rotate(${dx < 0 ? -372 : 372}deg)}72%,100%{transform:rotate(${dx < 0 ? -360 : 360}deg)}}`;
    case "flip":
      return `${S}{transform-origin:12px 12px;animation:%f 2.4s ease-in-out infinite}@keyframes %f{0%,60%,100%{transform:none}8%{transform:translateY(1px) scale(1.08,.9)}18%{transform:translateY(-3px) scaleX(.04) skewY(10deg)}28%{transform:translateY(-5px) scaleX(1)}38%{transform:translateY(-3px) scaleX(.04) skewY(-10deg)}47%{transform:translateY(0) scale(1.12,.86)}54%{transform:scale(.97,1.03)}}`;
    case "wobble":
      return `${S}{${box()}animation:%w 1.8s ease-in-out infinite}@keyframes %w{0%,60%,100%{transform:none}10%{transform:rotate(-12deg) scale(1.1)}20%{transform:rotate(11deg) scale(1.1)}30%{transform:rotate(-8deg)}40%{transform:rotate(6deg)}50%{transform:rotate(-3deg)}}`;
    case "jolt":
      return `${S}{transform-origin:12px 12px;animation:%j 2s linear infinite}@keyframes %j{0%,36%,100%{transform:none;opacity:1}6%{transform:translate(-.8px,.3px) skewX(-8deg);opacity:.25}10%{transform:translate(.8px,-.3px) skewX(6deg);opacity:1}14%{transform:translate(-.5px,0) scale(1.06);opacity:.5}18%{transform:translate(.4px,.2px);opacity:1}24%{transform:scale(1.08)}30%{transform:scale(.98)}}`;
    case "glitch":
      // the artifact's fringe colours (pink, cyan) are the app's --icon-pink and --icon-teal
      return `${S}{transform-origin:12px 12px;animation:%g 2.6s steps(1) infinite}@keyframes %g{0%,18%,44%,58%,100%{transform:none;clip-path:none;filter:none}6%{transform:translateX(-1.6px) skewX(-14deg);clip-path:inset(8% -30% 52% -30%);filter:drop-shadow(1.2px 0 0 var(--icon-pink)) drop-shadow(-1.2px 0 0 var(--icon-teal))}9%{transform:translate(1.6px,.4px);clip-path:inset(46% -30% 12% -30%);filter:drop-shadow(-1.2px 0 0 var(--icon-pink)) drop-shadow(1.2px 0 0 var(--icon-teal))}12%{transform:translateX(-.8px) skewX(9deg);filter:drop-shadow(.8px 0 0 var(--icon-pink))}15%{transform:translateX(.6px)}48%{transform:translateX(1.2px) scale(1.04,.96);clip-path:inset(30% -30% 38% -30%);filter:drop-shadow(1px 0 0 var(--icon-teal))}51%{transform:translateX(-1px) skewX(-6deg)}54%{transform:translateY(.6px)}}`;
    default:
      // The artifact's own fallback; the approved icons use only the verbs above.
      throw new Error(`genIcons: unsupported animation verb "${verb}"`);
  }
}

// The particles that go with each move, as [kind, loop seconds, peak percent, direction].
function specFx([, verb, tg, noun, dirS]: SpecRow): Fx {
  const [dx, dy] = dirS ? dirS.split(",").map(Number) : [0, -1];
  const t = tg && tg.length;
  switch (verb) {
    case "draw":
      return noun === "slash" ? ["shock", 2.4, 40] : ["burst", 2.4, 40];
    case "sketch":
      return ["rays", 2.8, 58];
    case "ink":
      return ["drops", 3, 40];
    case "turn":
      return t ? ["rays", 2, 36] : ["comet", 3, 0];
    case "pulse":
      return ["shock", 1.8, 8];
    case "burst":
      return ["burst", 2.6, 8];
    case "deal":
      return ["burst", 2.8, 20];
    case "stack":
      return ["dust", 2.8, 16];
    case "roll":
      return ["dust", 2.8, 46];
    case "boot":
      return ["pixels", 3, 20];
    case "jelly":
      return ["bubbles", 2.2, 0];
    case "drop":
      return ["dust", 2.2, 26];
    case "emote":
      return ["twinkle", 2.6, 0];
    case "nudge":
      return ["trail", 1.9, 22, dx, dy];
    case "shoot":
      return ["trail", 2, 20, dx, dy];
    case "spread":
      return ["rays", 2.2, 20];
    case "spin":
      return ["comet", 1.8, 0];
    case "flip":
      return ["dust", 2.4, 46];
    case "wobble":
      return ["rays", 1.8, 10];
    case "jolt":
      return ["bolts", 2, 6];
    case "glitch":
      return ["pixels", 2.6, 6];
    default:
      throw new Error(`genIcons: no particles for animation verb "${verb}"`);
  }
}

// Hand-tuned icons: the artifact picks particles by name, else by a kind list, else twinkle timed to the icon's own loop.
const HAND_FX: Record<string, Fx> = {
  check: ["burst", 1.6, 34],
  star: ["burst", 2, 52],
  plus: ["rays", 1.8, 38],
  x: ["rays", 1.6, 46],
};
const HAND_KIND: Record<string, string> = {
  heart: "hearts",
  settings: "comet",
  "loader-circle": "comet",
  eye: "shock",
  search: "shock",
  inbox: "dust",
};
function handFx(key: string, css: string): Fx {
  if (HAND_FX[key]) return HAND_FX[key];
  const seconds =
    +(/animation:[^;}]*?(\d*\.?\d+)s/.exec(css) || [0, 2.4])[1] || 2.4;
  return [HAND_KIND[key] ?? "twinkle", seconds, 0];
}

// ---- fill-aware CSS -----------------------------------------------------------------------------------------------
// Whole-icon moves skip the mask, and a shape that draws itself in also floods with ink.
function ride(roles: string, c: string): string {
  if (!/[HKX]/.test(roles)) return "";
  const kf: Record<string, boolean> = {};
  const by: Record<string, Set<number>> = {};
  c.replace(
    /@keyframes %(\w+)\{((?:[^{}]*\{[^{}]*\})*)\}/g,
    (_m, a: string, b: string) => {
      kf[a] = /transform/.test(b);
      return "";
    },
  );
  c.replace(/@([^{}@]*)\{([^{}]*)\}/g, (_m, s: string, d: string) => {
    if (/>/.test(s)) return "";
    const ids = (s.match(/\.e\d+/g) || []).map((x) => +x.slice(2));
    (d.match(/%[a-z]\w*/g) || []).forEach((a) => {
      a = a.slice(1);
      if (kf[a]) ids.forEach((i) => (by[a] = by[a] || new Set()).add(i));
    });
    return "";
  });
  const cut = new Set<number>();
  for (const a in by) {
    const ids = [...by[a]];
    if (ids.some((i) => roles[i - 1] === "F"))
      ids.forEach((i) => /[HKX]/.test(roles[i - 1] || "") && cut.add(i));
  }
  return cut.size
    ? `@ mask :is(${[...cut].map((i) => ".e" + i).join(",")}){transform:none!important}`
    : "";
}

/**
 * Turns a template into rules for one icon. In the template "@" is the scope S, "%" the keyframe prefix:
 *   @>  the icon's own shapes (children of the clipped frame .fr)     @ <sel>  a descendant of the scope
 *   @~  a sibling layer of the frame: the particles .px and props .pr
 */
function css(key: string, template: string, roles: string, S: string): string {
  let c = template;
  if (/[FG]/.test(roles)) {
    c = c
      .replace(/>\*/g, ">:not(mask)")
      .replace(/stroke-dashoffset:-?1\.02/g, "$&;fill-opacity:0")
      .replace(/stroke-dashoffset:0(?=[;}])/g, "$&;fill-opacity:1");
    c += ride(roles, c);
  }
  return c
    .replace(/@>/g, `${S}>.fr>`)
    .replace(/@~/g, `${S}>`)
    .replace(/@ /g, `${S} `)
    .replace(/%(?=[a-z])/g, `lc-${key}-`);
}

/** Plays from hover (on the icon, on the nearest button/link/menu item, or inside a hovered [data-icon-host] card or row), or forever with `loop`. */
function playScope(key: string): string {
  const a = `.a-${key}`;
  return `:is(${a}.icon-play-loop,${a}.icon-play-hover:hover,:is(button,a,[role=menuitem]):is(:hover,:focus-visible) ${a}.icon-play-hover,[data-icon-host]:is(:hover,:focus-within) ${a}.icon-play-hover)`;
}
/** `once` is the artifact's "On toggle" mode, played on mount. */
const onceScope = (key: string) => `.a-${key}.icon-play-once`;

// ---- particles ----------------------------------------------------------------------------------------------------
type Box = [number, number, number, number];

/** Samples a path's outline; getBBox in the artifact is the geometry bounds, so every point on it counts. */
function pathPoints(d: string, add: (x: number, y: number) => void) {
  let i = 0;
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };
  const num = () => {
    skip();
    const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/i.exec(d.slice(i));
    if (!m)
      throw new Error(`genIcons: bad path data near "${d.slice(i, i + 12)}"`);
    i += m[0].length;
    return +m[0];
  };
  const flag = () => {
    skip();
    return d[i++] === "1" ? 1 : 0;
  };
  const N = 48;
  let cmd = "";
  let x = 0,
    y = 0,
    sx = 0,
    sy = 0;
  let cx2 = 0,
    cy2 = 0; // last control point, for S and T
  let prev = "";
  for (;;) {
    skip();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i])) cmd = d[i++];
    else if (!cmd)
      throw new Error("genIcons: path data starts without a command");
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const up = cmd.toUpperCase();
    switch (up) {
      case "M":
        x = ox + num();
        y = oy + num();
        sx = x;
        sy = y;
        add(x, y);
        cmd = rel ? "l" : "L";
        break;
      case "L":
        x = ox + num();
        y = oy + num();
        add(x, y);
        break;
      case "H":
        x = ox + num();
        add(x, y);
        break;
      case "V":
        y = oy + num();
        add(x, y);
        break;
      case "C":
      case "S": {
        const [x1, y1] =
          up === "C"
            ? [ox + num(), oy + num()]
            : /[CS]/i.test(prev)
              ? [2 * x - cx2, 2 * y - cy2]
              : [x, y];
        const x2 = ox + num(),
          y2 = oy + num(),
          ex = ox + num(),
          ey = oy + num();
        for (let s = 1; s <= N; s++) {
          const t = s / N,
            u = 1 - t;
          add(
            u * u * u * x +
              3 * u * u * t * x1 +
              3 * u * t * t * x2 +
              t * t * t * ex,
            u * u * u * y +
              3 * u * u * t * y1 +
              3 * u * t * t * y2 +
              t * t * t * ey,
          );
        }
        cx2 = x2;
        cy2 = y2;
        x = ex;
        y = ey;
        break;
      }
      case "Q":
      case "T": {
        const [x1, y1] =
          up === "Q"
            ? [ox + num(), oy + num()]
            : /[QT]/i.test(prev)
              ? [2 * x - cx2, 2 * y - cy2]
              : [x, y];
        const ex = ox + num(),
          ey = oy + num();
        for (let s = 1; s <= N; s++) {
          const t = s / N,
            u = 1 - t;
          add(
            u * u * x + 2 * u * t * x1 + t * t * ex,
            u * u * y + 2 * u * t * y1 + t * t * ey,
          );
        }
        cx2 = x1;
        cy2 = y1;
        x = ex;
        y = ey;
        break;
      }
      case "A": {
        const rx = Math.abs(num()),
          ry = Math.abs(num());
        const phi = (num() * Math.PI) / 180;
        const fa = flag(),
          fs = flag();
        const ex = ox + num(),
          ey = oy + num();
        arcPoints(x, y, rx, ry, phi, fa, fs, ex, ey, add);
        x = ex;
        y = ey;
        break;
      }
      case "Z":
        x = sx;
        y = sy;
        break;
      default:
        throw new Error(`genIcons: unsupported path command "${cmd}"`);
    }
    prev = cmd;
  }
}

function arcPoints(
  x1: number,
  y1: number,
  rx: number,
  ry: number,
  phi: number,
  fa: number,
  fs: number,
  x2: number,
  y2: number,
  add: (x: number, y: number) => void,
) {
  add(x2, y2);
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return;
  const c = Math.cos(phi),
    s = Math.sin(phi);
  const dx = (x1 - x2) / 2,
    dy = (y1 - y2) / 2;
  const xp = c * dx + s * dy,
    yp = -s * dx + c * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lam > 1) {
    rx *= Math.sqrt(lam);
    ry *= Math.sqrt(lam);
  }
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  let k = Math.sqrt(Math.max(0, (rx * rx * ry * ry - den) / den));
  if (fa === fs) k = -k;
  const cxp = (k * rx * yp) / ry,
    cyp = (-k * ry * xp) / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2,
    cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) =>
    Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang(
    (xp - cxp) / rx,
    (yp - cyp) / ry,
    (-xp - cxp) / rx,
    (-yp - cyp) / ry,
  );
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  else if (fs && dt < 0) dt += 2 * Math.PI;
  for (let n = 0; n <= 64; n++) {
    const t = t1 + (dt * n) / 64;
    add(
      cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s,
      cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c,
    );
  }
}

/** The union bounds of an icon's shapes (what getBBox returns in the artifact); falls back to the artifact's default. */
export function boxOf(els: string[]): Box {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const add = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const e of els) {
    const [tag, a] = validateElement(e);
    const n = (k: string) => parseFloat(a[k] ?? "0");
    if (tag === "path") pathPoints(a.d, add);
    else if (tag === "rect") {
      add(n("x"), n("y"));
      add(n("x") + n("width"), n("y") + n("height"));
    } else if (tag === "circle") {
      add(n("cx") - n("r"), n("cy") - n("r"));
      add(n("cx") + n("r"), n("cy") + n("r"));
    } else if (tag === "ellipse") {
      add(n("cx") - n("rx"), n("cy") - n("ry"));
      add(n("cx") + n("rx"), n("cy") + n("ry"));
    } else if (tag === "line") {
      add(n("x1"), n("y1"));
      add(n("x2"), n("y2"));
    } else if (tag === "polyline") {
      const p = a.points
        .split(/[\s,]+/)
        .filter(Boolean)
        .map(Number);
      for (let i = 0; i + 1 < p.length; i += 2) add(p[i], p[i + 1]);
    }
  }
  return x1 - x0 + (y1 - y0) > 0 ? [x0, y0, x1, y1] : [3, 3, 21, 21];
}

// The shapes a particle can take, drawn around (x, y) at size k; ux, uy is the way it faces. Line shapes carry class "ln".
type Shape = (
  x: number,
  y: number,
  k: number,
  ux: number,
  uy: number,
) => [tag: string, attrs: Attrs];
const at2 = (x: number, y: number, k: number) => (q: number, w: number) =>
  r2(x + q * k) + " " + r2(y + w * k);
const SHAPE: Record<string, Shape> = {
  star: (x, y, k) => {
    const a = k * 0.2;
    const p = (q: number, w: number) => r2(x + q) + " " + r2(y + w);
    return [
      "path",
      {
        d: `M${p(0, -k)}Q${p(a, -a)} ${p(k, 0)}Q${p(a, a)} ${p(0, k)}Q${p(-a, a)} ${p(-k, 0)}Q${p(-a, -a)} ${p(0, -k)}Z`,
      },
    ];
  },
  dot: (x, y, k) => [
    "circle",
    { cx: String(r2(x)), cy: String(r2(y)), r: String(k) },
  ],
  ring: (x, y, k) => [
    "circle",
    { className: "ln", cx: String(r2(x)), cy: String(r2(y)), r: String(r2(k)) },
  ],
  plus: (x, y, k) => [
    "path",
    {
      className: "ln",
      d: `M${r2(x - k)} ${r2(y)}h${r2(k * 2)}M${r2(x)} ${r2(y - k)}v${r2(k * 2)}`,
    },
  ],
  ray: (x, y, k, ux, uy) => [
    "path",
    { className: "ln", d: `M${r2(x)} ${r2(y)}l${r2(ux * k)} ${r2(uy * k)}` },
  ],
  sq: (x, y, k) => [
    "rect",
    {
      x: String(r2(x - k / 2)),
      y: String(r2(y - k / 2)),
      width: String(k),
      height: String(k),
    },
  ],
  heart: (x, y, k) => {
    const p = at2(x, y, k);
    return [
      "path",
      {
        d: `M${p(0, 0.9)}C${p(-1.5, -0.1)} ${p(-0.7, -1.2)} ${p(0, -0.4)}C${p(0.7, -1.2)} ${p(1.5, -0.1)} ${p(0, 0.9)}Z`,
      },
    ];
  },
  drop: (x, y, k) => {
    const p = at2(x, y, k);
    return [
      "path",
      {
        d: `M${p(0, -1.2)}C${p(0.9, 0.1)} ${p(0.7, 1)} ${p(0, 1)}C${p(-0.7, 1)} ${p(-0.9, 0.1)} ${p(0, -1.2)}Z`,
      },
    ];
  },
  bolt: (x, y, k) => {
    const p = at2(x, y, k);
    return [
      "path",
      {
        className: "ln",
        d: `M${p(0.2, -1)}L${p(-0.4, 0.1)}L${p(0.4, 0.1)}L${p(-0.2, 1)}`,
      },
    ];
  },
};

// Colours of a kind's particles, one per particle in turn, as the part after --icon-. null keeps the icon's own colour.
// The artifact's GOLD PINK BLUE CYAN LEAF VIOLET SMOKE BOLT and #ff6b6b map to the app tokens.
const PAL: Record<string, (string | null)[]> = {
  burst: ["amber", "amber", "amber", "amber", "pink", "pink"],
  rays: [null, "amber"],
  shock: [null, "amber", "pink", "amber", "pink"],
  dust: ["smoke", "smoke", "smoke", "smoke", "amber", "amber"],
  trail: [null, null, null, "amber", "pink"],
  twinkle: ["amber", "pink", "teal", "amber"],
  hearts: ["pink", "coral"],
  drops: ["blue"],
  pixels: ["teal", "pink", null],
  bolts: ["bolt", "bolt", "bolt", "bolt", "amber", "amber"],
  bubbles: ["blue", "teal"],
  comet: ["amber", "pink", "pink", "teal"],
};

/** One particle: [shape, x, y, size, travel x, travel y, spin, peak scale, end scale, late fall, facing x, facing y]. */
type Particle = [
  sh: string,
  x: number,
  y: number,
  k: number,
  tx?: number,
  ty?: number,
  r?: number,
  s?: number,
  e?: number,
  g?: number,
  ux?: number,
  uy?: number,
];
type Spark = {
  kind: string;
  T: number;
  at: number;
  P: Particle[];
  L: number;
  m: number;
  loop: number;
  tf: string;
  cx: number;
  cy: number;
};

function sparkOf(els: string[], [kind, T, at = 0, dx = 0, dy = 0]: Fx): Spark {
  const [x0, y0, x1, y1] = boxOf(els);
  const w = x1 - x0,
    h = y1 - y0,
    cx = (x0 + x1) / 2,
    cy = (y0 + y1) / 2,
    R = Math.max(w, h) / 2;
  const X0 = x0 - 0.4,
    X1 = x1 + 0.4,
    Y0 = y0 - 0.4,
    Y1 = y1 + 0.4;
  // L: how long a particle lives in ms. m: how far into that it peaks. loop: particles follow one another all the time
  // instead of going off at one moment.
  let P: Particle[] = [];
  let L = 620,
    m = 0.2,
    loop = 0,
    tf = "ease-out";
  const each = (
    k: number,
    f: (i: number, o: number, sg: number) => Particle,
  ) => {
    for (let i = 0; i < k; i++) P.push(f(i, i - (k - 1) / 2, i % 2 ? 1 : -1));
  };
  switch (kind) {
    case "rays":
      each(8, (i) => {
        const g = (i * Math.PI) / 4,
          ux = Math.cos(g),
          uy = Math.sin(g);
        return [
          "ray",
          cx + ux * (w / 2 + 1.8),
          cy + uy * (h / 2 + 1.8),
          i % 2 ? 2.2 : 3.4,
          ux * 3.6,
          uy * 3.6,
          0,
          1,
          0.1,
          0,
          ux,
          uy,
        ];
      });
      break;
    case "shock":
      L = 720;
      P = [
        ["ring", cx, cy, R + 1.2, 0, 0, 0, 0.92, 1.5],
        ["dot", X0, Y0, 1, -4, -4, 0, 1, 0.2],
        ["dot", X1, Y0, 0.8, 4, -4, 0, 1, 0.2],
        ["dot", X1, Y1, 1, 4, 4, 0, 1, 0.2],
        ["dot", X0, Y1, 0.8, -4, 4, 0, 1, 0.2],
      ];
      break;
    case "dust":
      L = 680;
      P = [
        ["dot", X0, y1, 1.6, -3.4, -0.8, 0, 0.7, 1.8],
        ["dot", X1, y1, 1.6, 3.4, -0.8, 0, 0.7, 1.8],
        ["dot", X0 + 1.6, y1, 1.2, -1.8, -2.8, 0, 0.7, 1.6],
        ["dot", X1 - 1.6, y1, 1.2, 1.8, -2.8, 0, 0.7, 1.6],
        ["star", X0 - 1, y1 - 1.2, 2.2, -5.2, -2.4, -90, 1, 0.2],
        ["star", X1 + 1, y1 - 1.2, 2.2, 5.2, -2.4, 90, 1, 0.2],
      ];
      break;
    case "trail": {
      L = 540;
      const l = Math.hypot(dx, dy) || 1,
        bx = -dx / l,
        by = -dy / l,
        px = -by,
        py = bx;
      const tx = cx + bx * (w / 2 + 1),
        ty = cy + by * (h / 2 + 1);
      each(3, (_i, o) => [
        "ray",
        tx + px * o * 2.6,
        ty + py * o * 2.6,
        o ? 2.8 : 4.2,
        bx * (o ? 4 : 5.5),
        by * (o ? 4 : 5.5),
        0,
        1,
        0.2,
        0,
        bx,
        by,
      ]);
      P.push(
        [
          "star",
          tx + px * 1.3,
          ty + py * 1.3,
          2,
          bx * 6.5 + px * 1.6,
          by * 6.5 + py * 1.6,
          120,
          1,
          0.2,
        ],
        [
          "dot",
          tx - px * 1.3,
          ty - py * 1.3,
          0.9,
          bx * 6.5 - px * 1.6,
          by * 6.5 - py * 1.6,
          0,
          1,
          0.2,
        ],
      );
      break;
    }
    case "twinkle":
      loop = 1;
      L = 680;
      m = 0.5;
      P = [
        ["star", X1 + 1.6, Y0 - 1.2, 3.4, 0, 0, 90, 1, 0],
        ["star", X0 - 1.6, Y1 - 1.4, 2.6, 0, 0, 90, 1, 0],
        ["plus", X0 + 0.4, Y0 - 2, 1.6, 0, 0, 90, 1, 0],
        ["star", X1 + 0.8, Y1 + 0.4, 2, 0, 0, 90, 1, 0],
      ];
      break;
    case "hearts":
      loop = 1;
      L = 1050;
      m = 0.3;
      P = [
        ["heart", cx - 3.2, Y0 - 0.8, 1.8, -2.2, -5.5, -20, 1, 0.5],
        ["heart", cx + 3.4, Y0 - 0.4, 1.4, 2.4, -5, 20, 1, 0.5],
        ["heart", cx - 0.4, Y0 - 1.2, 2, 0.6, -6, 10, 1, 0.5],
        ["heart", cx + 1.6, Y0 - 0.6, 1.3, -1, -5.2, -15, 1, 0.5],
      ];
      break;
    case "drops":
      L = 850;
      m = 0.4;
      each(5, (i, o) => [
        "drop",
        cx + (o * w) / 5,
        Y0 - 0.4,
        i % 2 ? 1.1 : 1.4,
        o * 2,
        -(4 + (i % 2) * 2.2),
        0,
        1,
        0.7,
        7,
      ]);
      break;
    case "pixels":
      L = 520;
      tf = "steps(4,end)";
      each(8, (i) => {
        const g = (i * Math.PI) / 4 + 0.4,
          ux = Math.cos(g),
          uy = Math.sin(g);
        return [
          "sq",
          cx + ux * (w / 2 + 1.2),
          cy + uy * (h / 2 + 1.2),
          i % 3 ? 1.4 : 2,
          ux * (3 + (i % 3)),
          uy * (3 + (i % 3)),
          0,
          1,
          1,
        ];
      });
      break;
    case "bolts":
      L = 460;
      P = [
        ["bolt", X0 - 0.8, Y0 - 0.8, 2.4, -2.8, -2.8, -35, 1, 0.6],
        ["bolt", X1 + 0.8, Y0 - 0.8, 2.4, 2.8, -2.8, 35, 1, 0.6],
        ["bolt", X1 + 0.8, Y1 + 0.8, 2, 2.8, 2.8, -35, 1, 0.6],
        ["bolt", X0 - 0.8, Y1 + 0.8, 2, -2.8, 2.8, 35, 1, 0.6],
        ["dot", cx, Y0 - 1, 0.9, 0, -4.5, 0, 1, 0.2],
        ["dot", cx, Y1 + 1, 0.9, 0, 4.5, 0, 1, 0.2],
      ];
      break;
    case "bubbles":
      loop = 1;
      L = 1300;
      each(5, (i, o, sg) => [
        "ring",
        cx + (o * w) / 5,
        Y0 - 0.6,
        0.9 + 0.3 * (i % 3),
        sg * 1.3,
        -(4.5 + (i % 3)),
        0,
        1,
        1.6,
      ]);
      break;
    case "comet":
      P = [
        ["star", cx, cy - R - 2.4, 2.6],
        ["dot", cx, cy - R - 2.4, 0.9],
        ["dot", cx, cy - R - 2.4, 0.6],
        ["star", cx, cy - R - 2.4, 1.8],
      ];
      break;
    case "burst":
      P = [
        ["star", X0, Y0, 2.8, -4.4, -4.4, -80, 1, 0.2],
        ["star", X1, Y0, 2.3, 4.6, -4, 90, 1, 0.2],
        ["star", X1, Y1, 2.8, 4.4, 4.4, 80, 1, 0.2],
        ["star", X0, Y1, 2.3, -4.6, 4, -90, 1, 0.2],
        ["dot", X1 + 0.4, Y0 + 1.4, 1, 6.2, -0.8, 0, 1, 0.2],
        ["dot", X0 - 0.4, Y1 - 1.4, 1, -6.2, 0.8, 0, 1, 0.2],
      ];
      break;
    default:
      throw new Error(`genIcons: unsupported particle kind "${kind}"`);
  }
  return { kind, T, at, P, L, m, loop, tf, cx, cy };
}

/** The particles' animation, for a loop T seconds long that peaks at `at` percent; `once` is a single pass (toggle mode). */
function sparkCss(
  { kind, T, at, P, L, m, loop, tf, cx, cy }: Spark,
  once: boolean,
): string {
  const z = once ? "zq" : "zz";
  const own = "transform-box:fill-box;transform-origin:center;";
  if (kind === "comet")
    return `@~.px>*{transform-box:view-box;transform-origin:${r2(cx)}px ${r2(cy)}px;animation:%${z} ${T}s linear infinite both}@~.px>:nth-child(2){animation-delay:.09s}@~.px>:nth-child(3){animation-delay:.17s}@~.px>:nth-child(4){animation-delay:${r2(T / 2)}s}@keyframes %${z}{0%{opacity:0;transform:rotate(0)}8%,92%{opacity:1}100%{opacity:0;transform:rotate(360deg)}}`;
  const per = loop && !once ? r2(T * Math.ceil(2.4 / T)) : T;
  const pc = (v: number) => v / (per * 10);
  const a0 = loop ? 0 : at;
  const a2 = Math.min(99.5, a0 + pc(L));
  const a1 = a0 + (a2 - a0) * m;
  return (
    `@~.px>*{--g:0px;${own}animation:%${z} ${per}s ${tf} infinite both}` +
    (loop
      ? P.map((_p, i) =>
          i
            ? `@~.px>:nth-child(${i + 1}){animation-delay:${r2((per * i) / P.length)}s}`
            : "",
        ).join("")
      : `@~.px>:nth-child(n+5){animation-delay:.04s}`) +
    `@keyframes %${z}{0%,${r2(a0)}%{opacity:0;transform:translate(0,0) rotate(0) scale(0)}${r2(a1)}%{opacity:1;transform:translate(calc(var(--x)*${m}),calc(var(--y)*${m})) rotate(calc(var(--r)*${m})) scale(var(--s))}${r2(a2)}%,100%{opacity:0;transform:translate(var(--x),calc(var(--y) + var(--g))) rotate(var(--r)) scale(var(--e))}}`
  );
}

/** A band of light that crosses a filled icon near the end of each loop (it lives in the icon's mask). */
const shineCss = (T: number, once: boolean) =>
  `@ .sh{animation:%${once ? "zt" : "zs"} ${T}s ease-in-out infinite}@keyframes %${once ? "zt" : "zs"}{0%,${once ? 18 : 62}%{transform:translateX(-24px)}${once ? 72 : 84}%,100%{transform:translateX(26px)}}`;

// ---- safety -------------------------------------------------------------------------------------------------------
// The source is vendored but its markup and CSS end up in the bundle, so only a known-safe subset may pass.
const ALLOWED_TAGS = new Set([
  "path",
  "rect",
  "circle",
  "line",
  "ellipse",
  "polyline",
]);
const ALLOWED_ATTRS = new Set([
  "d",
  "x",
  "y",
  "width",
  "height",
  "rx",
  "ry",
  "cx",
  "cy",
  "r",
  "x1",
  "y1",
  "x2",
  "y2",
  "points",
  "fill",
]);
const SAFE_VALUE = /^[0-9a-zA-Z .,#-]*$/;
const UNSAFE_CSS = /url\(|@import|<|\\/i;
// Particles and props are built by this file or written as data in source.json; they get the same treatment.
const PART_TAGS = new Set(["path", "rect", "circle"]);
const PART_ATTRS = new Set([
  "className",
  "d",
  "x",
  "y",
  "width",
  "height",
  "cx",
  "cy",
  "r",
  "fill",
  "stroke",
  "pathLength",
]);
const TOKEN = /^[a-z]+$/;

export function validateElement(s: string): Element {
  const tag = /^<(\w+)/.exec(s)![1];
  if (!ALLOWED_TAGS.has(tag))
    throw new Error(`genIcons: tag "${tag}" is not allowed`);
  const attrs: Record<string, string> = {};
  for (const m of s.matchAll(/ ([\w-]+)="([^"]*)"/g)) {
    if (!ALLOWED_ATTRS.has(m[1]))
      throw new Error(
        `genIcons: attribute "${m[1]}" is not allowed on <${tag}>`,
      );
    if (!SAFE_VALUE.test(m[2]))
      throw new Error(
        `genIcons: value of "${m[1]}" has characters outside [0-9a-zA-Z .,#-]`,
      );
    attrs[m[1]] = m[2];
  }
  return [tag, attrs];
}

export function validatePart(
  tag: string,
  attrs: Attrs,
  color?: string | null,
): void {
  if (!PART_TAGS.has(tag))
    throw new Error(`genIcons: particle tag "${tag}" is not allowed`);
  for (const [k, v] of Object.entries(attrs)) {
    if (!PART_ATTRS.has(k))
      throw new Error(
        `genIcons: particle attribute "${k}" is not allowed on <${tag}>`,
      );
    if (!SAFE_VALUE.test(v))
      throw new Error(
        `genIcons: particle value of "${k}" has characters outside [0-9a-zA-Z .,#-]`,
      );
  }
  if (color && !TOKEN.test(color))
    throw new Error(`genIcons: particle colour "${color}" is not a token name`);
}

export function validateAnimCss(key: string, template: string): void {
  if (UNSAFE_CSS.test(template))
    throw new Error(
      `genIcons: css of ${key} contains url(, @import, < or a backslash`,
    );
}

// ---- generate -----------------------------------------------------------------------------------------------------
const NEON = "drop-shadow(0 0 1.2px currentColor)";

function generate(src: Source) {
  const keys = Object.keys(src.icons).sort();
  const dataRows: string[] = [];
  const rules: string[] = [];
  for (const k of keys) {
    const { els, fill, fx: baseFx } = src.icons[k];
    if (fill.length !== els.length)
      throw new Error(
        `genIcons: ${k} has ${els.length} shapes but fill roles "${fill}"`,
      );
    const a = src.anim[k];
    if (!a) throw new Error(`genIcons: no animation for ${k}`);
    const scene = src.scenes[k];
    const fx = scene ? scene.fx : baseFx;
    const spark = sparkOf(els, fx);
    const pal = PAL[spark.kind];
    if (!pal)
      throw new Error(`genIcons: no palette for particle kind "${spark.kind}"`);

    const sparks = spark.P.map(
      (
        [
          sh,
          x,
          y,
          size,
          tx = 0,
          ty = 0,
          r = 0,
          s = 1,
          e = 0.2,
          g = 0,
          ux = 0,
          uy = 0,
        ],
        i,
      ) => {
        const [tag, attrs] = SHAPE[sh](x, y, size, ux, uy);
        const color = pal.length ? pal[i % pal.length] : null;
        validatePart(tag, attrs, color);
        const part: unknown[] = [tag, attrs, [r2(tx), r2(ty), r, s, e, g]];
        if (color) part.push(color);
        return part;
      },
    );
    for (const [tag, attrs, color] of scene?.props ?? [])
      validatePart(tag, attrs, color);
    dataRows.push(
      `  ${JSON.stringify(k)}: { fill: ${JSON.stringify(fill)}, els: ${JSON.stringify(els.map(validateElement))}, sparks: ${JSON.stringify(sparks)}${scene ? `, props: ${JSON.stringify(scene.props)}` : ""} },`,
    );

    // hover and loop: the icon's verb, its scene, its particles and shine. once: the toggle's pop, particles and shine.
    const verb =
      ("css" in a ? a.css : genAnim(a.spec, els.length)) +
      (scene ? scene.css : "");
    // the toggle mode ignores the icon's own loop: its particles run 1.1s, going off at 4%, and the shine takes the same 1.1s
    const shine = (T: number, once: boolean) =>
      /F/.test(fill) ? shineCss(T, once) : "";
    const play = verb + sparkCss(spark, false) + shine(spark.T, false);
    const once =
      "@>*{transform-origin:12px 12px;animation:lc-all-act .52s ease-out infinite}" +
      sparkCss({ ...spark, T: 1.1, at: 4 }, true) +
      shine(1.1, true);
    validateAnimCss(k, play + once);
    rules.push(
      `/* ${k} */\n${css(k, play, fill, playScope(k))}\n${css(k, once.replace(/infinite/g, "1"), fill, onceScope(k))}`,
    );
  }

  const dataTs = `// Generated by scripts/genIcons.ts from scripts/icons/source.json (Lucide v${src.ver}). Do not edit.
// Per icon: \`fill\` = one role letter per element (F G H K X S, see scripts/genIcons.ts), \`els\` = [tag, attributes],
// \`sparks\` = particles [tag, attributes, [travel x, travel y, spin, peak scale, end scale, late fall], colour token],
// \`props\` = the shapes of a scene [tag, attributes, colour token]. A colour token is the part after --icon-.

export type IconElement = readonly [tag: string, attrs: Readonly<Record<string, string>>]
export type SparkPart = readonly [
  tag: string,
  attrs: Readonly<Record<string, string>>,
  move: readonly [x: number, y: number, spin: number, peak: number, end: number, fall: number],
  color?: string,
]
export type PropPart = readonly [tag: string, attrs: Readonly<Record<string, string>>, color?: string]
export type IconDef = {
  readonly fill: string
  readonly els: readonly IconElement[]
  readonly sparks: readonly SparkPart[]
  readonly props?: readonly PropPart[]
}

export const LUCIDE_VERSION = ${JSON.stringify(src.ver)}

export type IconName =
${keys.map((k) => `  | ${JSON.stringify(k)}`).join("\n")}

export const ICONS: Record<IconName, IconDef> = {
${dataRows.join("\n")}
}
`;
  const motionCss = `/* Generated by scripts/genIcons.ts from scripts/icons/source.json. Do not edit.
   Icon motion: nothing moves unless <Icon play="hover|once|loop"> adds .icon-play-*. Icons play regardless of the system motion setting (user decision). */
/* a playing icon keeps its shapes in a clipped frame (.fr); its sparks (.px) and props (.pr) may leave the 24px box */
.icon-play-hover,
.icon-play-once,
.icon-play-loop {
  overflow: visible;
}

.icon-play-hover *,
.icon-play-once *,
.icon-play-loop * {
  transform-box: view-box;
}

/* hover and once play a single time; the artifact's CSS loops. */
.icon-play-hover *,
.icon-play-once * {
  animation-iteration-count: 1 !important;
}

/* line-drawn particles */
.px .ln {
  fill: none;
  stroke: currentColor;
  stroke-width: 1.1;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* the toggle's pop, shared by every icon */
@keyframes lc-all-act{0%{transform:scale(.72)}38%{transform:scale(1.18)}62%{transform:scale(.94)}82%{transform:scale(1.03)}100%{transform:none}}

/* dark theme: a playing icon glows, then once-icons let it fade */
.dark :is(.icon-play-loop,.icon-play-hover:hover,:is(button,a,[role=menuitem]):is(:hover,:focus-visible) .icon-play-hover,[data-icon-host]:is(:hover,:focus-within) .icon-play-hover){filter:${NEON}}
.dark .icon-play-once{animation:lc-all-neon 1.1s ease-out both}
@keyframes lc-all-neon{0%,60%{filter:${NEON}}100%{filter:none}}

${rules.join("\n")}
`;
  writeFileSync(dataPath, dataTs);
  writeFileSync(cssPath, motionCss);
  console.log(`icons:gen ${keys.length} icons -> ${dataPath}, ${cssPath}`);
}

function trim(dir: string) {
  const read = (f: string) => readFileSync(resolve(dir, f), "utf8");
  const D = JSON.parse(read("data.json")) as {
    ver: string;
    icons: Record<string, string[]>;
    hand: [string, string, string][];
    spec: SpecRow[];
  };
  const F = JSON.parse(read("fill.json")) as Record<string, string>;
  const keys = [
    ...new Set(
      read("mapping.tsv")
        .trim()
        .split("\n")
        .map((l) => l.split("\t")[1]),
    ),
  ].sort();
  // scenes are not in the artifact's data files (they live in its page script), so they are kept from the current source
  let scenes: Source["scenes"] = {};
  try {
    scenes =
      (JSON.parse(readFileSync(sourcePath, "utf8")) as Source).scenes ?? {};
  } catch {
    /* first run */
  }
  const out: Source = { ver: D.ver, icons: {}, anim: {}, scenes };
  for (const k of keys) {
    if (!D.icons[k]) throw new Error(`genIcons: ${k} missing from data.json`);
    const hand = D.hand.find((h) => h[0] === k);
    const spec = D.spec.find((s) => s[0] === k);
    if (!hand && !spec) throw new Error(`genIcons: no animation for ${k}`);
    out.icons[k] = {
      els: D.icons[k],
      fill: F[k] ?? "S".repeat(D.icons[k].length),
      fx: hand ? handFx(k, hand[2]) : specFx(spec!),
    };
    out.anim[k] = hand ? { css: hand[2] } : { spec: spec! };
  }
  writeFileSync(sourcePath, JSON.stringify(out, null, 1) + "\n");
  console.log(`icons:gen trimmed ${keys.length} icons -> ${sourcePath}`);
}

// Importing this file (the validator test) must not regenerate anything.
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const trimAt = process.argv.indexOf("--trim");
  if (trimAt > 0) trim(resolve(process.argv[trimAt + 1]));
  else generate(JSON.parse(readFileSync(sourcePath, "utf8")) as Source);
}
