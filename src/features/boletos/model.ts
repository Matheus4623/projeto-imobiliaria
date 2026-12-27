import { z } from "zod";
export const boletoFeeCents = 550;
export const boletoMonthSchema = z.object({
  generated: z.number().int().nonnegative(),
  compensated: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
});
export type BoletoMonth = z.infer<typeof boletoMonthSchema>;
export const boletosPath = "/financeiro/boletos";
