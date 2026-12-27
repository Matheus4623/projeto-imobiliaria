"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { supabaseConfig } from "@/lib/supabase/config";
import { workspaceRoles } from "./permissions";
import { emailSchema, passwordSchema, type AuthState } from "./validation";
import { requirePermission } from "./workspace";

const route = "/configuracoes/usuarios";
const role = z.enum(workspaceRoles);
const createSchema = passwordSchema.safeExtend({ email: emailSchema, role });
const changeSchema = z.object({ id: z.uuid(), role, previous: role });

export async function createWorkspaceUser(
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const { user, membership, supabase } = await requirePermission("manage");
  const org = membership.organization.id;
  if (form.get("org") !== org)
    return { error: "A organização mudou. Atualize a página." };
  const input = createSchema.safeParse({
    email: String(form.get("email") ?? "")
      .trim()
      .toLowerCase(),
    role: form.get("role"),
    password: form.get("password"),
    confirmation: form.get("confirmation"),
  });
  if (!input.success) return { error: input.error.issues[0].message };
  const config = supabaseConfig();
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!config || !key)
    return {
      error:
        "Configure a chave administrativa do Supabase no servidor para cadastrar usuários.",
    };
  const { error: accessError } = await supabase.rpc("workspace_users", {
    p_org: org,
  });
  if (accessError)
    return {
      error:
        "Acesso indisponível. Confira as permissões e as atualizações do banco.",
    };
  const client = createClient(config.url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
  const { email, password, role: level } = input.data;
  const { error } = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    app_metadata: {
      workspace_provision: { organization: org, actor: user.id, role: level },
    },
  });
  if (error) {
    if (error.code === "email_exists" || error.code === "user_already_exists")
      return { error: "Este e-mail já está cadastrado." };
    if (error.code === "weak_password")
      return { error: "Escolha uma senha mais forte." };
    return {
      error:
        "Falha ao cadastrar. Confira a configuração do Supabase e atualize a lista antes de tentar novamente.",
    };
  }
  revalidatePath(route);
  return { success: "Usuário cadastrado. O acesso já está disponível." };
}

export async function changeWorkspaceRole(
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const { user, membership, supabase } = await requirePermission("manage");
  const input = changeSchema.safeParse(Object.fromEntries(form));
  if (
    !input.success ||
    input.data.id === user.id ||
    form.get("org") !== membership.organization.id
  )
    return { error: "Confira o usuário e o nível de acesso." };
  const { error } = await supabase.rpc("workspace_change_role", {
    p_org: membership.organization.id,
    p_user: input.data.id,
    p_previous: input.data.previous,
    p_role: input.data.role,
  });
  revalidatePath(route);
  if (error)
    return {
      error:
        "Não foi possível alterar o acesso. Confira o perfil atual e tente novamente.",
    };
  return { success: "Acesso atualizado." };
}
