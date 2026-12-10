import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";
import type { IncidentReportRow } from "@/features/incident-reports/schemas";
import { BADGE_TONE } from "@/app/dashboard/_components/inspector/list-variants/badge-tone";

const { mockUpdate, mockRefresh, mockUpdateIncident } = vi.hoisted(() => ({
  mockUpdate: vi.fn(),
  mockRefresh: vi.fn(),
  mockUpdateIncident: vi.fn(),
}));
vi.mock("@/features/incident-reports/actions", () => ({
  updateIncidentReport: mockUpdate,
}));
vi.mock("@/features/incidents/actions", () => ({
  updateIncident: mockUpdateIncident,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, push: vi.fn(), back: vi.fn() }),
}));

import { ReportEditorWorkspace } from "../ReportEditorWorkspace";

const report: IncidentReportRow = {
  id: "11111111-1111-4111-8111-111111111111",
  incident_id: null,
  recipient_university: "건국대학교",
  title: "원서 오류",
  draft_date: "2026-06-02",
  gyeongwi: "초기 경위",
  cause: null,
  handling: null,
  handling_rows: [],
  prevention: null,
  apology: null,
  author_name: "이해영",
  author_email: "lee@example.com",
  approver_name: "송영신",
  approver_email: null,
  approver_role: "팀장",
  director_name: null,
  director_email: null,
  team_approved_at: null,
  director_role: null,
  ceo_name: null,
  ceo_role: null,
  status: "draft",
  reject_reason: null,
  approved_at: null,
  recipient_emails: [],
  doc_number: null,
  created_at: "2026-06-02T00:00:00Z",
  updated_at: "2026-06-02T00:00:00Z",
};

beforeEach(() => vi.clearAllMocks());

