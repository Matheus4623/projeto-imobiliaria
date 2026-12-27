"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  monthLabel,
  resolveMonth,
  shiftMonth,
} from "@/features/dashboard/period";

const months = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

export function RentMonthPicker({
  month,
  label = "Competência",
}: {
  month: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const panelId = useId();
  const controlId = useId();

  useEffect(() => {
    if (!open) return;
    function closeOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !container.current?.contains(event.target)
      )
        setOpen(false);
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  function selectMonth(next: string) {
    if (next < "2000-01" || next > "2099-12") return;
    if (!input.current?.form) return;
    input.current.value = next;
    setOpen(false);
    input.current.form.requestSubmit();
  }

  const previous = shiftMonth(month, -1);
  const next = shiftMonth(month, 1);
  return (
    <div
      ref={container}
      className="finance-field relative"
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <label htmlFor={controlId}>{label}</label>
      <input ref={input} type="hidden" name="mes" defaultValue={month} />
      <div className="flex items-center rounded-lg border border-input bg-card">
        <Button
          variant="ghost"
          size="icon"
          className="rounded-r-none size-[2.48rem]"
          aria-label="Mês anterior"
          disabled={previous < "2000-01"}
          onClick={() => selectMonth(previous)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <Button
          id={controlId}
          ref={trigger}
          variant="ghost"
          className="min-w-44 justify-between rounded-none border-x border-border px-3 h-[2.48rem] text-foreground"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => {
            setYear(Number(month.slice(0, 4)));
            setOpen(!open);
          }}
        >
          <CalendarDays aria-hidden="true" className="text-primary" />
          <span className="capitalize">{monthLabel(month)}</span>
          <ChevronDown
            aria-hidden="true"
            className={open ? "rotate-180" : ""}
          />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-l-none size-[2.48rem]"
          aria-label="Próximo mês"
          disabled={next > "2099-12"}
          onClick={() => selectMonth(next)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label="Selecionar mês e ano"
          className="absolute top-full left-0 z-30 mt-2 w-[18rem] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-3 shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Ano anterior"
              disabled={year <= 2000}
              onClick={() => setYear(year - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <span aria-live="polite" className="text-base font-semibold">
              {year}
            </span>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Próximo ano"
              disabled={year >= 2099}
              onClick={() => setYear(year + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-2 py-3">
            {months.map((label, index) => {
              const value =
                String(year) + "-" + String(index + 1).padStart(2, "0");
              const active = value === month;
              return (
                <Button
                  key={value}
                  variant={active ? "default" : "ghost"}
                  size="sm"
                  aria-label={monthLabel(value)}
                  aria-pressed={active}
                  onClick={() => selectMonth(value)}
                >
                  {label}
                </Button>
              );
            })}
          </div>
          <div className="border-t border-border pt-2">
            <Button
              variant="ghost"
              size="sm"
              className="w-full text-primary"
              onClick={() => selectMonth(resolveMonth(undefined))}
            >
              Mês atual
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
