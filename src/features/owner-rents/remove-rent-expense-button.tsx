"use client";

import { Trash2 } from "lucide-react";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { removeRentExpense } from "./actions";

export function RemoveRentExpenseButton({
  context,
  description,
}: {
  context: Parameters<typeof removeRentExpense>[0];
  description: string;
}) {
  const [state, action, pending] = useActionState(
    removeRentExpense.bind(null, context),
    {},
  );
  const label = "Excluir despesa " + description;
  return (
    <form
      action={action}
      className="inline-flex flex-col items-start"
      aria-busy={pending}
      onSubmit={(event) => {
        if (
          !window.confirm("Excluir esta despesa? O subtotal será recalculado.")
        )
          event.preventDefault();
      }}
    >
      <Button
        type="submit"
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground hover:text-red-600"
        title={label}
        aria-label={label}
        disabled={pending}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 max-w-64">
          {state.error}
        </p>
      )}
    </form>
  );
}
