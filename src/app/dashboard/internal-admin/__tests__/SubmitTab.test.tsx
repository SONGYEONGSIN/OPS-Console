import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  within,
  waitFor,
} from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
  usePathname: () => "/dashboard/internal-admin",
  useSearchParams: () => new URLSearchParams("tab=sms&view=submit"),
}));

const requestVerify = vi.fn();
vi.mock("@/features/sms-sender/submit/actions", () => ({
  requestVerify: (id: string) => requestVerify(id),
  sendSubmission: vi.fn(),
}));

vi.mock("@/features/sms-sender/submit/mail", () => ({
  FIXED_TO: [
    { email: "tpals101228@sejongnetworks.com", name: "윤세민" },
    { email: "bumm73@sejongtelecom.net", name: "이승범" },
  ],
  FIXED_CC: [{ email: "ys1114@jinhakapply.com", name: "송영신" }],
  defaultSubject: (s: string) =>
    `[진학어플라이] ${s} SMS 발신번호 사전등록 서류 제출`,
  defaultBody: (s: string, n: string) => `${s} 본문 ${n}`,
}));

import type { SubmitListRow } from "@/features/sms-sender/submit/queries";
import { SubmitTab } from "../_components/SubmitTab";

const row = (over: Partial<SubmitListRow> = {}): SubmitListRow => ({
  itemId: "item-1",
  fileName: "(가나대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
  school: "가나대학교",
  folder: "",
  webUrl: "https://example.sharepoint.com/f1",
  status: "unverified",
  result: null,
  verifiedAt: null,
  sentAt: null,
  error: null,
  requestedAt: null,
  claimedAt: null,
  stalled: false,
  ...over,
});

const NOW = Date.parse("2026-12-11T00:00:00Z");

const rowOf = (school: string) =>
  screen.getByText(school).closest("tr") as HTMLElement;

