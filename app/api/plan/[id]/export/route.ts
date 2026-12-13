import { NextResponse } from "next/server";
import { parsePaper } from "@/lib/export/paper";
import { buildPdf } from "@/lib/export/pdf";
import { buildWeekPack, parseSections } from "@/lib/export/week-pack-model";
import { buildWorkbook } from "@/lib/export/xlsx";
import { getData } from "@/lib/server/context";
import { getPlanExport } from "@/lib/server/export";
import { getWeekPackData } from "@/lib/server/week-pack";
import { routeAccess } from "@/lib/auth/access";
import { privateJson } from "@/lib/auth/response";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPES = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

const USAGE = "Use /api/plan/<id>/export?format=xlsx or pdf, with optional paper=a4|letter, and for pdf week=<n>, sections=week,shopping,prep,recipes,nutrition and tobuy=1";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await routeAccess(req);
  if (access.response) return access.response;
  const { id } = await params;
  const planId = Number(id);
  const query = new URL(req.url).searchParams;
  const format = query.get("format");
  const paper = parsePaper(query.get("paper"));
  const sections = parseSections(query.get("sections"));
  const weekParam = query.get("week");
  const week = weekParam === null ? null : /^[1-9]\d{0,3}$/.test(weekParam) ? Number(weekParam) : undefined;
  if (!Number.isInteger(planId) || (format !== "xlsx" && format !== "pdf") || !paper || !sections || week === undefined) {
    return privateJson({ ok: false, error: USAGE }, 400);
  }
  const plan = await getPlanExport(planId);
  if (!plan) return privateJson({ ok: false, error: "Plan not found" }, 404);
  // A download that does not name a paper size gets the household's.
  const size = query.has("paper") ? paper : parsePaper(plan.paper ?? null)!;
  const chosen = week === null ? null : plan.weeks.find((w) => w.n === week);
  if (chosen === undefined) return privateJson({ ok: false, error: "That week is not in this plan" }, 400);
  try {
    let file: Buffer;
    if (format === "xlsx") {
      file = await buildWorkbook(plan, size);
    } else {
      const data = await getWeekPackData(planId, plan);
      const pack = data && buildWeekPack(data, getData(), { week, toBuyOnly: query.get("tobuy") === "1" });
      if (!pack) return privateJson({ ok: false, error: "Plan not found" }, 404);
      file = await buildPdf(pack, { paper: size, sections });
    }
    // The workbook always holds the whole plan; only the PDF can be cut to one week.
    const range = format === "pdf" && chosen ? chosen : { from: plan.startDate, to: plan.endDate };
    return new NextResponse(new Uint8Array(file), {
      headers: {
        "Content-Type": TYPES[format],
        "Content-Disposition": `attachment; filename="meal-plan-${range.from}-to-${range.to}.${format}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    // Log a code only: error messages can carry file system paths.
    const code = (err as NodeJS.ErrnoException | null)?.code;
    console.error("Plan export failed.", { format, code: typeof code === "string" ? code : "unknown" });
    return privateJson(
      { ok: false, error: format === "pdf" ? "The PDF could not be built. Try again later." : "The file could not be built. Try again later." },
      500,
    );
  }
}
