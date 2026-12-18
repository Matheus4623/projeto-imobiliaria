import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { serverSupabase } from "@/lib/supabase/server";
import { can, type Permission, workspaceRoles } from "./permissions";

export const workspaceCookie = "gsi-organization";

const membershipSchema = z.object({
  role: z.enum(workspaceRoles),
  organization: z.object({ id: z.uuid(), slug: z.string(), name: z.string() }),
});

export const getWorkspace = cache(async () => {
  const supabase = await serverSupabase();
  if (!supabase) redirect("/login");
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) redirect("/login");

  const { data, error } = await supabase
    .from("organization_members")
    .select("role, organization:organizations!inner(id, slug, name)")
    .eq("user_id", user.id)
    .eq("active", true)
    .order("organization_id");
  if (error) throw new Error("Falha ao consultar o vínculo da organização.");

  const memberships = z.array(membershipSchema).parse(data);
  const selected = (await cookies()).get(workspaceCookie)?.value;
  const membership =
    memberships.find(({ organization }) => organization.slug === selected) ??
    memberships[0];
  if (!membership) redirect("/sem-acesso");

  return { supabase, user, membership, memberships };
});

export async function requirePermission(permission: Permission) {
  const context = await getWorkspace();
  if (!can(context.membership.role, permission)) redirect("/sem-acesso");
  return context;
}
