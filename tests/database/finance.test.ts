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
    create table auth.users (id uuid primary key, email text unique, raw_app_meta_data jsonb);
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
    "20261218000300_owner_rent_totals.sql",
    "20261218000400_received_rent_statement.sql",
    "20261218000500_agency_iptu_payout_deduction.sql",
    "20261218000600_previous_overdue_rents.sql",
    "20261218000700_overdue_tenant_details.sql",
    "20261218000800_partial_owner_payouts.sql",
    "20261218000900_late_receipts_current_payout.sql",
    "20261220000100_owner_rent_report.sql",
    "20261220000200_owner_report_deliveries.sql",
    "20261220000300_simple_registry_rentals.sql",
    "20261220000400_hide_cancelled_outflows.sql",
    "20261220000500_owner_expense_classification.sql",
    "20261220000600_payable_period.sql",
    "20261220000700_fixed_expense_month.sql",
    "20261220000800_unified_payables.sql",
    "20261220000900_payable_alerts.sql",
    "20261220001000_receive_income_immediately.sql",
    "20261220001100_owner_rent_overview.sql",
    "20261220001200_report_receipts_required.sql",
    "20261220001300_agreements.sql",
    "20261220001400_first_rent_brokers.sql",
    "20261220001500_advance_payment_method.sql",
    "20261220001600_broker_selected_payments.sql",
    "20261220001700_broker_closing_values.sql",
    "20261220001800_boleto_months.sql",
    "20261220001900_boleto_cash_totals.sql",
    "20261220002000_ensure_fixed_expenses.sql",
    "20261220002100_payable_category_groups.sql",
    "20261220002200_bank_fees.sql",
    "20261220002300_payout_cash_period.sql",
    "20261220002400_payout_origin_filter.sql",
    "20261220002500_pay_expense_now.sql",
    "20261220002600_finance_broker_filter.sql",
    "20261220002700_outflow_payout_origin_filter.sql",
    "20261220002800_legal_guides.sql",
    "20261220002900_monthly_summary.sql",
    "20261220003000_closing_refunds.sql",
    "20261220003100_combined_owner_payouts.sql",
    "20261220003200_workspace_users.sql",
    "20261230014529_registry_rental_periods.sql",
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
    rows: [
      {
        payment_method: "Pix",
        due_on: "2027-01-10",
        owner_name: "Proprietário Exemplo",
        tenant_name: "Inquilino Exemplo",
        status: "confirmed",
      },
    ],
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

  it("contas a pagar inclui o mês selecionado e os vencidos anteriores, excluindo futuros e quitados", async () => {
    const dates = (
      await db.query<{
        current_month: string;
        previous_due: string;
        next_due: string;
      }>(
        "select date_trunc('month',$1::date)::date::text as current_month, (date_trunc('month',$1::date)-interval '1 day')::date::text as previous_due, (date_trunc('month',$1::date)+interval '1 month')::date::text as next_due",
        [actualDate],
      )
    ).rows[0];
    const expenseCategory = (
      await db.query<{ id: string }>(
        "select id from public.finance_options where organization_id=$1 and name='Despesas avulsas'",
        [org],
      )
    ).rows[0].id;
    const createPayable = async (name: string, due: string) =>
      (
        await command(finance, "create", {
          ...preview("Filtro contas a pagar " + name, expenseCategory),
          direction: "outflow",
          due_on: due,
          reference_month: due.slice(0, 7) + "-01",
        })
      ).id;
    const overdue = await createPayable("anterior", dates.previous_due);
    const current = await createPayable("atual", actualDate);
    const future = await createPayable("futuro", dates.next_due);
    const completed = await createPayable("quitado", dates.previous_due);
    await command(finance, "settle", {
      ...settlement(completed, "10000"),
      occurred_on: dates.previous_due,
    });
    const canceled = await createPayable("cancelado", dates.previous_due);
    await command(finance, "cancel", {
      id: canceled,
      reason: "Cancelamento de teste",
    });
    await command(finance, "settle", {
      ...settlement(overdue, "4000"),
      occurred_on: dates.previous_due,
    });
    const readPayables = (month: string | null, includeOverdue: boolean) =>
      asViewer<{ rows: { id: string }[]; totals: { pending: string } }>(
        "select public.finance_list_period($1,'outflow',true,$2,'Filtro contas a pagar',null,null,1,null,$3) as result",
        [org, month, includeOverdue],
      );
    const alerts = await asViewer<
      {
        id: string;
        description: string;
        due_on: string;
        balance: string;
        status: string;
      }[]
    >("select public.finance_payable_alerts($1) as result", [org]);
    expect(
      alerts.filter((item) => [overdue, current].includes(item.id)),
    ).toEqual([
      expect.objectContaining({
        id: overdue,
        due_on: dates.previous_due,
        balance: "6000",
        status: "overdue",
      }),
      expect.objectContaining({
        id: current,
        due_on: actualDate,
        balance: "10000",
        status: "today",
      }),
    ]);
    expect(
      alerts.some((item) => [future, completed, canceled].includes(item.id)),
    ).toBe(false);
    const scoped = await readPayables(dates.current_month, true);
    expect(scoped.rows.map((row) => row.id)).toEqual([overdue, current]);
    expect(scoped.totals.pending).toBe("16000");
    expect(
      (await readPayables(dates.current_month, false)).rows.map(
        (row) => row.id,
      ),
    ).toEqual([current]);
    expect((await readPayables(null, false)).rows.map((row) => row.id)).toEqual(
      [overdue, current, future],
    );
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

  const read = (month = "2025-01-01", actor = finance, page = 1) =>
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
      "select public.owner_rent_detail($1, $2, $3, $4, 1) as result",
      [org, owner, month, page],
    );
  expect(await read("2025-01-01", outsider)).toBeNull();
  expect(await read("2025-01-01", viewer)).toMatchObject({
    count: 1,
    subtotal: "180000",
    paid: "0",
    rows: [expect.objectContaining({ lease_id: first, due_on: "2025-01-10" })],
  });

  expect(await read("2025-01-01", viewer)).toMatchObject({
    overdue_months: [],
  });
  expect(await read("2025-02-01", viewer)).toMatchObject({
    overdue_months: [
      {
        reference_month: "2025-01-01",
        count: 1,
        balance: "200000",
        tenants: [
          { lease_id: first, tenant: "Inquilino um", balance: "200000" },
        ],
      },
    ],
  });
  expect(
    await rpc(
      viewer,
      "select public.owner_rent_list($1, '2025-02-01', '', 1) as result",
      [org],
    ),
  ).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: owner,
        overdue_count: 1,
        overdue_month: "2025-01-01",
      }),
    ]),
  });

  expect(
    await rpc(
      viewer,
      "select public.owner_rent_overview($1,'2025-02-01','',1) as result",
      [org],
    ),
  ).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: owner,
        overdue_count: 1,
        overdue_month: "2025-01-01",
        payout_paid: false,
        report_status: "not_sent",
      }),
    ]),
  });
  expect(
    await rpc(
      viewer,
      "select public.owner_rent_overview($1,'2025-01-01','',1) as result",
      [org],
    ),
  ).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: owner,
        tenancies: 1,
        payment_pending: 1,
        payout_paid: false,
        report_status: "not_sent",
      }),
    ]),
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
  expect(await read("2025-02-01", viewer)).toMatchObject({
    overdue_months: [
      {
        reference_month: "2025-01-01",
        count: 1,
        balance: "110000",
        tenants: [
          { lease_id: first, tenant: "Inquilino um", balance: "110000" },
        ],
      },
    ],
  });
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
    iptu_total: "7500",
    other_expenses: "23500",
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
    iptu_total: "7500",
    other_expenses: "7000",
  });
  expect(await read("2025-02-01", viewer, 2)).toMatchObject({
    subtotal: "155500",
    iptu_total: "7500",
    other_expenses: "7000",
    rows: [],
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
    received_totals: {
      iptu: "7500",
      fee: "0",
      expenses: "7000",
      transfer: "-14500",
    },
    rows: [
      expect.objectContaining({
        lease_id: third,
        iptu_destination: "agency",
        transfer: "-14500",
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
        category: "Despesa do proprietário",
        settled_cents: "3000",
      }),
    ]),
  });
  const ownerLabel = (
    await db.query<{ name: string }>(
      "select name from public.registry_records where id=$1",
      [owner],
    )
  ).rows[0].name;
  const classifiedCategory = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and name='Despesa do proprietário'",
      [org],
    )
  ).rows[0].id;
  const classifiedOutflows = await rpc(
    viewer,
    "select public.finance_list($1,'outflow',false,'2025-01-01',$2,'not_cancelled',$3,1) as result",
    [org, ownerLabel, classifiedCategory],
  );
  expect(classifiedOutflows).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: expense,
        category_name: "Despesa do proprietário",
        counterparty: ownerLabel,
      }),
      expect.objectContaining({
        id: removable,
        description: "Despesa para excluir",
        category_name: "Despesa do proprietário",
        counterparty: ownerLabel,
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
    subtotal: "161000",
    iptu: "7500",
    suggested: "168500",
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
  const partialRequest = randomUUID();
  const partialValues = {
    paid_on: actualDate,
    amount_cents: "100000",
    subtotal: "161000",
    iptu: "7500",
  };
  const partialPayout = await register(partialRequest, partialValues);
  expect(await register(partialRequest, partialValues)).toBe(partialPayout);
  expect(await payoutStatus()).toMatchObject({
    pending: 1,
    paid_total: "100000",
    suggested: "68500",
  });
  expect(await read("2025-02-01", viewer)).toMatchObject({
    overdue_months: [
      expect.objectContaining({ reference_month: "2025-01-01", count: 1 }),
    ],
  });
  const secondReceipt = await rpc<string>(
    finance,
    "select public.owner_rent_receive_statement($1,$2,$3,'2025-01-01',$4,$5::jsonb) as result",
    [
      org,
      owner,
      second,
      randomUUID(),
      JSON.stringify({
        version: 0,
        amount_cents: "100000",
        interest_cents: "0",
        iptu_cents: "0",
        condo_cents: "0",
        occurred_on: "2025-01-21",
      }),
    ],
  );
  expect(secondReceipt).toBeTruthy();
  expect(await payoutStatus()).toMatchObject({
    pending: 0,
    paid_total: "100000",
    suggested: "153500",
    subtotal: "153500",
    iptu: "0",
  });
  const complement = await register(randomUUID(), {
    paid_on: actualDate,
    amount_cents: "153500",
    subtotal: "153500",
    iptu: "0",
  });
  expect(await payoutStatus()).toMatchObject({
    pending: 0,
    paid_total: "253500",
    suggested: "0",
  });
  await expect(
    register(randomUUID(), {
      paid_on: actualDate,
      amount_cents: "1",
      subtotal: "0",
      iptu: "0",
    }),
  ).rejects.toMatchObject({ code: "22023" });
  const expenseBalance = await expenseHistory("2025-01-01");
  expect(expenseBalance).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: batchIds[1],
        settled_cents: "4000",
        available_cents: "0",
      }),
    ]),
  });
  for (const payoutId of [complement, partialPayout]) {
    const m = (
      await db.query<{ id: string }>(
        "select id from public.cash_movements where finance_entry_id=$1 and reverses_id is null",
        [payoutId],
      )
    ).rows[0];
    await command(finance, "reverse", {
      id: payoutId,
      movement_id: m.id,
      occurred_on: actualDate,
      reason: "Teste de repasse parcial",
    });
    await command(finance, "cancel", {
      id: payoutId,
      reason: "Teste de repasse parcial",
    });
  }
  expect(await read("2025-02-01", viewer)).toMatchObject({
    overdue_months: [],
  });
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
    "select public.owner_monthly_payout_list($1,$2,'Dona das locações',1) as result",
    [org, actualDate.slice(0, 7) + "-01"],
  );
  expect(listing).toMatchObject({
    count: 3,
    paid: "250000",
    rows: expect.arrayContaining([
      expect.objectContaining({
        entry_id: monthlyPayout,
        subtotal: "242500",
        iptu: "7500",
        settled: "250000",
      }),
    ]),
  });
  const payoutCashMonth = actualDate.slice(0, 7) + "-01";
  const periodOutflows = (month: string) =>
    rpc<{ rows: { id: string; settled: string }[] }>(
      viewer,
      "select public.finance_list_period($1,'outflow',false,$2,'Repasse mensal · Dona das locações','not_cancelled',null,1,null,false) result",
      [org, month],
    );
  expect((await periodOutflows(payoutCashMonth)).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: monthlyPayout, settled: "250000" }),
    ]),
  );
  expect((await periodOutflows("2025-01-01")).rows).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ id: monthlyPayout })]),
  );
  const oldPayoutHistory = await rpc<{ rows: { entry_id: string }[] }>(
    viewer,
    "select public.owner_monthly_payout_list($1,'2025-01-01','Dona das locações',1) result",
    [org],
  );
  expect(oldPayoutHistory.rows).not.toEqual(
    expect.arrayContaining([
      expect.objectContaining({ entry_id: monthlyPayout }),
    ]),
  );
  const previousOnly = await rpc<{
    count: number;
    paid: string;
    rows: unknown[];
  }>(
    viewer,
    "select public.owner_monthly_payout_list_filtered($1,$2,'Dona das locações',1,'anterior') result",
    [org, payoutCashMonth],
  );
  expect(previousOnly).toMatchObject({ count: 0, paid: "0", rows: [] });
  const olderOnly = await rpc<{ count: number; paid: string; rows: unknown[] }>(
    viewer,
    "select public.owner_monthly_payout_list_filtered($1,$2,'Dona das locações',1,'anteriores') result",
    [org, payoutCashMonth],
  );
  expect(olderOnly).toMatchObject({
    count: 1,
    paid: "250000",
    rows: [expect.objectContaining({ entry_id: monthlyPayout })],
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
  const replacementMovement = (
    await db.query<{ id: string }>(
      "select id from public.cash_movements where finance_entry_id=$1 and reverses_id is null",
      [replacement],
    )
  ).rows[0].id;
  await command(finance, "reverse", {
    id: replacement,
    movement_id: replacementMovement,
    occurred_on: actualDate,
    reason: "Teste de juros e condomínio",
  });
  await command(finance, "cancel", {
    id: replacement,
    reason: "Teste de juros e condomínio",
  });
  await db.query(
    'update public.registry_records set details=details||\'{"condo_cents":"12000","condo_destination":"owner"}\'::jsonb where id=$1',
    [property],
  );
  const condoLease = (
    await db.query<{ lease_id: string }>(
      "select lease_id from gsi_private.received_rent_rows($1,$2,'2025-01-01') where condo_expected>0",
      [org, owner],
    )
  ).rows[0].lease_id;
  const receiveStatement = (
    lease: string,
    key: string,
    interest: string,
    condo: string,
    actor = finance,
  ) =>
    rpc<string>(
      actor,
      "select public.owner_rent_receive_statement($1,$2,$3,'2025-01-01',$4,$5::jsonb) as result",
      [
        org,
        owner,
        lease,
        key,
        JSON.stringify({
          amount_cents: "0",
          iptu_cents: "0",
          interest_cents: interest,
          condo_cents: condo,
          occurred_on: "2025-01-22",
          version: 0,
        }),
      ],
    );
  await expect(
    receiveStatement(first, randomUUID(), "10000", "0", viewer),
  ).rejects.toMatchObject({ code: "42501" });
  const interestKey = randomUUID();
  expect(await receiveStatement(first, interestKey, "10000", "0")).toBe(first);
  expect(await receiveStatement(first, interestKey, "10000", "0")).toBe(first);
  await expect(
    receiveStatement(condoLease, randomUUID(), "0", "12001"),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await receiveStatement(condoLease, randomUUID(), "0", "12000")).toBe(
    condoLease,
  );
  const discount = (request: string, data: object) =>
    rpc<string>(
      finance,
      "select public.owner_monthly_discount_write($1,$2,'2025-01-01',$3,$4::jsonb) as result",
      [org, owner, request, JSON.stringify(data)],
    );
  const discountId = await discount(randomUUID(), {
    description: "Seguro",
    amount_cents: "5000",
  });
  expect(await read()).toMatchObject({
    received_totals: {
      rent: "300000",
      interest: "10000",
      subtotal: "310000",
      iptu: "7500",
      condo: "12000",
      fee: "36000",
      expenses: "19000",
      transfer: "274500",
    },
    discounts: [{ id: discountId, amount: "5000", version: 1 }],
  });
  expect(await payoutStatus()).toMatchObject({
    pending: 0,
    suggested: "269500",
  });
  await discount(randomUUID(), {
    id: discountId,
    version: 1,
    description: "Seguro revisado",
    amount_cents: "6000",
  });
  expect(await payoutStatus()).toMatchObject({ suggested: "268500" });
  await discount(randomUUID(), { id: discountId, version: 2, remove: true });
  expect(await payoutStatus()).toMatchObject({ suggested: "274500" });
  const receivedPayout = await register(randomUUID(), {
    paid_on: actualDate,
    amount_cents: "274500",
    subtotal: "267000",
    iptu: "7500",
  });
  expect(await payoutStatus()).toMatchObject({
    active: { entry_id: receivedPayout, settled: "274500" },
  });
  await expect(
    discount(randomUUID(), {
      description: "Novo desconto",
      amount_cents: "1000",
    }),
  ).rejects.toMatchObject({ code: "22023" });
  expect(
    (
      await db.query(
        "select source_entry_id from public.owner_monthly_payout_sources s join public.lease_receipt_additions a on a.organization_id=s.organization_id and a.entry_id=s.source_entry_id where payout_entry_id=$1",
        [receivedPayout],
      )
    ).rows,
  ).toHaveLength(2);
  const lateOwner = await write("owner", {
    name: "Dono dos recebimentos atrasados",
    status: "active",
  });
  const lateTenant = await write("tenant", {
    name: "Inquilino atrasado",
    status: "active",
  });
  const lateProperty = await write("property", {
    name: "IM-ATRASADO",
    status: "available",
    owner_id: lateOwner,
    fee_bps: 1000,
    details: { address: "Rua do atraso", number: "40" },
  });
  const lateLease = await write("lease", {
    name: "CT-ATRASADO",
    status: "active",
    property_id: lateProperty,
    tenant_id: lateTenant,
    rent_cents: "100000",
    starts_on: "2025-03-01",
    ends_on: "2025-06-30",
    due_day: 10,
  });
  const payLate = (
    reference: string,
    key: string,
    amount = "100000",
    date = "2025-06-15",
    version = 0,
  ) =>
    rpc<string>(
      finance,
      "select public.owner_rent_receive_statement($1,$2,$3,$4,$5,$6::jsonb) as result",
      [
        org,
        lateOwner,
        lateLease,
        reference,
        key,
        JSON.stringify({
          amount_cents: amount,
          iptu_cents: "0",
          interest_cents: "0",
          condo_cents: "0",
          occurred_on: date,
          version,
        }),
      ],
    );
  const lateRead = (reference: string) =>
    rpc<unknown>(
      viewer,
      "select public.owner_rent_detail($1,$2,$3,1,1) as result",
      [org, lateOwner, reference],
    );
  const lateStatus = (reference: string) =>
    rpc<unknown>(
      viewer,
      "select public.owner_monthly_payout_status($1,$2,$3) as result",
      [org, lateOwner, reference],
    );
  const lateRegister = (
    reference: string,
    key: string,
    amount: string,
    subtotal: string,
  ) =>
    rpc<string>(
      finance,
      "select public.owner_monthly_payout_register($1,$2,$3,$4,$5::jsonb) as result",
      [
        org,
        lateOwner,
        reference,
        key,
        JSON.stringify({
          paid_on: "2025-06-16",
          amount_cents: amount,
          subtotal,
          iptu: "0",
        }),
      ],
    );
  const lateExpense = await rpc<string[]>(
    finance,
    "select public.owner_rent_add_expenses($1,$2,$3,'2025-03-01',$4::jsonb) as result",
    [
      org,
      lateOwner,
      lateLease,
      JSON.stringify([
        {
          request_id: randomUUID(),
          description: "Reparo antigo",
          expected_cents: "5000",
          category_id: expenseCategory,
        },
      ]),
    ],
  );
  const lateDiscount = await rpc<string>(
    finance,
    "select public.owner_monthly_discount_write($1,$2,'2025-04-01',$3,$4::jsonb) as result",
    [
      org,
      lateOwner,
      randomUUID(),
      JSON.stringify({ description: "Seguro antigo", amount_cents: "2000" }),
    ],
  );
  const keyLate = randomUUID();
  expect(await payLate("2025-03-01", keyLate)).toBe(lateLease);
  expect(await payLate("2025-03-01", keyLate)).toBe(lateLease);
  await payLate("2025-04-01", randomUUID());
  await payLate("2025-05-01", randomUUID());
  await payLate("2025-06-01", randomUUID(), "100000", "2025-06-10");
  expect(await lateRead("2025-03-01")).toMatchObject({
    paid: "100000",
    later_payout_months: [{ month: "2025-06-01", amount: "100000" }],
  });
  expect(await lateStatus("2025-03-01")).toMatchObject({ suggested: "0" });
  expect(await lateStatus("2025-04-01")).toMatchObject({ suggested: "0" });
  expect(await lateStatus("2025-05-01")).toMatchObject({ suggested: "0" });
  expect(await lateRead("2025-06-01")).toMatchObject({
    paid: "100000",
    late_receipts: [
      {
        reference_month: "2025-03-01",
        tenant: "Inquilino atrasado",
        address: "Rua do atraso, 40",
        rent: "100000",
        fee: "10000",
        expenses: "5000",
        transfer: "85000",
      },
      {
        reference_month: "2025-04-01",
        tenant: "Inquilino atrasado",
        address: "Rua do atraso, 40",
        rent: "100000",
        transfer: "90000",
      },
      {
        reference_month: "2025-05-01",
        tenant: "Inquilino atrasado",
        address: "Rua do atraso, 40",
        rent: "100000",
        transfer: "90000",
      },
    ],
    late_discounts: [
      { id: lateDiscount, reference_month: "2025-04-01", amount: "2000" },
    ],
    overdue_months: [],
  });
  expect(await lateStatus("2025-06-01")).toMatchObject({
    suggested: "353000",
    pending: 0,
  });
  const combinedLatePayout = await lateRegister(
    "2025-06-01",
    randomUUID(),
    "353000",
    "353000",
  );
  expect(await lateStatus("2025-06-01")).toMatchObject({
    paid_total: "353000",
    suggested: "0",
  });
  expect(await lateStatus("2025-03-01")).toMatchObject({ suggested: "0" });
  await expect(
    lateRegister("2025-03-01", randomUUID(), "85000", "85000"),
  ).rejects.toMatchObject({ code: "22023" });
  const combinedHistory = await rpc<{ rows: unknown[] }>(
    viewer,
    "select public.owner_monthly_payout_list($1,'2025-06-01','Dono dos recebimentos atrasados',1) result",
    [org],
  );
  expect(combinedHistory.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        entry_id: combinedLatePayout,
        origin_months: ["2025-03-01", "2025-04-01", "2025-05-01", "2025-06-01"],
        paid_on: "2025-06-16",
      }),
    ]),
  );
  for (const origin of ["anterior", "anteriores"]) {
    const filtered = await rpc<{
      count: number;
      paid: string;
      rows: unknown[];
    }>(
      viewer,
      "select public.owner_monthly_payout_list_filtered($1,'2025-06-01','Dono dos recebimentos atrasados',1,$2) result",
      [org, origin],
    );
    expect(filtered).toMatchObject({
      count: 1,
      paid: "353000",
      rows: [expect.objectContaining({ entry_id: combinedLatePayout })],
    });
  }
  const cashOrigin = (origin: string) =>
    rpc<{ totals: { count: number; settled: string }; rows: { id: string }[] }>(
      viewer,
      "select public.finance_list_period_filtered($1,'outflow',false,'2025-06-01','Dono dos recebimentos atrasados','not_cancelled',null,1,null,false,null,$2) result",
      [org, origin],
    );
  expect(await cashOrigin("anterior")).toMatchObject({
    totals: { count: 1, settled: "353000" },
    rows: [expect.objectContaining({ id: combinedLatePayout })],
  });
  expect(await cashOrigin("atual")).toMatchObject({
    totals: { count: 0, settled: "0" },
    rows: [],
  });
  const linkedLate = (
    await db.query<{ count: string }>(
      "select count(*)::text as count from public.owner_monthly_payout_sources where payout_entry_id=$1",
      [combinedLatePayout],
    )
  ).rows[0].count;
  expect(linkedLate).toBe("5");
  expect(
    (
      await db.query(
        "select deducted_cents::text as amount from gsi_private.owner_expense_balances where entry_id=$1",
        [lateExpense[0]],
      )
    ).rows[0],
  ).toMatchObject({ amount: "5000" });
  await expect(
    rpc<string>(
      finance,
      "select public.owner_monthly_discount_write($1,$2,'2025-04-01',$3,$4::jsonb) as result",
      [
        org,
        lateOwner,
        randomUUID(),
        JSON.stringify({ id: lateDiscount, version: 1, remove: true }),
      ],
    ),
  ).rejects.toMatchObject({ code: "22023" });

  const splitTenant = await write("tenant", {
    name: "Inquilino pagamento parcial",
    status: "active",
  });
  const splitProperty = await write("property", {
    name: "IM-PARCIAL-ATRASO",
    status: "available",
    owner_id: lateOwner,
    fee_bps: 1000,
  });
  const splitLease = await write("lease", {
    name: "CT-PARCIAL-ATRASO",
    status: "active",
    property_id: splitProperty,
    tenant_id: splitTenant,
    rent_cents: "100000",
    starts_on: "2025-05-01",
    ends_on: "2025-05-31",
    due_day: 10,
  });
  const paySplit = (amount: string, date: string, version: number) =>
    rpc<string>(
      finance,
      "select public.owner_rent_receive_statement($1,$2,$3,'2025-05-01',$4,$5::jsonb) as result",
      [
        org,
        lateOwner,
        splitLease,
        randomUUID(),
        JSON.stringify({
          amount_cents: amount,
          iptu_cents: "0",
          interest_cents: "0",
          condo_cents: "0",
          occurred_on: date,
          version,
        }),
      ],
    );
  await paySplit("40000", "2025-05-10", 0);
  expect(await lateStatus("2025-05-01")).toMatchObject({ suggested: "36000" });
  await lateRegister("2025-05-01", randomUUID(), "36000", "36000");
  const splitVersion = (
    await db.query<{ version: number }>(
      "select e.version from public.lease_forecasts f join public.finance_entries e on (e.organization_id,e.id)=(f.organization_id,f.entry_id) where f.lease_id=$1",
      [splitLease],
    )
  ).rows[0].version;
  await paySplit("60000", "2025-06-15", splitVersion);
  expect(await lateStatus("2025-05-01")).toMatchObject({
    suggested: "0",
    paid_total: "36000",
  });
  expect(await lateStatus("2025-06-01")).toMatchObject({
    suggested: "54000",
    paid_total: "353000",
  });
  expect(await lateRead("2025-06-01")).toMatchObject({
    late_receipts: expect.arrayContaining([
      expect.objectContaining({
        lease_id: splitLease,
        rent: "60000",
        fee: "6000",
        transfer: "54000",
      }),
    ]),
  });
  await lateRegister("2025-06-01", randomUUID(), "54000", "54000");
  expect(await lateStatus("2025-06-01")).toMatchObject({
    suggested: "0",
    paid_total: "407000",
  });
  const report = await rpc(
    finance,
    "select public.owner_rent_report($1,$2,'2025-06-01') as result",
    [org, lateOwner],
  );
  expect(report).toMatchObject({
    detail: {
      late_receipts: expect.arrayContaining([
        expect.objectContaining({
          lease_id: splitLease,
          rent: "60000",
          transfer: "54000",
        }),
      ]),
    },
    payout: { suggested: "0", paid_total: "407000" },
    payouts: expect.any(Array),
    expenses: expect.any(Array),
    previous_expenses: expect.any(Array),
  });
  const overview = () =>
    rpc(
      viewer,
      "select public.owner_rent_overview($1,'2025-06-01','',1) as result",
      [org],
    );
  expect(await overview()).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: lateOwner,
        payout_paid: true,
        payout_pending: false,
        report_status: "not_sent",
      }),
    ]),
  });
  const delivery = {
    request_id: randomUUID(),
    channel: "email",
    destination: "owner@example.test",
    receipt_count: 1,
    receipt_digest: "a".repeat(64),
  };
  const deliveryCall = (action: string, data: object, role = finance) =>
    rpc(
      role,
      "select public.owner_report_delivery($1,$2,'2025-06-01',$3,$4::jsonb) as result",
      [org, lateOwner, action, JSON.stringify(data)],
    );
  await expect(
    deliveryCall("claim", { ...delivery, receipt_count: 0 }),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await deliveryCall("claim", delivery)).toMatchObject({
    claimed: true,
    status: "processing",
  });
  await expect(
    deliveryCall("claim", { ...delivery, receipt_count: 0 }),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await deliveryCall("claim", delivery)).toMatchObject({
    claimed: false,
    status: "processing",
  });
  expect(
    await deliveryCall("finish", {
      ...delivery,
      status: "accepted",
      provider_id: "test",
    }),
  ).toMatchObject({ status: "accepted" });
  expect(await deliveryCall("list", {})).toMatchObject([
    { channel: "email", destination: delivery.destination, status: "accepted" },
  ]);
  await expect(deliveryCall("list", {}, viewer)).rejects.toMatchObject({
    code: "42501",
  });
  expect(await overview()).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({
        id: lateOwner,
        payout_paid: true,
        payout_pending: false,
        report_status: "sent",
        report_date: expect.any(String),
      }),
    ]),
  });
  await db.query(
    "update public.owner_report_deliveries set updated_at='2000-01-01' where organization_id=$1 and owner_id=$2 and request_id=$3",
    [org, lateOwner, delivery.request_id],
  );
  expect(await overview()).toMatchObject({
    rows: expect.arrayContaining([
      expect.objectContaining({ id: lateOwner, report_status: "outdated" }),
    ]),
  });
  await db.query(
    "update public.owner_report_deliveries set updated_at=now() where organization_id=$1 and owner_id=$2 and request_id=$3",
    [org, lateOwner, delivery.request_id],
  );
  const simpleProperty = await write("property", {
    name: "Rua Cadastro Simples, 12",
    status: "available",
    owner_id: lateOwner,
    rent_cents: "150000",
    fee_bps: 1000,
    details: { address: "Rua Cadastro Simples", number: "12" },
  });
  const saveSimpleTenant = (name: string, rent?: string) =>
    rpc<string>(
      finance,
      "select public.registry_write_with_rental($1,'tenant',null,null,$2::jsonb) as result",
      [
        org,
        JSON.stringify({
          name,
          status: "active",
          rental: {
            other_id: simpleProperty,
            rent_cents: rent,
            starts_on: "2025-12-01",
            ends_on: "2099-12-31",
            due_day: "15",
          },
        }),
      ],
    );
  const simpleTenant = await saveSimpleTenant("Cadastro simples");
  const relationship = await rpc(
    finance,
    "select public.registry_rental_context($1,'tenant',$2) as result",
    [org, simpleTenant],
  );
  expect(relationship).toMatchObject([
    {
      property_id: simpleProperty,
      owner_id: lateOwner,
      tenant_id: simpleTenant,
      rent_cents: "150000",
      due_day: 15,
      status: "active",
    },
  ]);
  const anotherTenant = await saveSimpleTenant("Segundo aluguel", "87000");
  const readShared = () =>
    rpc<{
      rows: { tenant: string; lease_id: string; rent: string; paid: string }[];
    }>(finance, "select public.owner_rent_detail($1,$2,$3,1,20) as result", [
      org,
      lateOwner,
      "2025-12-01",
    ]);
  const beforePayment = await readShared();
  expect(beforePayment.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        tenant: "Cadastro simples",
        rent: "150000",
        paid: "0",
      }),
      expect.objectContaining({
        tenant: "Segundo aluguel",
        rent: "87000",
        paid: "0",
      }),
    ]),
  );
  const secondLease = beforePayment.rows.find(
    (item) => item.tenant === "Segundo aluguel",
  )!.lease_id;
  await rpc(
    finance,
    "select public.owner_rent_receive_statement($1,$2,$3,$4,$5,$6::jsonb) as result",
    [
      org,
      lateOwner,
      secondLease,
      "2025-12-01",
      randomUUID(),
      JSON.stringify({
        amount_cents: "87000",
        iptu_cents: "0",
        interest_cents: "0",
        condo_cents: "0",
        occurred_on: "2025-12-20",
        version: 0,
      }),
    ],
  );
  expect((await readShared()).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ tenant: "Cadastro simples", paid: "0" }),
      expect.objectContaining({ lease_id: secondLease, paid: "87000" }),
    ]),
  );
  await expect(
    write("lease", {
      name: "Duplicado para o segundo inquilino",
      status: "active",
      tenant_id: anotherTenant,
      property_id: simpleProperty,
      starts_on: "2025-12-15",
      ends_on: "2027-01-01",
      rent_cents: "87000",
      due_day: 15,
    }),
  ).rejects.toMatchObject({ code: "22023" });
});

