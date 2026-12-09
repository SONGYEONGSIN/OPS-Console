import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  within,
} from "@testing-library/react";

vi.mock(
  "next/navigation",
  async () => (await import("./search-params-mock")).navigationModule,
);
vi.mock("@/features/ops-weekly/actions", () => ({
  saveItemOverride: vi.fn(),
  removeManualItem: vi.fn(),
  addManualItem: vi.fn(),
  saveAreaNote: vi.fn(),
}));

import { DashWorkBoard } from "../_components/dashboard/DashWorkBoard";
import type { ManualItem } from "@/features/ops-weekly/merge";
import { setUrl } from "./search-params-mock";
import { EMPTY, leaveItem, snap } from "./tab-fixtures";

const manual = (over: Partial<ManualItem>): ManualItem => ({
  id: "m1",
  area: "application",
  group_key: "other",
  title: "직접 건",
  note: "",
  period_start: null,
  period_end: null,
  leave_kind: null,
  ...over,
});

const base = {
  snapshot: snap(),
  detail: EMPTY,
  reportId: "r",
  editable: true,
  freezeNotice: false,
  showOwners: false,
};

/** 보이는(숨지 않은) 하위 패널 */
function visiblePanels() {
  return screen
    .getAllByRole("tabpanel", { hidden: true })
    .filter((p) => !p.hasAttribute("hidden"));
}

beforeEach(() => {
  cleanup();
  setUrl("?week=2026-11-30");
});

describe("DashWorkBoard", () => {
  it("기본은 원서접수 › 접수 중", () => {
    render(<DashWorkBoard {...base} />);
    expect(screen.getByRole("button", { name: /원서접수/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const shown = visiblePanels();
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveAttribute("aria-label", "원서접수 접수 중");
  });

  it("주소 tab=leave&sub=field 면 외근·미팅 패널이 보이고 나머지는 hidden", () => {
    setUrl("?tab=leave&sub=field");
    render(
      <DashWorkBoard
        {...base}
        snapshot={snap({ leave: [leaveItem({ family: "field", kindLabel: "외근" })] })}
      />,
    );
    const shown = visiblePanels();
    expect(shown).toHaveLength(1);
    expect(shown[0]).toHaveAttribute("aria-label", "기타 외근·미팅");
    expect(within(shown[0]).getByText("외근")).toBeInTheDocument();
  });

  it("하위 탭을 누르면 주소가 바뀌고 그 패널이 보인다", () => {
    render(<DashWorkBoard {...base} />);
    fireEvent.click(screen.getByRole("tab", { name: /차주 일정/ }));
    expect(window.location.search).toContain("sub=next");
    expect(visiblePanels()[0]).toHaveAttribute("aria-label", "원서접수 차주 일정");
  });

  it("원서접수 외 탭은 직접 추가 건이 없으면 없다", () => {
    const { unmount } = render(<DashWorkBoard {...base} />);
    expect(screen.queryByRole("tab", { name: /원서접수 외/ })).toBeNull();
    unmount();
    render(
      <DashWorkBoard {...base} detail={{ ...EMPTY, manual: [manual({})] }} />,
    );
    expect(screen.getByRole("tab", { name: /원서접수 외/ })).toBeInTheDocument();
  });

  it("성적산출 탭은 비활성", () => {
    setUrl("?tab=leave&sub=score");
    render(<DashWorkBoard {...base} />);
    expect(screen.getByRole("tab", { name: /성적산출/ })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(
      screen.getByText("성적산출 데이터는 아직 연결 전입니다"),
    ).toBeInTheDocument();
  });

  it("수집 전 준비 중 안내 문구 — 직접 추가한 개발 건만 행으로", () => {
    setUrl("?tab=application&sub=prep");
    render(
      <DashWorkBoard
        {...base}
        snapshot={snap({ devStatusCollected: false, unknown: 3 })}
        detail={{ ...EMPTY, manual: [manual({ group_key: "dev", title: "직접 개발" })] }}
      />,
    );
    const panel = visiblePanels()[0];
    expect(
      within(panel).getByText(
        "개발/테스트 구분이 아직 수집되지 않았습니다 (시작 전 서비스 3건)",
      ),
    ).toBeInTheDocument();
    expect(within(panel).getByText("직접 개발")).toBeInTheDocument();
    expect(within(panel).queryByText("가대학교")).toBeNull();
  });

  it("editable=false 면 직접 추가 버튼 없음", () => {
    render(<DashWorkBoard {...base} editable={false} />);
    expect(screen.queryByRole("button", { name: "+ 직접 추가" })).toBeNull();
  });

  it("직접 추가 열면 지금 구분 묶음 선택지(합격자 → 금주 발표·차주 발표)", () => {
    setUrl("?tab=pims&sub=nextWeek");
    render(<DashWorkBoard {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "+ 직접 추가" }));
    const select = screen.getByRole("combobox", { name: "묶음" });
    expect(
      within(select).getAllByRole("option").map((o) => o.textContent),
    ).toEqual(["금주 발표", "차주 발표"]);
    fireEvent.click(screen.getByRole("button", { name: "직접 추가 닫기" }));
    expect(screen.queryByRole("combobox", { name: "묶음" })).toBeNull();
  });

  it("freezeNotice 면 AutoFreezeNotice", () => {
    render(<DashWorkBoard {...base} freezeNotice />);
    expect(screen.getByText("자동 항목은 최종 보고 때 굳습니다")).toBeInTheDocument();
  });

  it("탭 옆 숫자는 KPI 와 같은 값", () => {
    render(
      <DashWorkBoard {...base} snapshot={snap({ pimsThis: ["a", "b"] })} />,
    );
    expect(screen.getByRole("button", { name: /합격자 발표/ })).toHaveTextContent("2");
  });
});
