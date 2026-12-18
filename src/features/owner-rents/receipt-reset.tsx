"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { resetOwnerRentReceipt } from "./actions";

export function RentReceiptReset({
  context,
}: {
  context: Parameters<typeof resetOwnerRentReceipt>[0];
}) {
  const [state, action, pending] = useActionState(
    resetOwnerRentReceipt.bind(null, context),
    {},
  );
  return (
    <form
      action={action}
      className="grid gap-2 pt-2"
      aria-busy={pending}
      onSubmit={(event) => {
        if (
          !window.confirm(
            "Estornar os recebimentos deste aluguel e voltar para Pendente? As previsões de repasse ainda não pagas serão canceladas.",
          )
        )
          event.preventDefault();
      }}
    >
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        Voltar para pendente
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 max-w-64">
          {state.error}
        </p>
      )}
    </form>
  );
}
