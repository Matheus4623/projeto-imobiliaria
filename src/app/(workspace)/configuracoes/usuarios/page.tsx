import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { z } from "zod";
import { requirePermission } from "@/features/auth/workspace";
import { roleLabels, workspaceRoles } from "@/features/auth/permissions";
import { CreateUser, EditAccess } from "@/features/auth/user-forms";

export const metadata = { title: "Usuários" };

export default async function UsersPage() {
  const {
    supabase,
    user,
    membership: { organization },
  } = await requirePermission("manage");
  const { data, error } = await supabase.rpc("workspace_users", {
    p_org: organization.id,
  });
  const users = z
    .array(
      z.object({
        id: z.uuid(),
        email: z.string().nullable(),
        role: z.enum(workspaceRoles),
      }),
    )
    .safeParse(data);
  return (
    <>
      <Link className="finance-back" href="/configuracoes">
        <ArrowLeft size={16} aria-hidden /> Configurações
      </Link>
      <div className="page-heading">
        <div>
          <h1>Usuários</h1>
          <p>{organization.name}</p>
        </div>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(310px,360px)_1fr]">
        <section className="surface finance-section">
          <div className="section-heading">
            <h2>Novo usuário</h2>
          </div>
          <CreateUser org={organization.id} />
        </section>
        <section className="surface finance-section">
          <div className="section-heading">
            <h2>Usuários ativos</h2>
          </div>
          {error || !users.success ? (
            <p role="alert">
              Erro ao consultar usuários. Confira se o banco está atualizado.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {users.data.map((member) => {
                const email = member.email || member.id;
                return (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    key={member.id}
                  >
                    <span className="min-w-0 font-medium wrap-anywhere">
                      {email}
                      {member.id === user.id && (
                        <small className="ml-2 text-muted-foreground">
                          (você)
                        </small>
                      )}
                    </span>
                    {member.id === user.id ? (
                      <span className="text-primary">
                        {roleLabels[member.role]}
                      </span>
                    ) : (
                      <EditAccess
                        key={member.role}
                        org={organization.id}
                        id={member.id}
                        email={email}
                        previous={member.role}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
