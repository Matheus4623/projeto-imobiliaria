"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FinanceSelect } from "@/features/finance/forms";
import { createLeaseForecast, saveRegistry, saveRentalLink } from "./actions";
import {
  propertyHasIptu,
  openRentalEnd,
  registryAreas,
  registryFields,
  registryStatus,
  statusesByKind,
  type RegistryArea,
  type RegistryDetail,
  type RegistryKind,
  type RegistryOption,
  type RentalContextRow,
} from "./model";

function decimal(value: string | number | null | undefined) {
  if (value == null) return "";
  const digits = String(value).padStart(3, "0");
  return digits.slice(0, -2) + "," + digits.slice(-2);
}

function SaveButton({ label = "Salvar cadastro" }: { label?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Salvando…" : label}
    </Button>
  );
}

export function LeaseForecastForm({
  leaseId,
  requestId,
  month,
  rent,
  categories,
}: {
  leaseId: string;
  requestId: string;
  month: string;
  rent: string | null;
  categories: { id: string; name: string }[];
}) {
  const [state, action] = useActionState(
    createLeaseForecast.bind(null, leaseId, requestId),
    {},
  );
  return (
    <form action={action} className="finance-form" key={state.attempts ?? 0}>
      {state.error && <p role="alert">{state.error}</p>}
      <div className="finance-grid">
        <Field label="Competência do aluguel">
          <Input
            type="month"
            name="month"
            required
            defaultValue={state.values?.month ?? month}
          />
        </Field>
        <Field label="Vencimento da previsão">
          <Input
            type="date"
            name="due_on"
            required
            defaultValue={state.values?.due_on}
          />
        </Field>
        <Field label="Valor previsto (R$)">
          <Input
            name="amount"
            required
            inputMode="decimal"
            defaultValue={state.values?.amount ?? decimal(rent)}
          />
        </Field>
        <Field label="Categoria da entrada">
          <FinanceSelect
            name="category_id"
            required
            defaultValue={
              state.values?.category_id ??
              categories.find((item) => item.name === "Aluguéis")?.id ??
              ""
            }
          >
            <option value="">Selecione</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </FinanceSelect>
        </Field>
      </div>
      <div className="finance-form-actions">
        <SaveButton label="Criar previsão" />
      </div>
    </form>
  );
}

