"use client"

import { Icon } from '@/components/Icon'
import * as React from "react"
import { cn } from "@/lib/utils"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

type State = boolean | "indeterminate"

/**
 * The Radix button (role, aria-checked, keyboard, focus ring, disabled) with the box drawn by an icon:
 * square / square-check / square-minus. The icon plays its "On toggle" once when the state changes, never on mount.
 */
function Checkbox({
  className,
  checked: checkedProp,
  defaultChecked,
  onCheckedChange,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  // Mirror the state so an uncontrolled checkbox knows which icon to draw.
  const [inner, setInner] = React.useState<State>(defaultChecked ?? false)
  const state: State = checkedProp ?? inner

  // `once` only after a change, so a page of already-ticked rows does not spark on load.
  const [seen, setSeen] = React.useState(state)
  const [changed, setChanged] = React.useState(false)
  if (seen !== state) {
    setSeen(state)
    setChanged(true)
  }

  const name = state === "indeterminate" ? "square-minus" : state ? "square-check" : "square"

  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      checked={checkedProp}
      defaultChecked={defaultChecked}
      onCheckedChange={(next) => {
        setInner(next)
        onCheckedChange?.(next)
      }}
      className={cn(
        "peer group/checkbox inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] text-input transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:text-primary data-[state=indeterminate]:text-primary",
        className
      )}
      {...props}
    >
      <Icon
        name={name}
        variant={state ? "filled" : "outline"}
        play={changed ? "once" : "none"}
        aria-hidden="true"
        className="size-4"
      />
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
