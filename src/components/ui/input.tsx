import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { CalendarInput } from "./calendar-input";

export function Input({ className, ...props }: ComponentProps<"input">) {
  const style = cn(
    "h-12 w-full rounded-lg border border-input bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-55",
    className,
  );
  if (props.type === "date" || props.type === "month")
    return <CalendarInput className={style} {...props} />;
  return <input data-slot="input" className={style} {...props} />;
}
