import { z } from "zod";

export const registryAreas = {
  proprietarios: {
    kind: "owner",
    title: "Proprietários",
    singular: "Proprietário",
  },
  inquilinos: { kind: "tenant", title: "Inquilinos", singular: "Inquilino" },
  imoveis: { kind: "property", title: "Imóveis", singular: "Imóvel" },
  contratos: { kind: "lease", title: "Contratos", singular: "Contrato" },
  parceiros: {
    kind: "partner",
    title: "Corretores e parceiros",
    singular: "Corretor ou parceiro",
  },
} as const;

export type RegistryArea = keyof typeof registryAreas;
export type RegistryKind = (typeof registryAreas)[RegistryArea]["kind"];

export function isRegistryArea(value: string): value is RegistryArea {
  return Object.hasOwn(registryAreas, value);
}

export function registryPath(kind: RegistryKind) {
  const area = (Object.keys(registryAreas) as RegistryArea[]).find(
    (key) => registryAreas[key].kind === kind,
  );
  return "/cadastros/" + area;
}

export const registryStatus: Record<string, string> = {
  active: "Ativo",
  inactive: "Inativo",
  available: "Disponível",
  rented: "Alugado",
  sold: "Vendido",
  ended: "Encerrado",
  cancelled: "Cancelado",
  expiring: "Vence em até 30 dias",
};

export const statusesByKind: Record<RegistryKind, string[]> = {
  owner: ["active", "inactive"],
  tenant: ["active", "inactive"],
  partner: ["active", "inactive"],
  property: ["available", "sold", "inactive"],
  lease: ["active", "ended", "cancelled"],
};

type FieldSpec = {
  key: string;
  label: string;
  type?: "text" | "email" | "date" | "tel";
  size?: number;
  money?: boolean;
};
const contact: FieldSpec[] = [
  { key: "phone", label: "Telefone", type: "tel" },
  { key: "email", label: "E-mail", type: "email" },
];
const bank = [
  { key: "bank", label: "Banco" },
  { key: "branch", label: "Agência" },
  { key: "account", label: "Conta" },
  { key: "account_type", label: "Tipo de conta" },
  { key: "pix", label: "Chave Pix" },
];
const residential: FieldSpec[] = [
  { key: "whatsapp", label: "WhatsApp", type: "tel" },
  { key: "address", label: "Endereço" },
];
export const registryFields: Record<RegistryKind, FieldSpec[]> = {
  owner: [...contact, ...residential, ...bank],
  tenant: [...contact, ...residential],
  partner: [
    ...contact,
    { key: "creci", label: "CRECI" },
    { key: "occupation", label: "Atuação" },
    ...bank,
  ],
  property: [
    { key: "property_type", label: "Tipo de imóvel" },
    { key: "postal_code", label: "CEP" },
    { key: "address", label: "Endereço" },
    { key: "number", label: "Número" },
    { key: "complement", label: "Complemento" },
    { key: "neighborhood", label: "Bairro" },
    { key: "city", label: "Cidade" },
    { key: "state", label: "UF", size: 2 },
    { key: "condo_cents", label: "Condomínio (R$)", money: true },
  ],
  lease: [
    { key: "transfer_date", label: "Data prevista de repasse", type: "date" },
    { key: "payment_method", label: "Forma de pagamento" },
    { key: "adjustment", label: "Índice de reajuste" },
    { key: "discounts", label: "Condições e descontos", size: 600 },
  ],
};

export function propertyHasIptu(details: Record<string, string> = {}) {
  return (
    details.has_iptu === "true" ||
    (details.has_iptu === undefined && Number(details.tax_cents ?? 0) > 0)
  );
}

export const registryRow = z.object({
  id: z.uuid(),
  kind: z.enum(["owner", "tenant", "property", "lease", "partner"]),
  name: z.string(),
  status: z.string(),
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
});
export type RegistryRow = z.infer<typeof registryRow>;
export const registryDetail = registryRow.extend({
  details: z.record(z.string(), z.string()),
  document: z.string().nullable().optional(),
  owner_id: z.uuid().nullable(),
  tenant_id: z.uuid().nullable(),
  property_id: z.uuid().nullable(),
  rent_cents: z.string().nullable(),
  fee_bps: z.number().nullable(),
  due_day: z.number().nullable(),
  version: z.number().int(),
  occupied: z.boolean(),
  related: z.array(registryRow),
  forecasts: z.array(
    z.object({
      entry_id: z.uuid(),
      reference_month: z.string(),
      due_on: z.string(),
      expected_cents: z.string(),
      settled_cents: z.string(),
      cancelled: z.boolean(),
    }),
  ),
});
export type RegistryDetail = z.infer<typeof registryDetail>;
export const registryOption = registryRow.pick({
  id: true,
  kind: true,
  name: true,
  status: true,
});
export type RegistryOption = z.infer<typeof registryOption>;
export type RegistryResult = {
  error?: string;
  values?: Record<string, string>;
  attempts?: number;
};

export const openRentalEnd = "2099-12-31";
export const rentalContextRow = z.object({
  property_id: z.uuid(),
  property: z.string(),
  address: z.string(),
  owner_id: z.uuid(),
  owner: z.string(),
  tenant_id: z.uuid().nullable(),
  tenant: z.string().nullable(),
  lease_id: z.uuid().nullable(),
  version: z.number().nullable(),
  status: z.string().nullable(),
  starts_on: z.string().nullable(),
  ends_on: z.string().nullable(),
  rent_cents: z.string().nullable(),
  due_day: z.number().nullable(),
});
export type RentalContextRow = z.infer<typeof rentalContextRow>;
