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
  readRentalContext,
} from "@/features/registry/data";
import {
  LeaseForecastForm,
  RegistryForm,
  RentalLinkForm,
} from "@/features/registry/form";
import {
  isRegistryArea,
  openRentalEnd,
  propertyHasIptu,
  registryAreas,
  registryFields,
  registryPath,
  registryStatus,
  statusesByKind,
  type RegistryDetail,
  type RegistryRow,
  type RegistryOption,
  type RentalContextRow,
} from "@/features/registry/model";

type Props = {
  params: Promise<{ area: string; record?: string[] }>;
  searchParams: Promise<{
    busca?: string;
    situacao?: string;
    pagina?: string;
    salvo?: string;
    proprietario?: string;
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

function Rows({
  rows,
  showDates = false,
}: {
  rows: RegistryRow[];
  showDates?: boolean;
}) {
  if (!rows.length)
    return <p className="muted-text">Nenhum cadastro encontrado.</p>;
  return (
    <div className="finance-table-wrap">
      <table className="finance-table">
        <thead>
          <tr>
            <th scope="col">Nome ou código</th>
            <th scope="col">Situação</th>
            {showDates && <th scope="col">Vigência</th>}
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
              {showDates && (
                <td>
                  {item.starts_on && item.ends_on
                    ? displayDate(item.starts_on) +
                      " a " +
                      (item.ends_on === openRentalEnd
                        ? "Sem data final"
                        : displayDate(item.ends_on))
                    : "—"}
                </td>
              )}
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
        <Rows rows={rows} showDates={kind === "lease"} />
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
    canEdit &&
    (kind === "property" || kind === "tenant" || (editing && kind === "lease"))
      ? await readRegistryOptions()
      : [];
  const categories =
    !editing && canEdit && kind === "lease" && entry?.status === "active"
      ? (await readFinanceOptions()).filter(
          (item) => item.active && item.kind === "income_category",
        )
      : [];
  const today = todayInBrazil();
  const rentals =
    !editing &&
    entry &&
    (kind === "owner" || kind === "tenant" || kind === "property")
      ? await readRentalContext(kind, entry.id)
      : [];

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
            today={today}
            preferredOwner={query.proprietario}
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
            {(kind === "owner" || kind === "property" || kind === "tenant") && (
              <RentalOverview
                kind={kind}
                entry={entry}
                rows={rentals}
                options={options}
                today={today}
                canEdit={canEdit}
              />
            )}
            {kind === "lease" && (
              <div className="flex flex-wrap gap-3 text-sm">
                {entry.related
                  .filter((item) => item.kind !== "lease")
                  .map((item) => (
                    <Link
                      key={item.id}
                      className="underline underline-offset-4"
                      href={registryPath(item.kind) + "/" + item.id}
                    >
                      {item.name}
                    </Link>
                  ))}
              </div>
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

function RentalOverview({
  kind,
  entry,
  rows,
  options,
  today,
  canEdit,
}: {
  kind: "owner" | "property" | "tenant";
  entry: RegistryDetail;
  rows: RentalContextRow[];
  options: RegistryOption[];
  today: string;
  canEdit: boolean;
}) {
  const current = rows.filter(
    (row) =>
      row.lease_id &&
      row.status === "active" &&
      row.starts_on! <= today &&
      row.ends_on! >= today,
  );
  const leases = rows.filter((row) => row.lease_id);
  const propertyGroups = [
    ...new Map(rows.map((row) => [row.property_id, row])).values(),
  ];
  return (
    <section className="surface finance-section grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          {kind === "owner"
            ? "Imóveis do proprietário"
            : kind === "tenant"
              ? "Aluguéis do inquilino"
              : "Inquilinos do imóvel"}
        </h2>
        {kind === "owner" && canEdit && (
          <Link
            className={buttonVariants({ variant: "outline", size: "sm" })}
            href={"/cadastros/imoveis/novo?proprietario=" + entry.id}
          >
            Cadastrar imóvel
          </Link>
        )}
      </div>
      {kind === "property" && entry.owner_id && (
        <p className="text-sm">
          Proprietário:{" "}
          <Link
            className="underline underline-offset-4 font-medium"
            href={"/cadastros/proprietarios/" + entry.owner_id}
          >
            {entry.related.find((item) => item.id === entry.owner_id)?.name ??
              "Ver proprietário"}
          </Link>
        </p>
      )}
      {kind === "owner" ? (
        propertyGroups.length ? (
          <div className="finance-table-wrap">
            <table className="finance-table">
              <thead>
                <tr>
                  <th>Imóvel</th>
                  <th>Inquilinos atuais</th>
                </tr>
              </thead>
              <tbody>
                {propertyGroups.map((property) => {
                  const occupied = current.filter(
                    (row) => row.property_id === property.property_id,
                  );
                  return (
                    <tr key={property.property_id}>
                      <td>
                        <Link
                          className="underline underline-offset-4"
                          href={"/cadastros/imoveis/" + property.property_id}
                        >
                          {property.address || property.property}
                        </Link>
                      </td>
                      <td>
                        {occupied.length ? (
                          <ul>
                            {occupied.map((row) => (
                              <li key={row.lease_id}>
                                <Link
                                  className="underline underline-offset-4"
                                  href={
                                    "/cadastros/inquilinos/" + row.tenant_id
                                  }
                                >
                                  {row.tenant}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          "Sem inquilino"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Nenhum imóvel cadastrado.
          </p>
        )
      ) : (
        <>
          {leases.length ? (
            <div className="grid gap-2">
              {leases.map((row) => {
                const active = current.some(
                  (item) => item.lease_id === row.lease_id,
                );
                return (
                  <div
                    key={row.lease_id}
                    className="rounded-lg border border-border p-3 grid gap-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="grid gap-1">
                        <Link
                          className="font-semibold underline underline-offset-4"
                          href={
                            kind === "property"
                              ? "/cadastros/inquilinos/" + row.tenant_id
                              : "/cadastros/imoveis/" + row.property_id
                          }
                        >
                          {kind === "property"
                            ? row.tenant
                            : row.address || row.property}
                        </Link>
                        {kind === "tenant" && (
                          <Link
                            className="text-sm text-muted-foreground underline underline-offset-4"
                            href={"/cadastros/proprietarios/" + row.owner_id}
                          >
                            Proprietário: {row.owner}
                          </Link>
                        )}
                        <span className="text-sm text-muted-foreground">
                          {row.rent_cents ? money(row.rent_cents) : "—"} ·
                          Vencimento dia {row.due_day} · Desde{" "}
                          {displayDate(row.starts_on!)}
                          {row.ends_on && row.ends_on !== openRentalEnd
                            ? " até " + displayDate(row.ends_on)
                            : ""}
                        </span>
                      </div>
                      <span className="text-sm font-medium">
                        {active
                          ? "Aluguel ativo"
                          : row.status === "cancelled"
                            ? "Cancelado"
                            : row.starts_on! > today && row.status === "active"
                              ? "Agendado"
                              : "Encerrado"}
                      </span>
                    </div>
                    {canEdit && row.status === "active" && (
                      <details>
                        <summary className="cursor-pointer text-sm underline underline-offset-4">
                          Editar aluguel
                        </summary>
                        <div className="mt-3">
                          <RentalLinkForm
                            kind={kind}
                            id={entry.id}
                            options={options}
                            today={today}
                            existing={row}
                            version={row.version ?? undefined}
                          />
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {kind === "tenant"
                ? "Nenhum imóvel vinculado."
                : "Nenhum inquilino vinculado."}
            </p>
          )}
          {canEdit && (
            <details
              className="rounded-lg border border-border p-3"
              open={leases.length === 0}
            >
              <summary className="cursor-pointer font-semibold text-sm">
                {kind === "property" ? "Vincular inquilino" : "Vincular imóvel"}
              </summary>
              <div className="mt-3">
                <RentalLinkForm
                  kind={kind}
                  id={entry.id}
                  options={options}
                  today={today}
                />
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
