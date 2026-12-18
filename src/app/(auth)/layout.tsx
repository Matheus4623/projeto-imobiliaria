import type { ReactNode } from "react";
import { LockKeyhole } from "lucide-react";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-layout">
      <aside className="auth-brand">
        <div className="blueprint" aria-hidden="true">
          <div className="blueprint-frame" />
          <div className="blueprint-roof" />
          <div className="blueprint-inner" />
          <div className="blueprint-pillar" />
        </div>
        <Brand className="auth-logo" priority />
        <div className="auth-brand-copy">
          <div className="brand-rule" aria-hidden="true" />
          <p>
            Gestão financeira
            <br />e administrativa<span>.</span>
          </p>
          <div className="auth-brand-summary">
            Movimentações, repasses e fechamento da Gran Sul em um só lugar.
          </div>
        </div>
        <p className="auth-brand-footer">
          <LockKeyhole aria-hidden="true" /> Ambiente interno da Gran Sul
          Imóveis
        </p>
      </aside>
      <main className="auth-main" id="conteudo">
        <div className="auth-theme">
          <ThemeToggle />
        </div>
        <div className="auth-panel">{children}</div>
        <footer className="auth-footer">
          Gran Sul Imóveis <span aria-hidden="true">·</span> Gestão interna
        </footer>
      </main>
    </div>
  );
}
