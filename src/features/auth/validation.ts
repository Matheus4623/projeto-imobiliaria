import { z } from "zod";

export const emailSchema = z.email("Informe um e-mail válido.").max(254);
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe a senha.").max(256),
});

export const passwordSchema = z
  .object({
    password: z.string().min(12, "Use pelo menos 12 caracteres.").max(72),
    confirmation: z.string(),
  })
  .refine(({ password, confirmation }) => password === confirmation, {
    path: ["confirmation"],
    message: "As senhas devem ser iguais.",
  })
  .refine(({ password }) => new TextEncoder().encode(password).length <= 72, {
    path: ["password"],
    message: "A senha excede o limite de tamanho.",
  });

export const resetSchema = passwordSchema.safeExtend({
  token: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{16,256}$/, "O link de recuperação é inválido."),
});

export type AuthState = { error?: string; success?: string };