describe("SubmitTab", () => {
  beforeEach(() => {
    requestVerify.mockReset();
    refresh.mockReset();
  });

  it("제목과 건수, 열 머리", () => {
    render(<SubmitTab rows={[row()]} now={NOW} senderName="홍길동" />);
    expect(
      screen.getByRole("heading", { name: "학교 제출서류 발송" }),
    ).toBeTruthy();
    expect(screen.getByText("1건")).toBeTruthy();
    for (const h of ["학교", "위치", "검증", "최종 검증", "동작"]) {
      expect(screen.getByRole("columnheader", { name: h })).toBeTruthy();
    }
  });

  it("위치가 빈 값이면 최상위", () => {
    render(
      <SubmitTab
        rows={[
          row(),
          row({ itemId: "i2", school: "다라대학교", folder: "진행 중" }),
        ]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    expect(within(rowOf("가나대학교")).getByText("최상위")).toBeTruthy();
    expect(within(rowOf("다라대학교")).getByText("진행 중")).toBeTruthy();
  });

  it.each(["unverified", "failed"] as const)(
    "%s 행의 [서류 검증] → requestVerify(itemId) 후 새로고침",
    async (status) => {
      requestVerify.mockResolvedValue({ ok: true });
      render(
        <SubmitTab rows={[row({ status })]} now={NOW} senderName="홍길동" />,
      );
      fireEvent.click(
        within(rowOf("가나대학교")).getByRole("button", { name: "서류 검증" }),
      );
      await waitFor(() => expect(requestVerify).toHaveBeenCalledWith("item-1"));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
    },
  );

  it("대기 행은 버튼 대신 지금 어디까지 왔는지 적는다", () => {
    render(
      <SubmitTab
        rows={[
          row({
            status: "queued",
            requestedAt: new Date(NOW - 60_000).toISOString(),
          }),
        ]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    const tr = rowOf("가나대학교");
    expect(within(tr).queryByRole("button", { name: "서류 검증" })).toBeNull();
    expect(within(tr).getByText("대기 중")).toBeTruthy();
    expect(
      within(tr).getByText(/회사 PC가 가져가길 기다리는 중 \(요청 .+, 1분째\)/),
    ).toBeTruthy();
  });

  it("판독 행은 회사 PC 가 가져간 시각을 적는다", () => {
    render(
      <SubmitTab
        rows={[
          row({
            status: "verifying",
            claimedAt: new Date(NOW - 3 * 60_000).toISOString(),
          }),
        ]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    const tr = rowOf("가나대학교");
    expect(within(tr).getByText("판독 중")).toBeTruthy();
    expect(
      within(tr).getByText(/회사 PC가 판독하는 중 \(.+ 시작, 3분째\)/),
    ).toBeTruthy();
  });

  it("회사 PC 가 안 가져가면(stalled) 무엇을 확인할지 알린다", () => {
    render(
      <SubmitTab
        rows={[
          row({
            status: "queued",
            stalled: true,
            requestedAt: new Date(NOW - 38 * 60_000).toISOString(),
          }),
        ]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    expect(
      within(rowOf("가나대학교")).getByText(
        "회사 PC가 38분째 가져가지 않습니다 — 판독 프로그램 등록과 PC 전원을 확인하세요",
      ),
    ).toBeTruthy();
  });

  it("대기·판독 중인 행이 있으면 15초마다 저절로 새로고침한다", () => {
    vi.useFakeTimers();
    try {
      render(
        <SubmitTab
          rows={[
            row({ status: "queued", requestedAt: new Date(NOW).toISOString() }),
          ]}
          now={NOW}
          senderName="홍길동"
        />,
      );
      expect(refresh).not.toHaveBeenCalled();
      vi.advanceTimersByTime(15_000);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("진행 중인 행이 없으면 새로고침하지 않는다", () => {
    vi.useFakeTimers();
    try {
      render(
        <SubmitTab
          rows={[row({ status: "passed" })]}
          now={NOW}
          senderName="홍길동"
        />,
      );
      vi.advanceTimersByTime(60_000);
      expect(refresh).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("passed 행은 [다시 검증]으로 재검증할 수 있다", async () => {
    requestVerify.mockResolvedValue({ ok: true });
    render(
      <SubmitTab
        rows={[row({ status: "passed" })]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    fireEvent.click(
      within(rowOf("가나대학교")).getByRole("button", { name: "다시 검증" }),
    );
    await waitFor(() => expect(requestVerify).toHaveBeenCalledWith("item-1"));
  });

  it("sent 에는 검증 버튼이 없다", () => {
    render(
      <SubmitTab
        rows={[
          row({ status: "passed" }),
          row({ itemId: "i2", school: "다라대학교", status: "sent" }),
        ]}
        now={NOW}
        senderName="홍길동"
      />,
    );
    expect(within(rowOf("다라대학교")).queryByRole("button")).toBeNull();
    expect(within(rowOf("가나대학교")).getByText("통과")).toBeTruthy();
    expect(within(rowOf("다라대학교")).getByText("발송완료")).toBeTruthy();
  });

  it("검증 요청이 실패하면 사유를 보여 주고 새로고침하지 않는다", async () => {
    requestVerify.mockResolvedValue({ ok: false, error: "권한이 없습니다" });
    render(<SubmitTab rows={[row()]} now={NOW} senderName="홍길동" />);
    fireEvent.click(screen.getByRole("button", { name: "서류 검증" }));
    expect(await screen.findByText("권한이 없습니다")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("[서류 검증] 이 접수되면 그 파일의 인스펙터를 열어 진행을 보여 준다", async () => {
    requestVerify.mockResolvedValue({ ok: true });
    render(<SubmitTab rows={[row()]} now={NOW} senderName="홍길동" />);
    fireEvent.click(screen.getByRole("button", { name: "서류 검증" }));
    expect(await screen.findByText("인스펙터 · 제출서류")).toBeTruthy();
  });

  it("[서류 검증] 이 거절되면 인스펙터를 열지 않는다", async () => {
    requestVerify.mockResolvedValue({ ok: false, error: "권한이 없습니다" });
    render(<SubmitTab rows={[row()]} now={NOW} senderName="홍길동" />);
    fireEvent.click(screen.getByRole("button", { name: "서류 검증" }));
    await screen.findByText("권한이 없습니다");
    expect(screen.queryByText("인스펙터 · 제출서류")).toBeNull();
  });

  it("인스펙터가 진행 중인 파일을 보고 있으면 5초마다 새로고침한다", () => {
    vi.useFakeTimers();
    try {
      render(
        <SubmitTab
          rows={[
            row({
              status: "verifying",
              claimedAt: new Date(NOW).toISOString(),
            }),
          ]}
          now={NOW}
          senderName="홍길동"
        />,
      );
      fireEvent.click(rowOf("가나대학교"));
      vi.advanceTimersByTime(5_000);
      expect(refresh).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("행을 누르면 인스펙터가 열린다", () => {
    render(<SubmitTab rows={[row()]} now={NOW} senderName="홍길동" />);
    fireEvent.click(rowOf("가나대학교"));
    expect(screen.getByText("인스펙터 · 제출서류")).toBeTruthy();
  });

  it("행이 없으면 빈 상태 문구", () => {
    render(<SubmitTab rows={[]} now={NOW} senderName="홍길동" />);
    expect(screen.getByText("제출할 통합 PDF가 없습니다")).toBeTruthy();
  });
});
