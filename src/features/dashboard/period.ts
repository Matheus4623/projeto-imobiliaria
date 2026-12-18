export const TIME_ZONE = "America/Sao_Paulo";
const currentMonthFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
});
const monthFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});
const shortMonthFormat = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "UTC",
  month: "short",
});
const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function resolveMonth(value: unknown, now = new Date()) {
  if (typeof value === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value))
    return value;
  const parts = currentMonthFormat.formatToParts(now);
  return (
    parts.find(({ type }) => type === "year")?.value +
    "-" +
    parts.find(({ type }) => type === "month")?.value
  );
}

export function shiftMonth(month: string, offset: number) {
  const date = new Date(month + "-01T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function monthLabel(month: string) {
  return monthFormat.format(new Date(month.slice(0, 7) + "-01T00:00:00Z"));
}

export function shortMonth(month: string) {
  return shortMonthFormat
    .format(new Date(month.slice(0, 7) + "-01T00:00:00Z"))
    .replace(".", "");
}

export function dateLabel(date: string) {
  return dayFormat.format(new Date(date + "T00:00:00Z"));
}

export function money(cents: bigint) {
  const whole = cents / 100n;
  const fraction = ((cents < 0n ? -cents : cents) % 100n)
    .toString()
    .padStart(2, "0");
  return brl
    .formatToParts(cents < 0n && whole === 0n ? -0 : whole)
    .map(({ type, value }) => (type === "fraction" ? fraction : value))
    .join("");
}
