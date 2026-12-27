"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { dateLabel, money } from "@/features/dashboard/period";
import { payableAlertSchema, type PayableAlert } from "./model";

export function PayableDueAlert() {
  const path = usePathname();
  const search = useSearchParams().toString();
  const [alerts, setAlerts] = useState<PayableAlert[]>([]);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (dismissed) return;
    let current: AbortController | undefined;

    async function refresh() {
      current?.abort();
      const controller = new AbortController();
      current = controller;
      try {
        const response = await fetch("/api/financeiro/alertas-contas-pagar", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) return;
        const result = z
          .array(payableAlertSchema)
          .safeParse(await response.json());
        if (!controller.signal.aborted && result.success)
          setAlerts(result.data);
      } catch {
        // Tenta novamente na próxima navegação ou atualização periódica.
      }
    }

    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      current?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [path, search, dismissed]);

  if (dismissed || alerts.length === 0) return null;
  const overdue = alerts.filter((item) => item.status === "overdue").length;
  const dueToday = alerts.length - overdue;

  return (
    <aside
      role="region"
      aria-label="Alerta de contas a pagar"
      className="payable-due-alert"
    >
      <header className="payable-alert-header">
        <span
          className={
            "payable-alert-icon " +
            (overdue ? "payable-alert-overdue" : "payable-alert-today")
          }
        >
          {overdue ? (
            <AlertTriangle size={19} aria-hidden="true" />
          ) : (
            <CalendarClock size={19} aria-hidden="true" />
          )}
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold text-sm">Contas a pagar</h2>
          <p className="text-xs text-muted-foreground" role="status">
            {[
              overdue
                ? overdue + (overdue === 1 ? " vencida" : " vencidas")
                : "",
              dueToday
                ? dueToday + (dueToday === 1 ? " vence hoje" : " vencem hoje")
                : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Fechar alerta de contas a pagar"
          className="ml-auto"
          onClick={() => setDismissed(true)}
        >
          <X aria-hidden="true" />
        </Button>
      </header>
      <ul className="payable-alert-list">
        {alerts.map((item) => (
          <li key={item.id}>
            <div className="payable-alert-row">
              <div className="min-w-0">
                <strong className="block text-sm break-words">
                  {item.description}
                </strong>
                {item.counterparty && (
                  <span className="block text-xs text-muted-foreground break-words">
                    {item.counterparty}
                  </span>
                )}
              </div>
              <strong className="whitespace-nowrap text-sm">
                {money(BigInt(item.balance))}
              </strong>
            </div>
            <div className="payable-alert-row mt-1 text-xs">
              <span className="text-muted-foreground">
                Vencimento {dateLabel(item.due_on)}
              </span>
              <span
                className={
                  "finance-status " +
                  (item.status === "overdue"
                    ? "finance-status-overdue"
                    : "finance-status-pending")
                }
              >
                {item.status === "overdue" ? "Vencida" : "Vence hoje"}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <footer className="payable-alert-footer">
        <Link
          href="/financeiro/contas-a-pagar?tipo=todas"
          className="finance-text-link"
        >
          Ver contas a pagar
        </Link>
      </footer>
    </aside>
  );
}
