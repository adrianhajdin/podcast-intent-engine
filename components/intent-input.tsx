"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * IntentInput (ADR 0002): the hero intent control, the only client island in
 * this feature. Self-contained: it owns its own textarea value and the
 * example-fill behavior, and takes no callback prop (a Server Component parent
 * cannot pass a client function across the boundary). Its prop contract stays
 * server-serializable plain data.
 *
 * Feature 4 adds live submission: the parent (a client component) passes
 * `onSubmit`, called with the trimmed query, and `isSubmitting`, which locks the
 * control while the streamed response is in flight. With no `onSubmit` the form
 * is inert, matching the foundation-stage behavior.
 */
type IntentInputProps = {
  readonly examplePrompts: readonly string[]; // 3 to 4, defined in ADR 0002
  readonly placeholder?: string;
  readonly onSubmit?: (query: string) => void;
  readonly isSubmitting?: boolean;
};

const DEFAULT_PLACEHOLDER =
  "Describe what you like to listen to and what is going on in your work or life right now. The more specific, the better.";

export function IntentInput({
  examplePrompts,
  placeholder,
  onSubmit,
  isSubmitting = false,
}: IntentInputProps) {
  const fieldId = useId();
  const [value, setValue] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const canSubmit = value.trim().length > 0 && !isSubmitting;

  function fillFromExample(prompt: string) {
    setValue(prompt);
    textareaRef.current?.focus();
  }

  return (
    <form
      className="flex flex-col gap-content-gap"
      onSubmit={(event) => {
        event.preventDefault();
        if (!canSubmit) return;
        onSubmit?.(value.trim());
      }}
    >
      <div className="flex flex-col gap-2">
        <label htmlFor={fieldId} className="text-small font-medium text-ink">
          Describe your taste and what you are working on
        </label>
        <textarea
          id={fieldId}
          ref={textareaRef}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          rows={4}
          placeholder={placeholder ?? DEFAULT_PLACEHOLDER}
          className="w-full resize-y rounded-lg border border-border bg-card px-4 py-3 text-body-lg text-ink placeholder:text-ink-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
      </div>

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-2 text-small text-ink-muted">
          Or start from an example
        </legend>
        <div className="flex flex-col gap-2">
          {examplePrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => fillFromExample(prompt)}
              className="rounded-sm border border-border bg-transparent px-3 py-2 text-left text-small text-ink-muted transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {prompt}
            </button>
          ))}
        </div>
      </fieldset>

      <div>
        <Button type="submit" disabled={!canSubmit}>
          {isSubmitting ? "Finding episodes..." : "Find episodes"}
        </Button>
      </div>
    </form>
  );
}
