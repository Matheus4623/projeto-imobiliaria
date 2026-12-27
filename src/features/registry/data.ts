import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import {
  rentalContextRow,
  registryDetail,
  registryOption,
  registryRow,
  type RegistryKind,
} from "./model";

export async function readRegistry(
  kind: RegistryKind,
  filters: { search?: string; status?: string; page?: number } = {},
) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("registry_read", {
    p_org: membership.organization.id,
    p_kind: kind,
    p_id: null,
    p_query: filters.search ?? "",
    p_status: filters.status || null,
    p_offset: ((filters.page ?? 1) - 1) * 20,
  });
  if (error) throw new Error("Não foi possível consultar os cadastros.");
  return z
    .object({ rows: z.array(registryRow), count: z.number().int() })
    .parse(data);
}

export async function readRegistryDetail(kind: RegistryKind, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("registry_read", {
    p_org: membership.organization.id,
    p_kind: kind,
    p_id: id,
    p_query: "",
    p_status: null,
    p_offset: 0,
  });
  if (error) throw new Error("Não foi possível consultar o cadastro.");
  return data ? registryDetail.parse(data) : null;
}

export async function readLeaseOrigin(entryId: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("lease_forecast_origin", {
    p_org: membership.organization.id,
    p_entry: entryId,
  });
  if (error)
    throw new Error("Não foi possível consultar a origem da previsão.");
  return data ? z.object({ id: z.uuid(), name: z.string() }).parse(data) : null;
}

export async function readRegistryOptions() {
  const { supabase, membership } = await requirePermission("operate");
  const { data, error } = await supabase.rpc("registry_options", {
    p_org: membership.organization.id,
  });
  if (error) throw new Error("Não foi possível consultar os vínculos.");
  return z.array(registryOption).parse(data);
}

export async function readRentalContext(kind: RegistryKind, id: string) {
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("registry_rental_context", {
    p_org: membership.organization.id,
    p_kind: kind,
    p_id: id,
  });
  if (error)
    throw new Error("Não foi possível consultar os aluguéis vinculados.");
  return z.array(rentalContextRow).parse(data);
}
