"use client";

import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function DashboardError({ reset }: { reset: () => void }) {
  return (
    <div className="surface dashboard-error" role="alert">
      <CircleAlert aria-hidden="true" />
      <h1>Não foi possível carregar o painel</h1>
      <p>Tente consultar o período novamente.</p>
      <Button type="button" onClick={reset}>
        Tentar novamente
      </Button>
    </div>
  );
}
