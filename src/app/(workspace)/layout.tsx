import type { ReactNode } from "react";
import { Suspense } from "react";
import { PayableDueAlert } from "@/features/finance/payable-due-alert";
import { WorkspaceShell } from "@/components/workspace-shell";
import { requirePermission } from "@/features/auth/workspace";
import "@/features/finance/finance.css";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { user, membership } = await requirePermission("consult");
  return (
    <WorkspaceShell
      organization={membership.organization.name}
      email={user.email ?? ""}
      role={membership.role}
    >
      {children}
      <Suspense fallback={null}>
        <PayableDueAlert />
      </Suspense>
    </WorkspaceShell>
  );
}
