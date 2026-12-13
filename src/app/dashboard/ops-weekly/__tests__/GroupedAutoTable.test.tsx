import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";

vi.mock("@/features/ops-weekly/actions", () => ({
  saveItemOverride: vi.fn(),
  removeManualItem: vi.fn(),
  addManualItem: vi.fn(),
  saveAreaNote: vi.fn(),
}));

import { GroupedAutoTable } from "../_components/dashboard/GroupedAutoTable";
import type { DashRow } from "@/features/ops-weekly/dashboard";
import type { ManualItem, ViewItem } from "@/features/ops-weekly/merge";
import { item, leaveItem } from "./tab-fixtures";

const view = (key: string, over: Partial<ViewItem> = {}): ViewItem => ({
  ...item(key),
  note: "",
  excluded: false,
  ...over,
});
const auto = (key: string, badge: string, title = key): DashRow => ({
  kind: "auto",
  badge,
  groupKey: "g",
  item: view(key, { title }),
});
const manual = (id: string, badge: string): DashRow => ({
  kind: "manual",
  badge,
  item: {
    id,
    area: "application",
    group_key: "dev",
    title: `직접 ${id}`,
    note: "",
    period_start: null,
    period_end: null,
    leave_kind: null,
  } satisfies ManualItem,
});

const base = {
  area: "application" as const,
  reportId: "r",
  editable: true,
  showOwners: false,
  atLabel: "오픈",
  emptyText: "없음",
};

beforeEach(() => cleanup());
afterEach(() => vi.restoreAllMocks());

describe("GroupedAutoTable", () => {
  it("배지를 행 앞에 그린다", () => {
    render(
      <GroupedAutoTable
        {...base}
        rows={[auto("closing:1", "개발", "가대"), manual("m1", "개발"), auto("closing:2", "테스트", "나대")]}
      />,
    );
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getAllByRole("cell")[0]).toHaveTextContent("개발");
    expect(within(rows[1]).getAllByRole("cell")[0]).toHaveTextContent("개발");
    expect(within(rows[2]).getAllByRole("cell")[0]).toHaveTextContent("테스트");
    expect(screen.getByRole("columnheader", { name: "구분" })).toBeInTheDocument();
  });

  it("배지가 모두 빈 묶음은 배지 칸이 없다", () => {
    render(<GroupedAutoTable {...base} rows={[auto("closing:1", "")]} />);
    expect(screen.queryByRole("columnheader", { name: "구분" })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "대학구분" })).toBeInTheDocument();
  });

  it("같은 key 오픈·마감 두 줄 — 두 행, key 경고 없음", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <GroupedAutoTable
        {...base}
        atLabel="일시"
        rows={[auto("closing:9", "오픈"), auto("closing:9", "마감")]}
      />,
    );
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(3);
    expect(err).not.toHaveBeenCalled();
  });

  it("31행이면 쪽 나누기", () => {
    const rows = Array.from({ length: 31 }, (_, i) => auto(`closing:${i}`, ""));
    render(<GroupedAutoTable {...base} rows={rows} />);
    expect(within(screen.getByRole("table")).getAllByRole("row")).toHaveLength(31);
    expect(screen.getByRole("navigation")).toBeInTheDocument();
  });

  it("editable=false 면 빼기 버튼 없음", () => {
    render(<GroupedAutoTable {...base} editable={false} rows={[auto("closing:1", "")]} />);
    expect(screen.queryByRole("button", { name: "빼기" })).toBeNull();
  });

  it("빈 목록은 emptyText", () => {
    render(<GroupedAutoTable {...base} rows={[]} emptyText="이 칸은 비었습니다" />);
    expect(screen.getByText("이 칸은 비었습니다")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("휴가·외근 행은 휴가 표 칸으로 그린다(구분 칸이 이미 종류를 말해 배지 칸을 따로 두지 않는다)", () => {
    const leave: DashRow = {
      kind: "leave",
      badge: "외근",
      item: { ...leaveItem({ family: "field", kindLabel: "외근" }), note: "", excluded: false },
    };
    render(<GroupedAutoTable {...base} area="leave" rows={[leave]} />);
    expect(screen.getByRole("columnheader", { name: "기간" })).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader", { name: "구분" })).toHaveLength(1);
  });

  it("기타 직접 추가 건은 종류가 비면 '직접' 배지를 단다(종류가 있으면 ManualRow 가 그 글을 적는다)", () => {
    const m = (id: string, kind: string | null): DashRow => ({
      kind: "manual",
      badge: kind ?? "직접",
      item: {
        id,
        area: "leave",
        group_key: null,
        title: `직접 ${id}`,
        note: "",
        period_start: null,
        period_end: null,
        leave_kind: kind,
      },
    });
    render(<GroupedAutoTable {...base} area="leave" rows={[m("a", null), m("b", "미팅")]} />);
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(within(rows[0]).getByText("직접")).toBeInTheDocument();
    expect(within(rows[1]).getAllByText("미팅")).toHaveLength(1);
  });
});
