import { z } from "zod";
import type { ReportReceipt } from "./report-receipts-pdf";
import { monthLabel } from "@/features/dashboard/period";

export type ReportChannel = "email" | "whatsapp";
export type DeliveryStatus = "accepted" | "failed" | "unknown" | "processing";
export type DeliveryResult = { status: DeliveryStatus; providerId?: string };

export function reportDeliveryAvailability() {
  return {
    email: Boolean(
      process.env.RESEND_API_KEY && process.env.OWNER_REPORT_FROM_EMAIL,
    ),
    whatsapp: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN &&
      /^\d+$/.test(process.env.WHATSAPP_PHONE_NUMBER_ID ?? "") &&
      /^v\d+\.\d+$/.test(process.env.WHATSAPP_GRAPH_API_VERSION ?? "") &&
      process.env.WHATSAPP_REPORT_TEMPLATE,
    ),
  };
}

export function reportContacts(details: Record<string, string>) {
  const digits = (details.whatsapp || details.phone || "").replace(/\D/g, "");
  const phone =
    digits.length === 10 || digits.length === 11 ? "55" + digits : digits;
  return {
    email: z.email().safeParse(details.email?.trim()).data ?? "",
    whatsapp: /^\d{10,15}$/.test(phone) ? phone : "",
  };
}

type Input = {
  destination: string;
  ownerName: string;
  month: string;
  pdf: ArrayBuffer;
  receipts: readonly ReportReceipt[];
  combinedPdf: ArrayBuffer;
  filename: string;
  requestId: string;
};

async function providerResult(
  response: Response,
  idFrom: (data: unknown) => string | undefined,
): Promise<DeliveryResult> {
  if (!response.ok)
    return { status: response.status >= 500 ? "unknown" : "failed" };
  const data: unknown = await response.json();
  const providerId = idFrom(data);
  return providerId
    ? { status: "accepted", providerId }
    : { status: "unknown" };
}

export async function sendReport(
  channel: ReportChannel,
  input: Input,
): Promise<DeliveryResult> {
  if (
    !input.receipts.length ||
    !input.combinedPdf.byteLength ||
    !reportDeliveryAvailability()[channel]
  )
    return { status: "failed" };
  try {
    const period = monthLabel(input.month);
    if (channel === "email") {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + process.env.RESEND_API_KEY,
          "Content-Type": "application/json",
          "Idempotency-Key": "owner-report/" + input.requestId,
        },
        body: JSON.stringify({
          from: process.env.OWNER_REPORT_FROM_EMAIL,
          to: [input.destination],
          subject: "Relatório de aluguéis - " + period,
          text:
            "Olá, " +
            input.ownerName +
            "! Seguem em anexo o relatório de aluguéis e os comprovantes de " +
            period +
            ". Atenciosamente, Gran Sul Imóveis.",
          attachments: [
            {
              filename: input.filename,
              content: Buffer.from(input.pdf).toString("base64"),
              content_type: "application/pdf",
            },
            ...input.receipts.map((receipt) => ({
              filename: receipt.name,
              content: Buffer.from(receipt.bytes).toString("base64"),
              content_type: receipt.contentType,
            })),
          ],
        }),
        signal: AbortSignal.timeout(30000),
      });
      return await providerResult(
        response,
        (data) => z.object({ id: z.string() }).safeParse(data).data?.id,
      );
    }

    const base =
      "https://graph.facebook.com/" +
      process.env.WHATSAPP_GRAPH_API_VERSION +
      "/" +
      process.env.WHATSAPP_PHONE_NUMBER_ID;
    const authorization = {
      Authorization: "Bearer " + process.env.WHATSAPP_ACCESS_TOKEN,
    };
    const combinedFilename = input.filename.replace(
      /\.pdf$/i,
      "-com-comprovantes.pdf",
    );
    const media = new FormData();
    media.append("messaging_product", "whatsapp");
    media.append("type", "application/pdf");
    media.append(
      "file",
      new Blob([input.combinedPdf], { type: "application/pdf" }),
      combinedFilename,
    );
    const uploaded = await fetch(base + "/media", {
      method: "POST",
      headers: authorization,
      body: media,
      signal: AbortSignal.timeout(30000),
    });
    if (!uploaded.ok) return { status: "failed" };
    const mediaId = z
      .object({ id: z.string() })
      .safeParse(await uploaded.json()).data?.id;
    if (!mediaId) return { status: "failed" };
    const response = await fetch(base + "/messages", {
      method: "POST",
      headers: { ...authorization, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: input.destination,
        type: "template",
        template: {
          name: process.env.WHATSAPP_REPORT_TEMPLATE,
          language: { code: process.env.WHATSAPP_REPORT_LANGUAGE || "pt_BR" },
          components: [
            {
              type: "header",
              parameters: [
                {
                  type: "document",
                  document: { id: mediaId, filename: combinedFilename },
                },
              ],
            },
            {
              type: "body",
              parameters: [
                { type: "text", text: input.ownerName },
                { type: "text", text: period },
              ],
            },
          ],
        },
      }),
      signal: AbortSignal.timeout(30000),
    });
    return await providerResult(
      response,
      (data) =>
        z
          .object({ messages: z.array(z.object({ id: z.string() })) })
          .safeParse(data).data?.messages[0]?.id,
    );
  } catch {
    return { status: "unknown" };
  }
}
