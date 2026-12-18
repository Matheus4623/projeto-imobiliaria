"use client";

import {
  cloneElement,
  useActionState,
  useId,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { CircleAlert, LoaderCircle, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveFinance } from "./actions";
import {
  currencyField,
  type Direction,
  type FinanceOption,
  type FinanceRecurring,
  type OptionKind,
} from "./model";
import type { FinanceActionName } from "./validation";

export function Field({
  label,
  children,
  controlId,
}: {
  label: string;
  children: ReactElement<{ id?: string }>;
  controlId?: string;
}) {
  const id = useId();
  return (
    <div className="finance-field">
      <label htmlFor={controlId ?? id}>{label}</label>
      {controlId ? children : cloneElement(children, { id })}
    </div>
  );
}

export function FinanceSelect({
  className,
  ...props
}: ComponentProps<"select">) {
  return (
    <select className={"finance-select " + (className ?? "")} {...props} />
  );
}

function Options({ options }: { options: FinanceOption[] }) {
  return options.map((item) => (
    <option key={item.id} value={item.id}>
      {item.name}
      {item.active ? "" : " (inativo)"}
    </option>
  ));
}

export function FinanceForm({
  actionName,
  requestId,
  children,
  className = "finance-form",
}: {
  actionName: FinanceActionName;
  requestId: string;
  className?: string;
  children: (values: Record<string, string>, pending: boolean) => ReactNode;
}) {
  const [state, action, pending] = useActionState(
    saveFinance.bind(null, actionName),
    {},
  );
  return (
    <form
      action={action}
      className={className}
      key={state.attempts ?? 0}
      aria-busy={pending}
    >
      <input type="hidden" name="request_id" value={requestId} />
      {state.error && (
        <div className="finance-feedback finance-error" role="alert">
          <CircleAlert size={17} aria-hidden="true" />
          {state.error}
        </div>
      )}
      {children(state.fields ?? {}, pending)}
    </form>
  );
}

export function Submit({
  pending,
  children,
  variant = "default",
}: {
  pending: boolean;
  children: ReactNode;
  variant?: "default" | "outline";
}) {
  return (
    <Button type="submit" variant={variant} disabled={pending}>
      {pending ? (
        <>
          <LoaderCircle
            className="motion-safe:animate-spin"
            aria-hidden="true"
          />{" "}
          Salvando…
        </>
      ) : (
        children
      )}
    </Button>
  );
}

type EntryDefaults = {
  id: string;
  version: number;
  description: string;
  expected: string;
  dueOn: string;
  month: string;
  category: string;
  center: string;
  counterparty: string;
  notes: string;
};

export function EntryForm({
  requestId,
  direction,
  categories,
  centers,
  dueOn,
  month,
  entry,
}: {
  requestId: string;
  direction: Direction;
  categories: FinanceOption[];
  centers: FinanceOption[];
  dueOn: string;
  month: string;
  entry?: EntryDefaults;
}) {
  return (
    <FinanceForm actionName={entry ? "edit" : "create"} requestId={requestId}>
      {(values, pending) => (
        <>
          {entry ? (
            <>
              <input type="hidden" name="id" value={entry.id} />
              <input type="hidden" name="version" value={entry.version} />
            </>
          ) : (
            <input type="hidden" name="direction" value={direction} />
          )}
          <div className="finance-grid">
            <Field label="Descrição">
              <Input
                name="description"
                required
                maxLength={200}
                defaultValue={values.description ?? entry?.description}
                placeholder={
                  direction === "inflow"
                    ? "Ex. Recebimento de comissão"
                    : "Ex. Honorários contábeis"
                }
              />
            </Field>
            <Field label="Categoria">
              <FinanceSelect
                name="category_id"
                required
                defaultValue={values.category_id ?? entry?.category ?? ""}
              >
                <option value="">Selecione a categoria</option>
                <Options options={categories} />
              </FinanceSelect>
            </Field>
            <Field label="Valor previsto (R$)">
              <Input
                name="expected_cents"
                required
                inputMode="decimal"
                maxLength={24}
                defaultValue={values.expected_cents ?? entry?.expected}
                placeholder="0,00"
              />
            </Field>
            <Field label="Vencimento">
              <Input
                type="date"
                name="due_on"
                required
                min="2000-01-01"
                max="2099-12-31"
                defaultValue={values.due_on ?? entry?.dueOn ?? dueOn}
              />
            </Field>
            <Field label="Competência">
              <Input
                type="month"
                name="reference_month"
                required
                min="2000-01"
                max="2099-12"
                defaultValue={values.reference_month ?? entry?.month ?? month}
              />
            </Field>
            <Field label="Centro de custo">
              <FinanceSelect
                name="cost_center_id"
                defaultValue={values.cost_center_id ?? entry?.center ?? ""}
              >
                <option value="">Sem centro de custo</option>
                <Options options={centers} />
              </FinanceSelect>
            </Field>
            <Field
              label={
                direction === "inflow"
                  ? "Pagador"
                  : "Fornecedor ou beneficiário"
              }
            >
              <Input
                name="counterparty"
                maxLength={120}
                defaultValue={values.counterparty ?? entry?.counterparty}
                placeholder="Opcional"
              />
            </Field>
          </div>
          <Field label="Observações">
            <textarea
              className="finance-textarea"
              name="notes"
              maxLength={2000}
              rows={3}
              defaultValue={values.notes ?? entry?.notes}
            />
          </Field>
          <div className="finance-form-actions">
            <Submit pending={pending}>
              {entry ? "Salvar alterações" : "Salvar previsão"}
            </Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}

export function SettlementForm({
  requestId,
  id,
  amount,
  today,
  banks,
  methods,
  direction,
  bank,
  method,
}: {
  requestId: string;
  id: string;
  amount: string;
  today: string;
  banks: FinanceOption[];
  methods: FinanceOption[];
  direction: Direction;
  bank?: string;
  method?: string;
}) {
  return (
    <FinanceForm actionName="settle" requestId={requestId}>
      {(values, pending) => (
        <>
          <input type="hidden" name="id" value={id} />
          <div className="finance-grid">
            <Field
              label={
                direction === "inflow"
                  ? "Valor recebido (R$)"
                  : "Valor pago (R$)"
              }
            >
              <Input
                name="amount_cents"
                required
                inputMode="decimal"
                maxLength={24}
                defaultValue={values.amount_cents ?? amount}
              />
            </Field>
            <Field label="Data da movimentação">
              <Input
                type="date"
                name="occurred_on"
                required
                min="2000-01-01"
                max={today}
                defaultValue={values.occurred_on ?? today}
              />
            </Field>
            <Field label="Conta bancária">
              <FinanceSelect
                name="bank_account_id"
                required
                defaultValue={values.bank_account_id ?? bank ?? ""}
              >
                <option value="">Selecione a conta</option>
                <Options options={banks} />
              </FinanceSelect>
            </Field>
            <Field label="Forma de pagamento">
              <FinanceSelect
                name="payment_method_id"
                required
                defaultValue={values.payment_method_id ?? method ?? ""}
              >
                <option value="">Selecione a forma</option>
                <Options options={methods} />
              </FinanceSelect>
            </Field>
          </div>
          <div className="finance-form-actions">
            <Submit pending={pending}>
              {direction === "inflow"
                ? "Confirmar recebimento"
                : "Confirmar pagamento"}
            </Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}

export function CorrectionForm({
  requestId,
  id,
  movement,
  today,
}: {
  requestId: string;
  id: string;
  movement?: { id: string; date: string };
  today: string;
}) {
  return (
    <FinanceForm
      actionName={movement ? "reverse" : "cancel"}
      requestId={requestId}
    >
      {(values, pending) => (
        <>
          <input type="hidden" name="id" value={id} />
          {movement && (
            <>
              <input type="hidden" name="movement_id" value={movement.id} />
              <Field label="Data do estorno">
                <Input
                  type="date"
                  name="occurred_on"
                  min={movement.date}
                  max={today}
                  required
                  defaultValue={values.occurred_on ?? today}
                />
              </Field>
            </>
          )}
          <Field
            label={movement ? "Motivo do estorno" : "Motivo do cancelamento"}
          >
            <Input
              name="reason"
              required
              minLength={3}
              maxLength={240}
              defaultValue={values.reason}
            />
          </Field>
          <div className="finance-form-actions">
            <Submit variant="outline" pending={pending}>
              {movement ? "Confirmar estorno" : "Confirmar cancelamento"}
            </Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}

export function OptionForm({
  requestId,
  kind,
  option,
}: {
  requestId: string;
  kind: OptionKind;
  option?: FinanceOption;
}) {
  return (
    <FinanceForm
      actionName="option_save"
      requestId={requestId}
      className="finance-inline-form"
    >
      {(values, pending) => (
        <>
          <input type="hidden" name="kind" value={kind} />
          {option && <input type="hidden" name="id" value={option.id} />}
          <Field
            label={
              option
                ? "Nome do cadastro"
                : kind === "bank_account"
                  ? "Nome da conta bancária"
                  : "Nome do novo cadastro"
            }
          >
            <Input
              name="name"
              required
              maxLength={90}
              defaultValue={values.name ?? option?.name}
              placeholder={
                kind === "bank_account"
                  ? "Ex. Banco do Brasil · Operacional"
                  : undefined
              }
            />
          </Field>
          <Submit variant={option ? "outline" : "default"} pending={pending}>
            {option ? (
              "Salvar nome"
            ) : (
              <>
                <Plus aria-hidden="true" /> Adicionar
              </>
            )}
          </Submit>
        </>
      )}
    </FinanceForm>
  );
}

export function ToggleOptionForm({
  requestId,
  option,
}: {
  requestId: string;
  option: FinanceOption;
}) {
  return (
    <FinanceForm
      actionName="option_toggle"
      requestId={requestId}
      className="finance-toggle-form"
    >
      {(_, pending) => (
        <>
          <input type="hidden" name="id" value={option.id} />
          <input type="hidden" name="kind" value={option.kind} />
          <input type="hidden" name="active" value={String(!option.active)} />
          <Submit variant="outline" pending={pending}>
            {option.active ? "Desativar" : "Reativar"}
          </Submit>
        </>
      )}
    </FinanceForm>
  );
}

export function RecurringForm({
  requestId,
  options,
  month,
  entry,
}: {
  requestId: string;
  options: FinanceOption[];
  month: string;
  entry?: FinanceRecurring;
}) {
  const choices = (kind: OptionKind, selected?: string | null) =>
    options.filter(
      (item) => item.kind === kind && (item.active || item.id === selected),
    );
  return (
    <FinanceForm actionName="recurring_save" requestId={requestId}>
      {(values, pending) => (
        <>
          {entry && (
            <>
              <input type="hidden" name="id" value={entry.id} />
              <input type="hidden" name="version" value={entry.version} />
            </>
          )}
          <div className="finance-grid">
            <Field label="Nome da despesa">
              <Input
                name="description"
                required
                maxLength={200}
                defaultValue={values.description ?? entry?.description}
                placeholder="Ex. Contabilidade mensal"
              />
            </Field>
            <Field label="Valor previsto (R$)">
              <Input
                name="expected_cents"
                required
                inputMode="decimal"
                maxLength={24}
                defaultValue={
                  values.expected_cents ??
                  (entry ? currencyField(entry.expected) : "")
                }
              />
            </Field>
            <Field label="Categoria">
              <FinanceSelect
                name="category_id"
                required
                defaultValue={values.category_id ?? entry?.category_id ?? ""}
              >
                <option value="">Selecione a categoria</option>
                <Options
                  options={choices("expense_category", entry?.category_id)}
                />
              </FinanceSelect>
            </Field>
            <Field label="Centro de custo">
              <FinanceSelect
                name="cost_center_id"
                defaultValue={
                  values.cost_center_id ?? entry?.cost_center_id ?? ""
                }
              >
                <option value="">Sem centro de custo</option>
                <Options
                  options={choices("cost_center", entry?.cost_center_id)}
                />
              </FinanceSelect>
            </Field>
            <Field label="Dia do vencimento">
              <Input
                type="number"
                name="due_day"
                required
                min={1}
                max={31}
                defaultValue={values.due_day ?? entry?.due_day ?? 1}
              />
            </Field>
            <Field label="Frequência">
              <FinanceSelect
                name="interval_months"
                defaultValue={
                  values.interval_months ?? entry?.interval_months ?? 1
                }
              >
                {Array.from({ length: 24 }, (_, index) => index + 1).map(
                  (months) => (
                    <option key={months} value={months}>
                      {months === 1
                        ? "Mensal"
                        : months === 12
                          ? "Anual"
                          : "A cada " + months + " meses"}
                    </option>
                  ),
                )}
              </FinanceSelect>
            </Field>
            <Field label="Mês inicial">
              <Input
                type="month"
                name="start_month"
                min="2000-01"
                max="2099-12"
                required
                defaultValue={
                  values.start_month ?? entry?.start_month.slice(0, 7) ?? month
                }
              />
            </Field>
            <Field label="Mês final (opcional)">
              <Input
                type="month"
                name="end_month"
                min="2000-01"
                max="2099-12"
                defaultValue={values.end_month ?? entry?.end_month?.slice(0, 7)}
              />
            </Field>
            <Field label="Conta bancária padrão">
              <FinanceSelect
                name="bank_account_id"
                defaultValue={
                  values.bank_account_id ?? entry?.bank_account_id ?? ""
                }
              >
                <option value="">Selecionar na confirmação</option>
                <Options
                  options={choices("bank_account", entry?.bank_account_id)}
                />
              </FinanceSelect>
            </Field>
            <Field label="Forma de pagamento padrão">
              <FinanceSelect
                name="payment_method_id"
                defaultValue={
                  values.payment_method_id ?? entry?.payment_method_id ?? ""
                }
              >
                <option value="">Selecionar na confirmação</option>
                <Options
                  options={choices("payment_method", entry?.payment_method_id)}
                />
              </FinanceSelect>
            </Field>
            <Field label="Fornecedor ou beneficiário">
              <Input
                name="counterparty"
                maxLength={120}
                defaultValue={values.counterparty ?? entry?.counterparty ?? ""}
              />
            </Field>
          </div>
          <Field label="Observações">
            <textarea
              className="finance-textarea"
              name="notes"
              maxLength={2000}
              rows={2}
              defaultValue={values.notes ?? entry?.notes ?? ""}
            />
          </Field>
          <div className="finance-form-actions">
            <Submit pending={pending}>
              {entry ? "Salvar recorrência" : "Criar despesa recorrente"}
            </Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}

export function GenerateRecurringForm({
  requestId,
  month,
}: {
  requestId: string;
  month: string;
}) {
  return (
    <FinanceForm
      actionName="recurring_generate"
      requestId={requestId}
      className="finance-inline-form"
    >
      {(values, pending) => (
        <>
          <Field label="Mês para gerar">
            <Input
              type="month"
              name="month"
              min="2000-01"
              max="2099-12"
              defaultValue={values.month ?? month}
              required
            />
          </Field>
          <Submit pending={pending}>Gerar previsões</Submit>
        </>
      )}
    </FinanceForm>
  );
}

export function ToggleRecurringForm({
  requestId,
  entry,
}: {
  requestId: string;
  entry: FinanceRecurring;
}) {
  return (
    <FinanceForm
      actionName="recurring_toggle"
      requestId={requestId}
      className="finance-toggle-form"
    >
      {(_, pending) => (
        <>
          <input type="hidden" name="id" value={entry.id} />
          <input type="hidden" name="version" value={entry.version} />
          <input type="hidden" name="active" value={String(!entry.active)} />
          <Submit variant="outline" pending={pending}>
            {entry.active ? "Pausar" : "Reativar"}
          </Submit>
        </>
      )}
    </FinanceForm>
  );
}
