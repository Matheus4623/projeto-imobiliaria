import { z } from "zod";

const amount = z.coerce.number().int().nonnegative();
export const agreementsSchema = z.object({
  leases: z.array(
    z.object({
      id: z.uuid(),
      owner: z.string(),
      tenant: z.string(),
      property: z.string(),
      fee_bps: amount,
    }),
  ),
  rows: z.array(
    z.object({
      id: z.uuid(),
      number: amount,
      installment_count: amount,
      installment_cents: amount,
      due_on: z.string(),
      paid_on: z.string().nullable(),
      paid: amount,
      honorarium: amount,
      discount: amount,
      expenses: amount,
      subtotal: amount,
      administration: amount,
      payout: amount,
      fee_bps: amount,
      owner_id: z.uuid(),
      owner: z.string(),
      tenant: z.string(),
      property: z.string(),
      payout_id: z.uuid().nullable(),
      transferred: amount.optional(),
    }),
  ),
  payouts: z.array(
    z.object({
      owner_id: z.uuid(),
      owner: z.string(),
      amount,
      latest: z.string(),
    }),
  ),
  history: z.array(
    z.object({
      id: z.uuid(),
      owner_id: z.uuid(),
      owner: z.string(),
      amount,
      paid_on: z.string(),
    }),
  ),
});
export type AgreementsData = z.infer<typeof agreementsSchema>;
export type AgreementRow = AgreementsData["rows"][number];
export const agreementPath = "/financeiro/acordos";
export const money = (cents: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    cents / 100,
  );
export const moneyInput = (cents: number) =>
  (cents / 100).toFixed(2).replace(".", ",");
