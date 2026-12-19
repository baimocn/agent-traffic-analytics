import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border-2 border-transparent bg-clip-padding text-sm font-extrabold whitespace-nowrap transition-all minimal:border minimal:font-semibold outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Frosting: framed variants share one outline (border-line) and one hard shadow (shadow-hard-sm); see DESIGN.md §6
        default:
          "border-line bg-primary text-primary-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-px active:translate-y-px active:shadow-none minimal:border-transparent minimal:hover:translate-none minimal:hover:bg-primary/85 minimal:active:translate-none",
        outline:
          "border-line bg-card text-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-px active:translate-y-px active:shadow-none aria-expanded:bg-muted minimal:border-input minimal:hover:translate-none minimal:hover:bg-muted minimal:active:translate-none",
        secondary:
          "border-line bg-secondary text-secondary-foreground shadow-hard-sm hover:-translate-x-px hover:-translate-y-px hover:shadow-hard active:translate-x-px active:translate-y-px active:shadow-none minimal:border-transparent minimal:hover:translate-none minimal:hover:bg-secondary/80 minimal:active:translate-none",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive:
          "border-line bg-card text-destructive shadow-hard-sm hover:bg-destructive/10 active:translate-x-px active:translate-y-px active:shadow-none focus-visible:ring-destructive/20 minimal:border-destructive/40 minimal:active:translate-none",
        link: "text-foreground underline underline-offset-4 decoration-2 hover:decoration-primary minimal:font-medium minimal:decoration-1 minimal:decoration-input minimal:hover:decoration-foreground",
      },
      size: {
        default:
          "h-9 gap-1.5 px-3.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        // a link in a table's cell (a time that moves the replay, a value that opens its sessions): xs's text and
        // padding, 32 px tall, the least anything clickable is (DESIGN.md §11)
        cell: "h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-2 px-5 text-base has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        // the top bar's items: default's. Below lg only their icons show, 48 px wide (46 in Minimal, whose frame is
        // thinner, and 40 for its pages: app-shell.tsx), and each narrows as far as a square when the bar has less
        // room, so that a 320 px phone shows all
        bar: "h-9 gap-1.5 px-3.5 max-lg:w-12 max-lg:min-w-9 max-lg:shrink max-lg:px-0 minimal:max-lg:w-11.5",
        icon: "size-9",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
