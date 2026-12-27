import { PDFDocument } from "pdf-lib";
import {
  receiptMaxBytes,
  receiptType,
  validateReceiptFiles,
  type ReceiptType,
} from "./report-receipts";

export type ReportReceipt = {
  name: string;
  contentType: ReceiptType;
  bytes: ArrayBuffer;
};

const maxCombinedBytes = 25 * 1024 * 1024;
const maxPages = 100;

function hasSignature(bytes: Uint8Array, type: ReceiptType) {
  const signature =
    type === "application/pdf"
      ? [37, 80, 68, 70, 45]
      : type === "image/png"
        ? [137, 80, 78, 71, 13, 10, 26, 10]
        : [255, 216, 255];
  return signature.every((value, index) => bytes[index] === value);
}

export async function prepareReportReceipts(
  report: ArrayBuffer,
  files: readonly File[],
) {
  const invalid = validateReceiptFiles(files);
  if (invalid) throw new Error(invalid);
  const document = await PDFDocument.load(report);
  const receipts: ReportReceipt[] = [];
  let pages = 0;
  let totalBytes = 0;

  for (const file of files) {
    const contentType = receiptType(file)!;
    const bytes = await file.arrayBuffer();
    totalBytes += bytes.byteLength;
    if (totalBytes > receiptMaxBytes)
      throw new Error("Os comprovantes devem ter, juntos, até 20 MB.");
    if (!hasSignature(new Uint8Array(bytes), contentType))
      throw new Error("O comprovante " + file.name + " está inválido.");
    try {
      if (contentType === "application/pdf") {
        const proof = await PDFDocument.load(bytes, { updateMetadata: false });
        const indices = proof.getPageIndices();
        if (!indices.length || pages + indices.length > maxPages)
          throw new Error("Quantidade de páginas inválida.");
        const copied = await document.copyPages(proof, indices);
        copied.forEach((page) => document.addPage(page));
        pages += indices.length;
      } else {
        if (pages >= maxPages)
          throw new Error("Quantidade de páginas inválida.");
        if (contentType === "image/png") {
          const header = new DataView(bytes);
          if (
            bytes.byteLength < 24 ||
            header.getUint32(16) * header.getUint32(20) > 40_000_000
          )
            throw new Error("Imagem muito grande.");
        }
        const picture =
          contentType === "image/png"
            ? await document.embedPng(bytes)
            : await document.embedJpg(bytes);
        if (
          picture.width <= 0 ||
          picture.height <= 0 ||
          picture.width * picture.height > 40_000_000
        )
          throw new Error("Imagem muito grande.");
        const page = document.addPage([595.28, 841.89]);
        const margin = 24;
        const scale = Math.min(
          (page.getWidth() - margin * 2) / picture.width,
          (page.getHeight() - margin * 2) / picture.height,
          1,
        );
        const width = picture.width * scale,
          height = picture.height * scale;
        page.drawImage(picture, {
          x: (page.getWidth() - width) / 2,
          y: (page.getHeight() - height) / 2,
          width,
          height,
        });
        pages++;
      }
    } catch {
      throw new Error(
        "Não foi possível abrir o comprovante " +
          file.name +
          ". Confira se o arquivo está íntegro e desbloqueado.",
      );
    }
    receipts.push({
      name: file.name.replace(/[\\/\p{Cc}]/gu, "_").slice(0, 180),
      contentType,
      bytes,
    });
  }
  const merged = await document.save();
  if (merged.byteLength > maxCombinedBytes)
    throw new Error(
      "O relatório com os comprovantes ficou muito grande. Reduza o tamanho dos documentos e tente novamente.",
    );
  return { receipts, combinedPdf: new Uint8Array(merged).buffer };
}
