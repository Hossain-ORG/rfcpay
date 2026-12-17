import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      aria-hidden
      className={cn("block animate-pulse rounded-md bg-slate-400/25 motion-reduce:animate-none dark:bg-slate-400/[0.14]", className)}
      {...props}
    />
  );
}

/** Stands in for text inside its real element, so the line keeps its height and nothing jumps when data arrives. */
function SkeletonText({ className }: { className?: string }) {
  return (
    <span aria-hidden className="inline-flex max-w-full items-center">
      {"\u200b"}
      <Skeleton className={cn("h-[0.8em] w-20 max-w-full rounded", className)} />
    </span>
  );
}

const CELLS = {
  time: <SkeletonText className="w-24" />,
  text: <SkeletonText className="w-20" />,
  long: <SkeletonText className="w-40" />,
  short: <SkeletonText className="w-12" />,
  site: (
    <span className="flex items-center gap-[7px]">
      <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
      <SkeletonText className="w-20" />
    </span>
  ),
  siteWithSub: (
    <span className="flex items-center gap-[7px]">
      <Skeleton className="h-6 w-6 shrink-0 rounded-md" />
      <span className="space-y-1.5">
        <Skeleton className="h-3 w-16" />
        <Skeleton className="h-2.5 w-24" />
      </span>
    </span>
  ),
  badge: <Skeleton className="h-[22px] w-16 rounded-full" />,
  pill: <Skeleton className="h-7 w-[60px] rounded-full" />,
  icon: <Skeleton className="inline-block h-6 w-6 align-middle" />,
  icons: (
    <span className="inline-flex gap-2 align-middle">
      <Skeleton className="h-6 w-6" />
      <Skeleton className="h-6 w-6" />
    </span>
  ),
  iconButton: <Skeleton className="inline-block h-9 w-9 rounded-lg align-middle" />,
  buttonAndIcon: (
    <span className="inline-flex items-center gap-2 align-middle">
      <Skeleton className="h-8 w-[72px] rounded-lg" />
      <Skeleton className="h-6 w-6" />
    </span>
  ),
};

/** Placeholder rows for a table body: one entry per column, shaped like that column. The last is right-aligned if it holds actions. */
function TableSkeletonRows({ columns, rows = 6 }: { columns: (keyof typeof CELLS)[]; rows?: number }) {
  return Array.from({ length: rows }, (_, row) => (
    <TableRow key={row} aria-hidden>
      {columns.map((cell, i) => (
        <TableCell key={i} className={/icon/i.test(cell) && i === columns.length - 1 ? "text-right" : undefined}>
          {CELLS[cell]}
        </TableCell>
      ))}
    </TableRow>
  ));
}

export { Skeleton, SkeletonText, TableSkeletonRows };
