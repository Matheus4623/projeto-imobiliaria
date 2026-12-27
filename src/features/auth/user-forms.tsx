"use client";

import { useActionState, useState } from "react";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { roleLabels, type WorkspaceRole } from "./permissions";
import { createWorkspaceUser, changeWorkspaceRole } from "./user-actions";
import type { AuthState } from "./validation";

function Feedback({ error, success }: AuthState) {
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  if (success)
    return (
      <p role="status" className="text-sm text-foreground">
        {success}
      </p>
    );
  return null;
}

function RoleSelect({
  label,
  initial,
  onChange,
}: {
  label: string;
  initial: WorkspaceRole;
  onChange?: (value: string) => void;
}) {
  return (
    <select
      name="role"
      aria-label={label}
      defaultValue={initial}
      className="finance-select text-sm"
      onChange={(event) => onChange?.(event.target.value)}
    >
      {(["viewer", "finance", "admin"] as const).map((value) => (
        <option key={value} value={value}>
          {roleLabels[value]}
        </option>
      ))}
    </select>
  );
}

export function CreateUser({ org }: { org: string }) {
  const [state, action, pending] = useActionState(createWorkspaceUser, {});
  return (
    <form className="mt-4 grid gap-4" action={action}>
      <input type="hidden" name="org" value={org} />
      <div className="finance-field">
        <label htmlFor="email">E-mail</label>
        <Input
          type="email"
          name="email"
          id="email"
          required
          autoComplete="off"
          maxLength={254}
        />
      </div>
      <div className="finance-field">
        <label htmlFor="password">Senha inicial</label>
        <Input
          type="password"
          name="password"
          id="password"
          placeholder="Pelo menos 12 caracteres"
          autoComplete="new-password"
          minLength={12}
          maxLength={72}
          required
        />
      </div>
      <div className="finance-field">
        <label htmlFor="confirmation">Confirmar senha</label>
        <Input
          type="password"
          id="confirmation"
          name="confirmation"
          autoComplete="new-password"
          required
        />
      </div>
      <div className="finance-field">
        <span className="text-xs font-semibold">Nível de acesso</span>
        <RoleSelect label="Nível de acesso" initial="viewer" />
      </div>
      <Feedback {...state} />
      <Button type="submit" disabled={pending}>
        <UserPlus aria-hidden />
        {pending ? "Cadastrando…" : "Cadastrar usuário"}
      </Button>
    </form>
  );
}

export function EditAccess({
  org,
  id,
  email,
  previous,
}: {
  org: string;
  id: string;
  email: string;
  previous: WorkspaceRole;
}) {
  const [state, action, pending] = useActionState(changeWorkspaceRole, {});
  const [selected, setSelected] = useState<string>(previous);
  return (
    <form
      action={action}
      className="grid w-full gap-2 sm:w-auto sm:grid-cols-[1fr_auto] sm:items-center"
    >
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="previous" value={previous} />
      <RoleSelect
        initial={previous}
        label={"Acesso de " + email}
        onChange={setSelected}
      />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending || selected === previous}
        aria-label={"Salvar acesso de " + email}
      >
        {pending ? "Salvando…" : "Salvar"}
      </Button>
      {state.error && (
        <div className="col-span-full">
          <Feedback {...state} />
        </div>
      )}
    </form>
  );
}
