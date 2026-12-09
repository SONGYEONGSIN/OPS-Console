import { describe, expect, it } from "vitest";
import type { AutoItem } from "../auto-lists/application";
import type { LeaveItem } from "../auto-lists/leave";
import type { AutoSnapshot, ItemOverride, ManualItem } from "../merge";
import type { ProjectEntryView } from "../merge";
import type { WriterCandidate } from "../roster";
import type { ReportRow } from "../schemas";
import {
  dashboardKpis,
  dashboardRows,
  nextWeekByDay,
  nextWeekPlan,
  pendingNames,
  resolveDashSelection,
  teamProgress,
  type DashDetail,
} from "../dashboard";

const it_ = (key: string, over: Partial<AutoItem> = {}): AutoItem => ({
  key,
  title: `대학 ${key}`,
  subtitle: "수시모집",
  at: null,
  ...over,
});

const leave = (
  key: string,
  family: LeaveItem["family"],
  kindLabel: string,
): LeaveItem => ({
  ...it_(key),
  family,
  kindLabel,
  startYmd: "2026-12-01",
  endYmd: "2026-12-01",
  substituteName: null,
  sources: ["schedule"],
  needsBackup: false,
});

function snap(over: {
  dev?: AutoItem[];
  test?: AutoItem[];
  unknown?: AutoItem[];
  opening?: AutoItem[];
  running?: AutoItem[];
  closing?: AutoItem[];
  collected?: boolean;
  pimsThis?: AutoItem[];
  pimsNext?: AutoItem[];
  leave?: LeaveItem[];
}): AutoSnapshot {
  return {
    version: 1,
    computedAt: "2026-12-01T00:00:00.000Z",
    application: {
      dev: over.dev ?? [],
      test: over.test ?? [],
      unknown: over.unknown ?? [],
      opening: over.opening ?? [],
      running: over.running ?? [],
      closing: over.closing ?? [],
      devStatusCollected: over.collected ?? true,
    },
    pims: { thisWeek: over.pimsThis ?? [], nextWeek: over.pimsNext ?? [] },
    leave: over.leave ?? [],
    unmatched: { application: 0, pims: 0 },
  };
}

const manual = (over: Partial<ManualItem>): ManualItem => ({
  id: over.id ?? "m1",
  area: "application",
  group_key: null,
  title: "직접 건",
  note: "",
  period_start: null,
  period_end: null,
  leave_kind: null,
  ...over,
});

const excluded = (...keys: string[]): Map<string, ItemOverride> =>
  new Map(keys.map((k) => [k, { item_key: k, note: "", excluded: true }]));

const detail = (over: Partial<DashDetail> = {}): DashDetail => ({
  overrides: new Map(),
  manual: [],
  projects: [],
  ...over,
});

const project = (kind: ProjectEntryView["kind"], id: string): ProjectEntryView => ({
  projectId: id,
  projectName: id,
  kind,
  sortOrder: 0,
  operatorEmail: "a@x",
  operatorName: "가",
  stage: null,
  thisWeek: "",
  nextWeek: "",
});

