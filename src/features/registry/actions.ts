"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { parseCurrency } from "@/features/finance/validation";
import { readRegistryDetail } from "./data";
import { financeEntryHref } from "@/features/finance/model";
import {
  isRegistryArea,
  openRentalEnd,
  registryAreas,
  registryFields,
  statusesByKind,
  type RegistryResult,
} from "./model";

const schema = z.object({
  name: z.string().trim().min(1).max(160),
  status: z.string(),
  notes: z.string().trim().max(2000),
});

export async function saveRegistry(
  area: string,
  id: string | null,
  version: number | null,
  previous: RegistryResult,
  form: FormData,
): Promise<RegistryResult> {
  const { supabase, membership } = await requirePermission("operate");
  if (
    !isRegistryArea(area) ||
    (id !== null &&
      (!z.uuid().safeParse(id).success || !Number.isSafeInteger(version)))
  ) {
    return { error: "Cadastro inválido." };
  }
  const { kind } = registryAreas[area];
  const values: Record<string, string> = {};
  for (const key of [
    "name",
    "rental_other",
    "rental_start",
    "rental_end",
    "rental_due",
    "rental_rent",
    "status",
    "notes",
    "document",
    "owner_id",
    "tenant_id",
    "property_id",
    "starts_on",
    "ends_on",
    "due_day",
    "rent",
    "fee",
    ...(kind === "property"
      ? ["has_iptu", "tax_cents", "iptu_destination", "condo_destination"]
      : []),
    ...registryFields[kind].map((item) => item.key),
  ]) {
    const value = form.get(key);
    if (typeof value === "string") values[key] = value.trim().slice(0, 2001);
  }
  const field = (key: string) => {
    return values[key] ?? "";
  };
  const fail = (error: string) => ({
    error,
    values,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const generatedName =
    kind === "property" && !id
      ? [field("address"), field("number")].filter(Boolean).join(", ")
      : "";
  const core = schema.safeParse({
    name: field("name") || generatedName,
    status: field("status"),
    notes: field("notes"),
  });
  if (!core.success || !statusesByKind[kind].includes(core.data.status))
    return fail("Confira o nome, a situação e as observações.");

  const details: Record<string, string> = {};
  if (core.data.notes) details.notes = core.data.notes;
  if (kind === "property") {
    const hasIptu = field("has_iptu");
    if (hasIptu !== "true" && hasIptu !== "false")
      return fail("Informe se o imóvel tem IPTU.");
    const cents = hasIptu === "true" ? parseCurrency(field("tax_cents")) : "0";
    if (!cents)
      return fail("Informe um valor de IPTU maior que zero por boleto.");
    const destination = field("iptu_destination");
    if (
      hasIptu === "true" &&
      destination !== "owner" &&
      destination !== "agency"
    )
      return fail("Informe quem paga a guia do IPTU.");
    details.has_iptu = hasIptu;
    details.tax_cents = cents;
    if (hasIptu === "true") details.iptu_destination = destination;
    const condoDestination = field("condo_destination");
    const condoValue = field("condo_cents");
    if (condoValue && !/^0+(,0{1,2})?$/.test(condoValue)) {
      if (condoDestination !== "owner" && condoDestination !== "agency")
        return fail("Informe quem paga o condomínio.");
      details.condo_destination = condoDestination;
    }
  }
  for (const item of registryFields[kind]) {
    const value = field(item.key);
    if (!value) continue;
    const valid =
      item.type === "email"
        ? z.email().safeParse(value).success
        : item.type === "date"
          ? z.iso.date().safeParse(value).success
          : true;
    const stored = item.money
      ? /^0+(,0{1,2})?$/.test(value)
        ? "0"
        : parseCurrency(value)
      : value;
    if (!valid || !stored || value.length > (item.size ?? 160))
      return fail("Confira o campo " + item.label + ".");
    details[item.key] = stored;
  }
  const party = kind === "owner" || kind === "tenant" || kind === "partner";
  const document = party ? field("document") : "";
  if (
    document &&
    (!/^[0-9./ -]+$/.test(document) ||
      !/^(?:\d{11}|\d{14})$/.test(document.replace(/\D/g, "")))
  ) {
    return fail("Informe um CPF ou CNPJ com 11 ou 14 dígitos.");
  }
  const owner = kind === "property" ? field("owner_id") : "";
  const tenant = kind === "lease" ? field("tenant_id") : "";
  const property = kind === "lease" ? field("property_id") : "";
  if (
    (kind === "property" && !z.uuid().safeParse(owner).success) ||
    (kind === "lease" &&
      ![tenant, property].every((value) => z.uuid().safeParse(value).success))
  ) {
    return fail("Selecione os vínculos do cadastro.");
  }
  const starts = kind === "lease" ? field("starts_on") : "";
  const ends = kind === "lease" ? field("ends_on") : "";
  const due = kind === "lease" ? field("due_day") : "";
  if (
    kind === "lease" &&
    (![starts, ends].every((value) => z.iso.date().safeParse(value).success) ||
      starts > ends ||
      !/^\d{1,2}$/.test(due) ||
      Number(due) < 1 ||
      Number(due) > 31)
  )
    return fail("Confira a vigência e o dia de vencimento.");
  const rent = kind === "property" || kind === "lease" ? field("rent") : "";
  if ((rent && !parseCurrency(rent)) || (kind === "lease" && !rent))
    return fail("Informe um aluguel válido em reais.");
  const rate = kind === "tenant" ? "" : field("fee");
  const [whole, fraction = ""] = rate.split(",");
  const fee = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (rate && (!/^\d{1,3}(,\d{1,2})?$/.test(rate) || fee > 10000))
    return fail("Informe um percentual entre 0 e 100.");

  const linking =
    !id &&
    (kind === "tenant" || kind === "property") &&
    Boolean(field("rental_other"));
  const rental = linking
    ? parseRental(field, kind === "property" ? rent : "")
    : null;
  if (
    linking &&
    (!rental || !z.uuid().safeParse(field("rental_other")).success)
  )
    return fail("Confira o início, vencimento e valor do aluguel.");
  const { data, error } = await supabase.rpc(
    linking ? "registry_write_with_rental" : "registry_write",
    {
      p_org: membership.organization.id,
      p_kind: kind,
      p_id: id,
      p_version: version,
      p_data: {
        name: core.data.name,
        status: core.data.status,
        details,
        document: document.replace(/\D/g, ""),
        owner_id: owner,
        tenant_id: tenant,
        property_id: property,
        starts_on: starts,
        ends_on: ends,
        due_day: due,
        rent_cents: rent ? parseCurrency(rent) : null,
        fee_bps: rate ? fee : null,
        ...(rental
          ? { rental: { ...rental, other_id: field("rental_other") } }
          : {}),
      },
    },
  );
  if (error) {
    if (error.code === "23505")
      return fail("Já existe um cadastro com este documento ou código.");
    if (["22023", "GSI01"].includes(error.code)) return fail(error.message);
    return fail("Não foi possível salvar o cadastro.");
  }
  const saved = z.uuid().safeParse(data);
  if (!saved.success) return fail("Não foi possível confirmar o cadastro.");
  revalidatePath("/cadastros", "layout");
  if (kind === "property" || kind === "tenant" || kind === "lease") {
    revalidatePath("/financeiro/alugueis");
    revalidatePath("/financeiro/alugueis/[owner]", "page");
  }
  redirect("/cadastros/" + area + "/" + saved.data + "?salvo=1");
}

export async function createLeaseForecast(
  leaseId: string,
  requestId: string,
  previous: RegistryResult,
  form: FormData,
): Promise<RegistryResult> {
  const { supabase, membership } = await requirePermission("operate");
  const values = Object.fromEntries(
    ["month", "due_on", "amount", "category_id"].map((key) => [
      key,
      String(form.get(key) ?? "").slice(0, 80),
    ]),
  );
  const fail = (error: string) => ({
    error,
    values,
    attempts: (previous.attempts ?? 0) + 1,
  });
  const cents = parseCurrency(values.amount);
  if (
    !z.uuid().safeParse(leaseId).success ||
    !z.uuid().safeParse(requestId).success ||
    !z.uuid().safeParse(values.category_id).success ||
    !/^20\d{2}-(0[1-9]|1[0-2])$/.test(values.month) ||
    !z.iso.date().safeParse(values.due_on).success ||
    !cents
  ) {
    return fail("Confira competência, vencimento, categoria e valor.");
  }
  const { data, error } = await supabase.rpc("lease_forecast_create", {
    p_org: membership.organization.id,
    p_lease: leaseId,
    p_key: requestId,
    p_data: {
      reference_month: values.month + "-01",
      due_on: values.due_on,
      expected_cents: cents,
      category_id: values.category_id,
    },
  });
  if (error?.code === "23505")
    return fail("Já existe uma previsão de aluguel para esta competência.");
  if (error?.code === "22023") return fail(error.message);
  const id = z.uuid().safeParse(data);
  if (error || !id.success)
    return fail("Não foi possível registrar a previsão.");
  revalidatePath("/financeiro/[area]", "page");
  revalidatePath("/cadastros", "layout");
  redirect(financeEntryHref("inflow", values.month, id.data, "create"));
}

function parseRental(field: (key: string) => string, fallbackRent = "") {
  const start = field("rental_start");
  const end = field("rental_end") || openRentalEnd;
  const due = field("rental_due");
  const rent = field("rental_rent") || fallbackRent;
  if (
    !z.iso.date().safeParse(start).success ||
    !z.iso.date().safeParse(end).success ||
    start > end ||
    !/^\d{1,2}$/.test(due) ||
    Number(due) < 1 ||
    Number(due) > 31 ||
    (rent && !parseCurrency(rent))
  )
    return null;
  return {
    starts_on: start,
    ends_on: end,
    due_day: due,
    rent_cents: rent ? parseCurrency(rent) : null,
  };
}

export async function saveRentalLink(
  context: {
    kind: "property" | "tenant";
    id: string;
    leaseId?: string;
    version?: number;
  },
  previous: RegistryResult,
  form: FormData,
): Promise<RegistryResult> {
  const { supabase, membership } = await requirePermission("operate");
  const values = Object.fromEntries(
    [
      "rental_other",
      "rental_start",
      "rental_end",
      "rental_due",
      "rental_rent",
    ].map((key) => [
      key,
      String(form.get(key) ?? "")
        .trim()
        .slice(0, 160),
    ]),
  );
  const fail = (error: string) => ({
    error,
    values,
    attempts: (previous.attempts ?? 0) + 1,
  });
  if (
    !z.uuid().safeParse(context.id).success ||
    !["property", "tenant"].includes(context.kind)
  )
    return fail("Cadastro inválido.");
  const existing = context.leaseId
    ? await readRegistryDetail("lease", context.leaseId)
    : null;
  if (
    context.leaseId &&
    (!existing ||
      existing.version !== context.version ||
      (context.kind === "property"
        ? existing.property_id
        : existing.tenant_id) !== context.id)
  )
    return fail("O aluguel mudou. Atualize a página.");
  const propertyId =
    existing?.property_id ??
    (context.kind === "property" ? context.id : values.rental_other);
  const tenantId =
    existing?.tenant_id ??
    (context.kind === "tenant" ? context.id : values.rental_other);
  if (
    !z.uuid().safeParse(propertyId).success ||
    !z.uuid().safeParse(tenantId).success
  )
    return fail("Selecione o imóvel ou inquilino.");
  const property = await readRegistryDetail("property", propertyId!);
  if (!property) return fail("Imóvel indisponível.");
  const rental = parseRental((key) => values[key] ?? "");
  const rentCents =
    rental?.rent_cents ?? (existing?.rent_cents || property.rent_cents);
  if (!rental || !rentCents || BigInt(rentCents) <= 0n)
    return fail("Confira o início, vencimento e valor do aluguel.");
  const { error } = await supabase.rpc("registry_write", {
    p_org: membership.organization.id,
    p_kind: "lease",
    p_id: existing?.id ?? null,
    p_version: existing?.version ?? null,
    p_data: {
      name: existing?.name ?? "Locação " + crypto.randomUUID(),
      status: existing?.status ?? "active",
      details: existing?.details ?? {},
      property_id: propertyId,
      tenant_id: tenantId,
      ...rental,
      rent_cents: rentCents,
      fee_bps: existing?.fee_bps ?? null,
    },
  });
  if (error?.code === "22023" || error?.code === "GSI01")
    return fail(error.message.replace(/contrato/gi, "aluguel"));
  if (error) return fail("Não foi possível salvar o aluguel.");
  revalidatePath("/cadastros", "layout");
  revalidatePath("/financeiro/alugueis");
  revalidatePath("/financeiro/alugueis/[owner]", "page");
  redirect(
    "/cadastros/" +
      (context.kind === "property" ? "imoveis" : "inquilinos") +
      "/" +
      context.id +
      "?salvo=1",
  );
}
