import type { NextRequest } from "next/server";
import { financeCsv } from "@/features/finance/csv";
import { readFinanceList, readPayables } from "@/features/finance/data";
import {
  financeFilters,
  financeModule,
  payableFilters,
} from "@/features/finance/model";

export async function GET(
  request: NextRequest,
  context: RouteContext<"/financeiro/[area]/exportar">,
) {
  const { area } = await context.params;
  const view = financeModule(area);
  if (!view) return new Response("Exportação indisponível.", { status: 404 });
  const filters = financeFilters(
    Object.fromEntries(request.nextUrl.searchParams),
    view.openOnly,
    view.direction,
  );
  const data =
    area === "contas-a-pagar"
      ? await readPayables(
          payableFilters(Object.fromEntries(request.nextUrl.searchParams)),
        )
      : await readFinanceList(view.direction, view.openOnly, filters);
  return new Response(financeCsv(data.rows), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition":
        'attachment; filename="' + area + "-pagina-" + data.page + '.csv"',
    },
  });
}