it("confirma despesa fixa sem informar conta ou forma de pagamento e preserva idempotência", async () => {
  const category = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and name='Despesas fixas Gran Sul'",
      [org],
    )
  ).rows[0].id;
  const month = actualDate.slice(0, 7) + "-01";
  const { id: recurringId } = await command(finance, "recurring_save", {
    description: "Despesa fixa simplificada",
    expected_cents: "19500",
    category_id: category,
    start_month: month,
    end_month: month,
    interval_months: 1,
    due_day: 20,
  });
  const readMonth = () =>
    asViewer<
      { id: string; recurring_id: string; settled: string; status: string }[]
    >("select public.finance_recurring_month($1,$2) as result", [org, month]);
  const entry = (await readMonth()).find(
    (row) => row.recurring_id === recurringId,
  )!;
  expect(entry.settled).toBe("0");
  const key = randomUUID();
  const pay = (actor: string, requestKey = key, amount = "19500") =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: { id: string } }>(
          "select public.finance_recurring_settle($1,$2,$3::jsonb) as result",
          [
            org,
            requestKey,
            JSON.stringify({
              id: entry.id,
              amount_cents: amount,
              occurred_on: actualDate,
            }),
          ],
        )
      ).rows[0].result;
    });
  await expect(pay(viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(pay(finance)).resolves.toEqual({ id: entry.id });
  await expect(pay(finance)).resolves.toEqual({ id: entry.id });
  await expect(pay(finance, randomUUID())).rejects.toMatchObject({
    code: "22023",
  });
  expect((await readMonth()).find((row) => row.id === entry.id)).toMatchObject({
    settled: "19500",
    status: "completed",
  });
  const movements = await db.query<{ count: number }>(
    "select count(*)::int as count from public.cash_movements where finance_entry_id=$1",
    [entry.id],
  );
  expect(movements.rows[0].count).toBe(1);
  const options = await asViewer<{ name: string }[]>(
    "select public.finance_options_list($1) as result",
    [org],
  );
  expect(options.some((row) => row.name.includes("(despesa fixa)"))).toBe(
    false,
  );
  const avulsa = (
    await command(finance, "create", {
      ...preview("Despesa avulsa unificada", category),
      direction: "outflow",
      due_on: actualDate,
      reference_month: month,
    })
  ).id;
  const list = (kind: string | null, status: string) =>
    asViewer<{
      rows: { id: string; recurring_id: string | null; status: string }[];
      totals: { pending: string };
    }>(
      "select public.finance_payables_list($1,$2,'', $3,null,1,null,true,$4) as result",
      [org, month, status, kind],
    );
  expect((await list("fixa", "not_cancelled")).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        id: entry.id,
        recurring_id: recurringId,
        status: "completed",
      }),
    ]),
  );
  expect((await list("avulsa", "open")).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: avulsa, recurring_id: null }),
    ]),
  );
  const payAvulsa = () =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        finance,
      ]);
      return (
        await tx.query<{ result: { id: string } }>(
          "select public.finance_payable_settle($1,$2,$3::jsonb) as result",
          [
            org,
            avulsaKey,
            JSON.stringify({
              id: avulsa,
              amount_cents: "10000",
              occurred_on: actualDate,
            }),
          ],
        )
      ).rows[0].result;
    });
  const avulsaKey = randomUUID();
  await expect(payAvulsa()).resolves.toEqual({ id: avulsa });
  await expect(payAvulsa()).resolves.toEqual({ id: avulsa });
  expect(
    (await list("avulsa", "open")).rows.some((row) => row.id === avulsa),
  ).toBe(false);
  expect((await list("avulsa", "completed")).rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: avulsa, status: "completed" }),
    ]),
  );
});

