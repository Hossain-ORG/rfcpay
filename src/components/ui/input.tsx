import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onWheel, ...props }, ref) => {
    return (
      <input
        type={type}
        onWheel={(e) => {
          if (type === "number") e.currentTarget.blur();
          onWheel?.(e);
        }}
        className={cn(
          "flex h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-foreground shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-slate-400 focus-visible:border-[#0a7cff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0a7cff]/25 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700/80 dark:bg-[#131c31] dark:text-slate-100 dark:placeholder:text-slate-500",
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
