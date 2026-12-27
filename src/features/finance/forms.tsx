"use client";

import {
  cloneElement,
  useActionState,
  useId,
  useState,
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
  payables = false,
}: {
  requestId: string;
  direction: Direction;
  categories: FinanceOption[];
  centers: FinanceOption[];
  dueOn: string;
  month: string;
  entry?: EntryDefaults;
  payables?: boolean;
}) {
  return (
    <FinanceForm
      actionName={
        payables
          ? entry
            ? "payable_edit"
            : "payable_create"
          : entry
            ? "edit"
            : "create"
      }
      requestId={requestId}
    >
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
            <Field label={payables ? "Nome da despesa" : "Descrição"}>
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
                defaultValue={
                  values.category_id ??
                  entry?.category ??
                  (categories.length === 1
                    ? categories[0].id
                    : payables
                      ? categories.find(
                          (item) => item.name === "Despesas avulsas",
                        )?.id
                      : "") ??
                  ""
                }
              >
                {categories.length !== 1 && (
                  <option value="">Selecione a categoria</option>
                )}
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
          </div>
          <details
            className={
              payables ? "rounded-lg border border-border p-3" : "contents"
            }
            open={!payables || Object.keys(values).length > 0}
          >
            <summary
              className={
                payables ? "cursor-pointer text-sm font-semibold" : "hidden"
              }
            >
              Mais informações
            </summary>
            <div className={payables ? "finance-grid mt-3" : "finance-grid"}>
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
              <Field label="Observações">
                <textarea
                  className="finance-textarea"
                  name="notes"
                  maxLength={2000}
                  rows={3}
                  defaultValue={values.notes ?? entry?.notes}
                />
              </Field>
            </div>
          </details>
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
  payables = false,
}: {
  requestId: string;
  id: string;
  movement?: { id: string; date: string };
  today: string;
  payables?: boolean;
}) {
  return (
    <FinanceForm
      actionName={
        payables
          ? movement
            ? "payable_reverse"
            : "payable_cancel"
          : movement
            ? "reverse"
            : "cancel"
      }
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
          <input type="hidden" name="month" value={month} />
          <input
            type="hidden"
            name="bank_account_id"
            value={entry?.bank_account_id ?? ""}
          />
          <input
            type="hidden"
            name="payment_method_id"
            value={entry?.payment_method_id ?? ""}
          />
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
            <Field label="Categoria">
              <FinanceSelect
                name="category_id"
                required
                defaultValue={
                  values.category_id ??
                  entry?.category_id ??
                  (choices("expense_category").length === 1
                    ? choices("expense_category")[0].id
                    : choices("expense_category").find(
                        (item) => item.name === "Despesas fixas Gran Sul",
                      )?.id) ??
                  ""
                }
              >
                {choices("expense_category", entry?.category_id).length !==
                  1 && <option value="">Selecione a categoria</option>}
                <Options
                  options={choices("expense_category", entry?.category_id)}
                />
              </FinanceSelect>
            </Field>
          </div>
          <details
            className="rounded-lg border border-border p-3"
            open={
              Object.keys(values).length > 0 ||
              Boolean(
                entry &&
                (entry.interval_months !== 1 ||
                  entry.end_month ||
                  entry.cost_center_id ||
                  entry.counterparty ||
                  entry.notes),
              )
            }
          >
            <summary className="cursor-pointer text-sm font-semibold">
              Mais opções
            </summary>
            <div className="finance-grid mt-3">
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
              <Field label="Mês final (opcional)">
                <Input
                  type="month"
                  name="end_month"
                  min="2000-01"
                  max="2099-12"
                  defaultValue={
                    values.end_month ?? entry?.end_month?.slice(0, 7)
                  }
                />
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
              <Field label="Fornecedor ou beneficiário">
                <Input
                  name="counterparty"
                  maxLength={120}
                  defaultValue={
                    values.counterparty ?? entry?.counterparty ?? ""
                  }
                />
              </Field>
              <Field label="Observações">
                <textarea
                  className="finance-textarea"
                  name="notes"
                  maxLength={2000}
                  rows={2}
                  defaultValue={values.notes ?? entry?.notes ?? ""}
                />
              </Field>
            </div>
          </details>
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
  group = "gran-sul",
}: {
  requestId: string;
  month: string;
  group?: string;
}) {
  return (
    <FinanceForm
      actionName="recurring_generate"
      requestId={requestId}
      className="finance-toggle-form"
    >
      {(_, pending) => (
        <>
          <input type="hidden" name="month" value={month} />
          <input type="hidden" name="group" value={group} />
          <Submit variant="outline" pending={pending}>
            Gerar previsões
          </Submit>
        </>
      )}
    </FinanceForm>
  );
}

export function PayablePaymentForm({
  requestId,
  entryId,
  amount,
  today,
}: {
  requestId: string;
  entryId: string;
  amount: bigint;
  today: string;
}) {
  return (
    <FinanceForm
      actionName="payable_settle"
      requestId={requestId}
      className="grid gap-2"
    >
      {(values, pending) => (
        <>
          <input type="hidden" name="id" value={entryId} />
          <Field label="Valor pago (R$)">
            <Input
              name="amount_cents"
              inputMode="decimal"
              required
              defaultValue={values.amount_cents ?? currencyField(amount)}
            />
          </Field>
          <Field label="Data do pagamento">
            <Input
              name="occurred_on"
              type="date"
              required
              max={today}
              defaultValue={values.occurred_on ?? today}
            />
          </Field>
          <Submit pending={pending}>Confirmar pagamento</Submit>
        </>
      )}
    </FinanceForm>
  );
}

