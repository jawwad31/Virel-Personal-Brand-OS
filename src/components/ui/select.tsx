import * as React from "react";

import { cn } from "@/lib/utils";

/** A native select styled like Input, so every picker has the same height, border and focus ring. */
function Select({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-[38px] w-full min-w-0 rounded-control border border-border-default bg-white px-2.5 text-small text-near-black outline-none transition-colors duration-[140ms] focus-visible:border-cyan-500 focus-visible:shadow-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-45 disabled:bg-surface-hover",
        className,
      )}
      {...props}
    />
  );
}

export { Select };
