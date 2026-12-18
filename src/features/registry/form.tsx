"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FinanceSelect } from "@/features/finance/forms";
import { createLeaseForecast, saveRegistry } from "./actions";
import {
  propertyHasIptu,
  registryAreas,
  registryFields,
  registryStatus,
  statusesByKind,
  type RegistryArea,
  type RegistryDetail,
  type RegistryKind,
  type RegistryOption,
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
}: {
  area: RegistryArea;
  entry?: RegistryDetail;
  options: RegistryOption[];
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
      : options.filter((item) => item.kind === relationKind && item.id !== id);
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
      {state.error && <p role="alert">{state.error}</p>}
      <div className="finance-grid">
        <Field label={party ? "Nome ou razão social" : "Código interno"}>
          <Input
            name="name"
            required
            maxLength={160}
            defaultValue={read("name", entry?.name)}
          />
        </Field>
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
        {kind === "property" &&
          relation("owner_id", "Proprietário", "owner", entry?.owner_id)}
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
        {kind !== "tenant" && (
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
        {registryFields[kind].map((item) => (
          <Field key={item.key} label={item.label}>
            <Input
              name={item.key}
              type={item.type ?? "text"}
              maxLength={item.size ?? 160}
              inputMode={item.money ? "decimal" : undefined}
              defaultValue={read(
                item.key,
                item.money
                  ? decimal(entry?.details[item.key])
                  : entry?.details[item.key],
              )}
            />
          </Field>
        ))}
      </div>
      <Field label="Observações">
        <textarea
          className="finance-textarea"
          rows={3}
          name="notes"
          maxLength={2000}
          defaultValue={read("notes", entry?.details.notes)}
        />
      </Field>
      <div className="finance-form-actions">
        <SaveButton />
      </div>
    </form>
  );
}
