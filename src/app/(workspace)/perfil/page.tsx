import { Building2, LogOut, ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOut, switchWorkspace } from "@/features/auth/actions";
import { roleLabels } from "@/features/auth/permissions";
import { requirePermission } from "@/features/auth/workspace";

export const metadata = { title: "Meu perfil" };

export default async function ProfilePage() {
  const { user, membership, memberships } = await requirePermission("consult");
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Meu perfil</h1>
          <p>Consulte seu acesso à plataforma.</p>
        </div>
      </div>
      <section className="surface profile-card" aria-label="Dados da conta">
        <dl>
          <div>
            <UserRound aria-hidden="true" />
            <dt>E-mail</dt>
            <dd>{user.email ?? "E-mail indisponível"}</dd>
          </div>
          <div>
            <Building2 aria-hidden="true" />
            <dt>Organização ativa</dt>
            <dd>{membership.organization.name}</dd>
          </div>
          <div>
            <ShieldCheck aria-hidden="true" />
            <dt>Perfil de acesso</dt>
            <dd>{roleLabels[membership.role]}</dd>
          </div>
        </dl>
        {memberships.length > 1 && (
          <form action={switchWorkspace} className="profile-organization">
            <label htmlFor="organization">Trocar de organização</label>
            <select
              id="organization"
              name="organization"
              defaultValue={membership.organization.slug}
            >
              {memberships.map(({ organization }) => (
                <option key={organization.id} value={organization.slug}>
                  {organization.name}
                </option>
              ))}
            </select>
            <Button type="submit" variant="outline">
              Trocar organização
            </Button>
          </form>
        )}
        <form action={signOut}>
          <Button type="submit" variant="outline">
            <LogOut aria-hidden="true" /> Sair da conta
          </Button>
        </form>
      </section>
    </>
  );
}
