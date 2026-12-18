import Link from "next/link";
import { money } from "@/features/dashboard/period";
import type { RentExpenseItem } from "./data";
import { RentExpenseActions } from "./rent-expense-actions";
import type { RentExpenseContext } from "./actions";

export function RentExpenseList({
  items,
  count,
  historyHref,
  actionContext,
}: {
  items: RentExpenseItem[];
  count: number;
  historyHref: string;
  actionContext?: Omit<RentExpenseContext, "expense">;
}) {
  if (count === 0) return null;
  return (
    <details className="mt-2">
      <summary className="cursor-pointer">Ver despesas ({count})</summary>
      <ul className="mt-2 grid gap-2 text-sm">
        {items.map((item) => (
          <li
            key={item.expense_id}
            className="flex items-start justify-between gap-2"
          >
            <div className="min-w-0">
              <span className="font-medium">{item.description}</span>
              <span className="block">
                {item.category === "IPTU" && "IPTU · "}
                {money(item.expected)} ·{" "}
                {item.amount === item.expected
                  ? "Pago"
                  : item.amount > 0n
                    ? "Pago " + money(item.amount)
                    : "A pagar"}
              </span>
            </div>
            {actionContext && (
              <RentExpenseActions
                key={item.description + ":" + item.expected + ":" + item.amount}
                expected={item.expected}
                paid={item.amount}
                description={item.description}
                context={{ ...actionContext, expense: item.expense_id }}
              />
            )}
          </li>
        ))}
      </ul>
      {count > items.length && (
        <Link
          className="finance-text-link mt-2 inline-block"
          href={historyHref}
        >
          Ver todas as despesas do imóvel
        </Link>
      )}
    </details>
  );
}
