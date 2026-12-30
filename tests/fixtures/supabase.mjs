import { createServer } from "node:http";
import { createHmac, randomUUID, scryptSync } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// Autenticação fictícia para testes locais. As operações financeiras executam as migrations reais.
const fixtureSigningKey = "local-playwright-fixture";
const password = "senha-ficticia-123";
const recoveryToken = "token-de-recuperacao-ficticio";
const user = account(
  "00000000-0000-4000-8000-000000000010",
  "equipe@example.test",
);
const unlinked = account(
  "00000000-0000-4000-8000-000000000011",
  "sem-vinculo@example.test",
);
const admin = account(
  "00000000-0000-4000-8000-000000000012",
  "admin@example.test",
);
const finance = account(
  "00000000-0000-4000-8000-000000000013",
  "financeiro@example.test",
);
const accounts = [user, unlinked, admin, finance];
const roles = new Map([
  [user.id, "viewer"],
  [admin.id, "admin"],
  [finance.id, "finance"],
]);
const organization = {
  id: "00000000-0000-4000-8000-000000000001",
  slug: "gran-sul",
  name: "Gran Sul Imóveis",
};

function account(id, email) {
  return {
    id,
    email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
  };
}

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function session(account) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const input =
    encode({ typ: "JWT", alg: "HS256" }) +
    "." +
    encode({ sub: account.id, exp, role: "authenticated" });
  const signature = createHmac("sha256", fixtureSigningKey)
    .update(input)
    .digest("base64url");
  return {
    access_token: input + "." + signature,
    refresh_token: account.id,
    token_type: "bearer",
    expires_in: 3600,
    user: account,
  };
}

function authorizedUser(authorization = "") {
  const token = authorization.replace(/^Bearer /, "");
  const [header, payload, signature] = token.split(".");
  if (
    !payload ||
    createHmac("sha256", fixtureSigningKey)
      .update(header + "." + payload)
      .digest("base64url") !== signature
  )
    return null;
  const { sub } = JSON.parse(Buffer.from(payload, "base64url").toString());
  return accounts.find((candidate) => candidate.id === sub);
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString() || "{}");
}

const migrations = [
  "20261212000100_foundation.sql",
  "20261212000200_finance.sql",
  "20261213000100_registry.sql",
  "20261213000200_lease_cash.sql",
  "20261213000300_owner_expenses.sql",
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
];
const prepareClosing = process.argv.includes("--preparar-fechamento");
const dataDir = process.env.GSI_FIXTURE_DATA_DIR;
const backup = process.env.GSI_FIXTURE_BACKUP;
const restoredThrough = process.env.GSI_FIXTURE_BACKUP_THROUGH;
if (backup && (!dataDir || !migrations.includes(restoredThrough))) {
  throw new Error(
    "Informe o diretório persistente e a última migration do backup.",
  );
}
if (prepareClosing && backup)
  throw new Error("O fechamento de exemplo exige uma base nova.");
