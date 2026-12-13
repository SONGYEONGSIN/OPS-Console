import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import type { AllReportsView } from "@/features/ops-weekly/all-view";
import type { ReportDetail } from "@/features/ops-weekly/report-queries";
import { EMPTY, snap } from "./tab-fixtures";

const saveAreaNote = vi.fn();
vi.mock("@/features/ops-weekly/actions", () => ({
  saveAreaNote: (...a: unknown[]) => saveAreaNote(...a),
}));

import { DashNotesBoard } from "../_components/dashboard/DashNotesBoard";

function withNotes(
  over: Partial<ReportDetail["notes"]>,
  base: ReportDetail = EMPTY,
): ReportDetail {
  return { ...base, notes: { ...base.notes, ...over } };
}

function mount(detail: ReportDetail = EMPTY, editable = true) {
  render(
    <DashNotesBoard
      reportId="r"
      detail={detail}
      editable={editable}
      allNotes={null}
    />,
  );
}

beforeEach(() => {
  saveAreaNote.mockReset();
  saveAreaNote.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("DashNotesBoard", () => {
  it("금주 칸만 고쳐 blur → saveAreaNote 가 (숨은) 차주 원래 값과 함께 한 번", async () => {
    mount(
      withNotes({ application: { thisWeek: "이전", nextWeek: "차주 계획" } }),
    );
    const box = screen.getByLabelText("원서접수 금주");
    fireEvent.change(box, { target: { value: "새 금주" } });
    fireEvent.blur(box);
    await waitFor(() => expect(saveAreaNote).toHaveBeenCalledTimes(1));
    expect(saveAreaNote).toHaveBeenCalledWith({
      reportId: "r",
      area: "application",
      thisWeek: "새 금주",
      nextWeek: "차주 계획",
    });
  });

  it("차주 토글 → 차주 textarea 가 보이고 금주는 hidden(값 유지)", () => {
    mount();
    const thisBox = screen.getByLabelText("원서접수 금주");
    const nextBox = screen.getByLabelText("원서접수 차주");
    // 기본은 금주
    expect(thisBox.closest("[hidden]")).toBeNull();
    expect(nextBox.closest("[hidden]")).not.toBeNull();
    fireEvent.change(thisBox, { target: { value: "쓰던 글" } });

    fireEvent.click(screen.getByRole("button", { name: "차주" }));
    expect(screen.getByRole("button", { name: "차주" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(nextBox.closest("[hidden]")).toBeNull();
    const hiddenThis = screen.getByLabelText("원서접수 금주");
    expect(hiddenThis.closest("[hidden]")).not.toBeNull();
    expect(hiddenThis).toHaveValue("쓰던 글");
  });

  it("차주 칸 blur 도 금주 값과 함께 저장", async () => {
    mount(withNotes({ pims: { thisWeek: "발표 정리", nextWeek: "" } }));
    fireEvent.click(screen.getByRole("button", { name: "차주" }));
    const box = screen.getByLabelText("합격자 발표 차주");
    fireEvent.change(box, { target: { value: "다음 발표" } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(saveAreaNote).toHaveBeenCalledWith({
        reportId: "r",
        area: "pims",
        thisWeek: "발표 정리",
        nextWeek: "다음 발표",
      }),
    );
  });

  it("값이 같으면 저장 안 함", () => {
    mount(withNotes({ leave: { thisWeek: "연차", nextWeek: "" } }));
    const box = screen.getByLabelText("기타 금주");
    fireEvent.change(box, { target: { value: "연차" } });
    fireEvent.blur(box);
    expect(saveAreaNote).not.toHaveBeenCalled();
  });

  it("줄은 원서접수 · 합격자 발표 · 프로젝트 · 기타 — TF 줄은 맡은 TF 가 없으면 없다", () => {
    mount();
    for (const name of ["원서접수", "합격자 발표", "프로젝트", "기타"]) {
      expect(screen.getByLabelText(`${name} 금주`)).toBeInTheDocument();
    }
    expect(screen.queryByLabelText("TF 금주")).toBeNull();
  });

  it("TF 를 맡았으면 TF 줄이 있다", () => {
    mount({
      ...EMPTY,
      projects: [
        {
          projectId: "p1",
          projectName: "AI TF",
          kind: "tf",
          sortOrder: 1,
          operatorEmail: "a@example.com",
          operatorName: "홍길동",
          stage: null,
          thisWeek: "",
          nextWeek: "",
        },
      ],
    });
    expect(screen.getByLabelText("TF 금주")).toBeInTheDocument();
  });

  it("editable=false 면 textarea 없음 — 글만, 빈 칸은 —, 토글은 남는다", () => {
    mount(
      withNotes({ application: { thisWeek: "금주 글", nextWeek: "차주 글" } }),
      false,
    );
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
    expect(screen.getByText("금주 글")).toBeVisible();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "차주" }));
    expect(screen.getByText("차주 글").closest("[hidden]")).toBeNull();
    expect(screen.getByText("금주 글").closest("[hidden]")).not.toBeNull();
  });

  it("reportId 가 없으면 입력칸 없음", () => {
    render(
      <DashNotesBoard reportId={null} detail={EMPTY} editable allNotes={null} />,
    );
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("all 이면 사람별 모아보기 — 토글·입력칸 없음", () => {
    const all: AllReportsView = {
      snapshot: snap(),
      detail: EMPTY,
      notes: {
        application: [{ name: "김철수", thisWeek: "연장 접수", nextWeek: "" }],
        pims: [],
        project: [],
        tf: [],
        leave: [],
      },
      kpis: {
        dev: null,
        test: null,
        opening: 0,
        running: 0,
        closing: 0,
        pims: 0,
      },
    };
    render(
      <DashNotesBoard reportId={null} detail={EMPTY} editable={false} allNotes={all.notes} />,
    );
    expect(screen.getByText("김철수")).toBeInTheDocument();
    expect(screen.getByText("연장 접수")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "차주" })).toBeNull();
    expect(screen.queryAllByRole("textbox")).toHaveLength(0);
  });

  it("저장 실패면 그 줄 아래 문구", async () => {
    saveAreaNote.mockResolvedValue({ ok: false, error: "저장 실패" });
    mount();
    const box = screen.getByLabelText("프로젝트 금주");
    fireEvent.change(box, { target: { value: "내용" } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("저장 실패"),
    );
  });
});
