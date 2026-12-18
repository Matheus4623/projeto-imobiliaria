"use client";

import { Pencil } from "lucide-react";
import { useActionState, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Submit } from "@/features/finance/forms";
import { currencyField } from "@/features/finance/model";
import { editRentExpense, type RentExpenseContext } from "./actions";
import { RemoveRentExpenseButton } from "./remove-rent-expense-button";

type Props = {
  context: RentExpenseContext;
  description: string;
  expected: bigint;
  paid: bigint;
};

export function RentExpenseActions(props: Props) {
  const [open, setOpen] = useState(false);
  const formId = useId();
  const label = "Editar despesa " + props.description;
  return (
    <div className="grid gap-2">
      <div className="flex items-start gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-8"
          title={label}
          aria-label={label}
          aria-expanded={open}
          aria-controls={formId}
          onClick={() => setOpen((current) => !current)}
        >
          <Pencil aria-hidden="true" />
        </Button>
        <RemoveRentExpenseButton
          context={props.context}
          description={props.description}
        />
      </div>
      <div id={formId} hidden={!open}>
        {open && <EditExpenseForm {...props} onClose={() => setOpen(false)} />}
      </div>
    </div>
  );
}

function EditExpenseForm({
  context,
  description,
  expected,
  paid,
  onClose,
}: Props & { onClose: () => void }) {
  const [name, setName] = useState(description);
  const [amount, setAmount] = useState(currencyField(expected));
  const [state, action, pending] = useActionState(
    editRentExpense.bind(null, {
      ...context,
      previousDescription: description,
      previousExpected: expected.toString(),
      previousPaid: paid.toString(),
    }),
    {},
  );
  return (
    <form
      action={action}
      aria-label={"Editar " + description}
      className="finance-form min-w-56 rounded-md border p-3"
      aria-busy={pending}
    >
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      <Field label="Descrição da despesa">
        <Input
          name="description"
          value={name}
          maxLength={200}
          required
          disabled={pending}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <Field label="Valor da despesa (R$)">
        <Input
          name="amount"
          value={amount}
          inputMode="decimal"
          maxLength={26}
          required
          disabled={pending}
          onChange={(event) => setAmount(event.target.value)}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Submit pending={pending}>Salvar edição</Submit>
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={onClose}
        >
          Fechar
        </Button>
      </div>
    </form>
  );
}
