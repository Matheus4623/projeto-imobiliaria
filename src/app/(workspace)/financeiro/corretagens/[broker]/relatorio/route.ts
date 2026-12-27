import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { NextRequest } from "next/server";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import { brokerDetailSchema } from "@/features/broker-commissions/model";
import { brokerReportPdf } from "@/features/broker-commissions/report-pdf";
export const runtime = "nodejs";
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ broker: string }> },
) {
  const { broker } = await params;
  if (!z.uuid().safeParse(broker).success)
    return new Response("Corretor indisponível.", { status: 404 });
  const month = resolveMonth(request.nextUrl.searchParams.get("mes"));
  const { supabase, membership } = await requirePermission("consult");
  const { data, error } = await supabase.rpc("broker_commissions_read", {
    p_org: membership.organization.id,
    p_month: month + "-01",
    p_broker: broker,
  });
  if (error)
    return new Response("Não foi possível consultar a corretagem.", {
      status: 503,
    });
  if (data === null)
    return new Response("Corretor indisponível.", { status: 404 });
  const report = brokerDetailSchema.parse(data);
  const logo = await readFile(
    join(process.cwd(), "public", "marca", "gran-sul.png"),
  ).catch(() => undefined);
  const slug = report.name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return new Response(brokerReportPdf(report, month, logo), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="corretagem-${slug || "corretor"}-${month}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
