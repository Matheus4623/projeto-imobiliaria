import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/features/finance/forms";

export const rentsPath = "/financeiro/alugueis";

export function pageNumber(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,6}$/.test(value)) return 1;
  return Math.max(1, Math.min(Number(value), 100000));
}

export function RentFilter({
  path,
  month,
  search,
}: {
  path: string;
  month: string;
  search?: string;
}) {
  return (
    <form
      action={path}
      className="mb-4 flex flex-wrap items-end gap-3"
      aria-label="Filtrar aluguéis"
    >
      <Field label="Competência">
        <Input
          name="mes"
          type="month"
          min="2000-01"
          max="2099-12"
          defaultValue={month}
          required
        />
      </Field>
      {search !== undefined && (
        <Field label="Pesquisar proprietário">
          <Input name="busca" defaultValue={search} maxLength={120} />
        </Field>
      )}
      <button
        type="submit"
        className={buttonVariants({
          variant: "outline",
          className: "finance-filter-button",
        })}
      >
        Filtrar
      </button>
    </form>
  );
}

export function RentPagination({
  label,
  page,
  count,
  pageSize,
  href,
}: {
  label: string;
  page: number;
  count: number;
  pageSize: number;
  href: (target: number) => string;
}) {
  if (page === 1 && count <= pageSize) return null;
  return (
    <nav
      className="flex flex-wrap items-center gap-3 pt-4 text-sm"
      aria-label={label}
    >
      <span>Página {page}</span>
      {page > 1 && (
        <Link
          className={buttonVariants({ variant: "outline" })}
          href={href(page - 1)}
        >
          Anterior
        </Link>
      )}
      {page * pageSize < count && (
        <Link
          className={buttonVariants({ variant: "outline" })}
          href={href(page + 1)}
        >
          Próxima
        </Link>
      )}
    </nav>
  );
}
