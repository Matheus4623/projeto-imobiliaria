import { financeEntryHref } from "@/features/finance/model";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { can } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";
import { Field, FinanceSelect } from "@/features/finance/forms";
import { readFinanceOptions } from "@/features/finance/data";
import { todayInBrazil } from "@/features/finance/model";
import {
  readRegistry,
  readRegistryDetail,
  readRegistryOptions,
} from "@/features/registry/data";
import { LeaseForecastForm, RegistryForm } from "@/features/registry/form";
import {
  isRegistryArea,
  propertyHasIptu,
  registryAreas,
  registryFields,
  registryPath,
  registryStatus,
  statusesByKind,
  type RegistryDetail,
  type RegistryRow,
} from "@/features/registry/model";

type Props = {
  params: Promise<{ area: string; record?: string[] }>;
  searchParams: Promise<{
    busca?: string;
    situacao?: string;
    pagina?: string;
    salvo?: string;
  }>;
};

function displayDate(value: string) {
  return value.split("-").reverse().join("/");
}
function money(value: string) {
  const numeric = BigInt(value);
  return (
    "R$ " +
    (numeric / 100n).toLocaleString("pt-BR") +
    "," +
    (numeric % 100n).toString().padStart(2, "0")
  );
}

function Rows({ rows }: { rows: RegistryRow[] }) {
  if (!rows.length)
    return <p className="muted-text">Nenhum cadastro encontrado.</p>;
  return (
    <div className="finance-table-wrap">
      <table className="finance-table">
        <thead>
          <tr>
            <th scope="col">Nome ou código</th>
            <th scope="col">Situação</th>
            <th scope="col">Vigência</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id}>
              <td>
                <Link
                  className="underline underline-offset-4"
                  href={registryPath(item.kind) + "/" + item.id}
                >
                  {item.name}
                </Link>
              </td>
              <td>{registryStatus[item.status]}</td>
              <td>
                {item.starts_on && item.ends_on
                  ? displayDate(item.starts_on) +
                    " a " +
                    displayDate(item.ends_on)
                  : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Details({ entry }: { entry: RegistryDetail }) {
  const fields = registryFields[entry.kind].flatMap((item) => {
    const value = entry.details[item.key];
    return value
      ? [
          [
            item.label,
            item.money
              ? money(value)
              : item.type === "date"
                ? displayDate(value)
                : value,
          ],
        ]
      : [];
  });
  return (
    <dl className="finance-grid">
      {[
        [
          "Situação",
          registryStatus[
            entry.status === "available" && entry.occupied
              ? "rented"
              : entry.status
          ],
        ],
        ["CPF ou CNPJ", entry.document],
        ["Aluguel", entry.rent_cents && money(entry.rent_cents)],
        [
          entry.kind === "partner" ? "Comissão padrão" : "Taxa administrativa",
          entry.fee_bps == null
            ? null
            : (entry.fee_bps / 100).toLocaleString("pt-BR") + "%",
        ],
        ["Início da vigência", entry.starts_on && displayDate(entry.starts_on)],
        ["Fim da vigência", entry.ends_on && displayDate(entry.ends_on)],
        ["Dia de vencimento", entry.due_day],
        ...(entry.kind === "property"
          ? [
              ["Tem IPTU?", propertyHasIptu(entry.details) ? "Sim" : "Não"],
              [
                "IPTU por boleto",
                propertyHasIptu(entry.details) && entry.details.tax_cents
                  ? money(entry.details.tax_cents)
                  : null,
              ],
              [
                "Quem paga a guia do IPTU?",
                entry.details.iptu_destination === "owner"
                  ? "Proprietário"
                  : entry.details.iptu_destination === "agency"
                    ? "Imobiliária"
                    : null,
              ],
            ]
          : []),
        ...fields,
        ["Observações", entry.details.notes],
      ]
        .filter(([, value]) => value != null && value !== "")
        .map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm font-medium">{label}</dt>
            <dd className="break-words text-sm">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export default async function RegistryPage({ params, searchParams }: Props) {
  const { area, record = [] } = await params;
  if (!isRegistryArea(area) || record.length > 2) notFound();
  const { kind, title, singular } = registryAreas[area];
  const path = "/cadastros/" + area;
  const query = await searchParams;
  const { membership } = await requirePermission("consult");
  const canEdit = can(membership.role, "operate");
  const [id, mode] = record;

  if (!id) {
    const search =
      typeof query.busca === "string" ? query.busca.slice(0, 120) : "";
    const choices =
      kind === "property"
        ? [...statusesByKind[kind], "rented"]
        : kind === "lease"
          ? [...statusesByKind[kind], "expiring"]
          : statusesByKind[kind];
    const status = choices.includes(query.situacao ?? "") ? query.situacao : "";
    const page = /^\d{1,7}$/.test(query.pagina ?? "")
      ? Math.max(1, Number(query.pagina))
      : 1;
    const { count, rows } = await readRegistry(kind, { search, status, page });
    const link = (next: number) =>
      path +
      "?" +
      new URLSearchParams({
        busca: search,
        situacao: status ?? "",
        pagina: String(next),
      });
    return (
      <section className="grid gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold">{title}</h1>
          {canEdit && (
            <Link href={path + "/novo"} className={buttonVariants()}>
              Novo cadastro
            </Link>
          )}
        </header>
        <form className="finance-filters" action={path}>
          <Field label="Pesquisar" controlId="registry-search">
            <Input
              id="registry-search"
              name="busca"
              maxLength={120}
              defaultValue={search}
              placeholder={
                canEdit && kind !== "property" && kind !== "lease"
                  ? "Nome ou documento"
                  : "Nome ou código"
              }
            />
          </Field>
          <Field label="Situação" controlId="registry-status">
            <FinanceSelect
              id="registry-status"
              name="situacao"
              defaultValue={status}
            >
              <option value="">Todas</option>
              {choices.map((value) => (
                <option key={value} value={value}>
                  {registryStatus[value]}
                </option>
              ))}
            </FinanceSelect>
          </Field>
          <button
            className={buttonVariants({ variant: "outline" })}
            type="submit"
          >
            Filtrar
          </button>
        </form>
        <Rows rows={rows} />
        <nav
          aria-label="Páginas dos cadastros"
          className="flex flex-wrap items-center gap-3 text-sm"
        >
          <span>
            {count} {count === 1 ? "cadastro" : "cadastros"}
          </span>
          {page > 1 && (
            <Link
              href={link(page - 1)}
              className={buttonVariants({ variant: "outline" })}
            >
              Anterior
            </Link>
          )}
          {page * 20 < count && (
            <Link
              href={link(page + 1)}
              className={buttonVariants({ variant: "outline" })}
            >
              Próxima
            </Link>
          )}
        </nav>
      </section>
    );
  }

  if (mode && (mode !== "editar" || id === "novo")) notFound();
  const editing = mode === "editar" || id === "novo";
  if (editing) await requirePermission("operate");
  const entry = id === "novo" ? null : await readRegistryDetail(kind, id);
  if (!entry && id !== "novo") notFound();
  const options =
    editing && (kind === "property" || kind === "lease")
      ? await readRegistryOptions()
      : [];
  const categories =
    !editing && canEdit && kind === "lease" && entry?.status === "active"
      ? (await readFinanceOptions()).filter(
          (item) => item.active && item.kind === "income_category",
        )
      : [];
  const today = todayInBrazil();

  return (
    <section className="grid max-w-5xl gap-5">
      <Link href={path} className="w-fit text-sm underline underline-offset-4">
        Voltar para {title.toLocaleLowerCase("pt-BR")}
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">
          {editing
            ? (entry ? "Editar " : "Cadastrar ") +
              singular.toLocaleLowerCase("pt-BR")
            : entry?.name}
        </h1>
        {!editing && canEdit && (
          <Link
            href={path + "/" + id + "/editar"}
            className={buttonVariants({ variant: "outline" })}
          >
            Editar cadastro
          </Link>
        )}
      </header>
      {query.salvo === "1" && <p role="status">Cadastro salvo.</p>}
      {editing ? (
        <div className="surface finance-section">
          <RegistryForm
            area={area}
            entry={entry ?? undefined}
            options={options}
          />
        </div>
      ) : (
        entry && (
          <>
            <div className="surface finance-section grid gap-4">
              <h2 className="font-semibold">Dados do cadastro</h2>
              <Details entry={entry} />
              {kind === "owner" && (
                <Link
                  href={"/financeiro/alugueis/" + entry.id}
                  className="w-fit underline underline-offset-4 text-sm"
                >
                  Ver aluguéis e recebimentos
                </Link>
              )}
              {kind === "property" && entry.owner_id && (
                <Link
                  href={"/financeiro/alugueis/" + entry.owner_id}
                  className="w-fit underline underline-offset-4 text-sm"
                >
                  Ver aluguéis e despesas do proprietário
                </Link>
              )}
            </div>
            {(kind !== "partner" || entry.related.length > 0) && (
              <section className="surface finance-section grid gap-4">
                <h2 className="font-semibold">Vínculos e contratos</h2>
                <Rows rows={entry.related} />
              </section>
            )}
            {kind === "lease" && (
              <section className="surface finance-section grid gap-4">
                <h2 className="font-semibold">Previsões de aluguel</h2>
                {entry.forecasts.length > 0 ? (
                  <ul className="grid gap-2">
                    {entry.forecasts.map((forecast) => (
                      <li
                        className="flex flex-wrap items-center gap-3 text-sm"
                        key={forecast.entry_id}
                      >
                        <Link
                          className="underline underline-offset-4"
                          href={financeEntryHref(
                            "inflow",
                            forecast.reference_month,
                            forecast.entry_id,
                          )}
                        >
                          Competência{" "}
                          {forecast.reference_month.slice(5, 7) +
                            "/" +
                            forecast.reference_month.slice(0, 4)}
                        </Link>
                        <span>{money(forecast.expected_cents)}</span>
                        <span>
                          {forecast.cancelled
                            ? "Cancelada"
                            : "Recebido " + money(forecast.settled_cents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm">
                    Este contrato ainda não tem previsões registradas.
                  </p>
                )}
                {categories.length > 0 && entry.starts_on && entry.ends_on && (
                  <LeaseForecastForm
                    leaseId={entry.id}
                    requestId={randomUUID()}
                    month={(today < entry.starts_on || today > entry.ends_on
                      ? entry.starts_on
                      : today
                    ).slice(0, 7)}
                    rent={entry.rent_cents}
                    categories={categories}
                  />
                )}
              </section>
            )}
          </>
        )
      )}
    </section>
  );
}
