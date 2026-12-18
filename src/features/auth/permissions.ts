export const workspaceRoles = ["admin", "finance", "viewer"] as const;
export type WorkspaceRole = (typeof workspaceRoles)[number];

export const roleLabels: Record<WorkspaceRole, string> = {
  admin: "Administrador",
  finance: "Financeiro",
  viewer: "Somente leitura",
};

const permissions = {
  consult: ["admin", "finance", "viewer"],
  operate: ["admin", "finance"],
  manage: ["admin"],
} as const satisfies Record<string, readonly WorkspaceRole[]>;

export type Permission = keyof typeof permissions;

export function can(role: WorkspaceRole, permission: Permission) {
  const roles: readonly WorkspaceRole[] = permissions[permission];
  return roles.includes(role);
}
