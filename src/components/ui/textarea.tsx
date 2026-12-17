import * as React from "react";
import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(
  ({ className, ...props }, ref) => {
    return (
      <textarea
        className={cn(
          "flex min-h-[100px] w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-foreground shadow-sm placeholder:text-slate-400 focus-visible:border-[#0a7cff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7cff]/25 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700/80 dark:bg-[#131c31] dark:text-slate-100 dark:placeholder:text-slate-500",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
