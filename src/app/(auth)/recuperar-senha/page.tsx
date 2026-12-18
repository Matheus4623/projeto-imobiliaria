import { MailCheck } from "lucide-react";
import { AuthNotice, RecoveryForm } from "@/features/auth/forms";
import { supabaseConfig } from "@/lib/supabase/config";

export const metadata = { title: "Recuperar senha" };

export default function RecoveryPage() {
  const configured = !!supabaseConfig();
  return (
    <>
      <div className="auth-symbol">
        <MailCheck size={23} aria-hidden="true" />
      </div>
      <h1>Recuperar senha</h1>
      <p className="auth-intro">
        Informe o e-mail utilizado na sua conta para receber um link de
        recuperação.
      </p>
      {!configured && (
        <AuthNotice>
          Conecte um projeto Supabase para habilitar a recuperação.
        </AuthNotice>
      )}
      <RecoveryForm configured={configured} />
    </>
  );
}