it("confirma a entrada imediatamente e impede previsão pendente ou duplicação", async () => {
  const key = randomUUID();
  const payload = {
    description: "Entrada recebida imediatamente",
    expected_cents: "15000",
    occurred_on: actualDate,
    category_id: optionId,
    counterparty: "",
    notes: "",
    cost_center_id: null,
  };
  const receive = (actor: string, request = key, data = payload) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: { id: string } }>(
          "select public.finance_receive_now($1,$2,$3::jsonb) as result",
          [org, request, JSON.stringify(data)],
        )
      ).rows[0].result;
    });
  await expect(receive(viewer)).rejects.toMatchObject({ code: "42501" });
  const entry = await receive(finance);
  await expect(receive(finance)).resolves.toEqual(entry);
  await expect(
    receive(finance, key, { ...payload, expected_cents: "16000" }),
  ).rejects.toMatchObject({ code: "GSI02" });
  await expect(
    receive(finance, randomUUID(), { ...payload, occurred_on: "2099-12-31" }),
  ).rejects.toMatchObject({ code: "22023" });
  const details = await asViewer<{
    entry: { status: string; expected: string; settled: string };
    movements: { amount: string }[];
  }>("select public.finance_detail($1,$2) as result", [org, entry.id]);
  expect(details.entry).toMatchObject({
    status: "completed",
    expected: "15000",
    settled: "15000",
  });
  expect(details.movements).toHaveLength(1);
  expect(details.movements[0].amount).toBe("15000");
  const open = await asViewer<{ rows: { id: string }[] }>(
    "select public.finance_list($1,'inflow',true,null,$2,null,null,1) as result",
    [org, payload.description],
  );
  expect(open.rows).toHaveLength(0);
  const entries = await db.query<{ count: number }>(
    "select count(*)::int as count from public.finance_entries where organization_id=$1 and description=$2",
    [org, payload.description],
  );
  expect(entries.rows[0].count).toBe(1);
});

