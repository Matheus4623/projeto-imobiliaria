"use client";
import { useEffect, useId, useRef, useState, type ComponentProps } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "./button";
import { cn } from "@/lib/utils";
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
const weekdays = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const isoMonth = (year: number, index: number) =>
  `${year}-${String(index + 1).padStart(2, "0")}`;

export function CalendarInput({
  className,
  type = "date",
  min,
  max,
  disabled,
  readOnly,
  ...props
}: ComponentProps<"input">) {
  const input = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => resolveMonth(undefined));
  const [selected, setSelected] = useState("");
  const [monthGrid, setMonthGrid] = useState(type === "month");
  const isMonth = type === "month";
  const minimum =
    typeof min === "string" ? min : isMonth ? "2000-01" : "2000-01-01";
  const maximum =
    typeof max === "string" ? max : isMonth ? "2099-12" : "2099-12-31";
  const minMonth = minimum.slice(0, 7),
    maxMonth = maximum.slice(0, 7);
  const year = Number(view.slice(0, 4));
  const month = Number(view.slice(5, 7));
  const firstDay = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();

  function position() {
    if (!panel.current || !trigger.current) return;
    const anchor =
      input.current?.getBoundingClientRect() ??
      trigger.current.getBoundingClientRect();
    const width = Math.min(288, window.innerWidth - 24);
    const panelHeight = panel.current.offsetHeight;
    const below = window.innerHeight - anchor.bottom - 12;
    const above = anchor.top - 12;
    const top =
      below < panelHeight && above > below
        ? Math.max(12, anchor.top - panelHeight - 8)
        : Math.min(
            anchor.bottom + 8,
            Math.max(12, window.innerHeight - panelHeight - 12),
          );
    Object.assign(panel.current.style, {
      width: `${width}px`,
      left: `${Math.max(12, Math.min(anchor.left, window.innerWidth - width - 12))}px`,
      top: `${top}px`,
    });
  }
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(position);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, view, monthGrid]);

  function toggle() {
    if (!panel.current || !input.current) return;
    if (panel.current.matches(":popover-open")) {
      panel.current.hidePopover();
      return;
    }
    const current = input.current.value;
    const initial = resolveMonth(current.slice(0, 7));
    setView(
      initial < minMonth ? minMonth : initial > maxMonth ? maxMonth : initial,
    );
    setSelected(current);
    setMonthGrid(isMonth);
    panel.current.showPopover();
    setOpen(true);
    requestAnimationFrame(position);
  }
  function choose(value: string) {
    if (!input.current || (value && (value < minimum || value > maximum)))
      return;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    setter?.call(input.current, value);
    input.current.dispatchEvent(new Event("input", { bubbles: true }));
    input.current.dispatchEvent(new Event("change", { bubbles: true }));
    setSelected(value);
    panel.current?.hidePopover();
    setOpen(false);
    trigger.current?.focus();
  }
  const previous = monthGrid ? `${year - 1}-12` : shiftMonth(view, -1);
  const next = monthGrid ? `${year + 1}-01` : shiftMonth(view, 1);
  function navigate(delta: number) {
    if (monthGrid) {
      const destination = isoMonth(year + delta, month - 1);
      setView(
        destination < minMonth
          ? minMonth
          : destination > maxMonth
            ? maxMonth
            : destination,
      );
    } else setView(shiftMonth(view, delta));
  }
  const current = isMonth ? today().slice(0, 7) : today();
  return (
    <div className="calendar-input-wrap relative min-w-0 w-full">
      <input
        {...props}
        ref={input}
        type={type}
        min={min}
        max={max}
        disabled={disabled}
        readOnly={readOnly}
        data-slot="input"
        className={cn(className, "calendar-input !pr-10")}
      />
      <button
        ref={trigger}
        type="button"
        aria-label={isMonth ? "Abrir seletor de mês" : "Abrir calendário"}
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled || readOnly}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          toggle();
        }}
        className="calendar-trigger absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-muted-foreground hover:text-primary disabled:opacity-50"
      >
        <CalendarDays className="size-4" aria-hidden />
      </button>
      <div
        ref={panel}
        id={panelId}
        popover="auto"
        onToggle={(event) =>
          setOpen(event.currentTarget.matches(":popover-open"))
        }
        className="calendar-popover fixed m-0 rounded-xl border border-border bg-card p-3 text-foreground shadow-xl"
        role="group"
        aria-label={isMonth ? "Selecionar mês e ano" : "Selecionar data"}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
          <Button
            size="icon"
            variant="ghost"
            aria-label={monthGrid ? "Ano anterior" : "Mês anterior"}
            disabled={previous < minMonth}
            onClick={() => navigate(-1)}
          >
            <ChevronLeft aria-hidden />
          </Button>
          {isMonth ? (
            <span className="font-semibold" aria-live="polite">
              {year}
            </span>
          ) : (
            <Button
              variant="ghost"
              className="capitalize"
              aria-label={
                monthGrid
                  ? "Voltar ao calendário de dias"
                  : "Selecionar mês e ano"
              }
              onClick={() => setMonthGrid(!monthGrid)}
            >
              {monthGrid ? year : monthLabel(view)}
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={monthGrid ? "Próximo ano" : "Próximo mês"}
            disabled={next > maxMonth}
            onClick={() => navigate(1)}
          >
            <ChevronRight aria-hidden />
          </Button>
        </div>
        {monthGrid ? (
          <div className="grid grid-cols-3 gap-2 py-3">
            {months.map((label, index) => {
              const value = isoMonth(year, index);
              const active = selected.slice(0, 7) === value;
              return (
                <Button
                  key={value}
                  variant={active ? "default" : "ghost"}
                  size="sm"
                  aria-label={monthLabel(value)}
                  aria-pressed={active}
                  disabled={value < minMonth || value > maxMonth}
                  onClick={() => {
                    if (isMonth) choose(value);
                    else {
                      setView(value);
                      setMonthGrid(false);
                    }
                  }}
                >
                  {label}
                </Button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-7 gap-1 py-3 text-center">
            {weekdays.map((day) => (
              <span key={day} className="py-1 text-xs text-muted-foreground">
                {day}
              </span>
            ))}
            {Array.from({ length: firstDay }, (_, index) => (
              <span key={`blank-${index}`} />
            ))}
            {Array.from({ length: dayCount }, (_, index) => {
              const day = index + 1;
              const value = `${view}-${String(day).padStart(2, "0")}`;
              return (
                <Button
                  key={value}
                  size="sm"
                  variant={selected === value ? "default" : "ghost"}
                  className="h-8 min-w-0 px-0 text-xs"
                  aria-label={`${String(day).padStart(2, "0")}/${view.slice(5, 7)}/${year}`}
                  aria-pressed={selected === value}
                  disabled={value < minimum || value > maximum}
                  onClick={() => choose(value)}
                >
                  {day}
                </Button>
              );
            })}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
          {!props.required && (
            <Button variant="ghost" size="sm" onClick={() => choose("")}>
              Limpar
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-primary"
            disabled={current < minimum || current > maximum}
            onClick={() => choose(current)}
          >
            {isMonth ? "Mês atual" : "Hoje"}
          </Button>
        </div>
      </div>
    </div>
  );
}
