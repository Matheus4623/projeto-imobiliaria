"use client";

import { useRef, useState } from "react";
import {
  Download,
  FileText,
  Mail,
  MessageCircle,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { monthLabel } from "@/features/dashboard/period";
import { receiptAcceptedTypes, validateReceiptFiles } from "./report-receipts";
import { ownerRentReportFilename } from "./report-filename";

type Channel = "email" | "whatsapp";
type Status = "accepted" | "failed" | "unknown" | "processing" | "unavailable";
type HistoryEntry = {
  id: string;
  channel: Channel;
  destination: string;
  status: Status;
  created_at: string;
  receipt_count?: number;
};
const channelNames = { email: "E-mail", whatsapp: "WhatsApp" };
const statusLabels: Record<Status, string> = {
  accepted: "Aceito pelo serviço de envio",
  failed: "Falha no envio",
  unknown: "Envio sem confirmação",
  processing: "Aguardando confirmação",
  unavailable: "Canal indisponível",
};
const emptyAvailability = { email: false, whatsapp: false };

type Props = {
  ownerId: string;
  ownerName: string;
  month: string;
  canSend: boolean;
  email?: string;
  phone?: string;
};

export function OwnerRentReportActions({
  ownerId,
  ownerName,
  month,
  canSend,
  email,
  phone,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const request = useRef<AbortController | null>(null);
  const deliveryRequest = useRef<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [sendMode, setSendMode] = useState(false);
  const [fingerprint, setFingerprint] = useState("");
  const [error, setError] = useState(false);
  const [availability, setAvailability] = useState(emptyAvailability);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [selected, setSelected] = useState<Channel[]>([]);
  const [sending, setSending] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [result, setResult] = useState<{ channel: Channel; status: Status }[]>(
    [],
  );
  const [sendError, setSendError] = useState("");
  const [receipts, setReceipts] = useState<File[]>([]);
  const [receiptError, setReceiptError] = useState("");
  const href = "/financeiro/alugueis/" + ownerId + "/relatorio?mes=" + month;
  const filename = ownerRentReportFilename(ownerName, month);
  const digits = (phone ?? "").replace(/\D/g, "");
  const whatsapp =
    digits.length === 10 || digits.length === 11 ? "55" + digits : digits;
  const contacts = {
    whatsapp: /^\d{10,15}$/.test(whatsapp) ? whatsapp : "",
    email: email?.trim() || "",
  };

  async function loadHistory(signal?: AbortSignal) {
    try {
      const response = await fetch(href + "&history=1", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (signal?.aborted) return;
      setAvailability(data.availability);
      setHistory(data.history);
      setHistoryError(false);
    } catch {
      if (!signal?.aborted) setHistoryError(true);
    }
  }

  async function loadPreview(includeHistory = sendMode) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setError(false);
    setSendError("");
    setResult([]);
    setSelected([]);
    setAvailability(emptyAvailability);
    setHistory([]);
    setHistoryError(false);
    deliveryRequest.current = null;
    setAttempted(false);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setFingerprint("");
    if (canSend && includeHistory) void loadHistory(controller.signal);
    try {
      const response = await fetch(href, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (
        !response.ok ||
        !response.headers.get("content-type")?.includes("application/pdf")
      )
        throw new Error("Relatório indisponível.");
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        setPreview(URL.createObjectURL(blob));
        setFingerprint(response.headers.get("x-report-fingerprint") ?? "");
      }
    } catch {
      if (!controller.signal.aborted) setError(true);
    }
  }

  function closePreview() {
    request.current?.abort();
    if (preview) URL.revokeObjectURL(preview);
    setPreview(null);
    setError(false);
    setReceipts([]);
    setReceiptError("");
  }

  function downloadPreview() {
    if (!preview) return;
    const link = document.createElement("a");
    link.href = preview;
    link.download = filename;
    link.click();
  }

  function addReceipts(files: File[]) {
    if (!files.length) return;
    const next = [...receipts];
    for (const file of files)
      if (
        !next.some(
          (old) =>
            old.name === file.name &&
            old.size === file.size &&
            old.lastModified === file.lastModified,
        )
      )
        next.push(file);
    const invalid = validateReceiptFiles(next);
    if (invalid) {
      setReceiptError(invalid);
      return;
    }
    setReceipts(next);
    setReceiptError("");
  }

  async function confirmSend() {
    if (
      !canSend ||
      !sendMode ||
      !fingerprint ||
      !selected.length ||
      sending ||
      result.length
    )
      return;
    const invalid = validateReceiptFiles(receipts);
    if (invalid) {
      setReceiptError(invalid);
      return;
    }
    setSending(true);
    setAttempted(true);
    setSendError("");
    deliveryRequest.current ??= crypto.randomUUID();
    try {
      const body = new FormData();
      body.append(
        "submission",
        JSON.stringify({
          requestId: deliveryRequest.current,
          fingerprint,
          channels: selected,
          contacts,
        }),
      );
      receipts.forEach((file) => body.append("receipts", file, file.name));
      const response = await fetch(href, { method: "POST", body });
      const data = await response.json();
      if (!response.ok)
        throw new Error(data.error || "Não foi possível confirmar o envio.");
      setResult(data.results);
      await loadHistory();
    } catch (error) {
      setSendError(
        error instanceof Error
          ? error.message
          : "Não foi possível confirmar o envio.",
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setSendMode(false);
          dialog.current?.showModal();
          void loadPreview(false);
        }}
      >
        <FileText aria-hidden="true" /> Visualizar relatório
      </Button>
      {canSend && (
        <Button
          variant="outline"
          onClick={() => {
            setSendMode(true);
            dialog.current?.showModal();
            void loadPreview(true);
          }}
        >
          <Send aria-hidden="true" /> Enviar relatório
        </Button>
      )}
      <dialog
        ref={dialog}
        onClose={closePreview}
        onCancel={(event) => {
          if (sending) event.preventDefault();
        }}
        aria-labelledby="report-preview-title"
        className="fixed inset-0 m-auto max-h-[94vh] w-[min(94vw,1100px)] max-w-none overflow-y-auto rounded-xl border border-border bg-card p-5 text-foreground shadow-xl backdrop:bg-black/65"
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="report-preview-title" className="text-lg font-semibold">
              {sendMode ? "Enviar relatório" : "Visualizar relatório"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {ownerName} · {monthLabel(month)}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            disabled={sending}
            aria-label="Fechar prévia"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </Button>
        </div>
        {preview ? (
          <iframe
            title="Prévia do relatório em PDF"
            src={preview}
            className={
              (sendMode ? "h-[53vh]" : "h-[72vh]") +
              " w-full rounded-lg border border-border bg-white"
            }
          />
        ) : (
          <div
            className="grid h-[40vh] place-content-center justify-items-center gap-3 rounded-lg border border-border"
            role="status"
          >
            <p>
              {error
                ? "Não foi possível gerar o relatório."
                : "Gerando prévia do PDF..."}
            </p>
            {error && (
              <Button variant="outline" onClick={() => void loadPreview()}>
                Tentar novamente
              </Button>
            )}
          </div>
        )}
        {sendMode && canSend ? (
          <div className="mt-4 grid gap-3">
            <section
              className="grid gap-3 rounded-lg border border-border p-3"
              aria-label="Comprovantes de pagamento"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 font-semibold text-sm">
                    <Paperclip className="size-4" aria-hidden="true" />{" "}
                    Comprovantes obrigatórios
                  </h3>
                  <p
                    id="report-receipts-help"
                    className="mt-1 text-xs text-muted-foreground"
                  >
                    Anexe um ou mais comprovantes em PDF, PNG ou JPG. Até 10
                    arquivos, total de 20 MB.
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {receipts.length} anexado(s)
                </span>
              </div>
              <label className="grid gap-1 text-sm font-medium">
                Selecionar comprovantes
                <input
                  type="file"
                  accept={receiptAcceptedTypes}
                  multiple
                  aria-describedby="report-receipts-help"
                  disabled={attempted || sending || Boolean(result.length)}
                  className="block w-full min-w-0 rounded-lg border border-border p-2 text-xs file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-foreground disabled:opacity-60"
                  onChange={(event) => {
                    addReceipts(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
              </label>
              {receipts.length > 0 && (
                <ul className="grid gap-1">
                  {receipts.map((file, index) => (
                    <li
                      key={
                        file.name + ":" + file.size + ":" + file.lastModified
                      }
                      className="flex min-w-0 items-center justify-between gap-3 rounded-md bg-muted px-3 py-1.5"
                    >
                      <span className="min-w-0 break-all text-sm">
                        {file.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-2">
                        <small className="text-muted-foreground">
                          {Math.max(1, Math.ceil(file.size / 1024))} KB
                        </small>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-8"
                          disabled={
                            attempted || sending || Boolean(result.length)
                          }
                          aria-label={"Remover comprovante " + file.name}
                          onClick={() => {
                            setReceipts((old) =>
                              old.filter((_, position) => position !== index),
                            );
                            setReceiptError("");
                          }}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {receiptError ? (
                <p
                  role="alert"
                  className="text-sm"
                  style={{ color: "var(--negative)" }}
                >
                  {receiptError}
                </p>
              ) : receipts.length === 0 ? (
                <p
                  className="text-sm font-medium"
                  style={{ color: "var(--warning)" }}
                >
                  Anexe pelo menos um comprovante para enviar o relatório.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Os comprovantes serão anexados ao e-mail e incluídos no PDF
                  enviado pelo WhatsApp.
                </p>
              )}
            </section>
            <fieldset
              className="grid gap-2"
              disabled={sending || Boolean(result.length) || attempted}
            >
              <legend className="mb-2 font-semibold">
                Selecione os canais de envio
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {(["whatsapp", "email"] as const).map((channel) => {
                  const Icon = channel === "whatsapp" ? MessageCircle : Mail;
                  const enabled =
                    availability[channel] && Boolean(contacts[channel]);
                  return (
                    <label
                      key={channel}
                      className="flex items-center gap-3 rounded-lg border border-border p-3"
                    >
                      <input
                        type="checkbox"
                        checked={selected.includes(channel)}
                        disabled={!enabled}
                        onChange={(event) =>
                          setSelected((old) =>
                            event.target.checked
                              ? [...old, channel]
                              : old.filter((value) => value !== channel),
                          )
                        }
                      />
                      <Icon aria-hidden="true" className="size-5 shrink-0" />
                      <span className="min-w-0">
                        <strong className="block text-sm">
                          {channelNames[channel]}
                        </strong>
                        <span className="block break-all text-xs text-muted-foreground">
                          {contacts[channel] || "Contato não cadastrado"}
                          {!availability[channel] &&
                            " · Integração indisponível"}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {historyError && (
              <p role="alert" className="text-sm text-muted-foreground">
                Não foi possível consultar a configuração ou o histórico de
                envio.{" "}
                <button
                  className="underline"
                  onClick={() => void loadHistory()}
                >
                  Tentar novamente
                </button>
              </p>
            )}
            {sendError && (
              <p role="alert" className="text-sm text-muted-foreground">
                {sendError}
              </p>
            )}
            {result.length > 0 && (
              <div
                role="status"
                className="grid gap-1 rounded-lg border border-border p-3 text-sm"
              >
                {result.map(({ channel, status }) => (
                  <p key={channel}>
                    <strong>{channelNames[channel]}</strong> ·{" "}
                    {statusLabels[status]}
                  </p>
                ))}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="outline"
                disabled={!preview}
                onClick={downloadPreview}
              >
                <Download /> Baixar PDF
              </Button>
              {sendError && (
                <Button
                  variant="outline"
                  disabled={sending}
                  onClick={() => void loadPreview()}
                >
                  Atualizar prévia
                </Button>
              )}
              <Button
                disabled={
                  !preview ||
                  !fingerprint ||
                  !selected.length ||
                  !receipts.length ||
                  sending ||
                  Boolean(result.length)
                }
                onClick={() => void confirmSend()}
              >
                <Send /> {sending ? "Enviando..." : "Confirmar envio"}
              </Button>
            </div>
            {history.length > 0 && (
              <details className="rounded-lg border border-border p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  Histórico de envio
                </summary>
                <ul className="mt-2 grid gap-2 text-sm">
                  {history.map((entry) => (
                    <li
                      key={entry.id}
                      className="grid gap-0.5 border-b border-border pb-2 last:border-0 last:pb-0"
                    >
                      <strong>
                        {channelNames[entry.channel]} ·{" "}
                        {statusLabels[entry.status]}
                      </strong>
                      <span className="text-xs text-muted-foreground">
                        {(entry.receipt_count ?? 0) > 0 &&
                          (entry.receipt_count === 1
                            ? "1 comprovante · "
                            : entry.receipt_count + " comprovantes · ")}
                        {entry.destination} ·{" "}
                        {new Date(entry.created_at).toLocaleString("pt-BR", {
                          timeZone: "America/Sao_Paulo",
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        ) : (
          <div className="mt-4 flex justify-end">
            <Button
              variant="outline"
              disabled={!preview}
              onClick={downloadPreview}
            >
              <Download /> Baixar PDF
            </Button>
          </div>
        )}
      </dialog>
    </>
  );
}
