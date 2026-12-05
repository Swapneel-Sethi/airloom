import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const nemotronConfigured = Boolean(process.env.NVIDIA_API_KEY);
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);

  return NextResponse.json(
    {
      status: "ok",
      service: "airloom",
      aiConfigured: nemotronConfigured || geminiConfigured,
      providers: {
        nemotron: nemotronConfigured,
        gemini: geminiConfigured,
        deterministicFallback: true,
      },
      timestamp: new Date().toISOString(),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
