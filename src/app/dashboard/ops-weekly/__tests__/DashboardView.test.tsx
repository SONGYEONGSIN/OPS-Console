import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { weekRefFromStart } from "@/features/ops-weekly/week";

vi.mock(
  "next/navigation",
  async () => (await import("./search-params-mock")).navigationModule,
);
vi.mock("@/features/ops-weekly/actions", () => ({
  saveItemOverride: vi.fn(),
  removeManualItem: vi.fn(),
  addManualItem: vi.fn(),
  saveAreaNote: vi.fn(),
  saveProjectEntry: vi.fn(),
  uploadWeeklyImage: vi.fn(),
}));
vi.mock("@/features/ops-weekly/workflow-actions", () => ({
  submitReport: vi.fn(),
}));

import { DashboardView } from "../_components/dashboard/DashboardView";
import type { OpsWeeklyWeekView } from "../_load";
import type { AllReportsView } from "@/features/ops-weekly/all-view";
import { setUrl } from "./search-params-mock";
import { EMPTY, snap } from "./tab-fixtures";

const me = { email: "a@x", name: "홍길동", team: "운영1팀", role: "사원", status: "active" };
const other = { email: "b@x", name: "김철수", team: "운영1팀", role: "사원", status: "active" };

function viewOf(over: Partial<OpsWeeklyWeekView> = {}): OpsWeeklyWeekView {
  return {
    kind: "week",
    week: {
      id: "w1",
      week_start: "2026-11-30",
      duty_email: "b@x",
      status: "open",
      reported_at: null,
    },
    weekRef: weekRefFromStart("2026-11-30"),
    tab: "application",
    actor: { email: "a@x", isAdmin: false },
    writers: [me, other],
    roles: ["report"],
    statusAccess: null,
    viewed: me,
    all: null,
    allByDefault: false,
    report: {
      id: "r1",
      week_id: "w1",
      operator_email: "a@x",
      status: "draft",
      submitted_at: null,
      returned_at: null,
      returned_by: null,
      return_reason: null,
      snapshot: null,
      checked_tabs: [],
    },
    snapshot: snap(),
    detail: EMPTY,
    kpis: null,
    submittedCount: 1,
    teamProgress: [
      { team: "운영1팀", submitted: 1, total: 2 },
      { team: "운영2팀", submitted: 0, total: 0 },
    ],
    pendingNames: null,
    prevOpen: false,
    freezeNotice: false,
    canEdit: true,
    canSubmit: true,
    reports: null,
    projectGroups: null,
    finalize: null,
    recipientCount: null,
    bundle: null,
    unmatched: null,
    overview: null,
    ...over,
  } as OpsWeeklyWeekView;
}

const render_ = (view: OpsWeeklyWeekView) =>
  render(
    <DashboardView
      view={view}
      snapshot={view.snapshot ?? snap()}
      detail={view.detail ?? EMPTY}
      path="/dashboard/ops-weekly-v3"
    />,
  );

beforeEach(() => {
  cleanup();
  setUrl("?week=2026-11-30");
});

describe("DashboardView", () => {
  it("본인 보고서 — 절이 E안 순서대로 보이고 제출완료 버튼이 있다", () => {
    render_(viewOf());
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent);
    expect(headings).toEqual([
      "이번 주 업무",
      "팀별 제출 진행",
      "차주 요일별 오픈·마감",
      "특이사항",
      "다음 주 계획",
      "프로젝트·TF",
      // ProjectTab 이 제 절 제목(프로젝트)을 그대로 단다 — 기존 부품을 바꾸지 않는다.
      "프로젝트",
    ]);
    expect(screen.getByText("작성 중")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "제출완료" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ 직접 추가" })).toBeInTheDocument();
  });

  it("전체 보고서 — 입력칸·직접 추가·제출 없음", () => {
    const all = {
      snapshot: snap(),
      detail: EMPTY,
      notes: { application: [], pims: [], project: [], tf: [], leave: [] },
      kpis: { dev: 0, test: 0, opening: 0, running: 0, closing: 0, pims: 0 },
    } satisfies AllReportsView;
    render_(viewOf({ all, viewed: null, report: null, canSubmit: false }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByRole("button", { name: "+ 직접 추가" })).toBeNull();
    expect(screen.queryByRole("button", { name: "제출완료" })).toBeNull();
  });

  it("남의 보고서 — '{이름}님의 보고서', 제출 없음", () => {
    render_(
      viewOf({
        actor: { email: "a@x", isAdmin: true },
        viewed: other,
        report: { ...viewOf().report!, id: "r2", operator_email: "b@x" },
        canEdit: false,
        canSubmit: true,
      }),
    );
    expect(screen.getByText("김철수님의 보고서")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "제출완료" })).toBeNull();
  });

  it("KPI 칸 클릭 → 이번 주 업무가 그 구분으로", () => {
    render_(viewOf({ snapshot: snap({ pimsNext: ["a"] }) }));
    fireEvent.click(screen.getByRole("button", { name: /차주 발표/ }));
    expect(window.location.search).toContain("tab=pims");
    expect(screen.getByRole("button", { name: /^합격자 발표/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("다음 주 계획 — 비면 안내 문구, 고치는 곳 안내", () => {
    render_(viewOf());
    expect(screen.getByText("다음 주 일정이 없습니다")).toBeInTheDocument();
    expect(
      screen.getByText("고칠 때는 위 '이번 주 업무'에서 합니다"),
    ).toBeInTheDocument();
  });

  it("E안 행 구성 — KPI 4장 / [이번 주 업무 | 팀별 제출] / [요일 | 특이사항 | 다음 주 계획], 같은 줄은 높이 고정", () => {
    const { container } = render_(viewOf());
    const row = (name: string) => {
      const el = container.querySelector(`[data-dash-row="${name}"]`);
      if (el === null) throw new Error(`row ${name} 없음`);
      return el;
    };
    const titles = (el: Element) =>
      Array.from(el.children).map(
        (c) => c.querySelector("h2, h3")?.textContent ?? "",
      );
    expect(titles(row("kpi"))).toEqual(["원서접수", "합격자 발표", "프로젝트·TF", "기타"]);
    expect(titles(row("mid"))).toEqual(["이번 주 업무", "팀별 제출 진행"]);
    expect(titles(row("low"))).toEqual(["차주 요일별 오픈·마감", "특이사항", "다음 주 계획"]);
    // 같은 줄 패널이 내용 길이로 들쭉날쭉하지 않게 줄 높이를 고정하고 패널 안에서 스크롤한다.
    for (const name of ["mid", "low"]) {
      expect(row(name).className).toMatch(/lg:h-/);
      for (const panel of Array.from(row(name).children)) {
        expect(panel.querySelector("[data-dash-scroll]")).not.toBeNull();
      }
    }
  });
});
