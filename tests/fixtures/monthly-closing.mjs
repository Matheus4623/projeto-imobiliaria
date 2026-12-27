import { randomUUID as key } from "node:crypto";
import assert from "node:assert/strict";

export async function seedClosing(db, org, finance) {
  const month = "2026-12-01",
    next = "2027-01-01",
    prev = "2026-11-01";
  const date = (n) => "2026-12-" + String(n).padStart(2, "0");
  const sql = async (q, ...params) => (await db.query(q, params)).rows;
  async function rpc(fn, args) {
    try {
      return await db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [
          finance,
        ]);
        const ps = [org, ...args].map((v) =>
          typeof v === "object" && v !== null ? JSON.stringify(v) : v,
        );
        return (
          await tx.query(
            "select public." +
              fn +
              "(" +
              ps.map((_, i) => "$" + (i + 1)).join(",") +
              ") result",
            ps,
          )
        ).rows[0].result;
      });
    } catch (e) {
      console.error(fn, e.message, e.detail || "", e.where?.slice(0, 290));
      throw e;
    }
  }
  const options = await sql(
    "select id,kind,name from public.finance_options where organization_id=$1 and active order by name",
    org,
  );
  const option = (pattern, kind = "expense_category") => {
    const found = options.find((o) => o.kind === kind && pattern.test(o.name));
    if (!found)
      throw Error(
        "Sem opção " +
          pattern +
          " " +
          options.filter((o) => o.kind === kind).map((o) => o.name),
      );
    return found.id;
  };
  const write = (action, data) => rpc("finance_write", [key(), action, data]);
  const registry = (kind, name, props = {}) =>
    rpc("registry_write", [
      kind,
      null,
      null,
      { name, status: kind === "property" ? "available" : "active", ...props },
    ]);
  const person = (type, name) => registry(type, name);
  const brokerA = await person("partner", "Corretor Almeida · Exemplo");
  const brokerB = await person("partner", "Corretora Brito · Exemplo");
  const rental = async (
    code,
    name,
    tenantName,
    rent,
    fee = 1000,
    starts_on = month,
    details = {},
  ) => {
    const owner = await registry(
      "owner",
      "Proprietário " + name + " · Exemplo",
      { fee_bps: fee },
    );
    const tenant = await person(
      "tenant",
      "Inquilino " + tenantName + " · Exemplo",
    );
    const property = await registry("property", "IM-" + code, {
      owner_id: owner,
      fee_bps: fee,
      rent_cents: String(rent),
      details: { address: "Rua das Flores", number: String(code), ...details },
    });
    const lease = await registry("lease", "LOC-" + code, {
      property_id: property,
      tenant_id: tenant,
      fee_bps: fee,
      rent_cents: String(rent),
      starts_on,
      ends_on: "2027-12-31",
      due_day: 10,
    });
    return { owner, tenant, lease, property };
  };
  const a = await rental(101, "Aurora", "Bruno", 200000, 1000, month, {
    has_iptu: "true",
    tax_cents: "7500",
    iptu_destination: "owner",
    condo_cents: "12000",
    condo_destination: "owner",
  });
  const b = await rental(102, "Bento", "Caio", 100000, 1000, prev);
  const c = await rental(103, "Clara", "Diego", 120000, 1000, month, {
    has_iptu: "true",
    tax_cents: "7500",
    iptu_destination: "agency",
  });
  const d = await rental(104, "Davi", "Eva", 150000, 800);
  const e = await rental(105, "Elisa", "Felipe", 100000, 1000);
  const f = await rental(106, "Fábio", "Gabi", 180000);
  const g = await rental(107, "Gustavo", "Helena", 240000);
  const h = await rental(108, "Heloísa", "Ivan", 160000);
  const i = await rental(109, "Isabel", "José", 130000);
  const status = (r, period = month) =>
    rpc("owner_monthly_payout_status", [r.owner, period]);
  const receive = async (r, period, value, day, charges = {}) => {
    await rpc("owner_rent_receive_statement", [
      r.owner,
      r.lease,
      period,
      key(),
      {
        amount_cents: String(value),
        iptu_cents: "0",
        interest_cents: "0",
        condo_cents: "0",
        occurred_on: date(day),
        version: 0,
        iptu_version: 0,
        iptu_expected: charges.iptu_cents || "0",
        ...charges,
      },
    ]);
  };
  const payout = async (r, period, value, iptu = "0") => {
    const params = {
      paid_on: date(24),
      amount_cents: String(value),
      subtotal: String(BigInt(value) - BigInt(iptu)),
      iptu,
    };
    await rpc("owner_monthly_payout_register", [
      r.owner,
      period,
      key(),
      params,
    ]);
  };
  const extraCost = option(/avulsas/i);
  await rpc("owner_rent_add_expenses", [
    a.owner,
    a.lease,
    month,
    [
      ["Manutenção hidráulica", 10000],
      ["Troca do registro", 5000],
    ].map(([description, n]) => ({
      request_id: key(),
      description,
      expected_cents: String(n),
      category_id: extraCost,
    })),
  ]);
  await receive(a, month, 200000, 10, {
    iptu_cents: "7500",
    interest_cents: "5000",
    condo_cents: "12000",
  });
  await receive(b, prev, 100000, 2);
  await receive(c, month, 120000, 11, { iptu_cents: "7500" });
  await receive(i, month, 50000, 14);
  await receive(i, next, 130000, 15);

  for (const [r, suggested] of [
    [a, 189000],
    [b, 90000],
    [c, 100500],
    [i, 45000],
  ])
    assert.equal(Number((await status(r)).suggested), suggested);
  await payout(a, month, 189000, 7500);
  await payout(b, month, 90000);
  await payout(c, month, 100500);
  async function agreement(r, amount, honorarium, discount, expenses, net) {
    const id = await rpc("agreements_write", [
      key(),
      "create",
      { lease: r.lease, count: 1, amount, first_due: date(10) },
    ]);
    const [row] = await sql(
      "select id from public.agreement_installments where agreement_id=$1",
      id,
    );
    await rpc("agreements_write", [
      key(),
      "receive",
      { id: row.id, amount, date: date(12), honorarium, discount, expenses },
    ]);
    await rpc("agreements_write", [
      key(),
      "payout",
      { owner: r.owner, month, amount: net, date: date(15) },
    ]);
  }
  await agreement(d, 150000, 20000, 5000, 10000, 105800);
  await agreement(e, 100000, 10000, 5000, 5000, 72000);
  const first = (r, broker, amount, expenses) =>
    rpc("first_rent_write", [
      key(),
      {
        id: "",
        lease: r.lease,
        broker,
        method: option(/pix/i, "payment_method"),
        date: date(10),
        amount,
        expenses,
      },
    ]);
  const commissionA = await first(f, brokerA, 180000, 20000);
  const commissionB = await first(g, brokerB, 240000, 20000);
  await first(h, "", 160000, 0);

  const item = (broker, description, values) =>
    rpc("broker_commission_write", [
      key(),
      "item",
      { broker, month, description, ...values },
    ]);
  const credit = await item(brokerA, "Comissão de venda · exemplo", {
    closing_amount: "100000",
    commission_bps: 1000,
  });
  await item(brokerA, "Adiantamento · exemplo", {
    amount: "5000",
    receivable: "0",
  });
  const pay = (broker, amount, ids) =>
    rpc("broker_commission_write", [
      key(),
      "pay",
      { broker, month, amount, ids, date: date(18) },
    ]);
  await pay(brokerA, 85000, [commissionA, credit]);
  await pay(brokerB, 110000, [commissionB]);
  await rpc("boleto_month_save", [
    key(),
    { month, generated: 12, compensated: 10, version: 0 },
  ]);
  const now = (fn, description, expected_cents, category_id) =>
    rpc(fn, [
      key(),
      {
        description,
        expected_cents: String(expected_cents),
        occurred_on: date(10),
        category_id,
      },
    ]);
  await now(
    "finance_receive_now",
    "Vistoria de entrada",
    35000,
    option(/entradas avulsas/i, "income_category"),
  );
  await now("finance_pay_now", "Material de escritório", 8000, extraCost);
  await now("finance_bank_fee_now", "Tarifa de manutenção", 2950);
  for (const [amount_cents, refund_cents] of [
    [30000, 30000],
    [45000, 15000],
    [15000, 0],
  ]) {
    await rpc("legal_guide_create", [
      key(),
      {
        owner_id: a.owner,
        tenant_id: a.tenant,
        occurred_on: date(10),
        amount_cents,
        refund_cents,
        refund_on: refund_cents ? date(12) : null,
      },
    ]);
  }

  const fixed = option(/fixas/i),
    personal = option(/vanilson/i);
  const bill = (description, expected_cents, category_id) => ({
    description,
    expected_cents: String(expected_cents),
    category_id,
  });
  for (const line of [
    bill("Água, luz e IPTU da sede", 28000, fixed),
    bill("Aluguel da sede", 120000, fixed),
    bill("Contabilidade", 42000, fixed),
    bill("Almoços", 18000, fixed),
    bill("Celular pessoal", 9000, personal),
  ]) {
    await write("recurring_save", {
      ...line,
      start_month: month,
      end_month: null,
      interval_months: 1,
      due_day: 10,
      month,
    });
  }
  await rpc("finance_ensure_recurring_month", [month]);
  const models = await rpc("finance_recurring_month", [month]);
  assert.equal(models.length, 5);
  for (const row of models)
    await rpc("finance_recurring_settle", [
      key(),
      { id: row.id, amount_cents: row.expected, occurred_on: date(13) },
    ]);
  async function payable(description, amount, category, due, paid = true) {
    const { id } = await write("create", {
      ...bill(description, amount, category),
      direction: "outflow",
      due_on: date(due),
      reference_month: month,
    });
    if (paid)
      await rpc("finance_payable_settle", [
        key(),
        { id, amount_cents: amount, occurred_on: date(15) },
      ]);
  }
  await payable("Transporte pessoal", 6000, personal, 10);
  await payable("Papelaria", 4000, extraCost, 10);
  await payable("Serviço pendente", 2000, extraCost, 31, false);
  await payable("Manutenção vencida", 3000, extraCost, 5, false);
  const banks = Object.fromEntries(
    (await rpc("monthly_summary", [month])).banks.map(({ id }, idx) => [
      id,
      [100000, 20000, 30000][idx],
    ]),
  );
  await rpc("summary_balances_save", [
    key(),
    { month, previous: "50000", version: 0, banks },
  ]);

  async function cash(direction, category_id, description, n) {
    const { id } = await write("create", {
      ...bill(description, n, category_id),
      direction,
      due_on: date(16),
      reference_month: month,
    });
    await write("settle", {
      id,
      amount_cents: n,
      occurred_on: date(16),
      bank_account_id: option(/bradesco/i, "bank_account"),
      payment_method_id: option(/pix/i, "payment_method"),
    });
  }
  await cash("outflow", option(/^iptu$/i), "IPTU pago pela imobiliária", 17500);
  await cash(
    "inflow",
    option(/reembolsos/i, "income_category"),
    "Reembolso parcial da manutenção",
    3000,
  );
  const summary = await rpc("monthly_summary", [month]);

  const list = (direction, filter = null) =>
    rpc("finance_list_period_filtered", [
      direction,
      false,
      month,
      null,
      null,
      null,
      1,
      null,
      false,
      null,
      filter,
    ]);

  // Recalculated independently from the December worksheet, in cents.
  // D98 includes all paid fixed expenses, including D77 and D79.
  const expected = {
    rent: 217000 + 100000 + 120000 + 50000,
    agreement: 150000 + 100000,
    first: 160000 + 180000 + 240000,
    extra: 35000,
    boleto: 10 * 550,
    advance: 130000,
    fixed: 42000 + 28000 + 18000 + 120000,
    other: 8000 + 4000,
    vanilson: 9000 + 6000,
    iptu: 17500 - 7500 - 7500,
    fees: 2950,
    guides: 30000 + 45000 + 15000 - 30000 - 15000,
    owner: 15000,
    miscRefund: -3000,
    payout: 189000 + 100500 + 105800 + 72000,
    ["broker:" + brokerA]: 80000 - 5000 + 10000,
    ["broker:" + brokerB]: 110000,
    previousPayout: 90000,
  };
  assert.deepEqual(
    summary.totals,
    Object.fromEntries(
      Object.entries(expected).map(([name, value]) => [name, String(value)]),
    ),
  );
  assert.deepEqual(
    summary.banks.map((row) => row.value),
    ["100000", "20000", "30000"],
  );
  assert.equal(summary.previous, "50000");
  const { generated, compensated } = await rpc("boleto_month_read", [month]);
  assert.deepEqual(
    [generated * 550, compensated * 550, (generated - compensated) * 550],
    [6600, 5500, 1100],
  );
  assert.deepEqual(
    await sql(
      "select subtotal,administration,payout from public.agreement_installments order by paid desc",
    ),
    [
      { subtotal: 115000, administration: 9200, payout: 105800 },
      { subtotal: 80000, administration: 8000, payout: 72000 },
    ],
  );
  assert.deepEqual(
    await sql(
      "select agency_commission,broker_commission from public.first_rent_receipts order by amount",
    ),
    [
      { agency_commission: 160000, broker_commission: 0 },
      { agency_commission: 80000, broker_commission: 80000 },
      { agency_commission: 110000, broker_commission: 110000 },
    ],
  );
  assert.equal((await list("outflow", "anterior")).totals.settled, "90000");
  assert.equal((await list("outflow", "atual")).totals.settled, "467300");
  const outgoing = (await list("outflow")).totals;
  assert.equal(outgoing.pending, "5000");
  assert.equal(outgoing.settled, "1112750");
  assert.equal((await list("inflow")).totals.settled, "1320500");
  const movements = await sql(
    "select direction,sum(amount_cents)::int as cents from public.cash_movements where occurred_on >= $1 and occurred_on < $2 group by direction order by direction",
    month,
    next,
  );
  assert.deepEqual(movements, [
    { direction: "inflow", cents: 1550500 },
    { direction: "outflow", cents: 1112750 },
  ]);
  assert.equal(movements[0].cents - movements[1].cents, 437750);
  assert.deepEqual((await rpc("monthly_summary", [next])).totals, {});
  console.log("Dezembro de 2026 · fechamento conferido em centavos.");
}