it("gera parcelas de acordo e integra recebimento e repasse uma única vez", async () => {
  const lease = (
    await db.query<{ id: string }>(
      "select id from public.registry_records where organization_id=$1 and kind='lease' and status<>'cancelled' limit 1",
      [org],
    )
  ).rows[0];
  expect(lease).toBeDefined();
  const rpc = async <T>(query: string, params: unknown[], actor = finance) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  const write = (
    action: string,
    payload: object,
    key = randomUUID(),
    actor = finance,
  ) =>
    rpc<string>(
      "select public.agreements_write($1,$2,$3,$4::jsonb) result",
      [org, key, action, JSON.stringify(payload)],
      actor,
    );
  const agreement = randomUUID();
  const input = {
    lease: lease.id,
    count: 3,
    amount: "150000",
    first_due: "2025-01-31",
  };
  await expect(write("create", input, agreement, viewer)).rejects.toMatchObject(
    { code: "42501" },
  );
  expect(await write("create", input, agreement)).toBe(agreement);
  expect(await write("create", input, agreement)).toBe(agreement);
  const installments = (
    await db.query<{ id: string; due_on: string }>(
      "select id,due_on::text from public.agreement_installments where agreement_id=$1 order by number",
      [agreement],
    )
  ).rows;
  expect(installments.map((row) => row.due_on)).toEqual([
    "2025-01-31",
    "2025-02-28",
    "2025-03-31",
  ]);
  const receipt = {
    id: installments[0].id,
    amount: "150000",
    date: actualDate,
    honorarium: "20000",
    discount: "5000",
    expenses: "10000",
  };
  await expect(
    write("receive", { ...receipt, expenses: "160000" }),
  ).rejects.toMatchObject({ code: "22023" });
  expect(await write("receive", receipt)).toBe(installments[0].id);
  await expect(write("receive", receipt)).rejects.toMatchObject({
    code: "22023",
  });
  const result = (
    await db.query<{
      owner_id: string;
      fee_bps: number;
      subtotal: string;
      administration: string;
      payout: string;
      entry_id: string;
    }>(
      "select a.owner_id,a.fee_bps,i.subtotal::text,i.administration::text,i.payout::text,i.entry_id from public.agreement_installments i join public.agreements a on a.id=i.agreement_id where i.id=$1",
      [installments[0].id],
    )
  ).rows[0];
  expect(Number(result.subtotal)).toBe(115000);
  expect(Number(result.administration)).toBe(
    Math.round((115000 * result.fee_bps) / 10000),
  );
  expect(Number(result.payout)).toBe(115000 - Number(result.administration));
  const month = actualDate.slice(0, 7) + "-01";
  const view = await rpc<{
    rows: { id: string }[];
    payouts: { amount: number }[];
  }>("select public.agreements_read($1,$2,$3) result", [org, month, ""]);
  expect(view.rows.some((row) => row.id === installments[0].id)).toBe(true);
  const payout = randomUUID();
  const payoutInput = {
    owner: result.owner_id,
    month,
    amount: result.payout,
    date: actualDate,
  };
  expect(await write("payout", payoutInput, payout)).toBe(payout);
  expect(await write("payout", payoutInput, payout)).toBe(payout);
  await expect(write("payout", payoutInput)).rejects.toMatchObject({
    code: "22023",
  });
  const movements = (
    await db.query<{ direction: string; settled_cents: string }>(
      "select direction,settled_cents::text from public.finance_entries where id=$1 or id=(select entry_id from public.agreement_payouts where id=$2) order by direction",
      [result.entry_id, payout],
    )
  ).rows;
  expect(movements).toEqual([
    { direction: "inflow", settled_cents: "150000" },
    { direction: "outflow", settled_cents: result.payout },
  ]);
});

