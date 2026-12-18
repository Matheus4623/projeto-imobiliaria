import { KeyRound, ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";
import { AuthNotice, LoginForm } from "@/features/auth/forms";
import { supabaseConfig } from "@/lib/supabase/config";
import { serverSupabase } from "@/lib/supabase/server";

export const metadata = { title: "Entrar" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ senha?: string }>;
}) {
  const { senha } = await searchParams;
  const supabase = await serverSupabase();
  if (supabase) {
    const { data } = await supabase.auth.getUser();
    if (data.user) redirect("/dashboard");
  }
  const configured = !!supabaseConfig();

  return (
    <>
      <div className="auth-symbol">
        <KeyRound size={23} aria-hidden="true" />
      </div>
      <h1>Acesse sua conta</h1>
      <p className="auth-intro">
        Entre com suas credenciais para acessar o painel financeiro.
      </p>
      {!configured && (
        <AuthNotice>
          Conecte um projeto Supabase para habilitar o acesso.
        </AuthNotice>
      )}
      {senha === "alterada" && configured && (
        <AuthNotice success>
          Senha alterada. Entre com sua nova senha.
        </AuthNotice>
      )}
      <LoginForm configured={configured} />
      <div className="auth-help">
        <ShieldCheck size={17} aria-hidden="true" />
        <p>Acesso exclusivo para a equipe autorizada.</p>
      </div>
    </>
  );
}
