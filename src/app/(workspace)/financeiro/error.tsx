"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function FinanceError({ reset }: { reset: () => void }) {
  return (
    <div className="surface dashboard-error" role="alert">
      <CircleAlert aria-hidden="true" />
      <h1>Não foi possível abrir o financeiro</h1>
      <p>
        Verifique a conexão e se a configuração do banco financeiro está
        atualizada.
      </p>
      <Button onClick={reset}>Tentar novamente</Button>
    </div>
  );
}