describe("dashboardKpis", () => {
  it("수집된 주 — 준비 중은 개발+테스트, 차주 일정은 오픈+마감, 뺀 건 제외 + 직접 추가", () => {
    const s = snap({
      dev: [it_("d1"), it_("d2")],
      test: [it_("t1")],
      opening: [it_("o1"), it_("o2")],
      closing: [it_("c1")],
      running: [it_("r1")],
    });
    const k = dashboardKpis(
      s,
      detail({
        overrides: excluded("d2"),
        manual: [manual({ id: "m1", group_key: "dev" })],
      }),
    );
    expect(k.application).toMatchObject({
      running: 1,
      prep: 3,
      dev: 2,
      test: 1,
      opening: 2,
      closing: 1,
      next: 3,
      collected: true,
    });
  });

  it("구분 수집 전 — prep·dev·test 는 null, unknown 은 뺀 건 제외 수", () => {
    const s = snap({
      collected: false,
      unknown: [it_("u1"), it_("u2"), it_("u3"), it_("u4")],
    });
    const k = dashboardKpis(s, detail({ overrides: excluded("u4") }));
    expect(k.application).toMatchObject({
      prep: null,
      dev: null,
      test: null,
      unknown: 3,
      collected: false,
    });
  });

  it("기타는 뺀 건도 센다", () => {
    const s = snap({
      leave: [
        leave("l1", "leave", "연차"),
        leave("f1", "field", "외근"),
        leave("e1", "training", "교육"),
      ],
    });
    const k = dashboardKpis(
      s,
      detail({
        overrides: excluded("l1"),
        manual: [manual({ area: "leave", leave_kind: "미팅" })],
      }),
    );
    expect(k.etc).toEqual({ leave: 1, field: 3, training: 1, score: null });
  });

  it("프로젝트·TF 건수", () => {
    const k = dashboardKpis(
      snap({}),
      detail({
        projects: [project("project", "p1"), project("project", "p2"), project("tf", "t1")],
      }),
    );
    expect(k.projects).toEqual({ total: 3, project: 2, tf: 1 });
  });

  it("합격자 발표 — 금주·차주 각각 뺀 건 제외 + 직접 추가", () => {
    const k = dashboardKpis(
      snap({ pimsThis: [it_("p1"), it_("p2")], pimsNext: [it_("p3")] }),
      detail({
        overrides: excluded("p2"),
        manual: [manual({ area: "pims", group_key: "nextWeek" })],
      }),
    );
    expect(k.pims).toEqual({ thisWeek: 1, nextWeek: 2 });
  });
});

describe("dashboardRows", () => {
  it("준비 중 행 배지 — 원 묶음 순서, 각 묶음 자동 → 직접", () => {
    const s = snap({
      dev: [it_("d1"), it_("d2")],
      test: [it_("t1")],
      unknown: [it_("u1")],
    });
    const rows = dashboardRows(
      s,
      detail({ manual: [manual({ group_key: "dev" })] }),
      "application",
      "prep",
    );
    expect(rows.map((r) => r.badge)).toEqual([
      "개발",
      "개발",
      "개발",
      "테스트",
      "구분 미확인",
    ]);
    expect(rows.map((r) => r.kind)).toEqual([
      "auto",
      "auto",
      "manual",
      "auto",
      "auto",
    ]);
  });

  it("뺀 건도 행으로 남는다(되살리기)", () => {
    const rows = dashboardRows(
      snap({ running: [it_("r1")] }),
      detail({ overrides: excluded("r1") }),
      "application",
      "running",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].kind === "auto" && rows[0].item.excluded).toBe(true);
    expect(rows[0].badge).toBe("");
  });

  it("기타 직접 추가는 외근·미팅에 leave_kind 배지, 휴가 탭에는 없다", () => {
    const s = snap({ leave: [leave("l1", "leave", "연차"), leave("f1", "field", "외근")] });
    const d = detail({
      manual: [
        manual({ id: "a", area: "leave", leave_kind: "미팅" }),
        manual({ id: "b", area: "leave", leave_kind: null }),
      ],
    });
    expect(dashboardRows(s, d, "leave", "field").map((r) => r.badge)).toEqual([
      "외근",
      "미팅",
      "직접",
    ]);
    expect(dashboardRows(s, d, "leave", "leave").map((r) => r.kind)).toEqual([
      "leave",
    ]);
  });

  it("같은 서비스 오픈+마감 — 차주 일정에 두 줄", () => {
    const s = snap({
      opening: [it_("closing:9", { at: "2026-12-08T00:00:00Z" })],
      closing: [it_("closing:9", { at: "2026-12-10T00:00:00Z" })],
    });
    const rows = dashboardRows(s, detail(), "application", "next");
    expect(rows.map((r) => r.badge)).toEqual(["오픈", "마감"]);
  });

  it("원서접수 외는 직접 추가만, 성적산출은 빈 목록", () => {
    const d = detail({ manual: [manual({ group_key: "other" })] });
    expect(dashboardRows(snap({}), d, "application", "other")).toHaveLength(1);
    expect(dashboardRows(snap({}), d, "leave", "score")).toEqual([]);
  });
});

