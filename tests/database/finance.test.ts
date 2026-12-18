import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const org = randomUUID();
const otherOrg = randomUUID();
const finance = randomUUID();
const viewer = randomUUID();
const admin = randomUUID();
const outsider = randomUUID();
let optionId: string;
let otherOptionId: string;
let bankId: string;
let pixId: string;
let actualDate: string;

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid stable language sql
      as $body$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $body$;
    grant usage on schema auth to authenticated;
  `);
  const migrations = new URL("../../supabase/migrations/", import.meta.url);
  await db.exec(
    await readFile(
      new URL("20261212000100_foundation.sql", migrations),
      "utf8",
    ),
  );
  await db.query(
    "insert into public.organizations (id, slug, name) values ($1, 'teste-a', 'Organização A')",
    [org],
  );
  await db.exec(
    await readFile(new URL("20261212000200_finance.sql", migrations), "utf8"),
  );
  await db.exec(
    await readFile(new URL("20261213000100_registry.sql", migrations), "utf8"),
  );
  await db.exec(
    await readFile(
      new URL("20261213000200_lease_cash.sql", migrations),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("20261213000300_owner_expenses.sql", migrations),
      "utf8",
    ),
  );
  for (const name of [
    "20261215000100_lease_receipts.sql",
    "20261215000200_owner_rents.sql",
    "20261215000300_rent_expense_items.sql",
    "20261215000400_rent_iptu.sql",
    "20261217000100_owner_rent_subtotal.sql",
    "20261217000200_rent_expenses_paid_on_creation.sql",
    "20261217000300_rent_expense_history.sql",
    "20261217000400_rent_expense_remove.sql",
    "20261217000500_rent_expense_inline_edit.sql",
    "20261217000600_rent_receipt_without_bank.sql",
    "20261217000700_rent_receipt_reset.sql",
    "20261218000100_owner_monthly_payout.sql",
    "20261218000200_rent_due_date.sql",
  ]) {
    await db.exec(await readFile(new URL(name, migrations), "utf8"));
  }
  await db.query(
    "insert into public.organizations (id, slug, name) values ($1, 'teste-b', 'Organização B')",
    [otherOrg],
  );
  await db.query("insert into auth.users (id) values ($1), ($2), ($3), ($4)", [
    finance,
    viewer,
    admin,
    outsider,
  ]);
  await db.query(
    `
    insert into public.organization_members (organization_id, user_id, role)
    values ($1, $2, 'finance'), ($1, $3, 'viewer'), ($1, $4, 'admin'), ($5, $6, 'finance')
  `,
    [org, finance, viewer, admin, otherOrg, outsider],
  );
  const options = await db.query<{
    id: string;
    organization_id: string;
    kind: string;
  }>(
    "select id, organization_id, kind from public.finance_options where name in ('Entradas avulsas', 'Pix')",
  );
  optionId = options.rows.find(
    (row) => row.organization_id === org && row.kind === "income_category",
  )!.id;
  otherOptionId = options.rows.find(
    (row) => row.organization_id === otherOrg && row.kind === "income_category",
  )!.id;
  pixId = options.rows.find(
    (row) => row.organization_id === org && row.kind === "payment_method",
  )!.id;
  bankId = (
    await command(admin, "option_save", {
      kind: "bank_account",
      name: "Conta de teste",
    })
  ).id;
  actualDate = (
    await db.query<{ day: string }>(
      "select (now() at time zone 'America/Sao_Paulo')::date::text as day",
    )
  ).rows[0].day;
});

afterAll(() => db.close());

it("protege os vínculos imobiliários e concilia antecipação, repasse e estorno", async () => {
  async function rpc<T>(actor: string, query: string, params: unknown[]) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  }
  const write = (
    kind: string,
    data: object,
    organization = org,
    actor = finance,
  ) =>
    rpc<string>(
      actor,
      "select public.registry_write($1, $2, null, null, $3::jsonb) as result",
      [organization, kind, JSON.stringify(data)],
    );
  const owner = await write("owner", {
    name: "Proprietário Exemplo",
    status: "active",
    document: "00000000001",
    details: { pix: "ficticio@example.test" },
  });
  const tenant = await write("tenant", {
    name: "Inquilino Exemplo",
    status: "active",
  });
  const ownerExternal = await write(
    "owner",
    { name: "Cadastro externo", status: "active" },
    otherOrg,
    outsider,
  );
  await expect(
    write("property", {
      name: "Vínculo indevido",
      status: "available",
      owner_id: ownerExternal,
    }),
  ).rejects.toMatchObject({ code: "22023" });
  await expect(
    write("owner", { name: "Escrita indevida", status: "active" }, org, viewer),
  ).rejects.toMatchObject({ code: "42501" });

  const visible = await rpc<{ document?: string; details: object }>(
    viewer,
    "select public.registry_read($1, 'owner', $2, '', null, 0) as result",
    [org, owner],
  );
  expect(visible.document).toBeUndefined();
  expect(visible.details).toEqual({});

  const property = await write("property", {
    name: "IM-EX",
    status: "available",
    owner_id: owner,
  });
  const leaseTerms = {
    name: "CT-EX",
    status: "active",
    tenant_id: tenant,
    property_id: property,
    starts_on: "2027-01-01",
    ends_on: "2027-12-31",
    due_day: 10,
    rent_cents: "175000",
    fee_bps: 1000,
  };
  const lease = await write("lease", leaseTerms);
  await expect(
    write("lease", { ...leaseTerms, name: "CT-Sobreposto" }),
  ).rejects.toMatchObject({ code: "22023" });

  const key = randomUUID();
  const expected = {
    reference_month: "2027-01-01",
    expected_cents: "175000",
    due_on: "2027-01-10",
    category_id: optionId,
  };
  const forecast = (id: string, data = expected) =>
    rpc<string>(
      finance,
      "select public.lease_forecast_create($1, $2, $3, $4::jsonb) as result",
      [org, lease, id, JSON.stringify(data)],
    );
  const entry = await forecast(key);
  await expect(forecast(key)).resolves.toBe(entry);
  await expect(forecast(randomUUID())).rejects.toMatchObject({ code: "23505" });
  await expect(
    forecast(randomUUID(), { ...expected, reference_month: "2028-01-01" }),
  ).rejects.toMatchObject({ code: "22023" });
  const movements = await db.query(
    "select id from public.cash_movements where finance_entry_id = $1",
    [entry],
  );
  expect(movements.rows).toHaveLength(0);

  const receivedOn = "2025-12-20";
  const settle = (id: string, amount_cents: string, occurred_on: string) =>
    command(finance, "settle", {
      id,
      amount_cents,
      occurred_on,
      bank_account_id: bankId,
      payment_method_id: pixId,
    });
  const reverse = (id: string, movement_id: string) =>
    command(finance, "reverse", {
      id,
      movement_id,
      occurred_on: receivedOn,
      reason: "Correção de teste",
    });
  const firstMovement = async (id: string) =>
    (
      await db.query<{ id: string }>(
        "select id from public.cash_movements where finance_entry_id = $1 and reverses_id is null",
        [id],
      )
    ).rows[0].id;
  const advances = (month: string, basis: string) =>
    rpc<{ count: number; total: string }>(
      viewer,
      "select public.lease_cash_list($1, 'advance', $2, $3, null, '', 1) as result",
      [org, month, basis],
    );
  await settle(entry, "100000", receivedOn);
  const receipt = await firstMovement(entry);
  await expect(advances("2025-12-01", "cash")).resolves.toMatchObject({
    count: 1,
    total: "100000",
  });
  await expect(advances("2027-01-01", "cash")).resolves.toMatchObject({
    count: 0,
    total: "0",
  });
  await expect(advances("2027-01-01", "competence")).resolves.toMatchObject({
    count: 1,
    total: "100000",
  });

  const { id: category } = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id = $1 and name = 'Repasses aos proprietários'",
      [org],
    )
  ).rows[0];
  const terms = {
    expected_cents: "90000",
    category_id: category,
    due_on: "2025-12-22",
  };
  const payout = (
    requestId = randomUUID(),
    actor = finance,
    organization = org,
    data = terms,
  ) =>
    rpc<string>(
      actor,
      "select public.lease_payout_create($1, $2, $3, $4::jsonb) as result",
      [organization, receipt, requestId, JSON.stringify(data)],
    );
  await expect(payout(randomUUID(), viewer)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(payout(randomUUID(), outsider, otherOrg)).rejects.toMatchObject({
    code: "22023",
  });
  await expect(
    payout(randomUUID(), finance, org, { ...terms, expected_cents: "100001" }),
  ).rejects.toMatchObject({ code: "22023" });
  const payoutKey = randomUUID();
  const outgoing = await payout(payoutKey);
  await expect(payout(payoutKey)).resolves.toBe(outgoing);
  await expect(payout()).rejects.toMatchObject({ code: "23505" });
  expect(
    (
      await db.query(
        "select id from public.cash_movements where finance_entry_id = $1",
        [outgoing],
      )
    ).rows,
  ).toHaveLength(0);
  await expect(reverse(entry, receipt)).rejects.toMatchObject({
    code: "22023",
  });
  await expect(settle(outgoing, "25000", "2025-12-19")).rejects.toMatchObject({
    code: "22023",
  });
  await settle(outgoing, "25000", receivedOn);
  const summary = await rpc<{
    count: number;
    expected: string;
    settled: string;
  }>(
    viewer,
    "select public.lease_cash_list($1, 'payout', $2, 'competence', null, 'Proprietário', 1) as result",
    [org, "2027-01-01"],
  );
  expect(summary).toMatchObject({
    count: 1,
    expected: "90000",
    settled: "25000",
  });
  await reverse(outgoing, await firstMovement(outgoing));
  await command(finance, "cancel", {
    id: outgoing,
    reason: "Correção de teste",
  });
  const replacement = await payout();
  expect(replacement).not.toBe(outgoing);
  await command(finance, "cancel", {
    id: replacement,
    reason: "Correção de teste",
  });
  const expenseKey = randomUUID();
  const expenseData = {
    description: "Reforma",
    expected_cents: "50000",
    due_on: receivedOn,
    reference_month: "2025-12-01",
    category_id: category,
  };
  const registerExpense = () =>
    rpc<string>(
      finance,
      "select public.owner_expense_create($1, $2, $3, $4::jsonb) as result",
      [org, property, expenseKey, JSON.stringify(expenseData)],
    );
  const expense = await registerExpense();
  await expect(registerExpense()).resolves.toBe(expense);
  const withDiscount = { ...terms, deductions: { [expense]: "50000" } };
  await expect(
    payout(randomUUID(), finance, org, withDiscount),
  ).rejects.toMatchObject({ code: "22023" });
  await settle(expense, "50000", receivedOn);
  const expenseMovement = await firstMovement(expense);
  const discountKey = randomUUID();
  const netPayout = await payout(discountKey, finance, org, withDiscount);
  await expect(payout(discountKey, finance, org, withDiscount)).resolves.toBe(
    netPayout,
  );
  const expectedNet = await db.query<{ expected: string }>(
    "select expected_cents::text as expected from public.finance_entries where id = $1",
    [netPayout],
  );
  expect(expectedNet.rows[0].expected).toBe("40000");
  await settle(entry, "50000", "2025-11-25");
  const otherReceipt = await db.query<{ id: string }>(
    "select id from public.cash_movements where finance_entry_id = $1 and occurred_on = '2025-11-25'",
    [entry],
  );
  await expect(
    rpc<string>(
      finance,
      "select public.lease_payout_create($1, $2, $3, $4::jsonb) as result",
      [
        org,
        otherReceipt.rows[0].id,
        randomUUID(),
        JSON.stringify({ ...withDiscount, expected_cents: "50000" }),
      ],
    ),
  ).rejects.toMatchObject({
    code: "22023",
    message: "O desconto ultrapassa o saldo pago e disponível da despesa.",
  });
  await expect(
    rpc<string>(
      finance,
      "select public.owner_rent_remove_expense($1, $2, '2025-12-01', $3) as result",
      [org, owner, expense],
    ),
  ).rejects.toMatchObject({ code: "22023" });
  await expect(
    rpc<string>(
      finance,
      "select public.owner_rent_edit_expense($1, $2, '2025-12-01', $3, $4::jsonb) as result",
      [
        org,
        owner,
        expense,
        JSON.stringify({
          description: "Reforma",
          expected_cents: "51000",
          previous_description: "Reforma",
          previous_expected: "50000",
          previous_paid: "50000",
        }),
      ],
    ),
  ).rejects.toMatchObject({ code: "22023" });
  await expect(reverse(expense, expenseMovement)).rejects.toMatchObject({
    code: "22023",
  });
  await settle(netPayout, "40000", receivedOn);
  const receivedVersion = (
    await db.query<{ version: number }>(
      "select version from public.finance_entries where id = $1",
      [entry],
    )
  ).rows[0].version;
  await expect(
    rpc<string>(
      finance,
      "select public.owner_rent_reset_receipt($1, $2, $3, '2027-01-01', $4, 0) as result",
      [org, owner, lease, receivedVersion],
    ),
  ).rejects.toMatchObject({
    code: "22023",
    message:
      "Existe um repasse já pago. Estorne o repasse antes de retornar o aluguel a pendente.",
  });
  await reverse(netPayout, await firstMovement(netPayout));
  await command(finance, "cancel", {
    id: netPayout,
    reason: "Correção de teste",
  });
  const fullyOffset = await payout(randomUUID(), finance, org, {
    ...withDiscount,
    expected_cents: "50000",
  });
  const netZero = await db.query<{ expected: string; status: string }>(
    "select expected_cents::text as expected, status from public.finance_entry_status where id = $1",
    [fullyOffset],
  );
  expect(netZero.rows[0]).toEqual({ expected: "0", status: "completed" });
  expect(
    (
      await db.query(
        "select id from public.cash_movements where finance_entry_id = $1",
        [fullyOffset],
      )
    ).rows,
  ).toHaveLength(0);
  await command(finance, "cancel", {
    id: fullyOffset,
    reason: "Correção de teste",
  });
  await reverse(expense, expenseMovement);
  await reverse(entry, receipt);
  await expect(advances("2025-12-01", "cash")).resolves.toMatchObject({
    count: 1,
    total: "0",
  });
  await expect(payout()).rejects.toMatchObject({ code: "22023" });
});

async function command(
  actor: string,
  action: string,
  data: object,
  key = randomUUID(),
  organization = org,
) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
      actor,
    ]);
    return (
      await tx.query<{ result: { id: string } }>(
        "select public.finance_write($1, $2, $3, $4::jsonb) as result",
        [organization, key, action, JSON.stringify(data)],
      )
    ).rows[0].result;
  });
}

async function asViewer<T>(query: string, params: unknown[]) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role authenticated");
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
      viewer,
    ]);
    return (await tx.query<{ result: T }>(query, params)).rows[0].result;
  });
}

const preview = (description: string, categoryId = optionId) => ({
  direction: "inflow",
  description,
  expected_cents: "10000",
  category_id: categoryId,
  due_on: "2099-12-31",
  reference_month: "2026-12-01",
  counterparty: "Pessoa de teste",
});

const settlement = (id: string, amount: string) => ({
  id,
  amount_cents: amount,
  occurred_on: actualDate,
  payment_method_id: pixId,
  bank_account_id: bankId,
});

describe("financeiro transacional", () => {
  it("cria uma previsão idempotente, consulta-a em contas a receber e mantém o caixa intacto", async () => {
    const key = randomUUID();
    const first = await command(
      finance,
      "create",
      preview("Previsão sem caixa"),
      key,
    );
    expect(
      await command(finance, "create", preview("Previsão sem caixa"), key),
    ).toEqual(first);
    await expect(
      command(finance, "create", preview("Alteração indevida"), key),
    ).rejects.toMatchObject({ code: "GSI02" });
    const list = await asViewer<{
      rows: Array<{ id: string }>;
      totals: { pending: string };
    }>(
      "select public.finance_list($1, 'inflow', true, null, $2, null, null, 1) as result",
      [org, "Previsão sem caixa"],
    );
    expect(list.rows.map((row) => row.id)).toEqual([first.id]);
    expect(list.totals.pending).toBe("10000");
    const cash = await db.query(
      "select id from public.cash_movements where finance_entry_id = $1",
      [first.id],
    );
    expect(cash.rows).toEqual([]);
  });

  it("soma baixas parciais, recusa extrapolação e preserva o histórico de estorno", async () => {
    const { id } = await command(
      finance,
      "create",
      preview("Baixas e estorno"),
    );
    const key = randomUUID();
    await command(finance, "settle", settlement(id, "4000"), key);
    await command(finance, "settle", settlement(id, "4000"), key);
    await expect(
      command(finance, "settle", settlement(id, "6001")),
    ).rejects.toMatchObject({ code: "22023" });
    await expect(
      command(finance, "cancel", { id, reason: "Operação de teste" }),
    ).rejects.toMatchObject({ code: "22023" });
    await command(finance, "settle", settlement(id, "6000"));
    const first = (
      await db.query<{ id: string }>(
        "select id from public.cash_movements where idempotency_key = $1",
        [key],
      )
    ).rows[0];
    const reversal = {
      id,
      movement_id: first.id,
      occurred_on: actualDate,
      reason: "Devolução fictícia",
    };
    await command(finance, "reverse", reversal);
    await expect(command(finance, "reverse", reversal)).rejects.toMatchObject({
      code: "22023",
    });

    const detail = await asViewer<{
      entry: { settled: string; status: string };
      movements: { direction: string; reverses_id: string | null }[];
    }>("select public.finance_detail($1, $2) as result", [org, id]);
    expect(detail.entry).toMatchObject({ settled: "6000", status: "partial" });
    expect(detail.movements).toHaveLength(3);
    expect(detail.movements).toContainEqual(
      expect.objectContaining({ direction: "outflow", reverses_id: first.id }),
    );
    const cash = await asViewer<{
      series: { inflow: string; outflow: string }[];
    }>("select public.dashboard_cash_summary($1, $2) as result", [
      org,
      actualDate.slice(0, 7) + "-01",
    ]);
    expect(cash.series.at(-1)).toMatchObject({
      inflow: "10000",
      outflow: "4000",
    });
  });

  it("restringe escrita e referências cruzadas e oculta lançamentos de outra organização", async () => {
    await expect(
      command(viewer, "create", preview("Bloqueado")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      command(outsider, "create", preview("Bloqueado por organização")),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      command(
        finance,
        "create",
        preview("Categoria de outra organização", otherOptionId),
      ),
    ).rejects.toMatchObject({ code: "22023" });
    await expect(
      command(finance, "option_save", {
        kind: "bank_account",
        name: "Bloqueado por perfil",
      }),
    ).rejects.toMatchObject({ code: "42501" });
    const { id } = await command(
      outsider,
      "create",
      preview("Exclusivo da organização B", otherOptionId),
      randomUUID(),
      otherOrg,
    );
    expect(
      await asViewer("select public.finance_detail($1, $2) as result", [
        otherOrg,
        id,
      ]),
    ).toBeNull();
  });

  it("protege contra edições antigas e registra o motivo de um cancelamento", async () => {
    const { id } = await command(finance, "create", preview("Versão original"));
    const changes = { ...preview("Versão atualizada"), id, version: 1 };
    await command(finance, "edit", changes);
    await expect(
      command(finance, "edit", {
        ...changes,
        description: "Versão desatualizada",
      }),
    ).rejects.toMatchObject({ code: "GSI01" });
    await expect(
      command(finance, "cancel", { id, reason: "" }),
    ).rejects.toMatchObject({ code: "22023" });
    await command(finance, "cancel", { id, reason: "Lançamento duplicado" });
    const audit = await db.query(
      "select payload->>'reason' as reason from public.finance_commands where payload->>'id' = $1 and action = 'cancel'",
      [id],
    );
    expect(audit.rows).toEqual([{ reason: "Lançamento duplicado" }]);
    const detail = await asViewer<{ entry: { status: string } }>(
      "select public.finance_detail($1, $2) as result",
      [org, id],
    );
    expect(detail.entry.status).toBe("cancelled");
  });

  it("gera previsões recorrentes uma vez por mês, ajusta fevereiro e respeita a pausa", async () => {
    const category = (
      await db.query<{ id: string }>(
        "select id from public.finance_options where organization_id = $1 and name = 'Despesas fixas Gran Sul'",
        [org],
      )
    ).rows[0].id;
    const { id } = await command(finance, "recurring_save", {
      description: "Despesa recorrente fictícia",
      expected_cents: "25000",
      category_id: category,
      start_month: "2090-01-01",
      end_month: "2091-03-01",
      interval_months: 1,
      due_day: 31,
    });
    const occurrences = (
      await db.query<{ due_on: string; settled_cents: string }>(
        "select due_on::text, settled_cents::text from public.finance_entries where recurring_id = $1 order by due_on",
        [id],
      )
    ).rows;
    expect(occurrences).toHaveLength(12);
    expect(occurrences[1]).toEqual({
      due_on: "2090-02-28",
      settled_cents: "0",
    });
    expect(
      await command(finance, "recurring_generate", { month: "2090-02-01" }),
    ).toEqual({ count: 0 });
    expect(
      await command(finance, "recurring_generate", { month: "2091-01-01" }),
    ).toEqual({ count: 1 });
    await command(finance, "recurring_toggle", {
      id,
      version: 1,
      active: false,
    });
    expect(
      await command(finance, "recurring_generate", { month: "2091-02-01" }),
    ).toEqual({ count: 0 });
    const cash = await db.query(
      "select m.id from public.cash_movements m join public.finance_entries e on e.id = m.finance_entry_id where e.recurring_id = $1",
      [id],
    );
    expect(cash.rows).toEqual([]);
  });
});

it("lança aluguel por proprietário, congela a taxa do imóvel e atribui cada despesa uma vez", async () => {
  async function rpc<T>(actor: string, query: string, params: unknown[]) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  }
  const write = (kind: string, data: object) =>
    rpc<string>(
      finance,
      "select public.registry_write($1, $2, null, null, $3::jsonb) as result",
      [org, kind, JSON.stringify(data)],
    );
  const owner = await write("owner", {
    name: "Dona das locações",
    status: "active",
    fee_bps: 2300,
  });
  const tenant = await write("tenant", {
    name: "Inquilino um",
    status: "active",
  });
  const property = await write("property", {
    name: "IM-POR-PROPRIETARIO",
    status: "available",
    owner_id: owner,
    fee_bps: 1000,
    details: { address: "Rua de teste", number: "31" },
  });
  const lease = (
    name: string,
    tenantId: string,
    start: string,
    end: string,
    rent: string,
  ) =>
    write("lease", {
      name,
      status: "active",
      property_id: property,
      tenant_id: tenantId,
      fee_bps: 1200,
      rent_cents: rent,
      starts_on: start,
      ends_on: end,
      due_day: 10,
    });
  const first = await lease(
    "CT-POR-PROPRIETARIO-1",
    tenant,
    "2025-01-01",
    "2025-01-15",
    "200000",
  );

  const read = (month = "2025-01-01", actor = finance) =>
    rpc<{
      count: number;
      subtotal: string;
      paid: string;
      expenses: string;
      unallocated: string;
      rows: {
        lease_id: string;
        rent: string;
        subtotal: string;
        expenses: string;
        administration_bps: number;
        paid: string;
        address: string;
        due_on: string;
      }[];
    } | null>(
      actor,
      "select public.owner_rent_detail($1, $2, $3, 1, 1) as result",
      [org, owner, month],
    );
  expect(await read("2025-01-01", outsider)).toBeNull();
  expect(await read("2025-01-01", viewer)).toMatchObject({
    count: 1,
    subtotal: "180000",
    paid: "0",
    rows: [expect.objectContaining({ lease_id: first, due_on: "2025-01-10" })],
  });

  const receipt = (
    key: string,
    version = 0,
    user = finance,
    amount = "90000",
  ) =>
    rpc<string>(
      user,
      "select public.owner_rent_receive($1, $2, $3, '2025-01-01', $4, $5::jsonb) as result",
      [
        org,
        owner,
        first,
        key,
        JSON.stringify({
          version,
          amount_cents: amount,
          occurred_on: "2025-01-10",
        }),
      ],
    );

  await expect(receipt(randomUUID(), 0, viewer)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(
    receipt(randomUUID(), 0, finance, "200001"),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await read()).toMatchObject({ paid: "0", count: 1 });
  const forecastsAfterFailure = await db.query(
    "select entry_id from public.lease_forecasts where lease_id = $1",
    [first],
  );
  expect(forecastsAfterFailure.rows).toHaveLength(0);

  const key = randomUUID();
  const entry = await receipt(key);
  expect(await receipt(key)).toBe(entry);
  await expect(receipt(randomUUID())).rejects.toMatchObject({ code: "GSI01" });
  await expect(receipt(key, 0, finance, "10000")).rejects.toMatchObject({
    code: "GSI02",
  });
  const history = await db.query(
    "select id from public.cash_movements where finance_entry_id = $1",
    [entry],
  );
  expect(history.rows).toHaveLength(1);
  expect(await read()).toMatchObject({ subtotal: "180000", paid: "90000" });
  await db.query("update public.registry_records set due_day=20 where id=$1", [
    first,
  ]);
  expect(await read()).toMatchObject({
    rows: [expect.objectContaining({ lease_id: first, due_on: "2025-01-10" })],
  });
  const unclassifiedReceipt = await db.query<{ bank: string; method: string }>(
    "select b.name as bank, pm.name as method from public.cash_movements m join public.finance_options b on (b.organization_id, b.id) = (m.organization_id, m.bank_account_id) join public.finance_options pm on (pm.organization_id, pm.id) = (m.organization_id, m.payment_method_id) where m.finance_entry_id = $1",
    [entry],
  );
  expect(unclassifiedReceipt.rows).toEqual([
    {
      bank: "Não informada (recebimento de aluguel)",
      method: "Não informado (recebimento de aluguel)",
    },
  ]);
  const financeOptions = await rpc<{ name: string }[]>(
    viewer,
    "select public.finance_options_list($1) as result",
    [org],
  );
  expect(
    financeOptions.some((option) =>
      option.name.includes("(recebimento de aluguel)"),
    ),
  ).toBe(false);

  const expenseCategory = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id = $1 and name = 'Despesas avulsas'",
      [org],
    )
  ).rows[0].id;
  const createExpense = (month: string, amount: string) =>
    rpc<string>(
      finance,
      "select public.owner_expense_create($1, $2, $3, $4::jsonb) as result",
      [
        org,
        property,
        randomUUID(),
        JSON.stringify({
          description: "Manutenção do imóvel",
          category_id: expenseCategory,
          expected_cents: amount,
          due_on: month,
          reference_month: month,
        }),
      ],
    );
  const expense = await createExpense("2025-01-01", "15000");
  const otherMonth = await createExpense("2025-02-01", "7000");
  expect(await read()).toMatchObject({ expenses: "0" });
  await command(finance, "settle", settlement(expense, "15000"));
  await command(finance, "settle", settlement(otherMonth, "7000"));
  expect(await read()).toMatchObject({
    subtotal: "165000",
    expenses: "15000",
    paid: "90000",
    rows: [
      expect.objectContaining({
        lease_id: first,
        address: "Rua de teste, 31",
        administration_bps: 1000,
      }),
    ],
  });

  const secondTenant = await write("tenant", {
    name: "Inquilino dois",
    status: "active",
  });
  const second = await lease(
    "CT-POR-PROPRIETARIO-2",
    secondTenant,
    "2025-01-16",
    "2025-01-31",
    "100000",
  );
  expect(await read()).toMatchObject({
    count: 2,
    subtotal: "270000",
    expenses: "0",
    unallocated: "15000",
  });
  const assign = (candidate: string, actor = finance) =>
    rpc<null>(
      actor,
      "select public.owner_rent_allocate_expense($1, $2, '2025-01-01', $3, $4) as result",
      [org, owner, expense, candidate],
    );
  await expect(assign(first, viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(assign(randomUUID())).rejects.toMatchObject({ code: "22023" });
  await assign(first);
  await assign(first);
  expect(await read()).toMatchObject({
    subtotal: "255000",
    paid: "90000",
    expenses: "15000",
    unallocated: "0",
    rows: expect.arrayContaining([
      expect.objectContaining({
        lease_id: first,
        subtotal: "165000",
        expenses: "15000",
      }),
      expect.objectContaining({
        lease_id: second,
        subtotal: "90000",
        expenses: "0",
      }),
    ]),
  });
  await assign(second);
  expect(await read()).toMatchObject({
    subtotal: "255000",
    rows: expect.arrayContaining([
      expect.objectContaining({ lease_id: first, expenses: "0" }),
      expect.objectContaining({ lease_id: second, expenses: "15000" }),
    ]),
  });
  expect(
    (
      await db.query(
        "select id from public.owner_rent_expense_allocations where expense_entry_id = $1",
        [expense],
      )
    ).rows,
  ).toHaveLength(2);
  expect(await read("2025-02-01")).toMatchObject({
    subtotal: "0",
    paid: "0",
    expenses: "0",
    unallocated: "7000",
  });

  await db.query(
    "update public.registry_records set fee_bps = 1500 where id = $1",
    [property],
  );
  expect(await read()).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({ lease_id: first, administration_bps: 1000 }),
      expect.objectContaining({ lease_id: second, administration_bps: 1500 }),
    ]),
  });

  const beforeIptu = await read();
  expect(beforeIptu).toMatchObject({
    iptu_received: "0",
    rows: expect.arrayContaining([
      expect.objectContaining({ lease_id: first, iptu: "0" }),
    ]),
  });

  const items = [
    {
      request_id: "00000000-0000-4000-8000-000000007001",
      description: "Reparo elétrico",
      expected_cents: "3500",
      category_id: expenseCategory,
    },
    {
      request_id: "00000000-0000-4000-8000-000000007002",
      description: "Troca de fechadura",
      expected_cents: "5000",
      category_id: expenseCategory,
    },
  ];
  const batch = (input = items, actor = finance, leaseId = first) =>
    rpc<string[]>(
      actor,
      "select public.owner_rent_add_expenses($1, $2, $3, '2025-01-01', $4::jsonb) as result",
      [org, owner, leaseId, JSON.stringify(input)],
    );
  await expect(batch(items, viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(
    batch([items[0], { ...items[1], category_id: randomUUID() }]),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await read()).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({ lease_id: first, expense_items: [] }),
    ]),
  });
  const batchIds = await batch();
  expect(batchIds).toHaveLength(2);
  expect(await batch()).toEqual(batchIds);
  await expect(batch(items, finance, second)).rejects.toMatchObject({
    code: "GSI02",
  });
  expect(await read()).toMatchObject({
    expenses: "23500",
    subtotal: "241500",
    rows: expect.arrayContaining([
      expect.objectContaining({
        lease_id: first,
        expenses: "8500",
        expense_items: expect.arrayContaining([
          expect.objectContaining({
            description: "Reparo elétrico",
            expected: "3500",
            amount: "3500",
          }),
          expect.objectContaining({
            description: "Troca de fechadura",
            expected: "5000",
            amount: "5000",
          }),
        ]),
      }),
    ]),
  });
  const expensePayments = await db.query<{
    id: string;
    amount: string;
    occurred_on: string;
    direction: string;
    bank: string;
    method: string;
  }>(
    "select m.id, m.amount_cents::text as amount, m.occurred_on::text, m.direction, b.name as bank, pm.name as method from public.cash_movements m join public.finance_options b on (b.organization_id, b.id) = (m.organization_id, m.bank_account_id) join public.finance_options pm on (pm.organization_id, pm.id) = (m.organization_id, m.payment_method_id) where m.finance_entry_id = any($1::uuid[]) order by m.amount_cents",
    [batchIds],
  );
  expect(expensePayments.rows).toMatchObject([
    {
      amount: "3500",
      occurred_on: actualDate,
      direction: "outflow",
      bank: "Não informada (despesa de aluguel)",
      method: "Não informado (despesa de aluguel)",
    },
    { amount: "5000", occurred_on: actualDate, direction: "outflow" },
  ]);
  await expect(
    command(finance, "settle", settlement(batchIds[0], "3500")),
  ).rejects.toMatchObject({ code: "22023" });

  await db.query(
    "update public.registry_records set details = details || $2::jsonb where id = $1",
    [
      property,
      JSON.stringify({
        has_iptu: "true",
        tax_cents: "7500",
        iptu_destination: "owner",
      }),
    ],
  );
  await db.query(
    "update public.registry_records set details = jsonb_set(details, '{iptu_destination}', to_jsonb('agency'::text)) where id = $1",
    [property],
  );
  expect(await read()).toMatchObject({
    subtotal: "234000",
    rows: expect.arrayContaining([
      expect.objectContaining({ lease_id: first, subtotal: "164000" }),
      expect.objectContaining({ lease_id: second, subtotal: "70000" }),
    ]),
  });
  const ownerList = (month: string) =>
    rpc<{ rows: { id: string; subtotal: string }[] }>(
      finance,
      "select public.owner_rent_list($1, $2, $3, 1) as result",
      [org, month, "Dona das locações"],
    );
  expect(await ownerList("2025-01-01")).toMatchObject({
    rows: [{ id: owner, subtotal: "234000" }],
  });
  await db.query(
    "update public.registry_records set details = jsonb_set(details, '{iptu_destination}', to_jsonb('owner'::text)) where id = $1",
    [property],
  );
  expect(await read()).toMatchObject({ subtotal: "241500" });

  type Boleto = {
    rent_entry: string | null;
    iptu_entry: string;
    iptu_payout_entry: string | null;
    iptu_settlement_key: string;
  };
  const boleto = (
    leaseId: string,
    month: string,
    key: string,
    values: object,
    actor = finance,
  ) =>
    rpc<Boleto>(
      actor,
      "select public.owner_rent_receive_boleto($1, $2, $3, $4, $5, $6::jsonb) as result",
      [
        org,
        owner,
        leaseId,
        month,
        key,
        JSON.stringify({
          occurred_on: "2025-01-19",
          amount_cents: "50000",
          iptu_cents: "7500",
          version: 2,
          iptu_version: 0,
          iptu_expected: "7500",
          ...values,
        }),
      ],
    );
  const receiptKey = randomUUID();
  await expect(
    boleto(first, "2025-01-01", randomUUID(), {}, viewer),
  ).rejects.toMatchObject({ code: "42501" });
  await expect(
    boleto(first, "2025-01-01", randomUUID(), { iptu_cents: "7501" }),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await read()).toMatchObject({
    paid: "90000",
    iptu_received: "0",
    iptu_payout: "0",
  });
  const combined = await boleto(first, "2025-01-01", receiptKey, {});
  expect(await boleto(first, "2025-01-01", receiptKey, {})).toEqual(combined);
  await expect(
    boleto(first, "2025-01-01", receiptKey, { iptu_cents: "7000" }),
  ).rejects.toMatchObject({ code: "GSI02" });
  await expect(
    boleto(second, "2025-01-01", randomUUID(), { amount_cents: "0" }),
  ).rejects.toMatchObject({ code: "GSI01" });
  expect(combined.rent_entry).toBe(entry);
  expect(combined.iptu_payout_entry).toBeNull();
  const boletoMetadata = await db.query<{ bank: string; method: string }>(
    "select b.name as bank, pm.name as method from public.cash_movements m join public.finance_options b on (b.organization_id, b.id) = (m.organization_id, m.bank_account_id) join public.finance_options pm on (pm.organization_id, pm.id) = (m.organization_id, m.payment_method_id) where m.finance_entry_id = any($1::uuid[])",
    [[combined.rent_entry, combined.iptu_entry]],
  );
  expect(boletoMetadata.rows).toHaveLength(3);
  expect(
    boletoMetadata.rows.every(
      (row) =>
        row.bank === "Não informada (recebimento de aluguel)" &&
        row.method === "Não informado (recebimento de aluguel)",
    ),
  ).toBe(true);
  expect(await read()).toMatchObject({
    paid: "140000",
    iptu_received: "7500",
    iptu_payout: "7500",
    rows: expect.arrayContaining([
      expect.objectContaining({
        lease_id: first,
        administration_bps: 1000,
        iptu: "7500",
        iptu_received: "7500",
        iptu_destination: "owner",
        subtotal: "171500",
      }),
      expect.objectContaining({
        lease_id: second,
        iptu: "0",
        iptu_other_lease: true,
      }),
    ]),
  });
  const movement = (
    await db.query<{ id: string }>(
      "select id from public.cash_movements where idempotency_key = $1",
      [combined.iptu_settlement_key],
    )
  ).rows[0];
  const reversal = {
    id: combined.iptu_entry,
    movement_id: movement.id,
    occurred_on: actualDate,
    reason: "Estorno de teste",
  };
  await command(finance, "reverse", reversal);
  expect(await read()).toMatchObject({
    paid: "140000",
    iptu_received: "0",
    iptu_payout: "0",
  });

  await db.query(
    "update public.registry_records set details = jsonb_set(details, '{iptu_destination}', to_jsonb('agency'::text)) where id = $1",
    [property],
  );
  const third = await lease(
    "CT-POR-PROPRIETARIO-3",
    tenant,
    "2025-02-01",
    "2025-02-28",
    "200000",
  );
  await db.query("update public.registry_records set due_day=31 where id=$1", [
    third,
  ]);
  expect(await read("2025-02-01")).toMatchObject({
    rows: [expect.objectContaining({ lease_id: third, due_on: "2025-02-28" })],
  });
  // O proprietário anterior mantém seu destino histórico, e fevereiro deduz o IPTU fixo.
  expect(await read()).toMatchObject({ subtotal: "241500" });
  expect(await read("2025-02-01")).toMatchObject({
    subtotal: "155500",
    paid: "0",
    expenses: "7000",
  });
  const iptuCategory = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id = $1 and kind = 'expense_category' and name = 'IPTU'",
      [org],
    )
  ).rows[0].id;
  const legacyIptu = await rpc<string>(
    finance,
    "select public.owner_expense_create($1, $2, $3, $4::jsonb) as result",
    [
      org,
      property,
      randomUUID(),
      JSON.stringify({
        description: "IPTU já pago",
        category_id: iptuCategory,
        expected_cents: "3000",
        due_on: "2025-02-01",
        reference_month: "2025-02-01",
      }),
    ],
  );
  await command(finance, "settle", settlement(legacyIptu, "3000"));
  expect(await read("2025-02-01")).toMatchObject({
    subtotal: "155500",
    expenses: "10000",
  });
  const agency = await boleto(third, "2025-02-01", randomUUID(), {
    amount_cents: "0",
  });
  expect(agency.rent_entry).toBeNull();
  expect(agency.iptu_payout_entry).toBeNull();
  expect(await read("2025-02-01")).toMatchObject({
    subtotal: "155500",
    paid: "0",
    iptu_received: "7500",
    iptu_payout: "0",
    rows: [
      expect.objectContaining({
        lease_id: third,
        iptu_destination: "agency",
        iptu_received: "7500",
        subtotal: "155500",
      }),
    ],
  });
  await command(finance, "reverse", {
    id: batchIds[0],
    movement_id: expensePayments.rows[0].id,
    occurred_on: actualDate,
    reason: "Correção de despesa",
  });
  expect(await batch()).toEqual(batchIds);
  expect(await read()).toMatchObject({ subtotal: "245000", expenses: "20000" });
  const expenseHistory = (
    month: string,
    actor = viewer,
    propertyFilter: string | null = null,
  ) =>
    rpc<{
      count: number;
      paid: string;
      rows: {
        entry_id: string;
        description: string;
        category: string;
        settled_cents: string;
      }[];
    }>(
      actor,
      "select public.owner_rent_expense_list($1, $2, $3, $4, '', 1) as result",
      [org, owner, month, propertyFilter],
    );
  expect(await expenseHistory("2025-01-01")).toMatchObject({
    count: 3,
    paid: "20000",
    rows: expect.arrayContaining([
      expect.objectContaining({ entry_id: expense, settled_cents: "15000" }),
      expect.objectContaining({ entry_id: batchIds[0], settled_cents: "0" }),
      expect.objectContaining({
        entry_id: batchIds[1],
        settled_cents: "5000",
        category: "Despesas avulsas",
      }),
    ]),
  });
  expect(await expenseHistory("2025-02-01", viewer, property)).toMatchObject({
    count: 2,
    paid: "10000",
  });
  expect(
    await expenseHistory("2025-01-01", viewer, randomUUID()),
  ).toMatchObject({
    count: 0,
  });
  await expect(expenseHistory("2025-01-01", outsider)).rejects.toMatchObject({
    code: "42501",
  });
  const withoutCategory = [
    {
      request_id: randomUUID(),
      description: "Despesa para excluir",
      expected_cents: "3000",
    },
  ];
  const addWithoutCategory = () =>
    rpc<string[]>(
      finance,
      "select public.owner_rent_add_expenses($1, $2, $3, '2025-01-01', $4::jsonb) as result",
      [org, owner, first, JSON.stringify(withoutCategory)],
    );
  const [removable] = await addWithoutCategory();
  expect(await addWithoutCategory()).toEqual([removable]);
  expect(await read()).toMatchObject({ subtotal: "242000", expenses: "23000" });
  expect(await expenseHistory("2025-01-01")).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: removable,
        category: "Despesas avulsas",
        settled_cents: "3000",
      }),
    ]),
  });
  const remove = (actor = finance, month = "2025-01-01") =>
    rpc<string>(
      actor,
      "select public.owner_rent_remove_expense($1, $2, $3, $4) as result",
      [org, owner, month, removable],
    );
  await expect(remove(viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(remove(finance, "2025-02-01")).rejects.toMatchObject({
    code: "P0002",
  });
  expect(await remove()).toBe(removable);
  expect(await remove()).toBe(removable);
  expect(await addWithoutCategory()).toEqual([removable]);
  expect(await read()).toMatchObject({ subtotal: "245000", expenses: "20000" });
  expect(await expenseHistory("2025-01-01")).toMatchObject({
    count: 4,
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: removable,
        status: "cancelled",
        settled_cents: "0",
      }),
    ]),
  });
  const removedMovements = await db.query<{
    direction: string;
    amount: string;
    reverses_id: string | null;
  }>(
    "select direction, amount_cents::text as amount, reverses_id from public.cash_movements where finance_entry_id = $1 order by reverses_id nulls first",
    [removable],
  );
  expect(removedMovements.rows).toMatchObject([
    { direction: "outflow", amount: "3000", reverses_id: null },
    { direction: "inflow", amount: "3000", reverses_id: expect.any(String) },
  ]);
  const edit = (data: object, actor = finance) =>
    rpc<string>(
      actor,
      "select public.owner_rent_edit_expense($1, $2, '2025-01-01', $3, $4::jsonb) as result",
      [org, owner, batchIds[1], JSON.stringify(data)],
    );
  const increase = {
    description: "Troca de fechadura revisada",
    expected_cents: "6000",
    previous_description: "Troca de fechadura",
    previous_expected: "5000",
    previous_paid: "5000",
  };
  await expect(edit(increase, viewer)).rejects.toMatchObject({ code: "42501" });
  expect(await edit(increase)).toBe(batchIds[1]);
  expect(await edit(increase)).toBe(batchIds[1]);
  expect(await read()).toMatchObject({ subtotal: "244000", expenses: "21000" });
  await expect(
    edit({ ...increase, expected_cents: "7000" }),
  ).rejects.toMatchObject({ code: "GSI01" });
  const decrease = {
    description: "Troca de fechadura corrigida",
    expected_cents: "4000",
    previous_description: "Troca de fechadura revisada",
    previous_expected: "6000",
    previous_paid: "6000",
  };
  expect(await edit(decrease)).toBe(batchIds[1]);
  expect(await read()).toMatchObject({ subtotal: "246000", expenses: "19000" });
  expect(await expenseHistory("2025-01-01")).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: batchIds[1],
        description: "Troca de fechadura corrigida",
        settled_cents: "4000",
        status: "completed",
      }),
    ]),
  });
  const correctedCash = await db.query<{ total: string }>(
    "select sum(case when direction = 'outflow' then amount_cents else -amount_cents end)::text as total from public.cash_movements where finance_entry_id = $1",
    [batchIds[1]],
  );
  expect(correctedCash.rows[0].total).toBe("4000");
  const getReceiptVersions = async () => {
    const rows = (
      await db.query<{ id: string; version: number }>(
        "select id, version from public.finance_entries where id = any($1::uuid[])",
        [[entry, combined.iptu_entry]],
      )
    ).rows;
    return {
      rent: rows.find((row) => row.id === entry)!.version,
      iptu: rows.find((row) => row.id === combined.iptu_entry)!.version,
    };
  };
  const previousVersions = await getReceiptVersions();
  const taxAgain = await boleto(first, "2025-01-01", randomUUID(), {
    amount_cents: "0",
    version: previousVersions.rent,
    iptu_version: previousVersions.iptu,
  });
  expect(taxAgain.iptu_payout_entry).toBeNull();
  const versions = await getReceiptVersions();
  const reset = (
    actor = finance,
    rentVersion = versions.rent,
    iptuVersion = versions.iptu,
  ) =>
    rpc<string>(
      actor,
      "select public.owner_rent_reset_receipt($1, $2, $3, '2025-01-01', $4, $5) as result",
      [org, owner, first, rentVersion, iptuVersion],
    );
  await expect(reset(viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(reset(finance, versions.rent - 1)).rejects.toMatchObject({
    code: "GSI01",
  });
  expect(await reset()).toBe(first);
  expect(await reset()).toBe(first);
  expect(await read()).toMatchObject({
    subtotal: "246000",
    expenses: "19000",
    paid: "0",
    iptu_received: "0",
    iptu_payout: "0",
    rows: expect.arrayContaining([
      expect.objectContaining({
        lease_id: first,
        paid: "0",
        iptu_received: "0",
      }),
    ]),
  });
  expect(await read("2025-02-01")).toMatchObject({ iptu_received: "7500" });
  const newVersions = await getReceiptVersions();
  await boleto(first, "2025-01-01", randomUUID(), {
    amount_cents: "200000",
    version: newVersions.rent,
    iptu_version: newVersions.iptu,
  });
  expect(await read()).toMatchObject({ paid: "200000", iptu_received: "7500" });
  await expect(reset()).rejects.toMatchObject({ code: "GSI01" });

  const payoutStatus = () =>
    rpc<{
      leases: number;
      pending: number;
      subtotal: string;
      iptu: string;
      suggested: string;
      active: unknown;
    }>(
      viewer,
      "select public.owner_monthly_payout_status($1,$2,'2025-01-01') as result",
      [org, owner],
    );
  const register = (request: string, data: object, actor = finance) =>
    rpc<string>(
      actor,
      "select public.owner_monthly_payout_register($1,$2,'2025-01-01',$3,$4::jsonb) as result",
      [org, owner, request, JSON.stringify(data)],
    );
  expect(await payoutStatus()).toMatchObject({
    leases: 2,
    pending: 1,
    subtotal: "246000",
    iptu: "7500",
    suggested: "253500",
  });
  const payoutValues = {
    paid_on: actualDate,
    amount_cents: "250000",
    subtotal: "246000",
    iptu: "7500",
  };
  await expect(register(randomUUID(), payoutValues)).rejects.toMatchObject({
    code: "22023",
  });
  const secondReceipt = await rpc<string>(
    finance,
    "select public.owner_rent_receive($1,$2,$3,'2025-01-01',$4,$5::jsonb) as result",
    [
      org,
      owner,
      second,
      randomUUID(),
      JSON.stringify({
        version: 0,
        amount_cents: "100000",
        occurred_on: "2025-01-21",
      }),
    ],
  );
  expect(secondReceipt).toBeTruthy();
  expect(await payoutStatus()).toMatchObject({
    leases: 2,
    pending: 0,
    subtotal: "246000",
    iptu: "7500",
    suggested: "253500",
  });
  await expect(
    register(randomUUID(), payoutValues, viewer),
  ).rejects.toMatchObject({ code: "42501" });
  await expect(
    register(randomUUID(), { ...payoutValues, subtotal: "240000" }),
  ).rejects.toMatchObject({ code: "GSI01" });
  // Uma previsão individual de IPTU antiga ainda aberta é incorporada no repasse mensal.
  const taxSource = (
    await db.query<{ id: string }>(
      "select m.id from public.cash_movements m where m.finance_entry_id=$1 and m.direction='inflow' and not exists (select 1 from public.cash_movements r where r.reverses_id=m.id)",
      [combined.iptu_entry],
    )
  ).rows[0].id;
  const payoutCategory = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and name='Repasses aos proprietários'",
      [org],
    )
  ).rows[0].id;
  const legacyTaxPayout = (
    await command(finance, "create", {
      direction: "outflow",
      description: "Repasse IPTU antigo",
      expected_cents: "7500",
      due_on: "2025-01-21",
      reference_month: "2025-01-01",
      category_id: payoutCategory,
    })
  ).id;
  await db.query(
    "insert into public.lease_iptu_payouts (organization_id,source_movement_id,payout_entry_id) values ($1,$2,$3)",
    [org, taxSource, legacyTaxPayout],
  );
  const request = randomUUID();
  const monthlyPayout = await register(request, payoutValues);
  expect(await register(request, payoutValues)).toBe(monthlyPayout);
  await expect(register(randomUUID(), payoutValues)).rejects.toMatchObject({
    code: "22023",
  });
  expect(await payoutStatus()).toMatchObject({
    active: {
      entry_id: monthlyPayout,
      amount: "250000",
      settled: "250000",
      status: "completed",
    },
  });
  const monthlyCash = await db.query<{ amount: string; direction: string }>(
    "select amount_cents::text as amount,direction from public.cash_movements where finance_entry_id=$1",
    [monthlyPayout],
  );
  expect(monthlyCash.rows).toEqual([
    { amount: "250000", direction: "outflow" },
  ]);
  const oldTaxStatus = await db.query<{ status: string }>(
    "select status from public.finance_entry_status where id=$1",
    [legacyTaxPayout],
  );
  expect(oldTaxStatus.rows[0].status).toBe("cancelled");
  const listing = await rpc<{ count: number; paid: string; rows: unknown[] }>(
    viewer,
    "select public.owner_monthly_payout_list($1,'2025-01-01','Dona das locações',1) as result",
    [org],
  );
  expect(listing).toMatchObject({
    count: 1,
    paid: "250000",
    rows: [
      {
        entry_id: monthlyPayout,
        subtotal: "246000",
        iptu: "7500",
        settled: "250000",
      },
    ],
  });
  const paidVersions = await getReceiptVersions();
  await expect(
    reset(finance, paidVersions.rent, paidVersions.iptu),
  ).rejects.toMatchObject({ code: "22023" });
  const monthlyExpenseHistory = await expenseHistory("2025-01-01");
  expect(monthlyExpenseHistory).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: batchIds[1],
        settled_cents: "4000",
        available_cents: "0",
      }),
    ]),
  });
  const payoutMovement = (
    await db.query<{ id: string }>(
      "select id from public.cash_movements where finance_entry_id=$1 and reverses_id is null",
      [monthlyPayout],
    )
  ).rows[0].id;
  await command(finance, "reverse", {
    id: monthlyPayout,
    movement_id: payoutMovement,
    occurred_on: actualDate,
    reason: "Correção de repasse mensal",
  });
  await command(finance, "cancel", {
    id: monthlyPayout,
    reason: "Correção de repasse mensal",
  });
  expect(await payoutStatus()).toMatchObject({
    active: null,
    suggested: "253500",
  });
  const replacement = await register(randomUUID(), payoutValues);
  expect(replacement).not.toBe(monthlyPayout);
  expect(await payoutStatus()).toMatchObject({
    active: { entry_id: replacement, status: "completed" },
  });
});
