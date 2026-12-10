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
  stalled: false,
  ...over,
});

const rowOf = (school: string) =>
  screen.getByText(school).closest("tr") as HTMLElement;

describe("SubmitTab", () => {
  beforeEach(() => {
    requestVerify.mockReset();
    refresh.mockReset();
  });

  it("제목과 건수, 열 머리", () => {
    render(<SubmitTab rows={[row()]} senderName="홍길동" />);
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
      render(<SubmitTab rows={[row({ status })]} senderName="홍길동" />);
      fireEvent.click(
        within(rowOf("가나대학교")).getByRole("button", { name: "서류 검증" }),
      );
      await waitFor(() => expect(requestVerify).toHaveBeenCalledWith("item-1"));
      await waitFor(() => expect(refresh).toHaveBeenCalled());
    },
  );

  it.each(["queued", "verifying"] as const)(
    "%s 은 버튼 대신 검증 중…",
    (status) => {
      render(<SubmitTab rows={[row({ status })]} senderName="홍길동" />);
      const tr = rowOf("가나대학교");
      expect(
        within(tr).queryByRole("button", { name: "서류 검증" }),
      ).toBeNull();
      expect(within(tr).getAllByText("검증 중…").length).toBeGreaterThan(0);
    },
  );

  it("회사 PC 가 안 가져가면(stalled) 그렇게 알린다", () => {
    render(
      <SubmitTab
        rows={[row({ status: "queued", stalled: true })]}
        senderName="홍길동"
      />,
    );
    expect(
      within(rowOf("가나대학교")).getByText(
        "회사 PC가 아직 가져가지 않았습니다",
      ),
    ).toBeTruthy();
  });

  it("passed 행은 [다시 검증]으로 재검증할 수 있다", async () => {
    requestVerify.mockResolvedValue({ ok: true });
    render(
      <SubmitTab rows={[row({ status: "passed" })]} senderName="홍길동" />,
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
        senderName="홍길동"
      />,
    );
    expect(within(rowOf("다라대학교")).queryByRole("button")).toBeNull();
    expect(within(rowOf("가나대학교")).getByText("통과")).toBeTruthy();
    expect(within(rowOf("다라대학교")).getByText("발송완료")).toBeTruthy();
  });

  it("검증 요청이 실패하면 사유를 보여 주고 새로고침하지 않는다", async () => {
    requestVerify.mockResolvedValue({ ok: false, error: "권한이 없습니다" });
    render(<SubmitTab rows={[row()]} senderName="홍길동" />);
    fireEvent.click(screen.getByRole("button", { name: "서류 검증" }));
    expect(await screen.findByText("권한이 없습니다")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("[서류 검증] 클릭은 행 선택(인스펙터)을 열지 않는다", async () => {
    requestVerify.mockResolvedValue({ ok: true });
    render(<SubmitTab rows={[row()]} senderName="홍길동" />);
    fireEvent.click(screen.getByRole("button", { name: "서류 검증" }));
    expect(screen.queryByText("인스펙터 · 제출서류")).toBeNull();
  });

  it("행을 누르면 인스펙터가 열린다", () => {
    render(<SubmitTab rows={[row()]} senderName="홍길동" />);
    fireEvent.click(rowOf("가나대학교"));
    expect(screen.getByText("인스펙터 · 제출서류")).toBeTruthy();
  });

  it("행이 없으면 빈 상태 문구", () => {
    render(<SubmitTab rows={[]} senderName="홍길동" />);
    expect(screen.getByText("제출할 통합 PDF가 없습니다")).toBeTruthy();
  });
});
