import { ShieldAlert } from "lucide-react";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { signOut } from "@/features/auth/actions";
import { serverSupabase } from "@/lib/supabase/server";

export const metadata = { title: "Acesso restrito" };

export default async function NoAccessPage({
  searchParams,
}: {
  searchParams: Promise<{ erro?: string }>;
}) {
  const supabase = await serverSupabase();
  if (!supabase) redirect("/login");
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/login");
  const { erro } = await searchParams;

  return (
    <>
      <div className="auth-symbol">
        <ShieldAlert size={23} aria-hidden="true" />
      </div>
      <h1>Acesso restrito</h1>
      <p className="auth-intro">
        Sua conta precisa de um vínculo ativo e da permissão adequada. Entre em
        contato com um administrador.
      </p>
      {erro === "saida" && (
        <p role="alert">Não foi possível encerrar a sessão. Tente novamente.</p>
      )}
      <form action={signOut} className="auth-form">
        <Button type="submit" variant="outline">
          Sair da conta
        </Button>
      </form>
    </>
  );
}
