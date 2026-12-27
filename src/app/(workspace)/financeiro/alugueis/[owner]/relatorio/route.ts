import { revalidatePath } from "next/cache";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { resolveMonth } from "@/features/dashboard/period";
import { todayInBrazil } from "@/features/finance/model";
import { readOwnerRentReport } from "@/features/owner-rents/data";
import { ownerRentReportPdf } from "@/features/owner-rents/report-pdf";
import { ownerRentReportFilename } from "@/features/owner-rents/report-filename";
import { prepareReportReceipts } from "@/features/owner-rents/report-receipts-pdf";
import {
  receiptMaxRequestBytes,
  validateReceiptFiles,
} from "@/features/owner-rents/report-receipts";
import { readRegistryDetail } from "@/features/registry/data";
import {
  reportContacts,
  reportDeliveryAvailability,
  sendReport,
  type DeliveryStatus,
} from "@/features/owner-rents/report-delivery";

export const runtime = "nodejs";
type Context = { params: Promise<{ owner: string }> };
const headers = { "Cache-Control": "private, no-store" };
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers });

async function reportData(owner: string, month: string) {
  const report = await readOwnerRentReport(owner, month);
  if (!report) return null;
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([month, todayInBrazil(), report], (_, value) =>
        typeof value === "bigint" ? value.toString() : value,
      ),
    )
    .digest("hex");
  const logo = await readFile(
    join(process.cwd(), "public", "marca", "gran-sul.png"),
  ).catch(() => undefined);
  return {
    pdf: ownerRentReportPdf(report, month, logo),
    filename: ownerRentReportFilename(report.detail.owner, month),
    name: report.detail.owner,
    fingerprint,
  };
}

export async function GET(request: NextRequest, context: Context) {
  const { owner } = await context.params;
  if (!z.uuid().safeParse(owner).success)
    return json({ error: "Proprietário indisponível." }, 404);
  const month = resolveMonth(request.nextUrl.searchParams.get("mes"));
  if (request.nextUrl.searchParams.get("history") === "1") {
    const { supabase, membership } = await requirePermission("operate");
    const { data, error } = await supabase.rpc("owner_report_delivery", {
      p_org: membership.organization.id,
      p_owner: owner,
      p_month: month + "-01",
      p_action: "list",
      p_data: {},
    });
    if (error)
      return json({ error: "Não foi possível consultar o histórico." }, 503);
    return json({ availability: reportDeliveryAvailability(), history: data });
  }
  await requirePermission("consult");
  const report = await reportData(owner, month);
  if (!report) return new Response("Relatório indisponível.", { status: 404 });
  const disposition =
    request.nextUrl.searchParams.get("download") === "1"
      ? "attachment"
      : "inline";
  return new Response(report.pdf, {
    headers: {
      ...headers,
      "Content-Type": "application/pdf",
      "Content-Disposition":
        disposition + '; filename="' + report.filename + '"',
      "X-Content-Type-Options": "nosniff",
      "X-Report-Fingerprint": report.fingerprint,
    },
  });
}

const submission = z.object({
  requestId: z.uuid(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  channels: z
    .array(z.enum(["email", "whatsapp"]))
    .min(1)
    .max(2),
  contacts: z.object({ email: z.string(), whatsapp: z.string() }),
});

export async function POST(request: NextRequest, context: Context) {
  const { supabase, membership } = await requirePermission("operate");
  const { owner } = await context.params;
  const month = resolveMonth(request.nextUrl.searchParams.get("mes"));
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host"))
    return json({ error: "Origem inválida." }, 403);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data"))
    return json(
      { error: "Anexe pelo menos um comprovante para enviar o relatório." },
      400,
    );
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > receiptMaxRequestBytes)
    return json(
      { error: "Os comprovantes devem ter, juntos, até 20 MB." },
      413,
    );
  const form = await request.formData().catch(() => null);
  if (!form)
    return json({ error: "Não foi possível ler os comprovantes." }, 400);
  const receiptParts = form.getAll("receipts");
  const files = receiptParts.filter(
    (value): value is File => typeof value !== "string",
  );
  const invalid = validateReceiptFiles(files);
  if (invalid || files.length !== receiptParts.length)
    return json({ error: invalid ?? "Comprovantes inválidos." }, 400);
  const metadata = form.get("submission");
  let submitted: unknown;
  try {
    submitted = typeof metadata === "string" ? JSON.parse(metadata) : null;
  } catch {
    submitted = null;
  }
  const input = submission.safeParse(submitted);
  if (!z.uuid().safeParse(owner).success || !input.success)
    return json({ error: "Dados inválidos." }, 400);
  const { requestId, fingerprint, channels } = input.data;
  const [report, record] = await Promise.all([
    reportData(owner, month),
    readRegistryDetail("owner", owner),
  ]);
  if (!report || !record)
    return json({ error: "Proprietário indisponível." }, 404);
  if (report.fingerprint !== fingerprint)
    return json(
      {
        error:
          "O relatório foi atualizado. Abra uma nova prévia antes de enviar.",
      },
      409,
    );
  const contacts = reportContacts(record.details);
  if (
    channels.some(
      (channel) => contacts[channel] !== input.data.contacts[channel],
    )
  )
    return json(
      {
        error:
          "O contato do proprietário foi alterado. Recarregue a página antes de enviar.",
      },
      409,
    );
  let attachments;
  try {
    attachments = await prepareReportReceipts(report.pdf, files);
  } catch (error) {
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Não foi possível preparar os comprovantes.",
      },
      400,
    );
  }
  const digest = createHash("sha256").update(report.fingerprint);
  for (const receipt of attachments.receipts)
    digest
      .update(
        JSON.stringify([
          receipt.name,
          receipt.contentType,
          receipt.bytes.byteLength,
        ]),
      )
      .update(Buffer.from(receipt.bytes));
  const receiptDigest = digest.digest("hex");
  const availability = reportDeliveryAvailability();
  const results: {
    channel: "email" | "whatsapp";
    status: DeliveryStatus | "unavailable";
  }[] = [];

  for (const channel of new Set(channels)) {
    if (!availability[channel] || !contacts[channel]) {
      results.push({ channel, status: "unavailable" });
      continue;
    }
    const args = {
      p_org: membership.organization.id,
      p_owner: owner,
      p_month: month + "-01",
    };
    const data = {
      request_id: requestId,
      channel,
      destination: contacts[channel],
      receipt_count: attachments.receipts.length,
      receipt_digest: receiptDigest,
    };
    const claim = await supabase.rpc("owner_report_delivery", {
      ...args,
      p_action: "claim",
      p_data: data,
    });
    if (claim.error) {
      results.push({ channel, status: "failed" });
      continue;
    }
    if (!claim.data?.claimed) {
      results.push({ channel, status: claim.data?.status ?? "unknown" });
      continue;
    }
    const delivery = await sendReport(channel, {
      destination: contacts[channel],
      ownerName: report.name,
      month,
      pdf: report.pdf,
      receipts: attachments.receipts,
      combinedPdf: attachments.combinedPdf,
      filename: report.filename,
      requestId:
        membership.organization.id +
        "/" +
        owner +
        "/" +
        month +
        "/" +
        requestId,
    });
    const saved = await supabase.rpc("owner_report_delivery", {
      ...args,
      p_action: "finish",
      p_data: {
        ...data,
        status: delivery.status,
        provider_id: delivery.providerId ?? null,
      },
    });
    results.push({
      channel,
      status: saved.error ? "unknown" : delivery.status,
    });
  }
  revalidatePath("/financeiro/alugueis");
  return json({ results });
}