it("calcula primeiro aluguel, corrige recebimento e liquida corretagem pelo saldo da planilha", async () => {
  const leases = (
    await db.query<{ id: string }>(
      "select id from public.registry_records where organization_id=$1 and kind='lease' and status<>'cancelled' limit 2",
      [org],
    )
  ).rows;
  const rpc = async <T>(query: string, params: unknown[], actor = finance) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  const broker = await rpc<string>(
    "select public.registry_write($1,'partner',null,null,$2::jsonb) result",
    [org, JSON.stringify({ name: "Corretor de teste", status: "active" })],
  );
  const month = actualDate.slice(0, 7) + "-01";
  const first = (payload: object, key = randomUUID(), actor = finance) =>
    rpc<string>(
      "select public.first_rent_write($1,$2,$3::jsonb) result",
      [org, key, JSON.stringify(payload)],
      actor,
    );
  const write = (action: string, payload: object, key = randomUUID()) =>
    rpc<string>(
      "select public.broker_commission_write($1,$2,$3,$4::jsonb) result",
      [org, key, action, JSON.stringify({ broker, month, ...payload })],
    );
  const input = {
    id: "",
    lease: leases[0].id,
    broker,
    method: pixId,
    date: actualDate,
    amount: "180000",
    expenses: "20000",
  };
  const key = randomUUID();
  await expect(first(input, key, viewer)).rejects.toMatchObject({
    code: "42501",
  });
  expect(await first(input, key)).toBe(key);
  expect(await first(input, key)).toBe(key);
  await expect(first(input)).rejects.toMatchObject({ code: "22023" });
  const corrected = randomUUID();
  expect(await first({ ...input, id: key, amount: "200000" }, corrected)).toBe(
    corrected,
  );
  expect(await first({ ...input, id: key, amount: "200000" }, corrected)).toBe(
    corrected,
  );
  const exclusive = await first({
    ...input,
    lease: leases[1].id,
    broker: "",
    amount: "200000",
    expenses: "20000",
  });
  const rows = await rpc<{
    rows: {
      id: string;
      amount: number;
      agency_commission: number;
      broker_commission: number;
    }[];
  }>("select public.first_rents_read($1,$2,$3) result", [org, month, ""]);
  expect(rows.rows.find((r) => r.id === corrected)).toMatchObject({
    amount: 200000,
    agency_commission: 90000,
    broker_commission: 90000,
  });
  expect(rows.rows.find((r) => r.id === exclusive)).toMatchObject({
    agency_commission: 180000,
    broker_commission: 0,
  });
  expect(rows.rows.some((r) => r.id === key)).toBe(false);
  const adjustment = await write("item", {
    id: "",
    description: "Adiantamento",
    amount: "20000",
    receivable: "0",
  });
  await write("item", {
    id: adjustment,
    description: "Adiantamento corrigido",
    amount: "25000",
    receivable: "0",
  });
  const credit = await write("item", {
    id: "",
    description: "Complemento",
    amount: "0",
    receivable: "15000",
  });
  await write("delete", { id: credit });
  await write("item", {
    id: "",
    description: "Complemento",
    amount: "0",
    receivable: "10000",
  });
  const read = () =>
    rpc<{
      totals: {
        commission: number;
        debits: number;
        credits: number;
        paid: number;
        balance: number;
      };
      payments: unknown[];
    }>("select public.broker_commissions_read($1,$2,$3) result", [
      org,
      month,
      broker,
    ]);
  expect((await read()).totals).toEqual({
    commission: 90000,
    debits: 25000,
    credits: 10000,
    paid: 0,
    balance: 75000,
  });
  await expect(
    write("pay", { amount: "80000", date: actualDate }),
  ).rejects.toMatchObject({ code: "22023" });
  const payment = randomUUID();
  expect(
    await write("pay", { amount: "30000", date: actualDate }, payment),
  ).toBe(payment);
  expect(
    await write("pay", { amount: "30000", date: actualDate }, payment),
  ).toBe(payment);
  expect((await read()).totals.balance).toBe(45000);
  await expect(
    first({ ...input, id: corrected, amount: "190000" }),
  ).rejects.toMatchObject({ code: "22023" });
  await write("pay", { amount: "45000", date: actualDate });
  expect((await read()).totals).toEqual({
    commission: 90000,
    debits: 25000,
    credits: 10000,
    paid: 75000,
    balance: 0,
  });
  const cash = await db.query<{ description: string; settled_cents: string }>(
    "select f.description,f.settled_cents::text from public.finance_entries f join public.broker_payments p on p.entry_id=f.id where p.broker_id=$1 order by f.settled_cents",
    [broker],
  );
  expect(cash.rows).toEqual([
    { description: "Corretagem Corretor de teste", settled_cents: "30000" },
    { description: "Corretagem Corretor de teste", settled_cents: "45000" },
  ]);
});

