import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh, push: vi.fn() }),
}));

const sendSubmission = vi.fn();
vi.mock("@/features/sms-sender/submit/actions", () => ({
  requestVerify: vi.fn(),
  sendSubmission: (input: unknown) => sendSubmission(input),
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
import type { VerifyResult } from "@/features/sms-sender/submit/schemas";
import { SubmitInspector } from "../_components/SubmitInspector";

const result = (
  over: Partial<VerifyResult["judgement"]> = {},
): VerifyResult => ({
  pages: [
    { page: 1, kind: "위임장", issueDate: null },
    { page: 2, kind: "이용증명원", issueDate: "2026-11-30" },
  ],
  judgement: {
    verdict: "passed",
    failures: [],
    warnings: [],
    reorder: null,
    ...over,
  },
  readAt: "2026-12-10T00:00:00Z",
});

const row = (over: Partial<SubmitListRow> = {}): SubmitListRow => ({
  itemId: "item-1",
  fileName: "(가나대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
  school: "가나대학교",
  folder: "완료/검토완료",
  webUrl: "https://example.sharepoint.com/f1",
  status: "passed",
  result: result(),
  verifiedAt: "2026-12-10T00:12:00Z",
  sentAt: null,
  error: null,
  requestedAt: null,
  claimedAt: null,
  stalled: false,
  ...over,
});

const NOW = Date.parse("2026-12-11T00:00:00Z");

const renderIt = (r: SubmitListRow | null) =>
  render(
    <SubmitInspector
      row={r}
      now={NOW}
      senderName="홍길동"
      onClose={() => {}}
    />,
  );

const sendBtn = () =>
  screen.getByRole("button", { name: "발송" }) as HTMLButtonElement;

describe("SubmitInspector", () => {
  beforeEach(() => {
    sendSubmission.mockReset();
    refresh.mockReset();
  });

  it("row 가 없으면 아무것도 안 그린다", () => {
    renderIt(null);
    expect(screen.queryByText("인스펙터 · 제출서류")).toBeNull();
  });

  it("대기 중이면 검증 결과 자리에 지금 어디까지 왔는지 적는다", () => {
    renderIt(
      row({
        status: "queued",
        result: null,
        verifiedAt: null,
        requestedAt: new Date(NOW - 2 * 60_000).toISOString(),
      }),
    );
    expect(screen.getByText("대기 중")).toBeTruthy();
    expect(
      screen.getByText(/회사 PC가 가져가길 기다리는 중 \(요청 .+, 2분째\)/),
    ).toBeTruthy();
    expect(screen.queryByText("아직 판독 결과가 없습니다")).toBeNull();
  });

  it("대기 중이면 진행 단계 — 요청 접수 완료, 회사 PC 판독 진행 중, 판정 대기", () => {
    renderIt(
      row({
        status: "queued",
        result: null,
        verifiedAt: null,
        requestedAt: new Date(NOW - 60_000).toISOString(),
      }),
    );
    const steps = screen.getByRole("list", { name: "검증 진행" });
    const items = within(steps).getAllByRole("listitem");
    expect(items.map((li) => li.getAttribute("data-state"))).toEqual([
      "done",
      "current",
      "todo",
    ]);
    expect(within(items[0]).getByText("요청 접수")).toBeTruthy();
    expect(within(items[1]).getByText("회사 PC 판독")).toBeTruthy();
    expect(within(items[2]).getByText("판정·결과")).toBeTruthy();
    expect(
      within(items[1]).getByText(/회사 PC가 가져가길 기다리는 중/),
    ).toBeTruthy();
  });

  it("판독 중이면 회사 PC 판독 단계에 시작 시각을 적는다", () => {
    renderIt(
      row({
        status: "verifying",
        result: null,
        verifiedAt: null,
        claimedAt: new Date(NOW - 2 * 60_000).toISOString(),
      }),
    );
    const steps = screen.getByRole("list", { name: "검증 진행" });
    expect(
      within(steps).getByText(/회사 PC가 판독하는 중 \(.+ 시작, 2분째\)/),
    ).toBeTruthy();
  });

  it("다시 검증 중이면 지난 판독 결과 대신 진행 단계를 보여 준다", () => {
    renderIt(
      row({
        status: "queued",
        requestedAt: new Date(NOW - 60_000).toISOString(),
      }),
    );
    expect(screen.getByRole("list", { name: "검증 진행" })).toBeTruthy();
    expect(screen.queryByText("이용증명원")).toBeNull();
  });

  it("통과하면 진행 단계 대신 결과와 발송 폼이 같은 자리에 나온다", () => {
    renderIt(row());
    expect(screen.queryByRole("list", { name: "검증 진행" })).toBeNull();
    expect(screen.getByRole("button", { name: "발송" })).toBeTruthy();
  });

  it("쪽 순서표 — 쪽·서류·발급일", () => {
    renderIt(row());
    const table = screen.getByRole("table");
    expect(within(table).getByText("위임장")).toBeTruthy();
    expect(within(table).getByText("이용증명원")).toBeTruthy();
    expect(within(table).getByText("2026-11-30")).toBeTruthy();
  });

  it("failed 면 실패 사유가 나오고 발송 폼이 없다", () => {
    renderIt(
      row({
        status: "failed",
        result: result({
          verdict: "failed",
          failures: ["이용증명원 발급기한 초과"],
        }),
      }),
    );
    expect(screen.getByText("이용증명원 발급기한 초과")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "발송" })).toBeNull();
  });

  it("passed 면 받는 사람 칩 두 개(지울 수 없음)와 참조 송영신", () => {
    renderIt(row());
    expect(screen.getByText(/윤세민/)).toBeTruthy();
    expect(screen.getByText(/이승범/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /윤세민 빼기/ })).toBeNull();
    expect(screen.getByText(/참조 송영신/)).toBeTruthy();
  });

  it("제목·본문이 기본값으로 채워진다", () => {
    renderIt(row());
    expect((screen.getByLabelText("제목") as HTMLInputElement).value).toBe(
      "[진학어플라이] 가나대학교 SMS 발신번호 사전등록 서류 제출",
    );
    expect((screen.getByLabelText("본문") as HTMLTextAreaElement).value).toBe(
      "가나대학교 본문 홍길동",
    );
  });

  it("받는 사람 추가 — Enter 로 칩이 생기고 뺄 수 있다", () => {
    renderIt(row());
    const input = screen.getByLabelText("받는 사람 추가");
    fireEvent.change(input, { target: { value: "a@b.com" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(screen.getByText("a@b.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "a@b.com 빼기" }));
    expect(screen.queryByText("a@b.com")).toBeNull();
  });

  it("경고가 있으면 체크 전까지 [발송]이 disabled", () => {
    renderIt(row({ result: result({ warnings: ["신분증 없음"] }) }));
    expect(screen.getByText("신분증 없음")).toBeTruthy();
    expect(sendBtn().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("경고를 확인했습니다"));
    expect(sendBtn().disabled).toBe(false);
  });

  it("[발송] → sendSubmission 입력, 성공 문구와 새로고침", async () => {
    sendSubmission.mockResolvedValue({ ok: true, moved: true, dryRun: false });
    renderIt(row({ result: result({ warnings: ["신분증 없음"] }) }));
    const input = screen.getByLabelText("받는 사람 추가");
    fireEvent.change(input, { target: { value: "c@d.com," } });
    fireEvent.click(screen.getByLabelText("경고를 확인했습니다"));
    fireEvent.click(sendBtn());
    await waitFor(() =>
      expect(sendSubmission).toHaveBeenCalledWith({
        itemId: "item-1",
        extraTo: ["c@d.com"],
        subject: "[진학어플라이] 가나대학교 SMS 발신번호 사전등록 서류 제출",
        body: "가나대학교 본문 홍길동",
        warningsAcknowledged: true,
      }),
    );
    expect(await screen.findByText(/발송했습니다/)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("dry-run 이면 실제로 보내지 않았다고 알린다", async () => {
    sendSubmission.mockResolvedValue({ ok: true, moved: false, dryRun: true });
    renderIt(row());
    fireEvent.click(sendBtn());
    expect(
      await screen.findByText(/MAIL_DRY_RUN — 실제로 보내지 않았습니다/),
    ).toBeTruthy();
  });

  it("보냈지만 옮기지 못하면 그 사실을 알린다", async () => {
    sendSubmission.mockResolvedValue({ ok: true, moved: false, dryRun: false });
    renderIt(row());
    fireEvent.click(sendBtn());
    expect(
      await screen.findByText(/제출완료 폴더로 옮기지 못했습니다/),
    ).toBeTruthy();
    // 이유는 학교 정보만이 아니다(같은 이름 충돌·권한 등) — 실제 오류를 보라고 안내한다
    expect(screen.queryByText(/현황표 학교 정보를 확인하세요/)).toBeNull();
  });

  it("발송 실패 사유를 보여 준다", async () => {
    sendSubmission.mockResolvedValue({
      ok: false,
      error: "검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요",
    });
    renderIt(row());
    fireEvent.click(sendBtn());
    expect(
      await screen.findByText("검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요"),
    ).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("sent 면 발송 시각만 있고 폼이 없다", () => {
    renderIt(row({ status: "sent", sentAt: "2026-12-10T01:00:00Z" }));
    expect(screen.getByText(/발송완료/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "발송" })).toBeNull();
  });
});
