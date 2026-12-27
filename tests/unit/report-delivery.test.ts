import { afterEach, describe, expect, it, vi } from "vitest";
import { PDFDocument } from "pdf-lib";
import { prepareReportReceipts } from "../../src/features/owner-rents/report-receipts-pdf";
import {
  reportDeliveryAvailability,
  sendReport,
} from "../../src/features/owner-rents/report-delivery";

const input = {
  destination: "proprietario@example.test",
  ownerName: "Ronaldo",
  month: "2026-12",
  filename: "relatorio.pdf",
  pdf: new Uint8Array([37, 80, 68, 70]).buffer,
  requestId: "test-delivery",
  receipts: [
    {
      name: "comprovante.pdf",
      contentType: "application/pdf" as const,
      bytes: new Uint8Array([37, 80, 68, 70]).buffer,
    },
  ],
  combinedPdf: new Uint8Array([37, 80, 68, 70, 45]).buffer,
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("envio do relatório", () => {
  it("envia o anexo PDF por e-mail e usa uma chave de idempotência", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("OWNER_REPORT_FROM_EMAIL", "Gran Sul <financeiro@example.test>");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ id: "email-test-id" }));
    vi.stubGlobal("fetch", fetchMock);
    expect(reportDeliveryAvailability().email).toBe(true);
    expect(await sendReport("email", input)).toEqual({
      status: "accepted",
      providerId: "email-test-id",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(options.headers["Idempotency-Key"]).toBe(
      "owner-report/test-delivery",
    );
    expect(JSON.parse(options.body)).toMatchObject({
      to: [input.destination],
      attachments: [
        { filename: input.filename, content: "JVBERg==" },
        { filename: "comprovante.pdf", content: "JVBERg==" },
      ],
    });
  });

  it("carrega o PDF e envia um modelo de documento pelo WhatsApp", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "123456");
    vi.stubEnv("WHATSAPP_GRAPH_API_VERSION", "v27.0");
    vi.stubEnv("WHATSAPP_REPORT_TEMPLATE", "relatorio_alugueis");
    vi.stubEnv("WHATSAPP_REPORT_LANGUAGE", "pt_BR");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ id: "media-id" }))
      .mockResolvedValueOnce(
        Response.json({ messages: [{ id: "wamid.test" }] }),
      );
    vi.stubGlobal("fetch", fetchMock);
    expect(
      await sendReport("whatsapp", { ...input, destination: "5511999999999" }),
    ).toEqual({ status: "accepted", providerId: "wamid.test" });
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/media$/);
    expect(fetchMock.mock.calls[0][1].body.get("file")).toMatchObject({
      name: "relatorio-com-comprovantes.pdf",
      type: "application/pdf",
    });
    expect(fetchMock.mock.calls[1][0]).toMatch(/\/messages$/);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
      to: "5511999999999",
      type: "template",
      template: {
        name: "relatorio_alugueis",
        components: [
          {
            type: "header",
            parameters: [
              {
                type: "document",
                document: {
                  id: "media-id",
                  filename: "relatorio-com-comprovantes.pdf",
                },
              },
            ],
          },
          {
            type: "body",
            parameters: [
              { type: "text", text: "Ronaldo" },
              { type: "text", text: "dezembro de 2026" },
            ],
          },
        ],
      },
    });
  });

  it("não dispara chamadas sem configuração e indica quando há falha de comunicação", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    const fetchMock = vi.fn().mockRejectedValue(new Error("timeout"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendReport("email", input)).toEqual({ status: "failed" });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("OWNER_REPORT_FROM_EMAIL", "financeiro@example.test");
    expect(await sendReport("email", input)).toEqual({ status: "unknown" });
    fetchMock.mockClear();
    expect(await sendReport("email", { ...input, receipts: [] })).toEqual({
      status: "failed",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("comprovantes do relatório", () => {
  async function samplePdf(pageCount: number) {
    const document = await PDFDocument.create();
    for (let i = 0; i < pageCount; i++) document.addPage();
    return new Uint8Array(await document.save()).buffer;
  }

  it("mantém os comprovantes originais e reúne todas as páginas no PDF para WhatsApp", async () => {
    const report = await samplePdf(2);
    const first = new File([await samplePdf(1)], "pix.pdf", {
      type: "application/pdf",
    });
    const second = new File([await samplePdf(2)], "reforma.pdf", {
      type: "application/pdf",
    });
    const prepared = await prepareReportReceipts(report, [first, second]);
    expect(prepared.receipts.map((item) => item.name)).toEqual([
      "pix.pdf",
      "reforma.pdf",
    ]);
    expect(prepared.receipts[0].bytes).toEqual(await first.arrayBuffer());
    const combined = await PDFDocument.load(prepared.combinedPdf);
    expect(combined.getPageCount()).toBe(5);
  });

  it("inclui comprovante de imagem no documento", async () => {
    const report = await samplePdf(1);
    const bytes = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1N0AAAAASUVORK5CYII=",
      "base64",
    );
    const photo = new File([new Uint8Array(bytes).buffer], "pix.png", {
      type: "image/png",
    });
    const prepared = await prepareReportReceipts(report, [photo]);
    expect((await PDFDocument.load(prepared.combinedPdf)).getPageCount()).toBe(
      2,
    );
  });

  it("rejeita envio sem anexos e arquivo que simula ser PDF", async () => {
    const report = await samplePdf(1);
    await expect(prepareReportReceipts(report, [])).rejects.toThrow(
      /pelo menos um comprovante/i,
    );
    await expect(
      prepareReportReceipts(report, [
        new File(["não é pdf"], "falso.pdf", { type: "application/pdf" }),
      ]),
    ).rejects.toThrow(/inválido/i);
  });
});
