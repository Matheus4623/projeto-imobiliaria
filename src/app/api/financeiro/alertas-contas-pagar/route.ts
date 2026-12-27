import { readPayableAlerts } from "@/features/finance/data";

export const dynamic = "force-dynamic";

export async function GET() {
  const alerts = await readPayableAlerts();
  return Response.json(alerts, {
    headers: { "Cache-Control": "private, no-store" },
  });
}
