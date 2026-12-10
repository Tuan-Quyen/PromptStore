/** Shared filter chip look (DESIGN.md): the Library chips, the prompt facet bar and the tag chips. */

/** Pressed look as plain classes, for a chip that is not a Radix Toggle (`data-state`). */
export const CHIP_PRESSED_CLASS = 'border-primary bg-primary/10 font-semibold'

/** A Radix Toggle used as a chip: glass fill, pressed look from `data-state=on`. */
export const CHIP_CLASS = 'bg-control inset-shadow-glass data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:font-semibold'

/** The number after a chip's name. */
export const CHIP_COUNT_CLASS = 'tabular-nums text-muted-foreground'

/** Resting border of a chip: `--input` (3:1 or better), not the decorative `--border`. */
export const CHIP_BORDER_CLASS = 'border-input'
