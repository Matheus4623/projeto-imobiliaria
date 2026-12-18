import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const organizationA = "00000000-0000-4000-8000-000000000001";
const organizationB = "00000000-0000-4000-8000-000000000002";
const memberA = "00000000-0000-4000-8000-000000000011";
const memberB = "00000000-0000-4000-8000-000000000012";
const inactive = "00000000-0000-4000-8000-000000000013";
const db = new PGlite();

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
  await db.exec(
    await readFile(
      new URL(
        "../../supabase/migrations/20261212000100_foundation.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(`
    insert into auth.users (id) values ('${memberA}'), ('${memberB}'), ('${inactive}');
    insert into public.organizations (id, slug, name) values
      ('${organizationA}', 'teste-a', 'Imobiliária A'), ('${organizationB}', 'teste-b', 'Imobiliária B');
    insert into public.organization_members (organization_id, user_id, role, active) values
      ('${organizationA}', '${memberA}', 'viewer', true),
      ('${organizationB}', '${memberB}', 'finance', true),
      ('${organizationA}', '${inactive}', 'admin', false);
    insert into public.cash_movements (organization_id, direction, amount_cents, occurred_on, description, idempotency_key) values
      ('${organizationA}', 'inflow', 50123, '2026-12-31', 'Entrada fictícia', gen_random_uuid()),
      ('${organizationA}', 'outflow', 2050, '2026-12-01', 'Saída fictícia', gen_random_uuid()),
      ('${organizationA}', 'inflow', 9, '2026-11-30', 'Mês anterior', gen_random_uuid()),
      ('${organizationA}', 'inflow', 99, '2027-01-01', 'Mês seguinte', gen_random_uuid()),
      ('${organizationB}', 'inflow', 1, '2026-12-08', 'Outra organização', gen_random_uuid());
  `);
});

afterAll(() => db.close());

async function asRole(
  role: "anon" | "authenticated",
  user: string,
  run: () => Promise<void>,
) {
  await db.exec(role === "anon" ? "set role anon" : "set role authenticated");
  try {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      user,
    ]);
    await run();
  } finally {
    await db.exec("reset role");
  }
}

describe("migrations e isolamento", () => {
  it("restringe a organização, o vínculo e as movimentações do usuário", async () => {
    await asRole("authenticated", memberA, async () => {
      expect(
        (await db.query("select slug from public.organizations")).rows,
      ).toEqual([{ slug: "teste-a" }]);
      expect(
        (await db.query("select role from public.organization_members")).rows,
      ).toEqual([{ role: "viewer" }]);
      expect(
        (await db.query("select description from public.cash_movements")).rows,
      ).toHaveLength(4);
      await expect(
        db.query("select public.dashboard_cash_summary($1, '2026-12-01')", [
          organizationB,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("nega acesso a vínculos inativos e a visitantes", async () => {
    await asRole("authenticated", inactive, async () => {
      expect(
        (await db.query("select id from public.organizations")).rows,
      ).toEqual([]);
      expect(
        (await db.query("select id from public.cash_movements")).rows,
      ).toEqual([]);
    });
    await asRole("anon", "", async () => {
      await expect(
        db.query("select id from public.organizations"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        db.query("select public.dashboard_cash_summary($1, '2026-12-01')", [
          organizationA,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    });
  });

  it("agrega os centavos confirmados e limita os registros recentes ao mês", async () => {
    await asRole("authenticated", memberA, async () => {
      const result = await db.query<{
        summary: {
          series: { month: string; inflow: string; outflow: string }[];
          recent: { description: string }[];
        };
      }>("select public.dashboard_cash_summary($1, '2026-12-01') as summary", [
        organizationA,
      ]);
      const { series, recent } = result.rows[0].summary;
      expect(series).toHaveLength(6);
      expect(series.at(-2)).toMatchObject({ month: "2026-11-01", inflow: "9" });
      expect(series.at(-1)).toEqual({
        month: "2026-12-01",
        inflow: "50123",
        outflow: "2050",
      });
      expect(recent.map(({ description }) => description)).toEqual([
        "Entrada fictícia",
        "Saída fictícia",
      ]);
      await expect(
        db.query("select public.dashboard_cash_summary($1, '2026-12-02')", [
          organizationA,
        ]),
      ).rejects.toMatchObject({ code: "22023" });
    });
  });

  it("mantém a escrita protegida mesmo para o financeiro", async () => {
    await asRole("authenticated", memberB, async () => {
      await expect(
        db.query("update public.organization_members set role = 'admin'"),
      ).rejects.toMatchObject({ code: "42501" });
      await expect(
        db.query("delete from public.cash_movements"),
      ).rejects.toMatchObject({ code: "42501" });
    });
  });
});
