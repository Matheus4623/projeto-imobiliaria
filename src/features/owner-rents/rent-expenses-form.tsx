"use client";

import { useActionState, useId, useState } from "react";
import { ChevronDown, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Submit } from "@/features/finance/forms";
import { addRentExpenses } from "./actions";

type ExpenseDraft = {
  id: string;
  description: string;
  amount: string;
};

type Props = {
  context: Parameters<typeof addRentExpenses>[0];
  firstId: string;
  tenant: string;
};

export function RentExpensesForm(props: Props) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-2">
      <button
        type="button"
        className="inline-flex items-center gap-1 cursor-pointer font-medium"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((current) => !current)}
      >
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={open ? "rotate-180" : ""}
        />
        Adicionar despesas
      </button>
      <div id={id} hidden={!open}>
        {open && <ExpenseEditor {...props} onClose={() => setOpen(false)} />}
      </div>
    </div>
  );
}

function ExpenseEditor({
  context,
  firstId,
  tenant,
  onClose,
}: Props & { onClose: () => void }) {
  const draft = (id: string): ExpenseDraft => ({
    id,
    description: "",
    amount: "",
  });
  const [rows, setRows] = useState(() => [draft(firstId)]);
  const [state, action, pending] = useActionState(
    addRentExpenses.bind(null, context),
    {},
  );
  const change = (
    id: string,
    field: Exclude<keyof ExpenseDraft, "id">,
    value: string,
  ) =>
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    );

  return (
    <form
      action={action}
      className="finance-form min-w-64 pt-3"
      aria-label={"Despesas de " + tenant}
      aria-busy={pending}
    >
      <p className="text-sm">
        As despesas serão registradas como pagas e descontadas do subtotal ao
        salvar.
      </p>
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      {rows.map((row, index) => (
        <fieldset
          key={row.id}
          className="grid gap-3 rounded-md border p-3"
          disabled={pending}
        >
          <legend className="px-1 text-sm font-medium">
            Despesa {index + 1}
          </legend>
          <input type="hidden" name="request_id" value={row.id} />
          <Field label="Descrição da despesa">
            <Input
              name="description"
              required
              maxLength={200}
              value={row.description}
              placeholder="Ex. Reparo hidráulico"
              onChange={(event) =>
                change(row.id, "description", event.target.value)
              }
            />
          </Field>
          <div className="finance-grid">
            <Field label="Valor da despesa (R$)">
              <Input
                name="amount"
                required
                inputMode="decimal"
                maxLength={26}
                value={row.amount}
                onChange={(event) =>
                  change(row.id, "amount", event.target.value)
                }
              />
            </Field>
          </div>
          {rows.length > 1 && (
            <Button
              className="size-8 text-muted-foreground hover:text-red-600"
              type="button"
              variant="ghost"
              size="icon"
              aria-label={"Remover despesa " + (index + 1)}
              title="Remover despesa"
              onClick={() =>
                setRows((current) =>
                  current.filter((item) => item.id !== row.id),
                )
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending || rows.length >= 20}
          onClick={() =>
            setRows((current) => [...current, draft(crypto.randomUUID())])
          }
        >
          Adicionar outra despesa
        </Button>
        <Submit pending={pending}>Salvar despesas</Submit>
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
