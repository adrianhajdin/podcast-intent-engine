import type { ButtonHTMLAttributes } from "react";

/**
 * Button primitive (ADR 0002): primary (ink-filled) and secondary (outline)
 * variants that replace the duplicated pill/outline classes the scaffold pages
 * carried inline. Shape is the modest --radius-sm, not the old full pill.
 *
 * `buttonVariants` is exported so a `next/link` can wear the same styling
 * without nesting an <a> in a <button>; the pages link with it, interactive
 * submits use the <Button> element itself.
 */
export type ButtonVariant = "primary" | "secondary";

const BASE =
  "inline-flex h-11 items-center justify-center rounded-sm px-6 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-50";

const VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: "bg-ink text-paper hover:opacity-90",
  secondary: "border border-border bg-transparent text-ink hover:bg-ink/5",
} as const;

export function buttonVariants(variant: ButtonVariant = "primary"): string {
  return `${BASE} ${VARIANTS[variant]}`;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: ButtonVariant;
};

export function Button({
  variant = "primary",
  className,
  type,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={`${buttonVariants(variant)}${className ? ` ${className}` : ""}`}
      {...props}
    />
  );
}