describe("resolveDashSelection", () => {
  it("모르는 값은 기본", () => {
    expect(resolveDashSelection(null, null)).toEqual({
      area: "application",
      sub: "running",
    });
    expect(resolveDashSelection("pims", "prep")).toEqual({
      area: "pims",
      sub: "thisWeek",
    });
    expect(resolveDashSelection("settings", "x")).toEqual({
      area: "application",
      sub: "running",
    });
    expect(resolveDashSelection("leave", "field")).toEqual({
      area: "leave",
      sub: "field",
    });
  });
});

describe("nextWeekByDay", () => {
  it("KST 날짜로 세고 토·일은 둘 다 0 이면 숨긴다, 뺀 건 제외", () => {
    const s = snap({
      opening: [
        it_("o1", { at: "2026-12-07T15:30:00Z" }), // KST 12/8(화) 00:30
        it_("o2", { at: "2026-12-07T01:00:00Z" }), // 뺀 건
      ],
      closing: [it_("c1", { at: "2026-12-11T09:00:00Z" })], // KST 12/11(금)
    });
    const days = nextWeekByDay(s, excluded("o2"), "2026-12-07");
    expect(days).toHaveLength(5);
    expect(days[0]).toEqual({ ymd: "2026-12-07", label: "월 12/7", opening: 0, closing: 0 });
    expect(days[1]).toMatchObject({ ymd: "2026-12-08", opening: 1 });
    expect(days[4]).toMatchObject({ ymd: "2026-12-11", label: "금 12/11", closing: 1 });
  });

  it("주말에 일정이 있으면 토·일을 낸다", () => {
    const s = snap({ closing: [it_("c1", { at: "2026-12-12T03:00:00Z" })] });
    const days = nextWeekByDay(s, new Map(), "2026-12-07");
    expect(days).toHaveLength(7);
    expect(days[5]).toMatchObject({ label: "토 12/12", closing: 1 });
  });
});

describe("nextWeekPlan", () => {
  it("오픈·마감·차주 발표, 뺀 건 제외, at 순", () => {
    const s = snap({
      opening: [it_("closing:1", { at: "2026-12-09T00:00:00Z", universityType: "4년제" })],
      closing: [
        it_("closing:2", { at: "2026-12-08T00:00:00Z" }),
        it_("closing:3", { at: "2026-12-07T00:00:00Z" }),
      ],
      pimsNext: [it_("pims:1", { at: "2026-12-10T00:00:00Z" })],
    });
    const rows = nextWeekPlan(s, excluded("closing:3"));
    expect(rows.map((r) => [r.badge, r.key])).toEqual([
      ["마감", "closing:2"],
      ["오픈", "closing:1"],
      ["발표", "pims:1"],
    ]);
    expect(rows[1].universityType).toBe("4년제");
  });
});

describe("teamProgress · pendingNames", () => {
  const w = (email: string, name: string, team: string): WriterCandidate => ({
    email,
    name,
    team,
    role: "",
    status: "active",
  });
  const r = (email: string, status: ReportRow["status"]): ReportRow => ({
    id: email,
    week_id: "w",
    operator_email: email,
    status,
    submitted_at: null,
    returned_at: null,
    returned_by: null,
    return_reason: null,
    snapshot: null,
    checked_tabs: [],
  });
  const writers = [
    w("a@x", "가", "운영1팀"),
    w("b@x", "나", "운영1팀"),
    w("c@x", "다", "운영2팀"),
  ];
  const reports = [r("a@x", "submitted"), r("c@x", "returned")];

  it("팀별 제출 수 — WRITER_TEAMS 순서", () => {
    expect(teamProgress(writers, reports)).toEqual([
      { team: "운영1팀", submitted: 1, total: 2 },
      { team: "운영2팀", submitted: 0, total: 1 },
    ]);
  });

  it("미제출자 이름 — 명단 순서", () => {
    expect(pendingNames(writers, reports)).toEqual(["나", "다"]);
  });
});
