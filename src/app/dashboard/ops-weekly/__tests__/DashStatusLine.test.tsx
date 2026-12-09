import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { DashStatusLine } from "../_components/dashboard/DashStatusLine";

const BASE = {
  mode: "mine",
  ownerName: null,
  reportStatus: "draft",
  returnReason: null,
  autoCount: 12,
  manualCount: 2,
  submittedCount: 5,
  writerCount: 9,
  dutyName: "홍길동",
  pendingNames: null,
} as const;

afterEach(cleanup);

describe("DashStatusLine", () => {
  it("상태 줄 — mine draft: '작성 중' · '자동 12건 · 직접 2건' · '제출 5/9' · '당번 홍길동'", () => {
    render(<DashStatusLine {...BASE} />);
    expect(screen.getByText("작성 중")).toBeTruthy();
    expect(screen.getByText("자동 12건 · 직접 2건")).toBeTruthy();
    expect(screen.getByText("제출 5/9")).toBeTruthy();
    expect(screen.getByText("당번 홍길동")).toBeTruthy();
  });

  it("제출했으면 '제출완료'", () => {
    render(<DashStatusLine {...BASE} reportStatus="submitted" />);
    expect(screen.getByText("제출완료")).toBeTruthy();
  });

  it("다시 작성 요청이면 사유를 붙이고, 남의 보고서면 이름이 앞에 온다", () => {
    render(
      <DashStatusLine
        {...BASE}
        ownerName="김철수"
        reportStatus="returned"
        returnReason="오픈 일정 누락"
      />,
    );
    expect(screen.getByText("다시 작성 요청 — 오픈 일정 누락")).toBeTruthy();
    const owner = screen.getByText("김철수님의 보고서");
    const status = screen.getByText("다시 작성 요청 — 오픈 일정 누락");
    expect(
      owner.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("상태 줄 — all + 이름 배열: '미제출: 가, 나'; null 이면 미제출 문구 없음", () => {
    const { rerender } = render(
      <DashStatusLine {...BASE} mode="all" pendingNames={["가", "나"]} />,
    );
    expect(screen.getByText("미제출: 가, 나")).toBeTruthy();
    expect(screen.queryByText("작성 중")).toBeNull();
    expect(screen.getByText("제출 5/9")).toBeTruthy();

    rerender(<DashStatusLine {...BASE} mode="all" pendingNames={[]} />);
    expect(screen.getByText("미제출 없음")).toBeTruthy();

    rerender(<DashStatusLine {...BASE} mode="all" pendingNames={null} />);
    expect(screen.queryByText(/미제출/)).toBeNull();
  });
});
