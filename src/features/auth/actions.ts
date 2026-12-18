"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { applicationUrl, sessionCookieOptions } from "@/lib/supabase/config";
import { serverSupabase } from "@/lib/supabase/server";
import {
  type AuthState,
  emailSchema,
  loginSchema,
  resetSchema,
} from "./validation";
import { getWorkspace, workspaceCookie } from "./workspace";

const unavailable = {
  error: "A conexão com a autenticação ainda não foi configurada.",
};

export async function signIn(_: AuthState, form: FormData): Promise<AuthState> {
  const input = loginSchema.safeParse({
    email: String(form.get("email") ?? "").trim(),
    password: form.get("password"),
  });
  if (!input.success)
    return { error: "Informe um e-mail e uma senha válidos." };

  const supabase = await serverSupabase();
  if (!supabase) return unavailable;
  const { error } = await supabase.auth.signInWithPassword(input.data);
  if (error) {
    return {
      error:
        error.status === 429
          ? "Muitas tentativas. Aguarde alguns instantes e tente novamente."
          : "Não foi possível entrar. Confira suas credenciais e tente novamente.",
    };
  }
  redirect("/dashboard");
}

export async function requestReset(
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const email = emailSchema.safeParse(String(form.get("email") ?? "").trim());
  if (!email.success) return { error: "Informe um e-mail válido." };
  const supabase = await serverSupabase();
  if (!supabase) return unavailable;

  const { error } = await supabase.auth.resetPasswordForEmail(email.data, {
    redirectTo: new URL("/redefinir-senha", applicationUrl()).toString(),
  });
  if (error && (error.status === undefined || error.status >= 500)) {
    return {
      error:
        "A recuperação está temporariamente indisponível. Tente novamente.",
    };
  }
  return {
    success:
      "Se este e-mail estiver cadastrado, você receberá um link para redefinir a senha.",
  };
}

export async function updatePassword(
  _: AuthState,
  form: FormData,
): Promise<AuthState> {
  const input = resetSchema.safeParse({
    token: form.get("token"),
    password: form.get("password"),
    confirmation: form.get("confirmation"),
  });
  if (!input.success)
    return {
      error: input.error.issues[0]?.message ?? "Revise os dados informados.",
    };
  const supabase = await serverSupabase();
  if (!supabase) return unavailable;

  const { error: verificationError } = await supabase.auth.verifyOtp({
    type: "recovery",
    token_hash: input.data.token,
  });
  if (verificationError) {
    return {
      error:
        "Este link é inválido ou expirou. Solicite um novo link de recuperação.",
    };
  }

  const { error } = await supabase.auth.updateUser({
    password: input.data.password,
  });
  const { error: signOutError } = await supabase.auth.signOut({
    scope: error ? "local" : "global",
  });
  if (error)
    return {
      error:
        "Não foi possível salvar a senha. Solicite um novo link de recuperação.",
    };
  if (signOutError) redirect("/sem-acesso?erro=saida");
  redirect("/login?senha=alterada");
}

export async function signOut() {
  const supabase = await serverSupabase();
  if (supabase) {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    if (error) redirect("/sem-acesso?erro=saida");
  }
  (await cookies()).delete(workspaceCookie);
  redirect("/login");
}

export async function switchWorkspace(form: FormData) {
  const context = await getWorkspace();
  const membership = context.memberships.find(
    ({ organization }) => organization.slug === form.get("organization"),
  );
  if (!membership) redirect("/dashboard");

  (await cookies()).set(workspaceCookie, membership.organization.slug, {
    ...sessionCookieOptions(),
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  redirect("/dashboard");
}
