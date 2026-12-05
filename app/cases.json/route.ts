import { cases } from "@/lib/cases";

export const dynamic = "force-static";

// Machine-readable list of every case, newest first. Full text is at `url`.
export function GET() {
  return Response.json(
    {
      site: "https://coin.im",
      count: cases.length,
      cases: cases.map((item) => ({
        url: `https://coin.im/cases/${item.slug}`,
        date: item.date,
        company: item.company,
        ticker: item.ticker ?? null,
        investigator: item.investigator,
        status: item.status,
        title: item.title,
        points: item.points,
        source: item.source?.url ?? null,
      })),
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
}