it("paga somente as corretagens selecionadas e preserva as pendentes e os descontos", async () => {
  const rpc = async <T>(query: string, params: unknown[]) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        finance,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  const broker = await rpc<string>(
    "select public.registry_write($1,'partner',null,null,$2::jsonb) result",
    [org, JSON.stringify({ name: "Corretor seleção", status: "active" })],
  );
  const month = actualDate.slice(0, 7) + "-01";
  const write = (action: string, payload: object, key = randomUUID()) =>
    rpc<string>(
      "select public.broker_commission_write($1,$2,$3,$4::jsonb) result",
      [org, key, action, JSON.stringify({ broker, month, ...payload })],
    );
  const first = await write("item", {
    id: "",
    description: "Primeiro recebimento",
    closing_amount: "120000",
    commission_bps: "2500",
    amount: "0",
    receivable: "30000",
  });
  const second = await write("item", {
    id: "",
    description: "Segundo recebimento",
    closing_amount: "200000",
    commission_bps: "2500",
    amount: "0",
    receivable: "50000",
  });
  const deduction = await write("item", {
    id: "",
    description: "Desconto",
    amount: "10000",
    receivable: "0",
  });
  const payment = randomUUID();
  const selected = { ids: [second], amount: "40000", date: actualDate };
  expect(await write("pay", selected, payment)).toBe(payment);
  expect(await write("pay", selected, payment)).toBe(payment);
  await expect(write("pay", selected)).rejects.toMatchObject({ code: "22023" });
  await expect(write("delete", { id: deduction })).rejects.toMatchObject({
    code: "22023",
  });
  await expect(write("delete", { id: second })).rejects.toMatchObject({
    code: "22023",
  });
  const read = () =>
    rpc<{
      allocations: { source_id: string; cash: number; deduction: number }[];
      totals: { balance: number; paid: number };
    }>("select public.broker_commissions_read($1,$2,$3) result", [
      org,
      month,
      broker,
    ]);
  expect((await read()).allocations).toEqual([
    { source_id: second, kind: "item", cash: 40000, deduction: 10000 },
  ]);
  expect((await read()).totals.balance).toBe(30000);
  await write("pay", { ids: [first], amount: "30000", date: actualDate });
  expect((await read()).totals).toMatchObject({ balance: 0, paid: 70000 });
  const brokerOutflows = await rpc<{
    totals: { count: number; settled: string };
    rows: { counterparty: string; category_name: string }[];
  }>(
    "select public.finance_list_period_by_broker($1,'outflow',false,$2,'','not_cancelled',null,1,null,false,$3) result",
    [org, month, broker],
  );
  expect(brokerOutflows.totals).toMatchObject({ count: 2, settled: "70000" });
  expect(brokerOutflows.rows).toEqual([
    expect.objectContaining({
      counterparty: "Corretor seleção",
      category_name: "Corretagens",
    }),
    expect.objectContaining({
      counterparty: "Corretor seleção",
      category_name: "Corretagens",
    }),
  ]);
  const report = await rpc<{
    totals: Record<string, string>;
    brokers: { id: string }[];
  }>("select public.monthly_summary($1,$2) result", [org, month]);
  expect(report.brokers).toContainEqual(
    expect.objectContaining({ id: broker }),
  );
  expect(report.totals["broker:" + broker]).toBe("70000");
  const unknownBroker = await rpc<{ rows: unknown[] }>(
    "select public.finance_list_period_by_broker($1,'outflow',false,$2,'','not_cancelled',null,1,null,false,$3) result",
    [org, month, randomUUID()],
  );
  expect(unknownBroker.rows).toHaveLength(0);
});

it("calcula boletos compensados por competência, integra entradas sem duplicar e permite correções", async () => {
  const month = "2025-04-01";
  const rpc = async <T>(query: string, params: unknown[], actor = finance) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  const save = (
    generated: number,
    compensated: number,
    version: number,
    key = randomUUID(),
    actor = finance,
  ) =>
    rpc<{ version: number; generated: number; compensated: number }>(
      "select public.boleto_month_save($1,$2,$3::jsonb) result",
      [org, key, JSON.stringify({ month, generated, compensated, version })],
      actor,
    );
  const read = () =>
    rpc<{ version: number; generated: number; compensated: number }>(
      "select public.boleto_month_read($1,$2) result",
      [org, month],
    );
  const total = async () =>
    Number(
      (
        await db.query<{ total: string }>(
          "select coalesce(sum(e.settled_cents),0)::text total from public.finance_entries e join public.finance_options c on c.id=e.category_id where e.organization_id=$1 and e.reference_month=$2 and c.name='Taxas de boletos compensados' and e.cancelled_at is null",
          [org, month],
        )
      ).rows[0].total,
    );
  expect(await read()).toEqual({ generated: 0, compensated: 0, version: 0 });
  await expect(save(10, 7, 0, randomUUID(), viewer)).rejects.toMatchObject({
    code: "42501",
  });
  const key = randomUUID();
  expect(await save(10, 7, 0, key)).toEqual({
    generated: 10,
    compensated: 7,
    version: 1,
  });
  expect(await save(10, 7, 0, key)).toEqual({
    generated: 10,
    compensated: 7,
    version: 1,
  });
  expect(await total()).toBe(3850);
  expect(await save(12, 8, 1)).toEqual({
    generated: 12,
    compensated: 8,
    version: 2,
  });
  expect(await total()).toBe(4400);
  await expect(save(20, 5, 1)).rejects.toMatchObject({ code: "GSI01" });
  expect(await save(12, 6, 2)).toEqual({
    generated: 12,
    compensated: 6,
    version: 3,
  });
  expect(await total()).toBe(3300);
  expect(await save(12, 0, 3)).toEqual({
    generated: 12,
    compensated: 0,
    version: 4,
  });
  expect(await total()).toBe(0);
});

it("gera despesas fixas da competência automaticamente e soma aluguel e contas de consumo", async () => {
  const category = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and name='Despesas fixas Gran Sul'",
      [org],
    )
  ).rows[0].id;
  const month = "2099-03-01";
  for (const [description, value] of [
    ["Aluguel", "180000"],
    ["Água, luz e IPTU", "35000"],
    ["Contabilidade", "50000"],
  ]) {
    await command(finance, "recurring_save", {
      description,
      expected_cents: value,
      category_id: category,
      start_month: "2098-01-01",
      end_month: month,
      interval_months: 1,
      due_day: 10,
    });
  }
  const ensure = (actor: string) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: number }>(
          "select public.finance_ensure_recurring_month($1,$2) result",
          [org, month],
        )
      ).rows[0].result;
    });
  await expect(ensure(viewer)).rejects.toMatchObject({ code: "42501" });
  expect(await ensure(finance)).toBe(3);
  expect(await ensure(finance)).toBe(0);
  const result = await asViewer<{
    totals: { count: number; expected: string };
    rows: { description: string }[];
  }>(
    "select public.finance_payables_list($1,$2,'','not_cancelled',null,1,null,false,'fixa') result",
    [org, month],
  );
  expect(result.totals).toMatchObject({ count: 3, expected: "265000" });
  expect(result.rows.map((row) => row.description)).toEqual(
    expect.arrayContaining(["Aluguel", "Água, luz e IPTU", "Contabilidade"]),
  );
});

