"use client";

import { useActionState, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { money } from "@/features/dashboard/period";
import { currencyField } from "@/features/finance/model";
import { Field, Submit } from "@/features/finance/forms";
import { writeOwnerDiscount } from "./actions";

type Item = {
  id: string;
  description: string;
  amount: bigint;
  version: number;
  locked: boolean;
};
type Context = {
  owner: string;
  month: string;
  page: number;
  expensePage: number;
};

function DiscountForm({
  context,
  item,
  request,
  close,
}: {
  context: Context;
  item?: Item;
  request: string;
  close: () => void;
}) {
  const [state, action, pending] = useActionState(
    writeOwnerDiscount.bind(null, {
      ...context,
      request,
      id: item?.id,
      version: item?.version,
    }),
    {},
  );
  return (
    <form action={action} className="finance-form">
      {state.error && (
        <p role="alert" className="finance-feedback finance-error">
          {state.error}
        </p>
      )}
      <div className="finance-grid">
        <Field label="Descrição">
          <Input
            name="description"
            defaultValue={state.fields?.description ?? item?.description}
            maxLength={200}
            required
          />
        </Field>
        <Field label="Valor (R$)">
          <Input
            name="amount"
            inputMode="decimal"
            maxLength={26}
            defaultValue={
              state.fields?.amount ?? (item ? currencyField(item.amount) : "")
            }
            required
          />
        </Field>
      </div>
      <div className="flex gap-2 justify-end">
        <Button
          variant="outline"
          type="button"
          onClick={close}
          disabled={pending}
        >
          Fechar
        </Button>
        <Submit pending={pending}>Salvar adiantamento</Submit>
      </div>
    </form>
  );
}

function RemoveDiscount({ context, item }: { context: Context; item: Item }) {
  const [request] = useState(() => crypto.randomUUID());
  const [state, action, pending] = useActionState(
    writeOwnerDiscount.bind(null, {
      ...context,
      request,
      id: item.id,
      version: item.version,
      remove: true,
    }),
    {},
  );
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm("Excluir este adiantamento?")) event.preventDefault();
      }}
    >
      {state.error && <p role="alert">{state.error}</p>}
      <Button
        variant="ghost"
        size="icon"
        type="submit"
        aria-label={"Excluir adiantamento " + item.description}
        disabled={pending}
      >
        <Trash2 className="size-4" />
      </Button>
    </form>
  );
}

export function OwnerDiscounts({
  items,
  operate,
  payout,
  paidTotal,
  ...context
}: Context & {
  items: Item[];
  operate: boolean;
  payout: bigint;
  paidTotal: bigint;
}) {
  const [editor, setEditor] = useState<{ request: string; item?: Item } | null>(
    null,
  );
  const total = items.reduce((sum, item) => sum + item.amount, 0n);
  return (
    <section className="surface finance-section">
      <div className="section-heading flex items-center justify-between gap-3">
        <h2>Adiantamentos</h2>
        {operate && (
          <Button
            variant="outline"
            onClick={() => setEditor({ request: crypto.randomUUID() })}
          >
            Adicionar adiantamento
          </Button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm my-3">
          Nenhum adiantamento registrado.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((item) => (
            <li
              key={item.id}
              className="flex items-center justify-between gap-4 py-2"
            >
              <span className="text-sm">{item.description}</span>
              <div className="flex items-center gap-2">
                <strong>{money(item.amount)}</strong>
                {operate && !item.locked && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={"Editar adiantamento " + item.description}
                      onClick={() =>
                        setEditor({ request: crypto.randomUUID(), item })
                      }
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <RemoveDiscount context={context} item={item} />
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {editor && (
        <div className="mt-3 border border-border rounded-lg p-3">
          <DiscountForm
            key={editor.request}
            context={context}
            item={editor.item}
            request={editor.request}
            close={() => setEditor(null)}
          />
        </div>
      )}
      <div className="mt-4 flex flex-wrap justify-between items-center gap-4 border-t border-border pt-4 font-semibold">
        {paidTotal > 0n && (
          <span>
            Valor já repassado{" "}
            <strong className="ml-3">{money(paidTotal)}</strong>
          </span>
        )}
        <span>
          Total de adiantamentos <strong className="ml-3">{money(total)}</strong>
        </span>
        <span className="rounded-lg px-4 py-3 bg-muted text-primary">
          Valor a repassar{" "}
          <strong className="ml-3 text-lg">{money(payout)}</strong>
        </span>
      </div>
    </section>
  );
}
