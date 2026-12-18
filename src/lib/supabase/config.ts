export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  return { url, key };
}

export function applicationUrl() {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (url) return new URL(url).origin;
  return "http://localhost:3000";
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: applicationUrl().startsWith("https:"),
  };
}