it("registra taxa bancária paga em uma única transação de caixa", async () => {
  const key = randomUUID();
  const payload = {
    description: "Taxa bancária teste",
    expected_cents: "6750",
    occurred_on: actualDate,
  };
  const save = (actor: string, request = key, data = payload) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: { id: string } }>(
          "select public.finance_bank_fee_now($1,$2,$3::jsonb) result",
          [org, request, JSON.stringify(data)],
        )
      ).rows[0].result;
    });
  await expect(save(viewer)).rejects.toMatchObject({ code: "42501" });
  const entry = await save(finance);
  await expect(save(finance)).resolves.toEqual(entry);
  await expect(
    save(finance, key, { ...payload, expected_cents: "7000" }),
  ).rejects.toMatchObject({ code: "GSI02" });
  await expect(
    save(finance, randomUUID(), { ...payload, occurred_on: "2099-12-31" }),
  ).rejects.toMatchObject({ code: "22023" });
  const detail = await asViewer<{
    entry: {
      status: string;
      direction: string;
      category_name: string;
      settled: string;
    };
    movements: { amount: string; direction: string }[];
  }>("select public.finance_detail($1,$2) result", [org, entry.id]);
  expect(detail.entry).toMatchObject({
    status: "completed",
    direction: "outflow",
    category_name: "Taxas bancárias",
    settled: "6750",
  });
  expect(detail.movements).toHaveLength(1);
  expect(detail.movements[0]).toMatchObject({
    amount: "6750",
    direction: "outflow",
  });
  const open = await asViewer<{ rows: { id: string }[] }>(
    "select public.finance_list($1,'outflow',true,null,$2,null,null,1) result",
    [org, payload.description],
  );
  expect(open.rows).toHaveLength(0);
});

it("registra a despesa avulsa diretamente como paga e mantém uma única saída de caixa", async () => {
  const category = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and kind='expense_category' and name='Despesas avulsas'",
      [org],
    )
  ).rows[0].id;
  const key = randomUUID();
  const payload = {
    description: "Despesa avulsa paga teste",
    expected_cents: "8400",
    occurred_on: actualDate,
    category_id: category,
    cost_center_id: null,
    counterparty: "Fornecedor fictício",
    notes: "Teste",
  };
  const save = (actor: string, request = key, data = payload) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: { id: string } }>(
          "select public.finance_pay_now($1,$2,$3::jsonb) result",
          [org, request, JSON.stringify(data)],
        )
      ).rows[0].result;
    });
  await expect(save(viewer)).rejects.toMatchObject({ code: "42501" });
  await expect(
    save(finance, randomUUID(), { ...payload, category_id: optionId }),
  ).rejects.toMatchObject({ code: "22023" });
  await expect(
    save(finance, randomUUID(), { ...payload, occurred_on: "2099-12-31" }),
  ).rejects.toMatchObject({ code: "22023" });
  const entry = await save(finance);
  await expect(save(finance)).resolves.toEqual(entry);
  await expect(
    save(finance, key, { ...payload, expected_cents: "8500" }),
  ).rejects.toMatchObject({ code: "GSI02" });
  const detail = await asViewer<{
    entry: {
      status: string;
      direction: string;
      category_name: string;
      settled: string;
      counterparty: string;
    };
    movements: { amount: string; direction: string }[];
  }>("select public.finance_detail($1,$2) result", [org, entry.id]);
  expect(detail.entry).toMatchObject({
    status: "completed",
    direction: "outflow",
    category_name: "Despesas avulsas",
    settled: "8400",
    counterparty: "Fornecedor fictício",
  });
  expect(detail.movements).toHaveLength(1);
  expect(detail.movements[0]).toMatchObject({
    amount: "8400",
    direction: "outflow",
  });
  const open = await asViewer<{ rows: unknown[] }>(
    "select public.finance_list($1,'outflow',true,null,$2,null,null,1) result",
    [org, payload.description],
  );
  expect(open.rows).toHaveLength(0);
});

it("registra a guia jurídica paga, soma reembolsos parciais e mantém o caixa por data", async () => {
  const rpc = async <T>(sql: string, args: unknown[], actor = finance) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(sql, args)).rows[0].result;
    });
  const owner = await rpc<string>(
    "select public.registry_write($1,'owner',null,null,$2::jsonb) result",
    [
      org,
      JSON.stringify({ name: "Proprietário Guia Teste", status: "active" }),
    ],
  );
  const tenant = await rpc<string>(
    "select public.registry_write($1,'tenant',null,null,$2::jsonb) result",
    [org, JSON.stringify({ name: "Inquilino Guia Teste", status: "active" })],
  );
  const key = randomUUID();
  const payload = {
    owner_id: owner,
    tenant_id: tenant,
    occurred_on: "2025-01-10",
    amount_cents: "90000",
    refund_cents: "30000",
    refund_on: "2025-01-12",
  };
  const create = (data = payload, request = key, actor = finance) =>
    rpc<string>(
      "select public.legal_guide_create($1,$2,$3::jsonb) result",
      [org, request, JSON.stringify(data)],
      actor,
    );
  await expect(create(payload, key, viewer)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(
    create({ ...payload, refund_cents: "95000" }, randomUUID()),
  ).rejects.toMatchObject({ code: "22023" });
  const entry = await create();
  expect(await create()).toBe(entry);
  await expect(
    create({ ...payload, amount_cents: "91000" }),
  ).rejects.toMatchObject({ code: "GSI02" });
  const refundKey = randomUUID();
  const refund = (amount: string, key = refundKey) =>
    rpc<string>("select public.legal_guide_refund($1,$2,$3::jsonb) result", [
      org,
      key,
      JSON.stringify({
        guide_id: entry,
        amount_cents: amount,
        occurred_on: "2025-02-01",
      }),
    ]);
  const later = await refund("15000");
  expect(await refund("15000")).toBe(later);
  await expect(refund("45001", randomUUID())).rejects.toMatchObject({
    code: "22023",
  });
  const result = await rpc<{ totals: object; rows: unknown[] }>(
    "select public.legal_guides_read($1,'2025-01-01','Proprietário Guia Teste',1) result",
    [org],
    viewer,
  );
  expect(result).toMatchObject({
    totals: { count: 1, amount: "90000", refund: "45000", net: "45000" },
    rows: [
      expect.objectContaining({
        entry_id: entry,
        owner: "Proprietário Guia Teste",
        tenant: "Inquilino Guia Teste",
        amount: "90000",
        refund: "45000",
      }),
    ],
  });
  const detail = await asViewer<{ entry: object; movements: unknown[] }>(
    "select public.finance_detail($1,$2) result",
    [org, entry],
  );
  expect(detail.entry).toMatchObject({
    category_name: "Guias jurídicas",
    status: "completed",
    settled: "90000",
  });
  expect(detail.movements).toHaveLength(1);
  const received = await asViewer<{ entry: object; movements: unknown[] }>(
    "select public.finance_detail($1,$2) result",
    [org, later],
  );
  expect(received.entry).toMatchObject({
    category_name: "Reembolsos recebidos",
    status: "completed",
    reference_month: "2025-02-01",
    settled: "15000",
  });
  const guideTotal = async (month: string) =>
    (
      await asViewer<{ totals: Record<string, string> }>(
        "select public.monthly_summary($1,$2) result",
        [org, month],
      )
    ).totals.guides;
  expect(await guideTotal("2025-01-01")).toBe("60000");
  expect(await guideTotal("2025-02-01")).toBe("-15000");
  expect(received.movements).toHaveLength(1);
});

it("isola o resumo mensal, preserva saldos e impede gravação concorrente", async () => {
  const read = (organization = org, month = "2025-01-01") =>
    asViewer<{
      version: number;
      previous: string;
      banks: { id: string; name: string; value: string }[];
      totals: Record<string, string>;
    }>("select public.monthly_summary($1,$2) result", [organization, month]);
  const initial = await read();
  expect(initial.banks.map((b) => b.name)).toEqual(
    expect.arrayContaining([
      "Bradesco",
      "Banco do Brasil",
      "Santander",
      "Conta de teste",
    ]),
  );
  await expect(read(otherOrg)).rejects.toMatchObject({ code: "42501" });
  const values = {
    month: "2025-01-01",
    previous: "-200",
    version: 0,
    banks: Object.fromEntries(
      initial.banks.map((b) => [b.id, b.id === bankId ? "1200" : "0"]),
    ),
  };
  async function save(actor: string, key: string, data: object) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: number }>(
          "select public.summary_balances_save($1,$2,$3::jsonb) result",
          [org, key, JSON.stringify(data)],
        )
      ).rows[0].result;
    });
  }
  const key = randomUUID();
  await expect(save(viewer, key, values)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(save(finance, key, values)).resolves.toBe(1);
  await expect(save(finance, key, values)).resolves.toBe(1);
  await expect(save(finance, randomUUID(), values)).rejects.toMatchObject({
    code: "GSI01",
  });
  const saved = await read();
  expect(saved.previous).toBe("-200");
  expect(saved.banks.find((b) => b.id === bankId)?.value).toBe("1200");
  expect(saved.totals).toEqual(initial.totals);
  expect((await read(org, "2099-01-01")).previous).toBe("0");
});

