import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { DashboardKpis } from "@/features/ops-weekly/dashboard";
import { DashKpiCards } from "../_components/dashboard/DashKpiCards";

const KPIS: DashboardKpis = {
  application: {
    running: 7,
    prep: 3,
    dev: 2,
    test: 1,
    unknown: 0,
    opening: 2,
    closing: 1,
    next: 3,
    collected: true,
  },
  pims: { thisWeek: 4, nextWeek: 5 },
  projects: { total: 3, project: 2, tf: 1 },
  etc: { leave: 6, field: 2, training: 1, score: null },
};

// 구분이 수집되기 전 주 — 개발/테스트가 null 이고 시작 전 서비스는 모두 미확인에 있다.
const UNCOLLECTED: DashboardKpis = {
  ...KPIS,
  application: {
    ...KPIS.application,
    prep: null,
    dev: null,
    test: null,
    unknown: 3,
    collected: false,
  },
};

afterEach(cleanup);

function renderCards(kpis: DashboardKpis = KPIS) {
  const onSelect = vi.fn();
  const onProjects = vi.fn();
  render(
    <DashKpiCards kpis={kpis} onSelect={onSelect} onProjects={onProjects} />,
  );
  return { onSelect, onProjects };
}

describe("DashKpiCards", () => {
  it("KPI 칸 클릭 → onSelect(application, prep)", () => {
    const { onSelect } = renderCards();
    fireEvent.click(screen.getByRole("button", { name: /준비 중/ }));
    expect(onSelect).toHaveBeenCalledWith("application", "prep");
  });

  it("대표 숫자도 누를 수 있다 — 접수 중 → onSelect(application, running)", () => {
    const { onSelect } = renderCards();
    fireEvent.click(screen.getByRole("button", { name: /접수 중/ }));
    expect(onSelect).toHaveBeenCalledWith("application", "running");
  });

  it("프로젝트·TF 카드 → onProjects", () => {
    const { onProjects, onSelect } = renderCards();
    fireEvent.click(screen.getByRole("button", { name: /맡은 건수/ }));
    expect(onProjects).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("성적산출은 버튼이 아니다", () => {
    renderCards();
    expect(screen.getByText("성적산출")).toBeTruthy();
    expect(screen.getByText("연결 전")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /성적산출/ })).toBeNull();
  });

  it("수집 전 — 준비 중 '—' 와 '구분 수집 전 · 시작 전 3건'", () => {
    renderCards(UNCOLLECTED);
    const prep = screen.getByRole("button", { name: /준비 중/ });
    expect(prep.textContent).toContain("—");
    expect(screen.getByText("구분 수집 전 · 시작 전 3건")).toBeTruthy();
  });

  it("작은 글씨 '개발 2·테스트 1', '오픈 2·마감 1', '프로젝트 2·TF 1'", () => {
    renderCards();
    expect(screen.getByText("개발 2·테스트 1")).toBeTruthy();
    expect(screen.getByText("오픈 2·마감 1")).toBeTruthy();
    expect(screen.getByText("프로젝트 2·TF 1")).toBeTruthy();
  });

  it("미확인이 있으면 작은 글씨 끝에 '·미확인 n'", () => {
    renderCards({
      ...KPIS,
      application: { ...KPIS.application, unknown: 4, prep: 7 },
    });
    expect(screen.getByText("개발 2·테스트 1·미확인 4")).toBeTruthy();
  });

  it("합격자 차주·기타 외근 칸이 각자 하위 탭으로 간다", () => {
    const { onSelect } = renderCards();
    fireEvent.click(screen.getByRole("button", { name: /차주 발표/ }));
    fireEvent.click(screen.getByRole("button", { name: /외근·미팅/ }));
    expect(onSelect).toHaveBeenNthCalledWith(1, "pims", "nextWeek");
    expect(onSelect).toHaveBeenNthCalledWith(2, "leave", "field");
  });
});