export function RegistryForm({
  area,
  entry,
  options,
  today,
  preferredOwner,
}: {
  area: RegistryArea;
  preferredOwner?: string;
  entry?: RegistryDetail;
  options: RegistryOption[];
  today: string;
}) {
  const { kind } = registryAreas[area];
  const [state, action] = useActionState(
    saveRegistry.bind(null, area, entry?.id ?? null, entry?.version ?? null),
    {},
  );
  const read = (key: string, fallback: string | null | undefined = "") =>
    state.values?.[key] ?? fallback ?? "";
  const [hasIptu, setHasIptu] = useState(propertyHasIptu(entry?.details));
  const party = kind !== "property" && kind !== "lease";
  const simple = kind === "owner" || kind === "tenant" || kind === "property";
  const primary =
    kind === "property" ? ["address", "number"] : ["whatsapp", "email"];
  const renderFields = (keys: (typeof registryFields)[RegistryKind]) =>
    keys.map((item) => (
      <Field key={item.key} label={item.label}>
        <Input
          name={item.key}
          type={item.type ?? "text"}
          maxLength={item.size ?? 160}
          defaultValue={read(
            item.key,
            item.money
              ? decimal(entry?.details[item.key])
              : entry?.details[item.key],
          )}
        />
      </Field>
    ));

  function relation(
    key: string,
    label: string,
    relationKind: RegistryKind,
    id?: string | null,
    locked = false,
  ) {
    const original = entry?.related.find((item) => item.id === id);
    const available = locked
      ? []
      : options.filter(
          (item) => item.kind === relationKind && item.id !== original?.id,
        );
    return (
      <Field label={label}>
        <FinanceSelect name={key} required defaultValue={read(key, id)}>
          <option value="">Selecione</option>
          {original && <option value={original.id}>{original.name}</option>}
          {available.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </FinanceSelect>
      </Field>
    );
  }

  return (
    <form className="finance-form" action={action} key={state.attempts ?? 0}>
      {state.error && (
        <p
          role="alert"
          className="text-sm text-destructive"
          tabIndex={-1}
          ref={(element) => {
            element?.focus();
          }}
        >
          {state.error}
        </p>
      )}
      <div className="finance-grid">
        <Field label={party ? "Nome ou razão social" : "Código interno"}>
          <Input
            name="name"
            required={kind !== "property" || Boolean(entry)}
            maxLength={160}
            placeholder={
              kind === "property" && !entry
                ? "Opcional (usa o endereço)"
                : undefined
            }
            defaultValue={read("name", entry?.name)}
          />
        </Field>
        {!simple || entry ? (
          <Field label="Situação">
            <FinanceSelect
              name="status"
              defaultValue={read(
                "status",
                entry?.status ?? statusesByKind[kind][0],
              )}
            >
              {statusesByKind[kind].map((status) => (
                <option key={status} value={status}>
                  {registryStatus[status]}
                </option>
              ))}
            </FinanceSelect>
          </Field>
        ) : (
          <input type="hidden" name="status" value={statusesByKind[kind][0]} />
        )}
        {party && (
          <Field label="CPF ou CNPJ">
            <Input
              name="document"
              inputMode="numeric"
              maxLength={22}
              defaultValue={read("document", entry?.document)}
            />
          </Field>
        )}
        {simple &&
          renderFields(
            registryFields[kind].filter((item) => primary.includes(item.key)),
          )}
        {kind === "property" &&
          relation(
            "owner_id",
            "Proprietário",
            "owner",
            entry?.owner_id ?? preferredOwner,
          )}
        {kind === "lease" && (
          <>
            {relation(
              "property_id",
              "Imóvel",
              "property",
              entry?.property_id,
              Boolean(entry),
            )}
            {relation(
              "tenant_id",
              "Inquilino",
              "tenant",
              entry?.tenant_id,
              Boolean(entry),
            )}
            <Field label="Início da vigência">
              <Input
                name="starts_on"
                type="date"
                required
                defaultValue={read("starts_on", entry?.starts_on)}
              />
            </Field>
            <Field label="Fim da vigência">
              <Input
                name="ends_on"
                type="date"
                required
                defaultValue={read("ends_on", entry?.ends_on)}
              />
            </Field>
            <Field label="Dia de vencimento">
              <Input
                name="due_day"
                type="number"
                min={1}
                max={31}
                required
                defaultValue={read("due_day", entry?.due_day?.toString())}
              />
            </Field>
          </>
        )}
        {(kind === "property" || kind === "lease") && (
          <Field label="Aluguel (R$)">
            <Input
              name="rent"
              inputMode="decimal"
              maxLength={26}
              placeholder="0,00"
              required={kind === "lease"}
              defaultValue={read("rent", decimal(entry?.rent_cents))}
            />
          </Field>
        )}
        {kind !== "tenant" && kind !== "owner" && (
          <Field
            label={
              kind === "partner"
                ? "Comissão padrão (%)"
                : "Taxa administrativa (%)"
            }
          >
            <Input
              name="fee"
              maxLength={6}
              inputMode="decimal"
              placeholder="0,00"
              defaultValue={read("fee", decimal(entry?.fee_bps))}
            />
          </Field>
        )}
        {kind === "property" && (
          <>
            <Field label="Condomínio (R$)">
              <Input
                name="condo_cents"
                inputMode="decimal"
                maxLength={26}
                defaultValue={read(
                  "condo_cents",
                  decimal(entry?.details.condo_cents),
                )}
              />
            </Field>
            <Field label="Quem paga a guia do condomínio?">
              <FinanceSelect
                name="condo_destination"
                defaultValue={read(
                  "condo_destination",
                  entry?.details.condo_destination,
                )}
              >
                <option value="">Sem condomínio / selecione</option>
                <option value="owner">Proprietário</option>
                <option value="agency">Imobiliária</option>
              </FinanceSelect>
            </Field>
            <Field label="Tem IPTU?">
              <FinanceSelect
                name="has_iptu"
                value={hasIptu ? "true" : "false"}
                onChange={(event) => setHasIptu(event.target.value === "true")}
              >
                <option value="false">Não</option>
                <option value="true">Sim</option>
              </FinanceSelect>
            </Field>
            {hasIptu && (
              <>
                <Field label="IPTU por boleto (R$)">
                  <Input
                    name="tax_cents"
                    required
                    inputMode="decimal"
                    maxLength={26}
                    defaultValue={read(
                      "tax_cents",
                      decimal(entry?.details.tax_cents),
                    )}
                  />
                </Field>
                <Field label="Quem paga a guia do IPTU?">
                  <FinanceSelect
                    name="iptu_destination"
                    required
                    defaultValue={read(
                      "iptu_destination",
                      entry?.details.iptu_destination,
                    )}
                  >
                    <option value="">Selecione</option>
                    <option value="owner">Proprietário</option>
                    <option value="agency">Imobiliária</option>
                  </FinanceSelect>
                </Field>
              </>
            )}
          </>
        )}
        {!simple &&
          renderFields(
            registryFields[kind].filter((item) => item.key !== "condo_cents"),
          )}
      </div>
      {simple && !entry && (kind === "property" || kind === "tenant") && (
        <RentalFields
          kind={kind}
          options={options}
          today={today}
          read={read}
          optional
          usePropertyRent={kind === "property"}
        />
      )}
      {simple ? (
        <details className="rounded-lg border border-border p-4">
          <summary className="cursor-pointer font-semibold text-sm">
            Dados complementares
          </summary>
          <div className="finance-grid mt-4">
            {renderFields(
              registryFields[kind].filter(
                (item) =>
                  !primary.includes(item.key) && item.key !== "condo_cents",
              ),
            )}
            {kind === "owner" && (
              <Field label="Taxa administrativa (%)">
                <Input
                  name="fee"
                  inputMode="decimal"
                  maxLength={6}
                  defaultValue={read("fee", decimal(entry?.fee_bps))}
                />
              </Field>
            )}
          </div>
          <div className="mt-3">
            <Field label="Observações">
              <textarea
                className="finance-textarea"
                rows={3}
                name="notes"
                maxLength={2000}
                defaultValue={read("notes", entry?.details.notes)}
              />
            </Field>
          </div>
        </details>
      ) : (
        <Field label="Observações">
          <textarea
            className="finance-textarea"
            rows={3}
            name="notes"
            maxLength={2000}
            defaultValue={read("notes", entry?.details.notes)}
          />
        </Field>
      )}
      <div className="finance-form-actions">
        <SaveButton />
      </div>
    </form>
  );
}

function RentalFields({
  kind,
  options,
  today,
  read,
  optional = false,
  usePropertyRent = false,
  existing,
}: {
  kind: "property" | "tenant";
  options: RegistryOption[];
  today: string;
  read: (key: string, fallback?: string | null) => string;
  optional?: boolean;
  usePropertyRent?: boolean;
  existing?: RentalContextRow;
}) {
  const [other, setOther] = useState(read("rental_other"));
  const counterpart = kind === "property" ? "tenant" : "property";
  const label = kind === "property" ? "Inquilino" : "Imóvel";
  const show = Boolean(existing || other);
  return (
    <div className="grid gap-3 rounded-lg border border-border p-4">
      {optional && (
        <div>
          <h3 className="font-semibold">Vincular aluguel</h3>
          <p className="text-sm text-muted-foreground">
            Selecione {kind === "property" ? "o inquilino" : "o imóvel"} agora
            ou faça o vínculo depois.
          </p>
        </div>
      )}
      <div className="finance-grid">
        {existing ? (
          <div className="grid gap-1">
            <span className="text-sm font-medium">{label}</span>
            <span>
              {kind === "property" ? existing.tenant : existing.property}
            </span>
          </div>
        ) : (
          <Field label={label}>
            <FinanceSelect
              name="rental_other"
              required={!optional}
              value={other}
              onChange={(event) => setOther(event.target.value)}
            >
              <option value="">
                {optional ? "Vincular depois" : "Selecione"}
              </option>
              {options
                .filter((item) => item.kind === counterpart)
                .map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
            </FinanceSelect>
          </Field>
        )}
        {show && (
          <>
            {!usePropertyRent && (
              <Field label="Valor do aluguel (R$)">
                <Input
                  name="rental_rent"
                  inputMode="decimal"
                  placeholder="Usar valor do imóvel"
                  defaultValue={read(
                    "rental_rent",
                    decimal(existing?.rent_cents),
                  )}
                />
              </Field>
            )}
            <Field label="Início do aluguel">
              <Input
                name="rental_start"
                type="date"
                required
                defaultValue={read(
                  "rental_start",
                  existing?.starts_on ?? today,
                )}
              />
            </Field>
            <Field label="Dia de vencimento">
              <Input
                name="rental_due"
                type="number"
                min={1}
                max={31}
                required
                defaultValue={read("rental_due", existing?.due_day?.toString())}
              />
            </Field>
            <Field label="Fim do aluguel (opcional)">
              <Input
                name="rental_end"
                type="date"
                defaultValue={read(
                  "rental_end",
                  existing?.ends_on === openRentalEnd ? "" : existing?.ends_on,
                )}
              />
            </Field>
          </>
        )}
      </div>
      {show && (
        <p className="text-xs text-muted-foreground">
          {kind === "tenant" &&
            !existing &&
            "O mesmo imóvel pode ter vários inquilinos. Informe o valor e o vencimento deste aluguel. "}
          O proprietário é definido pelo imóvel. Sem data final, o aluguel
          permanece vigente até que seja informado o encerramento.
        </p>
      )}
    </div>
  );
}

export function RentalLinkForm({
  kind,
  id,
  options,
  today,
  existing,
  version,
}: {
  kind: "property" | "tenant";
  id: string;
  options: RegistryOption[];
  today: string;
  existing?: RentalContextRow;
  version?: number;
}) {
  const [state, action] = useActionState(
    saveRentalLink.bind(null, {
      kind,
      id,
      leaseId: existing?.lease_id ?? undefined,
      version,
    }),
    {},
  );
  const read = (key: string, fallback?: string | null) =>
    state.values?.[key] ?? fallback ?? "";
  return (
    <form action={action} className="grid gap-3" key={state.attempts ?? 0}>
      {state.error && (
        <p role="alert" className="text-sm text-red-400">
          {state.error}
        </p>
      )}
      <RentalFields
        kind={kind}
        options={options}
        today={today}
        read={read}
        existing={existing}
      />
      <div className="finance-form-actions">
        <SaveButton label={existing ? "Salvar aluguel" : "Vincular aluguel"} />
      </div>
    </form>
  );
}