it("inclui água, luz, IPTU e aluguel fixos somente quando pagos e abate estorno pela data do caixa", async () => {
  const category = (
    await db.query<{ id: string }>(
      "select id from public.finance_options where organization_id=$1 and name='Despesas fixas Gran Sul'",
      [org],
    )
  ).rows[0].id;
  const read = async (month: string) =>
    BigInt(
      (
        await asViewer<{ totals: Record<string, string> }>(
          "select public.monthly_summary($1,$2) result",
          [org, month],
        )
      ).totals.fixed ?? "0",
    );
  const jan = await read("2024-01-01");
  const feb = await read("2024-02-01");
  const ids = [];
  for (const description of ["Água, luz e IPTU", "Aluguel"]) {
    const { id } = await command(finance, "create", {
      ...preview(description, category),
      direction: "outflow",
      due_on: "2024-01-15",
      reference_month: "2024-01-01",
    });
    ids.push(id);
  }
  expect(await read("2024-01-01")).toBe(jan);
  const key = randomUUID();
  await command(
    finance,
    "settle",
    { ...settlement(ids[0], "6000"), occurred_on: "2024-01-16" },
    key,
  );
  await command(finance, "settle", {
    ...settlement(ids[1], "10000"),
    occurred_on: "2024-01-18",
  });
  const movement = (
    await db.query<{ id: string }>(
      "select id from public.cash_movements where organization_id=$1 and idempotency_key=$2",
      [org, key],
    )
  ).rows[0].id;
  await command(finance, "reverse", {
    id: ids[0],
    movement_id: movement,
    occurred_on: "2024-02-02",
    reason: "Correção de teste",
  });
  expect(await read("2024-01-01")).toBe(jan + 16000n);
  expect(await read("2024-02-01")).toBe(feb - 6000n);
});

it("registra um único pagamento, divide o repasse e protege o saldo das duas abas", async () => {
  async function rpc<T>(query: string, params: unknown[], actor = finance) {
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (await tx.query<{ result: T }>(query, params)).rows[0].result;
    });
  }
  const write = (kind: string, input: object) =>
    rpc<string>(
      "select public.registry_write($1,$2,null,null,$3::jsonb) result",
      [org, kind, JSON.stringify(input)],
    );
  const owner = await write("owner", {
    name: "Proprietária de repasse conjunto",
    status: "active",
  });
  const tenant = await write("tenant", {
    name: "Locatário de repasse conjunto",
    status: "active",
  });
  const property = await write("property", {
    name: "IM-CONJUNTO",
    owner_id: owner,
    status: "available",
    fee_bps: 1000,
  });
  const lease = await write("lease", {
    name: "CT-CONJUNTO",
    status: "active",
    property_id: property,
    tenant_id: tenant,
    rent_cents: "100000",
    starts_on: "2025-05-01",
    ends_on: "2025-05-31",
    due_day: 10,
  });
  const month = "2025-05-01",
    date = "2025-05-12";
  await rpc(
    "select public.owner_rent_receive_statement($1,$2,$3,$4,$5,$6::jsonb) result",
    [
      org,
      owner,
      lease,
      month,
      randomUUID(),
      JSON.stringify({
        amount_cents: "100000",
        iptu_cents: "0",
        interest_cents: "0",
        condo_cents: "0",
        occurred_on: date,
        version: 0,
      }),
    ],
  );
  const agreement = (action: string, payload: object) =>
    rpc<string>("select public.agreements_write($1,$2,$3,$4::jsonb) result", [
      org,
      randomUUID(),
      action,
      JSON.stringify(payload),
    ]);
  const agreementId = await agreement("create", {
    lease,
    count: 2,
    amount: 50000,
    first_due: month,
  });
  const installments = (
    await db.query<{ id: string }>(
      "select id from public.agreement_installments where agreement_id=$1 order by number",
      [agreementId],
    )
  ).rows;
  for (const { id } of installments)
    await agreement("receive", {
      id,
      date,
      amount: 50000,
      honorarium: 0,
      discount: 0,
      expenses: 0,
    });
  const status = () =>
    rpc("select public.owner_monthly_payout_status($1,$2,$3) result", [
      org,
      owner,
      month,
    ]);
  const create = (
    request: string,
    rent: number,
    portion: number,
    actor = finance,
  ) =>
    rpc<string>(
      "select public.owner_monthly_payout_register($1,$2,$3,$4,$5::jsonb) result",
      [
        org,
        owner,
        month,
        request,
        JSON.stringify({
          paid_on: date,
          amount_cents: rent,
          agreement_cents: portion,
          subtotal: 90000,
          iptu: 0,
          agreement_balance: 90000,
        }),
      ],
      actor,
    );
  expect(await status()).toMatchObject({
    suggested: "90000",
    agreement_balance: "90000",
  });
  const key = randomUUID();
  await expect(create(key, 1, 2, viewer)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(create(key, 20000, 90001)).rejects.toMatchObject({
    code: "22023",
  });
  await expect(create(key, 90001, 100)).rejects.toMatchObject({
    code: "22023",
  });
  const id = await create(key, 40000, 50000);
  expect(await create(key, 40000, 50000)).toEqual(id);
  await expect(create(key, 50000, 40000)).rejects.toMatchObject({
    code: "GSI02",
  });
  await expect(create(randomUUID(), 10000, 10000)).rejects.toMatchObject({
    code: "22023",
  });
  expect(
    (
      await db.query(
        "select amount_cents::text as cents from public.cash_movements where finance_entry_id=$1",
        [id],
      )
    ).rows,
  ).toEqual([{ cents: "90000" }]);
  expect(await status()).toMatchObject({
    suggested: "50000",
    agreement_balance: "40000",
    paid_total: "90000",
  });
  const snapshot = () =>
    rpc("select public.agreements_read($1,$2,$3) result", [
      org,
      month,
      "Proprietária de repasse conjunto",
    ]);
  expect(await snapshot()).toMatchObject({
    payouts: [{ amount: 40000 }],
    history: [{ amount: 50000 }],
    rows: expect.arrayContaining([
      expect.objectContaining({ transferred: 45000 }),
      expect.objectContaining({ transferred: 5000 }),
    ]),
  });
  expect(
    await rpc("select public.owner_rent_report($1,$2,$3) result", [
      org,
      owner,
      month,
    ]),
  ).toMatchObject({ payouts: [{ agreement: "50000", settled: "90000" }] });
  const periods = await rpc<number>(
    "select count(*)::integer result from public.finance_payout_periods($1) where entry_id=$2",
    [org, id],
  );
  expect(periods).toBe(1);
  await expect(
    agreement("payout", { owner, month, date, amount: 90000 }),
  ).rejects.toMatchObject({ code: "22023" });
  await agreement("payout", { owner, month, date, amount: 40000 });
  expect(await status()).toMatchObject({
    suggested: "50000",
    agreement_balance: "0",
    paid_total: "130000",
  });
  expect(await snapshot()).toMatchObject({ payouts: [] });
});

it("restringe provisionamento e alteração de acesso ao administrador ativo da organização", async () => {
  const member = randomUUID();
  const provision = (actor: string, organization: string) =>
    db.query(
      "insert into auth.users(id,email,raw_app_meta_data) values ($1,$2,$3)",
      [
        member,
        "novo@example.test",
        JSON.stringify({
          workspace_provision: { organization, actor, role: "viewer" },
        }),
      ],
    );
  const rpc = (actor: string, sql: string, params: string[]) =>
    db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
        actor,
      ]);
      return (
        await tx.query<{ result: { id: string; role: string }[] }>(sql, params)
      ).rows[0].result;
    });
  const list = (actor: string) =>
    rpc(actor, "select public.workspace_users($1) as result", [org]);
  const change = (actor: string, target: string, from = "viewer") =>
    rpc(
      actor,
      "select public.workspace_change_role($1,$2,$3,'finance') as result",
      [org, target, from],
    );
  await expect(provision(finance, org)).rejects.toMatchObject({
    code: "42501",
  });
  await expect(provision(admin, otherOrg)).rejects.toMatchObject({
    code: "42501",
  });
  await provision(admin, org);
  await db.query(
    "update auth.users set raw_app_meta_data=raw_app_meta_data || '{}'::jsonb where id=$1",
    [member],
  );
  for (const actor of [viewer, finance, outsider]) {
    await expect(list(actor)).rejects.toMatchObject({ code: "42501" });
    await expect(change(actor, member)).rejects.toMatchObject({
      code: "42501",
    });
  }
  await expect(change(admin, admin, "admin")).rejects.toMatchObject({
    code: "42501",
  });
  await expect(change(admin, outsider, "finance")).rejects.toMatchObject({
    code: "P0002",
  });
  expect((await list(admin)).map((row) => row.id)).not.toContain(outsider);
  await change(admin, member);
  await expect(change(admin, member)).rejects.toMatchObject({ code: "P0002" });
  expect(await list(admin)).toContainEqual({
    id: member,
    email: "novo@example.test",
    role: "finance",
  });
});
