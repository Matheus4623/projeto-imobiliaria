export const receiptMaxFiles = 10;
export const receiptMaxBytes = 20 * 1024 * 1024;
export const receiptMaxRequestBytes = receiptMaxBytes + 1024 * 1024;
export const receiptAcceptedTypes =
  ".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg";

export type ReceiptType = "application/pdf" | "image/png" | "image/jpeg";
type FileMetadata = Pick<File, "name" | "size" | "type">;

export function receiptType(file: FileMetadata): ReceiptType | null {
  const extension = file.name.toLowerCase().split(".").at(-1);
  const types: Record<string, ReceiptType> = {
    pdf: "application/pdf",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
  };
  const type =
    extension && Object.hasOwn(types, extension) ? types[extension] : undefined;
  if (!type) return null;
  return !file.type ||
    file.type === "application/octet-stream" ||
    file.type === type
    ? type
    : null;
}

export function validateReceiptFiles(
  files: readonly FileMetadata[],
): string | null {
  if (!files.length)
    return "Anexe pelo menos um comprovante para enviar o relatório.";
  if (files.length > receiptMaxFiles)
    return "Anexe até 10 comprovantes por envio.";
  if (files.some((file) => !receiptType(file) || file.size === 0))
    return "Anexe comprovantes válidos em PDF, PNG ou JPG.";
  if (files.reduce((sum, file) => sum + file.size, 0) > receiptMaxBytes)
    return "Os comprovantes devem ter, juntos, até 20 MB.";
  return null;
}