describe("ReportEditorWorkspace", () => {
  it("경위 편집이 메인 뷰어(2페이지)에 즉시 반영된다", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    fireEvent.change(screen.getByLabelText("경위"), {
      target: { value: "수정된 경위" },
    });
    fireEvent.click(screen.getByRole("button", { name: "다음 →" }));
    const reflected = screen
      .getAllByText("수정된 경위")
      .filter((el) => el.tagName !== "TEXTAREA");
    expect(reflected.length).toBeGreaterThan(0);
  });

  it("수신대학은 편집 불가(읽기전용), 서비스명은 props로 표시", () => {
    render(
      <ReportEditorWorkspace report={report} serviceName="수시모집" canEdit />,
    );
    // 수신대학 편집 input 없음
    expect(screen.queryByLabelText("수신대학")).not.toBeInTheDocument();
    // 서비스명 읽기전용 표시
    expect(screen.getByText("수시모집")).toBeInTheDocument();
    expect(screen.getByText(/사고에서 동기화/)).toBeInTheDocument();
  });

  it("페이지 넘기기: 기본 1페이지(공문), 다음 누르면 2페이지(경위서)", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    expect(screen.getByText(/수신자/)).toBeInTheDocument();
    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 →" }));
    expect(screen.getByText("경 위 서")).toBeInTheDocument();
    expect(screen.getByText("2 / 2")).toBeInTheDocument();
  });

  it("사고 미연결 저장 시 공유 필드를 updateIncidentReport로 저장한다", async () => {
    mockUpdate.mockResolvedValue({ ok: true });
    render(<ReportEditorWorkspace report={report} canEdit />);
    fireEvent.change(screen.getByLabelText("원인"), {
      target: { value: "새 원인" },
    });
    fireEvent.click(screen.getByRole("button", { name: /저장/ }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        report.id,
        expect.objectContaining({ cause: "새 원인" }),
      ),
    );
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("사고 연결 시 공유 필드는 updateIncident(사고), 고유 필드는 updateIncidentReport(경위서)로 분리 저장한다", async () => {
    mockUpdate.mockResolvedValue({ ok: true });
    mockUpdateIncident.mockResolvedValue({ ok: true });
    const linked: IncidentReportRow = {
      ...report,
      incident_id: "22222222-2222-4222-8222-222222222222",
    };
    render(<ReportEditorWorkspace report={linked} canEdit />);
    fireEvent.change(screen.getByLabelText("원인"), {
      target: { value: "새 원인" },
    });
    fireEvent.change(screen.getByLabelText("사과 본문 (공문 2번)"), {
      target: { value: "새 사과문" },
    });
    fireEvent.click(screen.getByRole("button", { name: /저장/ }));
    // 공유 필드(원인→root_cause)는 사고로
    await waitFor(() =>
      expect(mockUpdateIncident).toHaveBeenCalledWith(
        linked.incident_id,
        expect.objectContaining({ root_cause: "새 원인" }),
      ),
    );
    // 고유 필드(사과문)는 경위서로 — 공유 필드(cause)는 경위서 패치에 미포함
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        linked.id,
        expect.objectContaining({ apology: "새 사과문" }),
      ),
    );
    const reportPatch = mockUpdate.mock.calls[0][1] as Record<string, unknown>;
    expect(reportPatch).not.toHaveProperty("cause");
    expect(reportPatch).not.toHaveProperty("handling_rows");
    expect(reportPatch).not.toHaveProperty("title");
  });

  it("인사말을 바꾸면 greeting으로 저장, 안 바꾼 맺음말은 null(자동 유지)", async () => {
    mockUpdate.mockResolvedValue({ ok: true });
    mockUpdateIncident.mockResolvedValue({ ok: true });
    const linked: IncidentReportRow = {
      ...report,
      incident_id: "22222222-2222-4222-8222-222222222222",
    };
    render(<ReportEditorWorkspace report={linked} canEdit />);
    fireEvent.change(screen.getByLabelText("인사말"), {
      target: { value: "맞춤 인사말입니다." },
    });
    fireEvent.click(screen.getByRole("button", { name: /저장/ }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        linked.id,
        expect.objectContaining({
          greeting: "맞춤 인사말입니다.",
          closing: null,
        }),
      ),
    );
  });

  it("제목은 편집 불가(읽기전용) — 사고에서 동기화", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    expect(screen.queryByLabelText("제목")).not.toBeInTheDocument();
    expect(
      screen.getByText("(사고에서 동기화 · 수정 불가)"),
    ).toBeInTheDocument();
  });

  it("approved 상태면 편집 패널을 숨긴다", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "approved" }}
        canEdit
      />,
    );
    expect(screen.queryByLabelText("경위")).not.toBeInTheDocument();
  });

  it("편집 불가 상태(approved)에서는 액션 버튼 없이 안내만 (승인/발송 취소는 인스펙터로 이동)", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "approved" }}
        canEdit
      />,
    );
    expect(
      screen.queryByRole("button", { name: /승인 취소|발송 취소/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/편집할 수 없는 상태/)).toBeInTheDocument();
  });

  it("처리 행을 추가·입력하면 2페이지 표에 반영되고 저장에 포함된다", async () => {
    mockUpdate.mockResolvedValue({ ok: true });
    render(<ReportEditorWorkspace report={report} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "+ 행 추가" }));
    fireEvent.change(screen.getByLabelText("처리 시간 1"), {
      target: { value: "2026-09-27T14:27" },
    });
    fireEvent.change(screen.getByLabelText("처리 내용 1"), {
      target: { value: "오류 확인 요청" },
    });
    // 2페이지(경위서)에 표로 반영
    fireEvent.click(screen.getByRole("button", { name: "다음 →" }));
    const table = screen.getByRole("table");
    expect(table).toBeInTheDocument();
    // 표 셀에 반영 (편집 textarea 값과 구분해 표 범위로 한정)
    expect(within(table).getByText("오류 확인 요청")).toBeInTheDocument();
    // 저장 시 handling_rows 포함
    fireEvent.click(screen.getByRole("button", { name: /저장/ }));
    await waitFor(() =>
      expect(mockUpdate).toHaveBeenCalledWith(
        report.id,
        expect.objectContaining({
          handling_rows: [
            { time: "2026-09-27T14:27", content: "오류 확인 요청" },
          ],
        }),
      ),
    );
  });
});

