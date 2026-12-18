import { redirect } from "next/navigation";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import { rentsPath } from "@/features/owner-rents/navigation";
import { readRegistryDetail } from "@/features/registry/data";

export default async function LegacyOwnerExpenses({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [query] = await Promise.all([
    searchParams,
    requirePermission("consult"),
  ]);
  const property = z.uuid().safeParse(query.imovel).data;
  const owner =
    z.uuid().safeParse(query.proprietario).data ??
    (property
      ? (await readRegistryDetail("property", property))?.owner_id
      : null);
  const params = new URLSearchParams({ mes: resolveMonth(query.mes) });
  if (!owner) redirect(rentsPath + "?" + params);
  params.set("historico", "1");
  if (property) params.set("imovel", property);
  if (typeof query.busca === "string")
    params.set("buscaDespesa", query.busca.slice(0, 120));
  redirect(rentsPath + "/" + owner + "?" + params + "#despesas-da-competencia");
}
