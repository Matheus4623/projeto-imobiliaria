"use client";

import {
  ArrowLeft,
  ArrowRight,
  CircleAlert,
  CircleCheck,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
} from "lucide-react";
import Link from "next/link";
import {
  useActionState,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requestReset, signIn, updatePassword } from "./actions";
import type { AuthState } from "./validation";

function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div className="auth-field">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}

function EmailField() {
  return (
    <Field label="E-mail" id="email">
      <div className="auth-input">
        <Mail aria-hidden="true" />
        <Input
          id="email"
          name="email"
          type="email"
          required
          maxLength={254}
          autoComplete="email"
          placeholder="nome@gransul.com.br"
        />
      </div>
    </Field>
  );
}

function PasswordField({
  label,
  id,
  ...props
}: ComponentProps<"input"> & { label: string; id: string }) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} id={id}>
      <div className="auth-input has-password">
        <LockKeyhole aria-hidden="true" />
        <Input
          id={id}
          type={visible ? "text" : "password"}
          required
          {...props}
        />
        <button
          type="button"
          aria-label={
            visible
              ? "Ocultar " + label.toLowerCase()
              : "Mostrar " + label.toLowerCase()
          }
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </button>
      </div>
    </Field>
  );
}

export function AuthNotice({
  children,
  success = false,
}: {
  children: ReactNode;
  success?: boolean;
}) {
  const Icon = success ? CircleCheck : CircleAlert;
  return (
    <div
      className={success ? "auth-notice notice-success" : "auth-notice"}
      role={success ? "status" : "alert"}
    >
      <Icon aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

function Feedback({ state }: { state: AuthState }) {
  if (state.error) return <AuthNotice>{state.error}</AuthNotice>;
  if (state.success) return <AuthNotice success>{state.success}</AuthNotice>;
  return null;
}

function Submit({
  pending,
  disabled,
  children,
}: {
  pending: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Button
      type="submit"
      className="auth-submit"
      disabled={pending || disabled}
    >
      {pending ? "Aguarde…" : children}
      {pending ? (
        <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />
      ) : (
        <ArrowRight aria-hidden="true" />
      )}
    </Button>
  );
}

export function LoginForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(signIn, {});
  return (
    <form action={action} className="auth-form">
      <EmailField />
      <PasswordField
        label="Senha"
        id="password"
        name="password"
        maxLength={256}
        autoComplete="current-password"
        placeholder="Digite sua senha"
      />
      <Link className="auth-forgot" href="/recuperar-senha">
        Esqueci minha senha
      </Link>
      <Feedback state={state} />
      <Submit pending={pending} disabled={!configured}>
        Entrar na plataforma
      </Submit>
    </form>
  );
}

export function RecoveryForm({ configured }: { configured: boolean }) {
  const [state, action, pending] = useActionState(requestReset, {});
  return (
    <form action={action} className="auth-form">
      <EmailField />
      <Feedback state={state} />
      <Submit pending={pending} disabled={!configured || !!state.success}>
        Enviar link de recuperação
      </Submit>
      <BackToLogin />
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(updatePassword, {});
  return (
    <form action={action} className="auth-form">
      <input type="hidden" name="token" value={token} />
      <PasswordField
        label="Nova senha"
        id="password"
        name="password"
        minLength={12}
        maxLength={72}
        autoComplete="new-password"
        placeholder="Pelo menos 12 caracteres"
      />
      <PasswordField
        label="Confirmar nova senha"
        id="confirmation"
        name="confirmation"
        minLength={12}
        maxLength={72}
        autoComplete="new-password"
        placeholder="Repita a nova senha"
      />
      <Feedback state={state} />
      <Submit pending={pending}>Salvar nova senha</Submit>
      <BackToLogin />
    </form>
  );
}

export function BackToLogin() {
  return (
    <Link className="auth-back" href="/login">
      <ArrowLeft size={16} aria-hidden="true" /> Voltar para o login
    </Link>
  );
}
