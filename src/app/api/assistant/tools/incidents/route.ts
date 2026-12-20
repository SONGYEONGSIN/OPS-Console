import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { authorizeToolRequest } from "@/features/assistant/tool-auth";
import { severitySchema, statusSchema } from "@/features/incidents/schemas";

/**
 * 어시스턴트 도구 — 사고 목록 조회. `Authorization: Bearer ${CRON_SECRET}`.
 *
 * `search_ops` 는 글자 검색이라 **발생일자를 안 보고 상위 3건에서 자른다**.
 * 그래서 "12월 사고"에 4건 중 1건만 답했다(2026-12-20 — 본문에 '12월'이 적힌
 * 건만 걸렸다). 기간·건수를 묻는 질문은 칸 값으로 거르고 자르지 않는 이 도구가
 * 답한다.
 *
 * 요청자 검증은 검색 도구와 같다(`authorizeToolRequest`) — 사고 도메인을 못 보는
 * 사람은 403 이다.
 */

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "날짜는 YYYY-MM-DD");

const querySchema = z
  .object({
    as: z.string().trim().min(1, "as는 필수"),
    from: date.optional(),
    to: date.optional(),
    // 학년도(incidents.year) — 2026-12 발생 건은 2027학년도다.
    year: z.coerce.number().int().min(2000).max(2100).optional(),
    university: z.string().trim().min(1).optional(),
    // 오타를 조용한 0건으로 만들지 않는다 — 모델이 "없다"고 답해버린다.
    severity: severitySchema.optional(),
    status: statusSchema.optional(),
  })
  .refine(
    (q) =>
      q.from || q.to || q.year || q.university || q.severity || q.status,
    "거르는 조건(from·to·year·university·severity·status)이 하나는 필요합니다",
  );

type Query = z.infer<typeof querySchema>;

/** 한 번에 퍼가는 상한. 학년도 하나가 100건 안팎이라 자를 일은 드물다. */
const MAX_ROWS = 500;

const SELECT =
  "id, year, occurred_date, university_name, title, category, app_type, severity, status, assignee_name";

type Row = {
  id: string;
  year: number;
  occurred_date: string | null;
  university_name: string | null;
  title: string;
  category: string;
  app_type: string;
  severity: string | null;
  status: string;
  assignee_name: string | null;
};

/**
 * 기간 밖 조건(학년도·대학·등급·상태) — 목록과 미기재 건수가 같이 쓴다.
 * 두 쿼리가 조건을 따로 적으면 '12월 4건 · 미기재 n건'의 n 이 다른 범위를 센다.
 */
function eqFilters(p: Query): [string, string | number][] {
  const out: [string, string | number][] = [];
  if (p.year) out.push(["year", p.year]);
  if (p.severity) out.push(["severity", p.severity]);
  if (p.status) out.push(["status", p.status]);
  return out;
}

function unauthorized(status: 401 | 500, error: string) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return unauthorized(500, "CRON_SECRET 환경 변수 미설정");
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return unauthorized(401, "unauthorized");
  }

  const sp = new URL(request.url).searchParams;
  const parsed = querySchema.safeParse(
    Object.fromEntries(
      ["as", "from", "to", "year", "university", "severity", "status"]
        .map((k) => [k, sp.get(k) ?? undefined])
        .filter(([, v]) => v !== undefined),
    ),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0].message },
      { status: 400 },
    );
  }
  const p = parsed.data;

  const admin = createAdminClient();
  const { data: operator } = await admin
    .from("operators")
    .select("email, permission, status")
    .eq("email", p.as)
    .maybeSingle();
  const auth = authorizeToolRequest(
    operator as { permission: string | null; status: string | null } | null,
  );
  if (!auth.ok) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }
  if (!auth.allowed.has("incident")) {
    return NextResponse.json(
      { ok: false, error: "사고 내역을 볼 수 없는 권한입니다" },
      { status: 403 },
    );
  }

  const eqs = eqFilters(p);
  const uniLike = p.university ? `%${p.university}%` : null;

  let list = admin.from("incidents").select(SELECT);
  for (const [c, v] of eqs) list = list.eq(c, v);
  if (uniLike) list = list.ilike("university_name", uniLike);
  if (p.from) list = list.gte("occurred_date", p.from);
  if (p.to) list = list.lte("occurred_date", p.to);
  const { data, error } = await list
    .order("occurred_date", { ascending: true })
    .limit(MAX_ROWS);
  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }

  const rows = (data ?? []) as Row[];

  // 기간으로 거르면 발생일이 빈 사고는 조용히 빠진다. 없는 게 아니라 날짜를 안
  // 적은 것이라 건수를 따로 알린다. 다만 **그 기간이 걸친 학년도 안에서만** 센다
  // — 실측(2026-12-20) 미기재 17건이 전부 2025학년도 임포트분이라, 12월 질문에
  // 그대로 붙이면 '17건이 빠졌다'는 엉뚱한 말이 된다. 학년도를 안 줬고 걸린
  // 사고도 없으면 어느 학년도인지 몰라 0 이다.
  let undatedCount: number | null = null;
  if (p.from || p.to) {
    const years = p.year ? [] : [...new Set(rows.map((r) => r.year))];
    if (!p.year && years.length === 0) {
      undatedCount = 0;
    } else {
      let undated = admin
        .from("incidents")
        .select("id", { count: "exact", head: true });
      for (const [c, v] of eqs) undated = undated.eq(c, v);
      if (years.length > 0) undated = undated.in("year", years);
      if (uniLike) undated = undated.ilike("university_name", uniLike);
      const { count } = await undated.is("occurred_date", null);
      undatedCount = count ?? 0;
    }
  }

  return NextResponse.json({
    ok: true,
    total: rows.length,
    truncated: rows.length >= MAX_ROWS,
    undatedCount,
    incidents: rows.map((r) => ({
      id: r.id,
      academicYear: r.year,
      occurredDate: r.occurred_date,
      university: r.university_name,
      title: r.title,
      category: r.category,
      appType: r.app_type,
      severity: r.severity,
      status: r.status,
      assignee: r.assignee_name,
    })),
  });
}
