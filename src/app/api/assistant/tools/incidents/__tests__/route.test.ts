import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 어시스턴트 사고 목록 도구 — 기간·학년도·대학·등급으로 **해당 건 전부**를 준다.
 *
 * 키워드 검색(search_ops)은 발생일자를 안 보고 상위 3건에서 잘라서 "12월 사고"에
 * 4건 중 1건만 답했다(2026-12-20). 이 도구는 칸 값으로 거르고 자르지 않는다.
 */

type Call = [string, ...unknown[]];

const state = {
  operator: null as Record<string, unknown> | null,
  rows: [] as Record<string, unknown>[],
  undated: 0,
  calls: [] as Call[],
  undatedCalls: [] as Call[],
};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "operators") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          maybeSingle: () =>
            Promise.resolve({ data: state.operator, error: null }),
        };
        return chain;
      }
      // incidents — 목록 조회와 '발생일 미기재' 건수 조회를 select 옵션으로 가른다.
      let isCount = false;
      const record = (c: Call) =>
        (isCount ? state.undatedCalls : state.calls).push(c);
      const chain: Record<string, unknown> = {};
      for (const m of ["eq", "in", "gte", "lte", "ilike", "is", "order", "limit"]) {
        chain[m] = (...args: unknown[]) => {
          record([m, ...args]);
          return chain;
        };
      }
      chain.select = (_cols: string, opts?: { head?: boolean }) => {
        isCount = Boolean(opts?.head);
        return chain;
      };
      chain.then = (resolve: (v: unknown) => void) =>
        resolve(
          isCount
            ? { count: state.undated, error: null }
            : { data: state.rows, error: null },
        );
      return chain;
    },
  }),
}));

const { GET } = await import("../route");

const req = (qs: string, auth = "Bearer s3cret") =>
  new Request(`http://x/api/assistant/tools/incidents${qs}`, {
    headers: { authorization: auth },
  }) as unknown as Parameters<typeof GET>[0];

const row = (o: Record<string, unknown>) => ({
  id: "i1",
  year: 2027,
  occurred_date: "2026-12-07",
  university_name: "단국대학교 대학원",
  title: "수험번호 발번 오류",
  category: "수험번호",
  app_type: "일반원서",
  severity: "보통",
  status: "처리완료",
  assignee_name: "정윤나",
  ...o,
});

describe("어시스턴트 사고 목록 도구", () => {
  beforeEach(() => {
    state.operator = { email: "a@x.com", permission: "member", status: "active" };
    state.rows = [];
    state.undated = 0;
    state.calls = [];
    state.undatedCalls = [];
    process.env.CRON_SECRET = "s3cret";
  });

  it("CRON_SECRET이 틀리면 401", async () => {
    const res = await GET(req("?from=2026-12-01&as=a@x.com", "Bearer no"));
    expect(res.status).toBe(401);
  });

  it("거르는 조건이 하나도 없으면 400 — 전체를 퍼가지 않는다", async () => {
    const res = await GET(req("?as=a@x.com"));
    expect(res.status).toBe(400);
  });

  it("날짜 형식이 틀리면 400 — 조용한 0건으로 만들지 않는다", async () => {
    const res = await GET(req("?from=2026-12&as=a@x.com"));
    expect(res.status).toBe(400);
  });

  it("viewer는 403", async () => {
    state.operator = { email: "a@x.com", permission: "viewer", status: "active" };
    const res = await GET(req("?from=2026-12-01&as=a@x.com"));
    expect(res.status).toBe(403);
  });

  it("기간 안의 사고를 전부, 발생일 순으로 준다 — 3건에서 자르지 않는다", async () => {
    state.rows = [
      row({ id: "a", occurred_date: "2026-12-07" }),
      row({ id: "b", occurred_date: "2026-12-08", university_name: "충남대학교" }),
      row({ id: "c", occurred_date: "2026-12-09", university_name: "건국대학교 서울캠퍼스" }),
      row({ id: "d", occurred_date: "2026-12-09", university_name: "진학대학교" }),
    ];
    const res = await GET(req("?from=2026-12-01&to=2026-12-31&as=a@x.com"));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.total).toBe(4);
    expect(body.incidents.map((i: { id: string }) => i.id)).toEqual(["a", "b", "c", "d"]);
    expect(body.incidents[0]).toEqual({
      id: "a",
      academicYear: 2027,
      occurredDate: "2026-12-07",
      university: "단국대학교 대학원",
      title: "수험번호 발번 오류",
      category: "수험번호",
      appType: "일반원서",
      severity: "보통",
      status: "처리완료",
      assignee: "정윤나",
    });
    expect(state.calls).toContainEqual(["gte", "occurred_date", "2026-12-01"]);
    expect(state.calls).toContainEqual(["lte", "occurred_date", "2026-12-31"]);
    expect(state.calls).toContainEqual(["order", "occurred_date", { ascending: true }]);
  });

  it("학년도·대학·등급·상태를 칸 값으로 거른다 — 대학은 부분 일치", async () => {
    await GET(
      req("?year=2027&university=건국&severity=높음&status=처리완료&as=a@x.com"),
    );
    expect(state.calls).toContainEqual(["eq", "year", 2027]);
    expect(state.calls).toContainEqual(["ilike", "university_name", "%건국%"]);
    expect(state.calls).toContainEqual(["eq", "severity", "높음"]);
    expect(state.calls).toContainEqual(["eq", "status", "처리완료"]);
  });

  it("기간으로 거르면 발생일 미기재 건수를 따로 알린다 — 기간에 안 잡혀도 없는 게 아니다", async () => {
    state.undated = 2;
    const res = await GET(req("?from=2026-12-01&year=2027&as=a@x.com"));
    const body = await res.json();
    expect(body.undatedCount).toBe(2);
    // 미기재 건수도 기간 밖 조건(학년도)은 같이 건다
    expect(state.undatedCalls).toContainEqual(["is", "occurred_date", null]);
    expect(state.undatedCalls).toContainEqual(["eq", "year", 2027]);
  });

  it("학년도를 안 주면 미기재 건수는 결과에 나온 학년도 안에서만 센다 — 옛 학년도 미기재가 섞이지 않게", async () => {
    // 실측(2026-12-20): 미기재 17건이 전부 2025학년도 임포트분이라 12월 질문에
    // 그대로 붙이면 '17건이 빠졌다'는 엉뚱한 말이 된다.
    state.rows = [row({ id: "a", year: 2027 }), row({ id: "b", year: 2027 })];
    await GET(req("?from=2026-12-01&to=2026-12-31&as=a@x.com"));
    expect(state.undatedCalls).toContainEqual(["in", "year", [2027]]);
  });

  it("기간에 걸린 사고가 없고 학년도도 없으면 미기재는 0 — 어느 학년도인지 모른다", async () => {
    state.rows = [];
    state.undated = 9;
    const res = await GET(req("?from=2030-01-01&as=a@x.com"));
    const body = await res.json();
    expect(body.undatedCount).toBe(0);
    expect(state.undatedCalls).toEqual([]);
  });

  it("기간 조건이 없으면 미기재 건수를 세지 않는다(null)", async () => {
    const res = await GET(req("?year=2027&as=a@x.com"));
    const body = await res.json();
    expect(body.undatedCount).toBeNull();
    expect(state.undatedCalls).toEqual([]);
  });
});
