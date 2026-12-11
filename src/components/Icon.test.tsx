import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RefChip } from "@/features/library/RefChip";
import { Icon } from "./Icon";
import { ICONS, type IconName } from "./icons/data";

const motionCss = readFileSync(
  resolve(import.meta.dirname, "icons/motion.css"),
  "utf8",
);
const indexCss = readFileSync(
  resolve(import.meta.dirname, "../index.css"),
  "utf8",
);

/** The generated rules of one icon: from its comment marker to the next icon's marker. */
const rulesOf = (key: string) => {
  const at = motionCss.indexOf(`/* ${key} */\n`);
  expect(at, `${key} has rules`).toBeGreaterThan(-1);
  const next = motionCss.slice(at + 1).search(/\n\/\* [\w-]+ \*\/\n/);
  return next < 0 ? motionCss.slice(at) : motionCss.slice(at, at + 1 + next);
};
const withoutKeyframes = (css: string) =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@keyframes [\w-]+\{(?:[^{}]*\{[^{}]*\})*\}/g, "");
const hostOf = (el: Element) => el as unknown as HTMLElement;

describe("Icon (ICON-T1)", () => {
  it("renders the named icon with class lucide lucide-<key>, currentColor and filled shapes by default", () => {
    const { container } = render(
      <Icon name="star" className="size-4 text-icon-pink" />,
    );
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveClass(
      "lucide",
      "lucide-star",
      "size-4",
      "text-icon-pink",
    );
    expect(svg).toHaveAttribute("viewBox", "0 0 24 24");
    expect(svg).toHaveAttribute("stroke", "currentColor");
    expect(svg).toHaveAttribute("fill", "none");
    expect(svg).toHaveAttribute("width", "24");
    const shape = svg.querySelector(".e1")!;
    expect(shape).toHaveAttribute("fill", "currentColor");
    expect(shape).toHaveAttribute("pathLength", "1");
  });

  it("outline icons and variant=outline render strokes only", () => {
    // check has only S roles: always strokes. trash-2 has a fill role but variant=outline forces strokes.
    const check = render(<Icon name="check" />).container;
    expect(check.querySelector('[fill="currentColor"]')).toBeNull();
    expect(check.querySelector("mask")).toBeNull();
    const trash = render(<Icon name="trash-2" variant="outline" />).container;
    expect(trash.querySelector('[fill="currentColor"]')).toBeNull();
    expect(trash.querySelector("mask")).toBeNull();
    expect(trash.querySelectorAll("path")).toHaveLength(5);
    // and trash-2 filled by default cuts its lines out with a mask
    const filled = render(<Icon name="trash-2" />).container;
    expect(filled.querySelector("mask")).not.toBeNull();
    expect(filled.querySelector('[fill="currentColor"]')).not.toBeNull();
  });

  it("mask ids are unique when the same icon renders twice", () => {
    const { container } = render(
      <>
        <Icon name="trash-2" />
        <Icon name="trash-2" />
      </>,
    );
    const ids = [...container.querySelectorAll("mask")].map((m) => m.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(id).toMatch(/^[\w-]+$/);
      expect(container.querySelector(`[mask="url(#${id})"]`)).not.toBeNull();
    }
  });

  it("decorative by default (aria-hidden); a label gives role=img and aria-label", () => {
    const plain = render(<Icon name="x" />).container.querySelector("svg")!;
    expect(plain).toHaveAttribute("aria-hidden", "true");
    expect(plain).toHaveAttribute("focusable", "false");
    expect(plain).not.toHaveAttribute("role");
    const labelled = render(
      <Icon name="x" label="Close" />,
    ).container.querySelector("svg")!;
    expect(labelled).toHaveAttribute("role", "img");
    expect(labelled).toHaveAttribute("aria-label", "Close");
    expect(labelled).not.toHaveAttribute("aria-hidden");
  });

  it("motion is off by default; play=hover|once|loop sets the matching class", () => {
    const svg = (play?: "none" | "hover" | "once" | "loop") =>
      render(<Icon name="heart" play={play} />).container.querySelector("svg")!;
    expect(svg().getAttribute("class")).not.toMatch(/icon-play/);
    expect(svg("none").getAttribute("class")).not.toMatch(/icon-play/);
    expect(svg("hover")).toHaveClass("a-heart", "icon-play-hover");
    expect(svg("once")).toHaveClass("a-heart", "icon-play-once");
    expect(svg("loop")).toHaveClass("a-heart", "icon-play-loop");
    // each icon's keyframes exist once in the shared stylesheet, scoped to its play classes
    expect(motionCss.match(/@keyframes lc-heart-h\b/g)).toHaveLength(1);
    expect(motionCss).toContain(".a-heart.icon-play-hover:hover");
    expect(motionCss).toMatch(
      /icon-play-hover \*,\s*\.icon-play-once \*\s*\{\s*animation-iteration-count: 1 !important/,
    );
  });

  it("every icon in data.ts has its keyframes in motion.css, and no keyframe name is defined twice", () => {
    const keys = Object.keys(ICONS).sort((a, b) => b.length - a.length); // longest first: circle-x before circle
    const names = [...motionCss.matchAll(/@keyframes (lc-[\w-]+)\s*\{/g)].map(
      (m) => m[1],
    );
    expect(new Set(names).size, "duplicate keyframe names").toBe(names.length);
    const owned = new Map<string, number>();
    for (const name of names) {
      if (name.startsWith("lc-all-")) continue; // shared keyframes (On-toggle pop, dark-mode neon)
      const owner = keys.find((k) => name.startsWith(`lc-${k}-`));
      expect(owner, `${name} belongs to no icon`).toBeDefined();
      owned.set(owner!, (owned.get(owner!) ?? 0) + 1);
    }
    for (const key of keys)
      expect(owned.get(key) ?? 0, `${key} keyframes`).toBeGreaterThanOrEqual(1);
  });

  it("K/X roles: lines are cut out of the mask, and an X line also cuts a gap three times wider", () => {
    // trash-2 roles are K K F X S: the mask holds a white base, the two K cuts and the X's wide gap (the X also keeps its ink).
    expect(ICONS["trash-2" as IconName].fill).toBe("KKFXS");
    const mask = render(
      <Icon name="trash-2" strokeWidth={2} />,
    ).container.querySelector("mask")!;
    const [base, ...cuts] = [...mask.children];
    expect(base.tagName).toBe("rect");
    expect(cuts).toHaveLength(3);
    expect(cuts.map((c) => c.getAttribute("class"))).toEqual([
      "e1",
      "e2",
      "e4",
    ]);
    expect(cuts[0]).not.toHaveAttribute("stroke-width");
    expect(cuts[1]).not.toHaveAttribute("stroke-width");
    expect(cuts[2]).toHaveAttribute("stroke-width", "6");
    const wide = render(
      <Icon name="trash-2" strokeWidth={1.5} />,
    ).container.querySelector("mask > .e4")!;
    expect(wide).toHaveAttribute("stroke-width", "4.5");
  });
});

describe("Icon vivid effects (VIVID-T1)", () => {
  it("search and search-x render outline; the 14 changed icons use their new animation", () => {
    expect(ICONS.search.fill).toBe("SS");
    expect(ICONS["search-x"].fill).toBe("SSSS");
    for (const name of ["search", "search-x"] as const) {
      const { container } = render(<Icon name={name} />);
      expect(
        container.querySelector('[fill="currentColor"]'),
        `${name} filled shape`,
      ).toBeNull();
      expect(container.querySelector("mask"), `${name} mask`).toBeNull();
    }
    // key -> [verb keyframe name suffix, a value only the artifact's new verb has]
    const changed: Record<string, [string, string]> = {
      "triangle-exclamation-point": ["j", "scale(1.16,.82)"], // lift -> jelly
      bot: ["e", "translateY(-2.6px) scale(.95,1.08)"], // hop -> emote
      braces: ["g", "clip-path:inset(8% -30% 52% -30%)"], // pulse -> glitch
      cable: ["j", "skewX(-8deg);opacity:.25"], // flicker -> jolt
      circle: ["r", "translateX(-19px) rotate(-420deg)"], // lift -> roll
      database: ["j", "scale(1.16,.82)"], // lift -> jelly
      "external-link": ["s", "scale(.45) rotate(-12deg)"], // pulse -> spread
      folder: ["j", "scale(1.16,.82)"], // lift -> jelly
      library: ["s", "translateY(-10px);opacity:0"], // lift -> stack
      minus: ["i", "stroke-width:3.8"], // sketch -> ink
      monitor: ["b", "scale(0,.03)"], // lift -> boot
      "panel-left": ["d", "calc(var(--r)*-.12)"], // lift -> deal
      plug: ["j", "skewX(-8deg);opacity:.25"], // flicker -> jolt
      "square-terminal": ["f", "scaleX(.04) skewY(10deg)"], // lift -> flip
    };
    expect(Object.keys(changed)).toHaveLength(14);
    for (const [key, [kf, value]] of Object.entries(changed)) {
      const rules = rulesOf(key);
      expect(rules, `${key} keyframes`).toContain(
        `@keyframes lc-${key}-${kf}{`,
      );
      expect(rules, `${key} new verb`).toContain(value);
    }
  });

  it("a playing icon renders its sparks and props; play=none renders none", () => {
    const rest = render(<Icon name="trash-2" />).container.querySelector(
      "svg",
    )!;
    expect(rest.querySelector(".px, .pr, .sh, .fr")).toBeNull();
    expect(rest.querySelectorAll("svg")).toHaveLength(0);
    const restNodes = rest.querySelectorAll("*").length;

    for (const play of ["hover", "loop"] as const) {
      const svg = render(
        <Icon name="trash-2" play={play} />,
      ).container.querySelector("svg")!;
      expect(
        svg.querySelectorAll(".px > *").length,
        `${play} sparks`,
      ).toBeGreaterThanOrEqual(4);
      expect(
        svg.querySelectorAll(".pr > *").length,
        `${play} props`,
      ).toBeGreaterThanOrEqual(1);
      expect(svg.querySelector(".pr > .q1")).not.toBeNull();
      // every particle waits invisible until its animation runs
      for (const el of svg.querySelectorAll(".px > *, .pr > *"))
        expect(el).toHaveAttribute("opacity", "0");
      expect(svg.querySelectorAll("*").length).toBeGreaterThan(restNodes);
    }
    // the toggle animation has sparks but no props, and an icon without a scene has no props at all
    const once = render(
      <Icon name="trash-2" play="once" />,
    ).container.querySelector("svg")!;
    expect(once.querySelectorAll(".px > *").length).toBeGreaterThanOrEqual(4);
    expect(once.querySelector(".pr")).toBeNull();
    const heart = render(
      <Icon name="heart" play="hover" />,
    ).container.querySelector("svg")!;
    expect(heart.querySelector(".px")).not.toBeNull();
    expect(heart.querySelector(".pr")).toBeNull();
    // the clipped frame is only there while the icon plays
    expect(heart.querySelector(":scope > svg.fr")).not.toBeNull();
  });

  it("spark and prop colors use --icon-* tokens; the glyph stays currentColor", () => {
    const svg = render(
      <Icon name="trash-2" play="hover" />,
    ).container.querySelector("svg")!;
    const particles = [...svg.querySelectorAll(".px > *, .pr > *")];
    const colors = particles
      .map((el) => hostOf(el).style.color)
      .filter(Boolean);
    expect(colors.length).toBeGreaterThan(0);
    for (const c of colors) expect(c).toMatch(/^var\(--icon-[a-z]+\)$/);
    for (const el of particles) {
      expect(el.outerHTML, "no hex literal on a particle").not.toMatch(
        /#[0-9a-f]{3,8}\b/i,
      );
      expect(el.getAttribute("fill") ?? "").not.toMatch(/^#/);
    }
    // the glyph itself: no colour of its own
    expect(svg).toHaveAttribute("stroke", "currentColor");
    for (const el of svg.querySelectorAll(".fr > *:not(mask)")) {
      expect(hostOf(el).style.color).toBe("");
      expect(["currentColor", "none", null]).toContain(el.getAttribute("fill"));
    }
    // the generated CSS has no colour literal either, and every --icon-* token it can name is defined for light and dark
    expect(withoutKeyframes(motionCss)).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(motionCss).not.toMatch(/#[0-9a-f]{6}\b/i);
    const used = new Set<string>();
    for (const name of Object.keys(ICONS) as IconName[]) {
      for (const part of ICONS[name].sparks) if (part[3]) used.add(part[3]);
      for (const part of ICONS[name].props ?? [])
        if (part[2]) used.add(part[2]);
    }
    for (const m of motionCss.matchAll(/var\(--icon-([a-z]+)\)/g))
      used.add(m[1]);
    expect(used.size).toBeGreaterThan(5);
    for (const token of used)
      expect(
        indexCss.match(new RegExp(`--icon-${token}:`, "g")),
        `--icon-${token}`,
      ).toHaveLength(2);
  });

  it("shine and dark-mode neon apply only to a playing icon", () => {
    const shine = (props: Parameters<typeof Icon>[0]) =>
      render(<Icon {...props} />)
        .container.querySelector("svg")!
        .querySelector("mask .sh");
    expect(shine({ name: "star" })).toBeNull();
    expect(shine({ name: "star", play: "hover" })).not.toBeNull();
    expect(shine({ name: "star", play: "loop" })).not.toBeNull();
    expect(shine({ name: "star", play: "once" })).not.toBeNull();
    expect(
      shine({ name: "star", play: "hover", variant: "outline" }),
    ).toBeNull(); // nothing filled to shine on
    expect(shine({ name: "check", play: "hover" })).toBeNull(); // an outline icon
    // the shine band parks off to the left until its animation runs
    expect(
      shine({ name: "star", play: "hover" })!.getAttribute("style"),
    ).toContain("translateX(-24px)");
    // the mask keeps ids unique and the filled shape still points at it
    const star = render(<Icon name="star" play="hover" />).container;
    const id = star.querySelector("mask")!.id;
    expect(star.querySelector(`[mask="url(#${id})"]`)).not.toBeNull();

    // neon: every glow rule is under the dark theme and only matches an icon that plays
    const glows = [
      ...withoutKeyframes(motionCss).matchAll(
        /([^{}]+)\{[^{}]*drop-shadow[^{}]*\}/g,
      ),
    ];
    expect(glows.length).toBeGreaterThan(0);
    for (const [, selector] of glows) {
      expect(selector.trim()).toMatch(/^\.dark /);
      expect(selector).toContain("icon-play-");
    }
    // and every rule that moves a shine band is scoped to a playing icon too
    for (const m of withoutKeyframes(motionCss).matchAll(/([^{}]+)\{[^{}]*\}/g))
      if (/\.sh\b/.test(m[1])) expect(m[1]).toContain("icon-play-");
  });

  it("motion.css has no prefers-reduced-motion rule for icons", () => {
    expect(motionCss).not.toMatch(/prefers-reduced-motion/);
    expect(motionCss).not.toMatch(/animation:\s*none/);
    // the rest of the app keeps its own reduced-motion handling
    expect(indexCss).toMatch(/prefers-reduced-motion/);
  });

  it("play=once uses the artifact's On-toggle animation", () => {
    expect(motionCss.match(/@keyframes lc-all-act\{/g)).toHaveLength(1);
    const rules = rulesOf("heart");
    const onceRules = [
      ...withoutKeyframes(rules).matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].filter((m) => m[1].includes("icon-play-once"));
    expect(onceRules.length).toBeGreaterThan(0);
    // the toggle pops the icon in 0.52s and fires its sparks once over 1.1s; hover's verb animation is not part of it
    expect(onceRules.some((m) => /lc-all-act \.52s/.test(m[2]))).toBe(true);
    expect(onceRules.some((m) => /lc-heart-zq 1\.1s/.test(m[2]))).toBe(true);
    for (const m of onceRules) expect(m[2], m[1]).not.toContain("lc-heart-h ");
    // hover and loop keep the hand-tuned verb and their own spark timing, never the toggle's
    const playRules = [
      ...withoutKeyframes(rules).matchAll(/([^{}]+)\{([^{}]*)\}/g),
    ].filter((m) => !m[1].includes("icon-play-once"));
    expect(playRules.some((m) => /lc-heart-h 1\.3s/.test(m[2]))).toBe(true);
    for (const m of playRules) expect(m[2], m[1]).not.toContain("lc-all-act");
    // the once icon still renders its filled shapes, so the pop has something to scale
    const once = render(
      <Icon name="heart" play="once" />,
    ).container.querySelector("svg")!;
    expect(once).toHaveClass("a-heart", "icon-play-once");
    expect(once.querySelector(".fr > .e1")).toHaveAttribute(
      "fill",
      "currentColor",
    );
  });
});

describe("Icon hover host (VIVID-T2 F1)", () => {
  it("a play=hover icon also plays while an ancestor [data-icon-host] is hovered or focused within, with the dark glow", () => {
    expect(motionCss).toContain("[data-icon-host]:is(:hover,:focus-within) .a-heart.icon-play-hover");
    expect(motionCss).toContain(".dark :is(.icon-play-loop,.icon-play-hover:hover,:is(button,a,[role=menuitem]):is(:hover,:focus-visible) .icon-play-hover,[data-icon-host]:is(:hover,:focus-within) .icon-play-hover)");
    // the button/link trigger still works
    expect(motionCss).toContain(":is(button,a,[role=menuitem]):is(:hover,:focus-visible) .a-heart.icon-play-hover");
  });

  it("cards, list rows and chips that hold hover icons mark themselves as hosts", () => {
    for (const f of [
      "src/features/prompts/PromptCard.tsx",
      "src/features/library/LibraryList.tsx",
      "src/features/library/ItemTickList.tsx",
      "src/features/library/RefChip.tsx",
      "src/features/generator/HistoryPage.tsx",
    ]) {
      expect(readFileSync(resolve(process.cwd(), f), "utf8"), f).toContain("data-icon-host");
    }
  });

  it("a RefChip's type icon sits inside a host", () => {
    const { container } = render(
      <RefChip reference={{ type: "skill", name: "x" } as never} />,
    );
    expect(container.querySelector("[data-icon-host] svg.icon-play-hover")).not.toBeNull();
  });

  it("a playing icon's frame inherits the root color and size", () => {
    const svg = render(<Icon name="trash-2" play="hover" />).container.querySelector("svg")!;
    const frame = svg.querySelector(":scope > svg.fr") as SVGElement;
    // inline style beats parent utilities such as [&_svg:not([class*='text-'])]:text-muted-foreground and size-4
    expect(frame.style.color).toBe("inherit");
    expect(frame.style.width).toBe("100%");
    expect(frame.style.height).toBe("100%");
  });
});
