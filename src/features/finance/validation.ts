import { z } from "zod";
import { directions, optionKinds } from "./model";

export function parseCurrency(value: string): string | null {
  const [whole, fraction = ""] = value.trim().slice(0, 40).split(",");
  if (
    value.length > 40 ||
    !/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value.trim())
  )
    return null;
  const cents =
    BigInt(whole.replaceAll(".", "")) * 100n + BigInt(fraction.padEnd(2, "0"));
  return cents >= 1n && cents <= 9007199254740991n ? cents.toString() : null;
}

const amount = z.string().transform((value, context) => {
  const cents = parseCurrency(value);
  if (cents === null) {
    context.addIssue({
      code: "custom",
      message: "Informe um valor maior que zero, por exemplo 125,50.",
    });
    return z.NEVER;
  }
  return cents;
});
const id = z.uuid("Selecione um cadastro válido.");
const optionalId = z
  .union([id, z.literal("")])
  .transform((value) => value || null);
const date = z.iso
  .date("Informe uma data válida.")
  .refine(
    (value) => value >= "2000-01-01" && value <= "2099-12-31",
    "Informe uma data entre 2000 e 2099.",
  );
const month = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Selecione o mês de referência.")
  .transform((value) => value + "-01");
const reason = z
  .string()
  .trim()
  .min(3, "Informe o motivo com pelo menos três caracteres.")
  .max(240);
const entryFields = z.object({
  description: z.string().trim().min(1, "Informe a descrição.").max(200),
  expected_cents: amount,
  due_on: date,
  reference_month: month,
  category_id: id,
  cost_center_id: optionalId,
  counterparty: z.string().trim().max(120),
  notes: z.string().trim().max(2000),
});
const optionName = z
  .string()
  .trim()
  .min(1, "Informe o nome do cadastro.")
  .max(90);

export const financeActions = {
  bank_fee_now: entryFields
    .pick({ description: true, expected_cents: true })
    .extend({ occurred_on: date }),
  receive_now: entryFields
    .omit({ due_on: true, reference_month: true })
    .extend({ occurred_on: date }),
  pay_now: entryFields
    .omit({ due_on: true, reference_month: true })
    .extend({ occurred_on: date }),
  create: entryFields.extend({ direction: z.enum(directions) }),
  edit: entryFields.extend({ id, version: z.coerce.number().int().positive() }),
  settle: z.object({
    id,
    amount_cents: amount,
    occurred_on: date,
    bank_account_id: id,
    payment_method_id: id,
  }),
  reverse: z.object({ id, movement_id: id, occurred_on: date, reason }),
  cancel: z.object({ id, reason }),
  option_save: z.object({
    id: id.optional(),
    kind: z.enum(optionKinds),
    name: optionName,
  }),
  option_toggle: z.object({
    id,
    kind: z.enum(optionKinds),
    active: z.stringbool(),
  }),
  payable_create: entryFields.extend({ direction: z.literal("outflow") }),
  payable_edit: entryFields.extend({
    id,
    version: z.coerce.number().int().positive(),
  }),
  payable_settle: z.object({ id, amount_cents: amount, occurred_on: date }),
  payable_reverse: z.object({ id, movement_id: id, occurred_on: date, reason }),
  payable_cancel: z.object({ id, reason }),
  recurring_settle: z.object({ id, amount_cents: amount, occurred_on: date }),
  recurring_save: z
    .object({
      id: id.optional(),
      version: z.coerce.number().int().positive().optional(),
      description: entryFields.shape.description,
      expected_cents: amount,
      category_id: id,
      cost_center_id: optionalId,
      bank_account_id: optionalId,
      payment_method_id: optionalId,
      counterparty: entryFields.shape.counterparty,
      notes: entryFields.shape.notes,
      due_day: z.coerce.number().int().min(1).max(31),
      interval_months: z.coerce.number().int().min(1).max(24),
      month: month.optional(),
      start_month: month,
      end_month: z
        .union([month, z.literal("")])
        .transform((value) => value || null),
    })
    .refine(
      ({ start_month, end_month }) => !end_month || start_month <= end_month,
      {
        path: ["end_month"],
        message: "O mês de término deve ser igual ou posterior ao início.",
      },
    ),
  recurring_toggle: z.object({
    id,
    version: z.coerce.number().int().positive(),
    active: z.stringbool(),
    month: month.optional(),
  }),
  recurring_generate: z.object({
    month,
    group: z.enum(["gran-sul", "avulsas", "vanilson", "todas"]).optional(),
  }),
};
export type FinanceActionName = keyof typeof financeActions;
export type FinanceFormState = {
  error?: string;
  fields?: Record<string, string>;
  attempts?: number;
};