export function ToggleRecurringForm({
  requestId,
  entry,
  month,
}: {
  requestId: string;
  entry: FinanceRecurring;
  month: string;
}) {
  return (
    <FinanceForm
      actionName="recurring_toggle"
      requestId={requestId}
      className="finance-toggle-form"
    >
      {(_, pending) => (
        <>
          <input type="hidden" name="month" value={month} />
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

export function PayableCreateForm({
  requestId,
  options,
  month,
  today,
  initialType = "fixa",
  lockedType,
}: {
  requestId: string;
  options: FinanceOption[];
  month: string;
  today: string;
  initialType?: "avulsa" | "fixa";
  lockedType?: "avulsa" | "fixa";
}) {
  const [kind, setKind] = useState(lockedType ?? initialType);
  return (
    <div className="payable-create-fields">
      <Field label="Tipo de despesa">
        <FinanceSelect
          value={kind}
          onChange={(event) =>
            setKind(event.target.value === "fixa" ? "fixa" : "avulsa")
          }
        >
          {lockedType !== "avulsa" && (
            <option value="fixa">Fixa (recorrente)</option>
          )}
          {lockedType !== "fixa" && <option value="avulsa">Avulsa</option>}
        </FinanceSelect>
      </Field>
      {kind === "fixa" ? (
        <RecurringForm
          key="fixa"
          requestId={requestId}
          options={options}
          month={month}
        />
      ) : (
        <EntryForm
          key="avulsa"
          payables
          requestId={requestId}
          direction="outflow"
          month={month}
          dueOn={today.startsWith(month) ? today : month + "-01"}
          categories={options.filter(
            (item) => item.active && item.kind === "expense_category",
          )}
          centers={options.filter(
            (item) => item.active && item.kind === "cost_center",
          )}
        />
      )}
    </div>
  );
}

export function ImmediateEntryForm({
  direction,
  requestId,
  categories,
  centers,
  today,
  month,
}: {
  direction: Direction;
  requestId: string;
  categories: FinanceOption[];
  centers: FinanceOption[];
  today: string;
  month: string;
}) {
  const inflow = direction === "inflow";
  const occurredOn = month < today.slice(0, 7) ? month + "-01" : today;
  return (
    <FinanceForm
      actionName={inflow ? "receive_now" : "pay_now"}
      requestId={requestId}
    >
      {(values, pending) => (
        <>
          <div className="finance-grid">
            <Field label="Descrição">
              <Input
                name="description"
                required
                maxLength={200}
                defaultValue={values.description}
                placeholder={
                  inflow
                    ? "Ex. Comissão de venda"
                    : "Ex. Material de escritório"
                }
              />
            </Field>
            <Field label={inflow ? "Valor recebido (R$)" : "Valor pago (R$)"}>
              <Input
                name="expected_cents"
                required
                inputMode="decimal"
                maxLength={24}
                defaultValue={values.expected_cents}
                placeholder="0,00"
              />
            </Field>
            <Field label={inflow ? "Data do recebimento" : "Data do pagamento"}>
              <Input
                name="occurred_on"
                type="date"
                required
                min="2000-01-01"
                max={today}
                defaultValue={values.occurred_on ?? occurredOn}
              />
            </Field>
            <Field label="Categoria">
              <FinanceSelect
                name="category_id"
                required
                defaultValue={
                  categories.length === 1
                    ? categories[0].id
                    : (values.category_id ?? "")
                }
              >
                {categories.length !== 1 && (
                  <option value="">Selecione a categoria</option>
                )}
                <Options options={categories} />
              </FinanceSelect>
            </Field>
            <Field label="Centro de custo">
              <FinanceSelect
                name="cost_center_id"
                defaultValue={values.cost_center_id ?? ""}
              >
                <option value="">Sem centro de custo</option>
                <Options options={centers} />
              </FinanceSelect>
            </Field>
          </div>
          <details
            className="rounded-lg border border-border p-3"
            open={Object.keys(values).length > 0}
          >
            <summary className="cursor-pointer text-sm font-semibold">
              Mais informações
            </summary>
            <div className="finance-grid mt-3">
              <Field label={inflow ? "Pagador" : "Favorecido"}>
                <Input
                  name="counterparty"
                  maxLength={120}
                  defaultValue={values.counterparty}
                />
              </Field>
              <Field label="Observações">
                <textarea
                  name="notes"
                  className="finance-textarea"
                  maxLength={2000}
                  rows={2}
                  defaultValue={values.notes}
                />
              </Field>
            </div>
          </details>
          <div className="finance-form-actions">
            <Submit pending={pending}>
              {inflow ? "Registrar entrada" : "Registrar saída"}
            </Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}

export function BankFeeForm({
  requestId,
  today,
  month,
}: {
  requestId: string;
  today: string;
  month: string;
}) {
  const date = month < today.slice(0, 7) ? month + "-01" : today;
  return (
    <FinanceForm actionName="bank_fee_now" requestId={requestId}>
      {(values, pending) => (
        <>
          <div className="finance-grid">
            <Field label="Descrição">
              <Input
                name="description"
                required
                maxLength={200}
                defaultValue={values.description}
                placeholder="Ex. Tarifa bancária"
              />
            </Field>
            <Field label="Valor (R$)">
              <Input
                name="expected_cents"
                required
                inputMode="decimal"
                maxLength={24}
                defaultValue={values.expected_cents}
                placeholder="0,00"
              />
            </Field>
            <Field label="Data do pagamento">
              <Input
                name="occurred_on"
                type="date"
                min="2000-01-01"
                max={today}
                required
                defaultValue={values.occurred_on ?? date}
              />
            </Field>
          </div>
          <div className="finance-form-actions">
            <Submit pending={pending}>Registrar taxa</Submit>
          </div>
        </>
      )}
    </FinanceForm>
  );
}
