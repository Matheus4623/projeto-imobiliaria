import { KeyRound } from "lucide-react";
import Link from "next/link";
import { AuthNotice, BackToLogin, ResetForm } from "@/features/auth/forms";
import { supabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Redefinir senha" };

export default async function ResetPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string }>;
}) {
  const { token_hash: token } = await searchParams;
  return (
    <>
      <div className="auth-symbol">
        <KeyRound size={23} aria-hidden="true" />
      </div>
      <h1>Redefinir senha</h1>
      <p className="auth-intro">Crie uma nova senha para acessar sua conta.</p>
      {supabaseConfig() &&
      typeof token === "string" &&
      /^[a-zA-Z0-9_-]{16,256}$/.test(token) ? (
        <ResetForm token={token} />
      ) : (
        <div className="auth-form">
          <AuthNotice>Solicite um link válido para continuar.</AuthNotice>
          <Link className="auth-forgot" href="/recuperar-senha">
            Solicitar link de recuperação
          </Link>
          <BackToLogin />
        </div>
      )}
    </>
  );
}
