import type { ReactNode } from "react";

/**
 * Shared layout primitive (ADR 0002): the single source of the page reading
 * column so every page shares one measure and gutter instead of repeating
 * `mx-auto w-full max-w-2xl px-6` inline.
 */
type ContainerProps = {
  readonly children: ReactNode;
  readonly className?: string;
};

export function Container({ children, className }: ContainerProps) {
  return (
    <div
      className={`mx-auto w-full max-w-2xl px-6${className ? ` ${className}` : ""}`}
    >
      {children}
    </div>
  );
}
