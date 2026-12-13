import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { weekRefFromStart } from "@/features/ops-weekly/week";
import { EMPTY, snap } from "./tab-fixtures";

const state = vi.hoisted(() => ({ view: {} as Record<string, unknown> }));

vi.mock("@/features/auth/menu-guard", () => ({
  requireMenu: async () => ({ email: "a@example.com", permission: "admin" }),
}));
vi.mock("../_load", () => ({ loadOpsWeeklyPage: async () => state.view }));
vi.mock("../../_components/page-header/PageHeader", () => ({
  PageHeader: () => null,
}));
vi.mock("../_components/WeekHeaderV2", () => ({ WeekHeaderV2: () => null }));
vi.mock("../_components/WeeklyKpiRowV2", () => ({
  WeeklyKpiRowV2: () => <div data-testid="kpi-v2" />,
}));
vi.mock("../_components/ReportView", () => ({
  ReportView: () => <div data-testid="report-view" />,
}));
vi.mock("../_components/dashboard/DashboardView", () => ({
  DashboardView: () => <div data-testid="dashboard-view" />,
}));

import OpsWeeklyV2Page from "../../ops-weekly-v2/page";
import OpsWeeklyV3Page from "../../ops-weekly-v3/page";

function viewFor(tab: string) {
  return {
    kind: "week",
    week: {
      id: "w1",
      week_start: "2026-11-30",
      duty_email: null,
      status: "open",
      reported_at: null,
    },
    weekRef: weekRefFromStart("2026-11-30"),
    tab,
    actor: { email: "a@example.com", isAdmin: true },
    writers: [{ email: "a@example.com", name: "홍길동" }],
    viewed: { email: "a@example.com", name: "홍길동" },
    all: null,
    allByDefault: false,
    report: null,
    snapshot: snap(),
    detail: EMPTY,
    kpis: { dev: 0, test: 0, opening: 0, running: 0, closing: 0, pims: 0 },
    submittedCount: 0,
    teamProgress: [],
    pendingNames: null,
    prevOpen: false,
    canEdit: false,
    canSubmit: false,
    reports: null,
    projectGroups: null,
    finalize: null,
    bundle: null,
    roles: ["report"],
    statusAccess: null,
  };
}

const sp = (tab: string) => ({ searchParams: Promise.resolve({ tab }) });

describe("주간업무보고(대시보드) 화면 연결", () => {
  it("v3 는 v2 의 KPI 8장 대신 대시보드를 그린다", async () => {
    state.view = viewFor("application");
    render(await OpsWeeklyV3Page(sp("application")));
    expect(screen.getByTestId("dashboard-view")).toBeInTheDocument();
    expect(screen.queryByTestId("kpi-v2")).toBeNull();
    expect(screen.queryByTestId("report-view")).toBeNull();
  });

  it("v3 에서 tab=status 면 기존 본문(대시보드 없음)", async () => {
    state.view = viewFor("status");
    render(await OpsWeeklyV3Page(sp("status")));
    expect(screen.queryByTestId("dashboard-view")).toBeNull();
  });

  it("v2 는 그대로 — KPI 8장 + 기존 보고서 본문", async () => {
    state.view = viewFor("application");
    render(await OpsWeeklyV2Page(sp("application")));
    expect(screen.getByTestId("kpi-v2")).toBeInTheDocument();
    expect(screen.getByTestId("report-view")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-view")).toBeNull();
  });
});
