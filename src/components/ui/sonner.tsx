import { Icon } from '@/components/Icon'
import { Toaster as Sonner, type ToasterProps } from "sonner"

// Follows the OS by default; the app shell passes `theme` when the user picks light or dark.
const Toaster = ({ theme = "system", ...props }: ToasterProps) => {
  return (
    <Sonner
      theme={theme}
      className="toaster group"
      icons={{
        success: <Icon name="circle-check" className="size-4" />,
        info: <Icon name="info" className="size-4" />,
        warning: <Icon name="triangle-exclamation-point" className="size-4" />,
        error: <Icon name="octagon-x" className="size-4" />,
        loading: <Icon name="loader-circle" play="loop" className="size-4" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-lg)",
        } as React.CSSProperties
      }
      toastOptions={{ classNames: { toast: "backdrop-blur-2xl backdrop-saturate-150 inset-shadow-glass shadow-md" } }}
      {...props}
    />
  )
}

export { Toaster }