if (backup || (prepareClosing && dataDir)) {
  const files = await readdir(dataDir).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return [];
  });
  if (files.length) throw new Error("O diretório de destino deve estar vazio.");
}
const db = new PGlite({
  ...(dataDir ? { dataDir } : {}),
  ...(backup ? { loadDataDir: new Blob([await readFile(backup)]) } : {}),
});
const initialized = (
  await db.query(
    "select to_regclass('public.organizations') is not null as exists",
  )
).rows[0].exists;
const applyMigration = async (migration) => {
  const sql = await readFile(
    new URL("../../supabase/migrations/" + migration, import.meta.url),
    "utf8",
  );
  await db.exec(sql);
};
if (initialized) {
  await db.exec(
    "alter table auth.users add column if not exists email text unique, add column if not exists raw_app_meta_data jsonb",
  );
}
if (!initialized) {
  await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  create table auth.users (id uuid primary key, email text unique, raw_app_meta_data jsonb);
  create function auth.uid() returns uuid stable language sql
    as $body$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $body$;
  grant usage on schema auth to authenticated;
`);

  for (const migration of migrations) await applyMigration(migration);
  await db.query(
    "insert into public.organizations (id, slug, name) values ($1, $2, $3)",
    [organization.id, organization.slug, organization.name],
  );
  for (const account of accounts) {
    await db.query("insert into auth.users (id) values ($1)", [account.id]);
    const role = roles.get(account.id);
    if (role)
      await db.query(
        "insert into public.organization_members (organization_id, user_id, role) values ($1, $2, $3)",
        [organization.id, account.id, role],
      );
  }
  if (!prepareClosing) {
    await db.query(
      `
  insert into public.cash_movements (organization_id, direction, amount_cents, occurred_on, description, idempotency_key)
  values ($1, 'inflow', 125000, '2023-12-12', 'Recebimento de teste', gen_random_uuid()),
         ($1, 'outflow', 27500, '2023-12-05', 'Pagamento de teste', gen_random_uuid())
`,
      [organization.id],
    );
    await db.query(
      "insert into public.finance_options (organization_id, kind, name) values ($1, 'bank_account', 'Conta operacional de teste')",
      [organization.id],
    );
  }
}
if (dataDir) {
  await db.exec(
    "create table if not exists gsi_private.fixture_migrations (name text primary key)",
  );
  const applied = new Set(
    (
      await db.query("select name from gsi_private.fixture_migrations")
    ).rows.map((row) => row.name),
  );
  if (applied.size === 0) {
    if (initialized && !restoredThrough)
      throw new Error(
        "Informe a última migration para inicializar o banco restaurado.",
      );
    const count = initialized
      ? migrations.indexOf(restoredThrough) + 1
      : migrations.length;
    for (const migration of migrations.slice(0, count)) {
      await db.query(
        "insert into gsi_private.fixture_migrations (name) values ($1)",
        [migration],
      );
      applied.add(migration);
    }
  }
  for (const migration of migrations.filter((name) => !applied.has(name))) {
    const sql = await readFile(
      new URL("../../supabase/migrations/" + migration, import.meta.url),
      "utf8",
    );
    await db.transaction(async (tx) => {
      await tx.exec(sql);
      await tx.query(
        "insert into gsi_private.fixture_migrations (name) values ($1)",
        [migration],
      );
    });
  }
}
if (prepareClosing) {
  const { seedClosing } = await import("./monthly-closing.mjs");
  try {
    await seedClosing(db, organization.id, finance.id);
  } catch (error) {
    console.error(error.message, error.where?.split("\n")[0]);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
  process.exit(process.exitCode ?? 0);
}
await db.exec(
  "alter table auth.users add column if not exists fixture_hash text",
);
for (const item of accounts) {
  await db.query(
    "update auth.users set email=$1 where id=$2 and email is null",
    [item.email, item.id],
  );
}
for (const row of (
  await db.query(
    "select id,email from auth.users where fixture_hash is not null",
  )
).rows) {
  accounts.push(account(row.id, row.email));
}

const functions = {
  workspace_users: ["$1", ["p_org"]],
  workspace_change_role: [
    "$1, $2, $3, $4",
    ["p_org", "p_user", "p_previous", "p_role"],
  ],
  monthly_summary: ["$1, $2", ["p_org", "p_month"]],
  summary_balances_save: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  finance_ensure_recurring_month: ["$1, $2", ["p_org", "p_month"]],
  boleto_month_read: ["$1, $2", ["p_org", "p_month"]],
  boleto_month_save: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  broker_pay_selected: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  first_rents_read: ["$1, $2, $3", ["p_org", "p_month", "p_query"]],
  broker_commissions_read: ["$1, $2, $3", ["p_org", "p_month", "p_broker"]],
  first_rent_write: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  broker_commission_write: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_key", "p_action", "p_data"],
  ],
  agreements_read: ["$1, $2, $3", ["p_org", "p_month", "p_query"]],
  agreements_write: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_key", "p_action", "p_data"],
  ],
  dashboard_cash_summary: ["$1, $2", ["p_organization_id", "p_month"]],
  finance_options_list: ["$1", ["p_org"]],
  owner_rent_overview: [
    "$1, $2, $3, $4",
    ["p_org", "p_month", "p_query", "p_page"],
  ],
  owner_rent_list: [
    "$1, $2, $3, $4",
    ["p_org", "p_month", "p_query", "p_page"],
  ],
  owner_report_delivery: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_owner", "p_month", "p_action", "p_data"],
  ],
  owner_rent_report: ["$1, $2, $3", ["p_org", "p_owner", "p_month"]],
  owner_rent_detail: [
    "$1, $2, $3, $4, $5",
    ["p_org", "p_owner", "p_month", "p_page", "p_expense_page"],
  ],
  owner_monthly_payout_status: ["$1, $2, $3", ["p_org", "p_owner", "p_month"]],
  owner_monthly_payout_register: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_owner", "p_month", "p_key", "p_data"],
  ],
  owner_monthly_payout_list_filtered: [
    "$1, $2, $3, $4, $5",
    ["p_org", "p_month", "p_query", "p_page", "p_origin"],
  ],
  owner_monthly_payout_list: [
    "$1, $2, $3, $4",
    ["p_org", "p_month", "p_query", "p_page"],
  ],
  owner_rent_reset_receipt: [
    "$1, $2, $3, $4, $5, $6",
    ["p_org", "p_owner", "p_lease", "p_month", "p_version", "p_iptu_version"],
  ],
  owner_rent_receive_statement: [
    "$1, $2, $3, $4, $5, $6::jsonb",
    ["p_org", "p_owner", "p_lease", "p_month", "p_key", "p_data"],
  ],
  owner_monthly_discount_write: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_owner", "p_month", "p_key", "p_data"],
  ],
  owner_rent_receive: [
    "$1, $2, $3, $4, $5, $6::jsonb",
    ["p_org", "p_owner", "p_lease", "p_month", "p_key", "p_data"],
  ],
  owner_rent_edit_expense: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_owner", "p_month", "p_expense", "p_data"],
  ],
  owner_rent_remove_expense: [
    "$1, $2, $3, $4",
    ["p_org", "p_owner", "p_month", "p_expense"],
  ],
  owner_rent_allocate_expense: [
    "$1, $2, $3, $4, $5",
    ["p_org", "p_owner", "p_month", "p_expense", "p_lease"],
  ],
  lease_forecast_origin: ["$1, $2", ["p_org", "p_entry"]],
  lease_payout_context: ["$1, $2", ["p_org", "p_entry"]],
  owner_expense_context: ["$1, $2", ["p_org", "p_entry"]],
  owner_expense_properties: ["$1", ["p_org"]],
  owner_expense_create: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_property", "p_key", "p_data"],
  ],
  owner_rent_expense_list: [
    "$1, $2, $3, $4, $5, $6",
    ["p_org", "p_owner", "p_month", "p_property", "p_query", "p_page"],
  ],
  owner_expense_list: [
    "$1, $2, $3, $4, $5",
    ["p_org", "p_query", "p_owner", "p_property", "p_page"],
  ],
  lease_payout_create: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_source", "p_key", "p_data"],
  ],
  lease_cash_list: [
    "$1, $2, $3, $4, $5, $6, $7",
    ["p_org", "p_mode", "p_month", "p_basis", "p_status", "p_query", "p_page"],
  ],
  owner_rent_receive_boleto: [
    "$1, $2, $3, $4, $5, $6::jsonb",
    ["p_org", "p_owner", "p_lease", "p_month", "p_key", "p_data"],
  ],
  owner_rent_add_expenses: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_owner", "p_lease", "p_month", "p_data"],
  ],
  finance_receive_now: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  finance_bank_fee_now: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  finance_pay_now: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  legal_guide_create: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  legal_guide_refund: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  legal_guides_read: [
    "$1, $2, $3, $4",
    ["p_org", "p_month", "p_search", "p_page"],
  ],
  finance_payable_alerts: ["$1", ["p_org"]],
  finance_payables_list: [
    "$1, $2, $3, $4, $5, $6, $7, $8, $9",
    [
      "p_org",
      "p_month",
      "p_search",
      "p_status",
      "p_category",
      "p_page",
      "p_recurring",
      "p_include_overdue",
      "p_kind",
    ],
  ],
  finance_payable_settle: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  finance_recurring_month: ["$1, $2", ["p_org", "p_month"]],
  finance_recurring_settle: ["$1, $2, $3::jsonb", ["p_org", "p_key", "p_data"]],
  finance_recurring_list: ["$1", ["p_org"]],
  finance_detail: ["$1, $2", ["p_org", "p_id"]],
  finance_list_period_filtered: [
    "$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12",
    [
      "p_org",
      "p_direction",
      "p_open_only",
      "p_month",
      "p_search",
      "p_status",
      "p_category",
      "p_page",
      "p_recurring",
      "p_include_overdue",
      "p_broker",
      "p_payout_origin",
    ],
  ],
  finance_list_period_by_broker: [
    "$1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11",
    [
      "p_org",
      "p_direction",
      "p_open_only",
      "p_month",
      "p_search",
      "p_status",
      "p_category",
      "p_page",
      "p_recurring",
      "p_include_overdue",
      "p_broker",
    ],
  ],
  finance_list_period: [
    "$1, $2, $3, $4, $5, $6, $7, $8, $9, $10",
    [
      "p_org",
      "p_direction",
      "p_open_only",
      "p_month",
      "p_search",
      "p_status",
      "p_category",
      "p_page",
      "p_recurring",
      "p_include_overdue",
    ],
  ],
  finance_list: [
    "$1, $2, $3, $4, $5, $6, $7, $8, $9",
    [
      "p_org",
      "p_direction",
      "p_open_only",
      "p_month",
      "p_search",
      "p_status",
      "p_category",
      "p_page",
      "p_recurring",
    ],
  ],
  finance_write: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_key", "p_action", "p_data"],
  ],
  registry_write: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_kind", "p_id", "p_version", "p_data"],
  ],
  registry_rental_context: ["$1, $2, $3", ["p_org", "p_kind", "p_id"]],
  registry_write_with_rental: [
    "$1, $2, $3, $4, $5::jsonb",
    ["p_org", "p_kind", "p_id", "p_version", "p_data"],
  ],
  registry_read: [
    "$1, $2, $3, $4, $5, $6",
    ["p_org", "p_kind", "p_id", "p_query", "p_status", "p_offset"],
  ],
  registry_options: ["$1", ["p_org"]],
  lease_forecast_create: [
    "$1, $2, $3, $4::jsonb",
    ["p_org", "p_lease", "p_key", "p_data"],
  ],
};

createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1");
  const path = url.pathname;
  const send = (status, data) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(data === undefined ? undefined : JSON.stringify(data));
  };

  if (path === "/health") return send(200, { ok: true });
  if (
    path === "/auth/v1/admin/users" &&
    request.method === "POST" &&
    request.headers.apikey === "secret-fixture-only"
  ) {
    const input = await readJson(request);
    const item = account(randomUUID(), input.email);
    try {
      await db.transaction(async (tx) => {
        await tx.query(
          "insert into auth.users(id,email,fixture_hash) values ($1,$2,$3)",
          [
            item.id,
            item.email,
            scryptSync(input.password, item.id, 64).toString("hex"),
          ],
        );
        await tx.query(
          "update auth.users set raw_app_meta_data=$1 where id=$2",
          [JSON.stringify(input.app_metadata), item.id],
        );
      });
      accounts.push(item);
      return send(200, item);
    } catch (error) {
      return error.code === "23505"
        ? send(422, {
            error_code: "email_exists",
            code: "email_exists",
            msg: "Duplicate",
          })
        : send(400, { code: "invalid_user", msg: "Invalid user" });
    }
  }
  if (path === "/auth/v1/token") {
    const credentials = await readJson(request);
    const account = accounts.find(
      (candidate) => candidate.email === credentials.email,
    );
    const hash =
      account &&
      (
        await db.query("select fixture_hash from auth.users where id=$1", [
          account.id,
        ])
      ).rows[0]?.fixture_hash;
    const valid = hash
      ? scryptSync(credentials.password, account.id, 64).toString("hex") ===
        hash
      : credentials.password === password;
    return account && valid
      ? send(200, session(account))
      : send(400, { code: "invalid_credentials", msg: "Invalid credentials" });
  }
  if (path === "/auth/v1/recover") return send(200, {});
  if (path === "/auth/v1/verify") {
    const input = await readJson(request);
    return input.token_hash === recoveryToken && input.type === "recovery"
      ? send(200, session(user))
      : send(400, { code: "otp_expired", msg: "Invalid token" });
  }

  const authenticated = authorizedUser(request.headers.authorization);
  if (!authenticated)
    return send(401, { code: "bad_jwt", message: "Authentication required" });
  if (path === "/auth/v1/user") return send(200, authenticated);
  if (path === "/auth/v1/logout") return send(204);
  if (path === "/rest/v1/organization_members") {
    const result = await db.query(
      "select role from public.organization_members where user_id=$1 and organization_id=$2 and active",
      [authenticated.id, organization.id],
    );
    return send(
      200,
      result.rows.map(({ role }) => ({ role, organization })),
    );
  }
  const functionName = path.startsWith("/rest/v1/rpc/")
    ? path.slice("/rest/v1/rpc/".length)
    : "";
  if (Object.hasOwn(functions, functionName)) {
    const [placeholders, parameterNames] = functions[functionName];
    try {
      const input = await readJson(request);
      const parameters = parameterNames.map((name) =>
        name === "p_data" ? JSON.stringify(input[name]) : (input[name] ?? null),
      );
      const result = await db.transaction(async (tx) => {
        await tx.exec("set local role authenticated");
        await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
          authenticated.id,
        ]);
        return (
          await tx.query(
            "select public." +
              functionName +
              "(" +
              placeholders +
              ") as result",
            parameters,
          )
        ).rows[0].result;
      });
      return send(200, result);
    } catch (error) {
      return send(error.code === "42501" ? 403 : 400, {
        code: error.code,
        message: error.message,
        details: null,
        hint: null,
      });
    }
  }
  return send(404, { message: "Unknown fixture path" });
}).listen(Number(process.env.GSI_FIXTURE_PORT) || 54389, "127.0.0.1");