describe("ReportEditorWorkspace — 편집 권한(canEdit)", () => {
  it("canEdit=false 면 draft 여도 편집칸·저장이 잠긴다 — 작성자·관리자만 고친다", () => {
    render(<ReportEditorWorkspace report={report} canEdit={false} />);
    expect(screen.queryByLabelText("경위")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("사과 본문 (공문 2번)"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /저장/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/작성자·관리자만 고칠 수 있습니다/),
    ).toBeInTheDocument();
  });

  it("canEdit=false + rejected 도 잠긴다", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "rejected" }}
        canEdit={false}
      />,
    );
    expect(screen.queryByLabelText("경위")).not.toBeInTheDocument();
  });

  it("canEdit=true 여도 approved 는 잠긴다 — 상태 문구 그대로", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "approved" }}
        canEdit
      />,
    );
    expect(screen.queryByLabelText("경위")).not.toBeInTheDocument();
    expect(screen.getByText(/편집할 수 없는 상태/)).toBeInTheDocument();
  });
});

describe("ReportEditorWorkspace — 상태 배지 톤", () => {
  it("반려는 주의 톤이다 — 목록과 같은 색이어야 한다", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "rejected" }}
        canEdit
      />,
    );
    expect(screen.getByText("반려").className).toContain(BADGE_TONE.attention);
  });

  it("승인완료는 완료 톤이다", () => {
    render(
      <ReportEditorWorkspace
        report={{ ...report, status: "approved" }}
        canEdit
      />,
    );
    expect(screen.getByText("승인완료").className).toContain(BADGE_TONE.done);
  });

  it("작성 중은 진행 톤이다", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    expect(screen.getByText("작성 중").className).toContain(
      BADGE_TONE.progress,
    );
  });
});

describe("ReportEditorWorkspace — 편집 칸 입력창 표준", () => {
  it("입력창은 border-line-soft bg-field-bg + focus:border-ink focus:bg-white", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    for (const label of ["경위", "인사말", "사과 본문 (공문 2번)"]) {
      const cls = screen.getByLabelText(label).classList;
      expect(cls.contains("border-line-soft")).toBe(true);
      expect(cls.contains("bg-field-bg")).toBe(true);
      expect(cls.contains("focus:border-ink")).toBe(true);
      expect(cls.contains("focus:bg-white")).toBe(true);
      expect(cls.contains("border-line")).toBe(false);
      expect(cls.contains("bg-cream")).toBe(false);
      expect(cls.contains("focus:border-vermilion")).toBe(false);
      expect(cls.contains("focus:bg-situation-bg")).toBe(false);
    }
  });
});

describe("ReportEditorWorkspace — 편집 패널 폭", () => {
  it("편집 패널(aside)은 560px", () => {
    const { container } = render(
      <ReportEditorWorkspace report={report} canEdit />,
    );
    const aside = container.querySelector("aside");
    expect(aside?.classList.contains("w-[560px]")).toBe(true);
    expect(aside?.classList.contains("w-[360px]")).toBe(false);
  });
});

describe("ReportEditorWorkspace — 페이지 넘기기", () => {
  it("공통 PaginationNav 를 쓴다 (손으로 만든 버튼·font-mono 카운터 없음)", () => {
    render(<ReportEditorWorkspace report={report} canEdit />);
    const nav = screen.getByRole("navigation", { name: "페이지 이동" });
    const prev = within(nav).getByRole("button", { name: "← 이전" });
    const next = within(nav).getByRole("button", { name: "다음 →" });
    expect(prev).toBeDisabled();
    expect(next).toBeEnabled();
    for (const btn of [prev, next]) {
      expect(btn.classList.contains("bg-cream")).toBe(false);
      expect(btn.hasAttribute("aria-label")).toBe(false);
    }
    expect(within(nav).getByText("1 / 2").classList.contains("font-mono")).toBe(
      false,
    );
    fireEvent.click(next);
    expect(within(nav).getByText("2 / 2")).toBeInTheDocument();
    expect(next).toBeDisabled();
    fireEvent.click(prev);
    expect(within(nav).getByText("1 / 2")).toBeInTheDocument();
  });
});
