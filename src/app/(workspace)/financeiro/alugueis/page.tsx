import Link from "next/link";
import { money, monthLabel, resolveMonth } from "@/features/dashboard/period";
import { EmptyFinance, Section } from "@/features/finance/components";
import { readOwnerRentList } from "@/features/owner-rents/data";
import {
  pageNumber,
  RentFilter,
  RentPagination,
  rentsPath,
} from "@/features/owner-rents/navigation";

export const metadata = { title: "Aluguéis por proprietário" };

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function OwnerRentsPage({ searchParams }: Props) {
  const query = await searchParams;
  const month = resolveMonth(query.mes);
  const search =
    typeof query.busca === "string" ? query.busca.trim().slice(0, 120) : "";
  const page = pageNumber(query.pagina);
  const data = await readOwnerRentList(month, search, page);

  return (
    <>
      <div className="page-heading finance-heading">
        <div>
          <h1>Aluguéis por proprietário</h1>
          <p>
            Selecione um proprietário para consultar os inquilinos e registrar
            recebimentos.
          </p>
        </div>
      </div>
      <RentFilter path={rentsPath} month={month} search={search} />
      <Section title="Proprietários" subtitle={monthLabel(month)}>
        {!data ? (
          <p>Atualize o banco de dados para consultar os aluguéis.</p>
        ) : (
          <>
            {data.rows.length === 0 ? (
              <EmptyFinance
                title="Nenhum proprietário encontrado"
                text="Consulte os filtros ou cadastre um proprietário."
              />
            ) : (
              <div
                className="finance-table-wrap"
                tabIndex={0}
                role="region"
                aria-label="Aluguéis por proprietário"
              >
                <table className="finance-table">
                  <thead>
                    <tr>
                      <th scope="col">Proprietário</th>
                      <th scope="col">Locações</th>
                      <th scope="col">Aluguéis previstos</th>
                      <th scope="col">Recebido dos inquilinos</th>
                      <th scope="col">Total previsto do proprietário</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((owner) => (
                      <tr key={owner.id}>
                        <th scope="row">
                          <Link
                            className="finance-text-link"
                            href={rentsPath + "/" + owner.id + "?mes=" + month}
                          >
                            {owner.name}
                          </Link>
                        </th>
                        <td>{owner.tenancies}</td>
                        <td>{money(owner.rent)}</td>
                        <td>{money(owner.paid)}</td>
                        <td>
                          <strong>{money(owner.subtotal)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <RentPagination
              label="Páginas de proprietários"
              page={page}
              pageSize={20}
              count={data.count}
              href={(target) =>
                rentsPath +
                "?" +
                new URLSearchParams({
                  mes: month,
                  busca: search,
                  pagina: String(target),
                })
              }
            />
          </>
        )}
      </Section>
    </>
  );
}
