import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("@/features/receivables-match/apply-mismatch-action", () => ({
  applyMismatchAsMatch: vi.fn().mockResolvedValue({ ok: true, patched: true }),
}));

import { AutomationLogPanel, buildTimeline } from "../AutomationLogPanel";
import { BADGE_TONE } from "@/app/dashboard/_components/inspector/list-variants/badge-tone";
import type { JobRunLog } from "@/features/automations/run-logs-normalize";
import type { AutomationRunEntry } from "@/features/automations/types";

describe("buildTimeline — 시각 내림차순 정렬", () => {
  it("run에 매칭 안 되는 최신 날짜 상세가 과거 run보다 위로 온다", () => {
    const runs: AutomationRunEntry[] = [
      {
        ranAt: "2026-06-22T01:00:24Z",
        ok: true,
        skipped: true,
        message: "자동 실행 OFF — cron skip",
      },
      {
        ranAt: "2026-06-17T04:49:37Z",
        ok: true,
        skipped: false,
        message: "트리거",
      },
    ];
    const log: JobRunLog = {
      jobId: "closing-scrape",
      kind: "closing-scrape",
      entries: [
        // idx0 — 6.22 run과 같은 날짜(매칭)
        {
          ranAt: "2026-06-22T01:00:57Z",
          status: "success",
          serviceCount: 491,
          message: null,
        },
        // idx1,2 — 6.26 (어떤 run에도 매칭 안 됨 = leftover, 가장 최신)
        {
          ranAt: "2026-06-26T12:14:08Z",
          status: "failed",
          serviceCount: 0,
          message: "TimeoutException",
        },
        {
          ranAt: "2026-06-26T08:20:34Z",
          status: "failed",
          serviceCount: 0,
          message: "RuntimeError",
        },
      ],
    };
    const tl = buildTimeline(runs, log);
    // 최신 6.26 detail-only가 맨 위, 그 뒤 6.22 run, 6.17 run 순
    expect(tl[0].kind).toBe("detail-only");
    expect(tl[0].kind === "detail-only" && tl[0].dateKey).toBe("2026-06-26");
    expect(tl[1].kind === "run" && tl[1].run.ranAt).toBe(
      "2026-06-22T01:00:24Z",
    );
    expect(tl[2].kind === "run" && tl[2].run.ranAt).toBe(
      "2026-06-17T04:49:37Z",
    );
  });
});

describe("AutomationLogPanel", () => {
  it("loading 상태", () => {
    render(
      <AutomationLogPanel label="입금 매칭" loading error={null} log={null} />,
    );
    expect(screen.getByText("불러오는 중…")).toBeInTheDocument();
  });

  it("error 상태", () => {
    render(
      <AutomationLogPanel
        label="입금 매칭"
        loading={false}
        error="권한 없음"
        log={null}
      />,
    );
    expect(screen.getByText("권한 없음")).toBeInTheDocument();
  });

  it("빈 로그 + 빈 runs → 실행 기록 없음", () => {
    const log: JobRunLog = {
      jobId: "receivables-deposit-match",
      kind: "deposit-match",
      entries: [],
    };
    render(
      <AutomationLogPanel
        label="입금 매칭"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText("실행 기록이 없습니다.")).toBeInTheDocument();
  });

  it("실행 이력(runs) — 발송 상세가 없어도 실행/스킵/실패를 표시", () => {
    render(
      <AutomationLogPanel
        label="세금계산서 역발행 알림"
        loading={false}
        error={null}
        runs={[
          {
            ranAt: "2026-06-15T01:00:00Z",
            ok: true,
            skipped: false,
            message: "발송 대상 없음",
          },
          {
            ranAt: "2026-06-14T01:00:00Z",
            ok: true,
            skipped: true,
            message: "자동 실행 OFF — cron skip",
          },
          {
            ranAt: "2026-06-13T01:00:00Z",
            ok: false,
            skipped: false,
            message: "시트 미연결",
          },
        ]}
        log={null}
      />,
    );
    expect(screen.getByText("발송 대상 없음")).toBeInTheDocument();
    expect(screen.getByText("성공")).toBeInTheDocument();
    expect(screen.getByText("스킵")).toBeInTheDocument();
    expect(screen.getByText("실패")).toBeInTheDocument();
    expect(screen.getByText("시트 미연결")).toBeInTheDocument();
  });

  it("실행 배지 색이 공통 규칙을 따른다 — 성공이 실패 옆에서 묻히지 않는다", () => {
    render(
      <AutomationLogPanel
        label="세금계산서 역발행 알림"
        loading={false}
        error={null}
        runs={[
          {
            ranAt: "2026-06-15T01:00:00Z",
            ok: true,
            skipped: false,
            message: "",
          },
          {
            ranAt: "2026-06-14T01:00:00Z",
            ok: true,
            skipped: true,
            message: "",
          },
          {
            ranAt: "2026-06-13T01:00:00Z",
            ok: false,
            skipped: false,
            message: "",
          },
        ]}
        log={null}
      />,
    );
    // 성공을 완료 규칙에 넣지 않으면 대기(그레이)로 떨어져 진한 빨강 '실패' 옆에서 안 보인다.
    expect(screen.getByText("성공")).toHaveClass(...BADGE_TONE.done.split(" "));
    expect(screen.getByText("실패")).toHaveClass(
      ...BADGE_TONE.attention.split(" "),
    );
    expect(screen.getByText("스킵")).toHaveClass(...BADGE_TONE.idle.split(" "));
  });

  it("통합 타임라인 — 같은 날짜의 run과 발송 상세를 한 블록에 인라인", () => {
    const log: JobRunLog = {
      jobId: "smileedi-mail",
      kind: "smileedi",
      entries: [
        {
          // 2026-06-16 KST (UTC+9): 06-16 10:00 KST
          sentAt: "2026-06-16T01:00:00Z",
          recipientName: "이담당",
          recipientEmail: "lee@example.com",
          companyNames: ["가나상사"],
          invoiceCount: 3,
          totalSupplyAmount: 1500000,
          status: "sent",
          errorMessage: null,
        },
      ],
    };
    const { container } = render(
      <AutomationLogPanel
        label="세금계산서 역발행 알림"
        loading={false}
        error={null}
        runs={[
          {
            // 2026-06-16 KST
            ranAt: "2026-06-16T01:00:05Z",
            ok: true,
            skipped: false,
            message: "역발행 1건 발송",
          },
        ]}
        log={log}
      />,
    );
    // 통합: 별도 '발송 상세'/'실행 이력' 섹션 헤더 없음
    expect(screen.queryByText("발송 상세")).not.toBeInTheDocument();
    expect(screen.queryByText("실행 이력")).not.toBeInTheDocument();
    // run 메시지와 발송 상세가 모두 보인다
    expect(screen.getByText("역발행 1건 발송")).toBeInTheDocument();
    expect(screen.getByText("이담당 (lee@example.com)")).toBeInTheDocument();
    // 같은 블록(같은 timeline-item) 안에 run 메시지와 상세가 함께 위치
    const item = container.querySelector("[data-timeline-item]");
    expect(item).not.toBeNull();
    expect(item?.textContent).toContain("역발행 1건 발송");
    expect(item?.textContent).toContain("이담당 (lee@example.com)");
  });

  it("통합 타임라인 — run에 매칭 안 되는 상세는 폴백으로 자체 시각 노출", () => {
    const log: JobRunLog = {
      jobId: "smileedi-mail",
      kind: "smileedi",
      entries: [
        {
          sentAt: "2026-06-10T01:00:00Z",
          recipientName: "박담당",
          recipientEmail: "park@example.com",
          companyNames: ["다라상사"],
          invoiceCount: 1,
          totalSupplyAmount: 200000,
          status: "sent",
          errorMessage: null,
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="세금계산서 역발행 알림"
        loading={false}
        error={null}
        runs={[
          {
            // 다른 날짜 — 상세와 매칭되지 않음
            ranAt: "2026-06-16T01:00:05Z",
            ok: true,
            skipped: false,
            message: "역발행 0건 — 대상 없음",
          },
        ]}
        log={log}
      />,
    );
    // run도 보이고 매칭 안 된 상세도 정보 손실 없이 노출
    expect(screen.getByText("역발행 0건 — 대상 없음")).toBeInTheDocument();
    expect(screen.getByText("박담당 (park@example.com)")).toBeInTheDocument();
  });

  it("통합 타임라인 — runs가 전혀 없어도 상세를 자체 시각으로 노출(insights)", () => {
    const log: JobRunLog = {
      jobId: "insights-collect",
      kind: "insights",
      entries: [
        {
          collectedAt: "2026-05-31T08:00:00Z",
          videoCount: 5,
          sampleTitles: ["바이브코딩 입문"],
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="인사이트 영상 수집"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText("5건 수집")).toBeInTheDocument();
    expect(screen.getByText(/바이브코딩 입문/)).toBeInTheDocument();
  });

  it("deposit-match 로그 — 카운트와 불일치 줄 렌더(통합 블록 안)", () => {
    const log: JobRunLog = {
      jobId: "receivables-deposit-match",
      kind: "deposit-match",
      entries: [
        {
          startedAt: "2026-05-31T05:00:00Z",
          finishedAt: "2026-05-31T05:00:30Z",
          mode: "live",
          matchedCount: 12,
          mismatchCount: 1,
          errorCount: 0,
          matchedLines: ["₩335,000 1:1 매칭 (미수행 8 ↔ 입금행 1761)"],
          mismatchLines: [
            "세종고 ₩330,000 — 입금 '세종' (미수행 12 ↔ 입금행 45)",
          ],
          mismatchItems: [
            {
              line: "세종고 ₩330,000 — 입금 '세종' (미수행 12 ↔ 입금행 45)",
              misuRow: 12,
              depRow: 45,
              misuCustomer: "세종고",
              depContent: "세종",
            },
          ],
          errorLines: [],
          skipLines: [],
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="입금 매칭"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText("매칭 12 · 불일치 1 · 에러 0")).toBeInTheDocument();
    expect(
      screen.getByText(/세종고 ₩330,000 — 입금 '세종'/),
    ).toBeInTheDocument();
    // 매칭 성공 줄도 표시되어야 한다
    expect(
      screen.getByText(/₩335,000 1:1 매칭 \(미수행 8 ↔ 입금행 1761\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("LIVE")).toBeInTheDocument();
    // 불일치 줄에 admin '적용'(승인) 버튼 노출 (automations는 admin 전용 페이지)
    expect(screen.getByRole("button", { name: "적용" })).toBeInTheDocument();
  });

  it("deposit-match 로그 — 스킵(이미 입금완료)은 에러 아닌 스킵으로 렌더", () => {
    const log: JobRunLog = {
      jobId: "receivables-deposit-match",
      kind: "deposit-match",
      entries: [
        {
          startedAt: "2026-06-01T10:00:00Z",
          finishedAt: "2026-06-01T10:00:30Z",
          mode: "live",
          matchedCount: 0,
          mismatchCount: 0,
          errorCount: 0,
          matchedLines: [],
          mismatchLines: [],
          mismatchItems: [],
          errorLines: [],
          skipLines: ["row 8 이미 입금완료 — skip"],
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="입금 매칭"
        loading={false}
        error={null}
        log={log}
      />,
    );
    // 에러 0인데 스킵 1로 표시 (500 아님)
    expect(
      screen.getByText("매칭 0 · 불일치 0 · 에러 0 · 스킵 1"),
    ).toBeInTheDocument();
    expect(screen.getByText(/row 8 이미 입금완료 — skip/)).toBeInTheDocument();
  });

  it("같은 날짜 run이 여러 개(deposit-match 매시간)여도 상세는 정보 손실 없이 노출", () => {
    const log: JobRunLog = {
      jobId: "receivables-deposit-match",
      kind: "deposit-match",
      entries: [
        {
          startedAt: "2026-06-16T01:00:00Z",
          finishedAt: "2026-06-16T01:00:30Z",
          mode: "live",
          matchedCount: 1,
          mismatchCount: 0,
          errorCount: 0,
          matchedLines: ["₩100,000 1:1 매칭 (가 ↔ 가입금)"],
          mismatchLines: [],
          mismatchItems: [],
          errorLines: [],
          skipLines: [],
        },
        {
          startedAt: "2026-06-16T05:00:00Z",
          finishedAt: "2026-06-16T05:00:30Z",
          mode: "live",
          matchedCount: 1,
          mismatchCount: 0,
          errorCount: 0,
          matchedLines: ["₩200,000 1:1 매칭 (나 ↔ 나입금)"],
          mismatchLines: [],
          mismatchItems: [],
          errorLines: [],
          skipLines: [],
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="입금 매칭 자동화"
        loading={false}
        error={null}
        runs={[
          {
            ranAt: "2026-06-16T05:00:05Z",
            ok: true,
            skipped: false,
            message: "오후 실행",
          },
          {
            ranAt: "2026-06-16T01:00:05Z",
            ok: true,
            skipped: false,
            message: "오전 실행",
          },
        ]}
        log={log}
      />,
    );
    // 같은 KST 날짜 — 두 매칭 상세가 모두 노출되어 정보 손실이 없다
    expect(screen.getByText(/₩100,000 1:1 매칭/)).toBeInTheDocument();
    expect(screen.getByText(/₩200,000 1:1 매칭/)).toBeInTheDocument();
    expect(screen.getByText("오전 실행")).toBeInTheDocument();
    expect(screen.getByText("오후 실행")).toBeInTheDocument();
  });

  it("mail-operator 로그 — 수신자/상태 렌더", () => {
    const log: JobRunLog = {
      jobId: "receivables-mail-operator",
      kind: "mail-operator",
      entries: [
        {
          sentAt: "2026-05-31T01:00:00Z",
          recipientName: "김운영",
          recipientEmail: "kim@example.com",
          customerNames: ["A학교"],
          receivableCount: 2,
          totalAmount: 500000,
          status: "sent",
          errorMessage: null,
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="운영자 미수채권 알림"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText("김운영 (kim@example.com)")).toBeInTheDocument();
    // '발송'이 아니라 '발송완료' — 견적서의 '발송'은 응답 대기라 같은 색을 줄 수 없다(badge-tone.ts).
    expect(screen.getByText("발송완료")).toHaveClass(
      ...BADGE_TONE.done.split(" "),
    );
  });

  it("notice-teams 로그 — 공유 공지 제목/작성자 렌더", () => {
    const log: JobRunLog = {
      jobId: "notice-teams-share",
      kind: "notice-teams",
      entries: [
        {
          sharedAt: "2026-06-20T01:00:00Z",
          title: "정기 점검 안내",
          author: "운영부",
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="공지 Teams 공유"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText(/정기 점검 안내/)).toBeInTheDocument();
    expect(screen.getByText(/운영부/)).toBeInTheDocument();
  });

  it("insights 로그 — 수집 건수/샘플 제목 렌더", () => {
    const log: JobRunLog = {
      jobId: "insights-collect",
      kind: "insights",
      entries: [
        {
          collectedAt: "2026-05-31T08:00:00Z",
          videoCount: 5,
          sampleTitles: ["바이브코딩 입문"],
        },
      ],
    };
    render(
      <AutomationLogPanel
        label="인사이트 영상 수집"
        loading={false}
        error={null}
        log={log}
      />,
    );
    expect(screen.getByText("5건 수집")).toBeInTheDocument();
    expect(screen.getByText(/바이브코딩 입문/)).toBeInTheDocument();
  });
});

/**
 * 파일명은 이미 보이는데 눌러도 아무 일이 없었다. share_link 는 실행 때부터
 * 저장돼 화면 데이터까지 와 있었는데 쓰지 않았을 뿐이다.
 */
describe("본부차주보고 — 파일명에서 문서로", () => {
  const base = {
    ranAt: "2026-08-12T01:00:45Z",
    status: "created" as const,
    year: 2026,
    month: 8,
    week: 2,
    fileName: "주간업무보고서_진학어플라이본부_2026_8월2주차.xlsx",
    sender: "전성대 부장님",
    teamsSent: true,
    message: "차주 보고 생성",
  };
  const log = (shareLink: string | null): JobRunLog => ({
    jobId: "weekly-report",
    kind: "weekly-report",
    entries: [{ ...base, shareLink }],
  });

  it("링크가 있으면 파일명을 눌러 문서로 간다", () => {
    render(<AutomationLogPanel label="본부차주보고" loading={false} error={null} log={log("https://jinhaksa.sharepoint.com/:x:/s/a/IQD")} runs={[]} />);
    const link = screen.getByRole("link", { name: base.fileName });
    expect(link).toHaveAttribute(
      "href",
      "https://jinhaksa.sharepoint.com/:x:/s/a/IQD",
    );
  });

  it("SharePoint 문서라 새 탭으로 연다 — 자동화 화면을 잃지 않게", () => {
    render(<AutomationLogPanel label="본부차주보고" loading={false} error={null} log={log("https://jinhaksa.sharepoint.com/:x:/s/a/IQD")} runs={[]} />);
    const link = screen.getByRole("link", { name: base.fileName });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("링크가 없으면 파일명만 보여준다 — 눌리는 것처럼 보이면 안 된다", () => {
    render(<AutomationLogPanel label="본부차주보고" loading={false} error={null} log={log(null)} runs={[]} />);
    expect(screen.queryByRole("link", { name: base.fileName })).toBeNull();
    expect(screen.getByText(base.fileName)).toBeInTheDocument();
  });
})

/**
 * 경쟁률 점검 상세 — 이 잡만 상세가 없어 한 줄 요약뿐이었다.
 * "링크오류 2건"이 **어느 대학인지 알 수 없었다**(2026-09-04).
 */
describe("RatioAuditList", () => {
  const pageLog = {
    jobId: "ratio-page-check",
    kind: "ratio-audit" as const,
    entries: [
      {
        ranAt: "2026-09-04T08:17:01Z",
        kind: "page" as const,
        scannedCount: 48,
        status: "ok",
        notified: true,
        findings: [],
        linkErrors: [
          {
            serviceId: 5041044,
            url: "https://addon.jinhakapply.com/RatioV1/RatioH/Ratio50410441.html",
            status: 404,
            universityName: "가대학교",
            serviceName: "수시1차",
            operatorName: "김운영",
          },
        ],
        skipped: [],
      },
    ],
  };

  const scheduleLog = {
    jobId: "ratio-audit",
    kind: "ratio-audit" as const,
    entries: [
      {
        ranAt: "2026-09-03T02:00:00Z",
        kind: "schedule" as const,
        scannedCount: 97,
        status: "partial",
        notified: true,
        findings: [
          {
            serviceId: 1046110,
            seq: 2,
            universityName: "나대학교",
            serviceName: "수시",
            operatorName: "이운영",
            items: [
              { type: "year", field: "top", found: "2025학년도", expect: "2026학년도" },
            ],
          },
        ],
        linkErrors: [],
        skipped: [{ serviceId: 111, reason: "상세 열기 실패" }],
      },
    ],
  };

  it("어느 대학이 링크오류인지 보여준다", () => {
    render(<AutomationLogPanel label="페이지 점검" loading={false} error={null} runs={[]} log={pageLog as never} />);
    expect(screen.getByText(/가대학교/)).toBeInTheDocument();
    expect(screen.getByText(/수시1차/)).toBeInTheDocument();
  });

  it("HTTP 상태를 보여준다 — 404 와 500 은 대응이 다르다", () => {
    render(<AutomationLogPanel label="페이지 점검" loading={false} error={null} runs={[]} log={pageLog as never} />);
    expect(screen.getByText(/404/)).toBeInTheDocument();
  });

  it("담당자를 보여준다 — 누구에게 갔는지 알아야 한다", () => {
    render(<AutomationLogPanel label="페이지 점검" loading={false} error={null} runs={[]} log={pageLog as never} />);
    expect(screen.getByText(/김운영/)).toBeInTheDocument();
  });

  it("검사 건수를 보여준다", () => {
    render(<AutomationLogPanel label="페이지 점검" loading={false} error={null} runs={[]} log={pageLog as never} />);
    expect(screen.getByText(/48/)).toBeInTheDocument();
  });

  it("이상 건은 무엇이 어떻게 다른지 보여준다", () => {
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={scheduleLog as never} />);
    expect(screen.getByText(/나대학교/)).toBeInTheDocument();
    expect(screen.getByText(/2025학년도/)).toBeInTheDocument();
    expect(screen.getByText(/2026학년도/)).toBeInTheDocument();
  });

  it("차수를 보여준다 — 같은 서비스에 1차·2차가 따로 있다", () => {
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={scheduleLog as never} />);
    expect(screen.getByText(/2차/)).toBeInTheDocument();
  });

  it("같은 사유의 판정 실패는 한 줄로 묶어 건수와 함께 보여준다", () => {
    const reason = "판정 실패: claude 실패(1): 내부 또는 외부 명령";
    const log = {
      ...scheduleLog,
      entries: [
        {
          ...scheduleLog.entries[0],
          skipped: Array.from({ length: 66 }, (_, i) => ({
            serviceId: 1000 + i,
            reason,
          })),
        },
      ],
    };
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={log as never} />);
    expect(screen.getAllByText(/내부 또는 외부 명령/)).toHaveLength(1);
    expect(screen.getByText(/판정 못 함 66건/)).toBeInTheDocument();
    expect(screen.getByText(/외 61건/)).toBeInTheDocument();
  });

  it("건너뛴 건을 사유와 함께 보여준다", () => {
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={scheduleLog as never} />);
    expect(screen.getByText(/상세 열기 실패/)).toBeInTheDocument();
  });

  /**
   * 지적 한 줄마다 어느 칸의 지적인지 이름표를 붙인다 — 같은 문장이 오픈전·상단 두 칸에
   * 다 있으면 이름표 없이는 똑같은 줄 두 개로 보여 중복 버그로 읽혔다(2026-12-26 실행
   * 17건 중 9건). 이름은 Teams 메시지와 같다.
   */
  const withItems = (
    items: { type: string; field: string; found: string; expect: string }[],
  ) => ({
    ...scheduleLog,
    entries: [
      {
        ...scheduleLog.entries[0],
        findings: [{ ...scheduleLog.entries[0].findings[0], items }],
      },
    ],
  });

  it("지적 줄마다 어느 칸인지 이름표를 붙인다 — 같은 문장이 두 칸에 있어도 두 줄이 갈린다", () => {
    const found = "최종 경쟁률 발표 19시";
    const log = withItems([
      { type: "schedule", field: "pre_open", found, expect: "최종 경쟁률 발표 18시" },
      { type: "schedule", field: "top", found, expect: "최종 경쟁률 발표 18시" },
    ]);
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={log as never} />);
    const founds = screen.getAllByText(found);
    expect(founds.map((s) => s.parentElement?.textContent)).toEqual([
      "오픈전 내용: 최종 경쟁률 발표 19시 → 최종 경쟁률 발표 18시",
      "상단 내용: 최종 경쟁률 발표 19시 → 최종 경쟁률 발표 18시",
    ]);
    // 모양 — 틀린 값은 그대로 vermilion, 이름표는 새 색 없이 줄의 text-muted 를 쓴다.
    founds.forEach((s) => expect(s).toHaveClass("text-vermilion"));
    expect(screen.getByText(/^오픈전 내용:/)).toHaveClass("text-muted");
  });

  it("스케줄 미설정은 칸 이름 대신 종류 이름을 붙인다 — Teams 메시지와 같다", () => {
    const log = withItems([
      { type: "missing_schedule", field: "schedule", found: "스케줄 세팅 없음", expect: "경쟁률 스케줄 설정 필요" },
    ]);
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={log as never} />);
    expect(screen.getByText("스케줄 세팅 없음").parentElement?.textContent).toBe(
      "스케줄 미설정: 스케줄 세팅 없음 → 경쟁률 스케줄 설정 필요",
    );
  });

  // 판정 기준은 종류가 아니라 칸이다 — ingest 는 스케줄 칸에 연도·일정 지적도 받는다.
  // 종류로 가르면 이런 행에서 Teams(`연도`)와 실행 기록(`스케줄`)이 갈린다.
  it("스케줄 칸의 지적은 종류가 연도여도 종류 이름을 붙인다 — Teams 메시지와 같다", () => {
    const log = withItems([
      { type: "year", field: "schedule", found: "2025학년도 스케줄", expect: "2026학년도 스케줄" },
    ]);
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={log as never} />);
    expect(screen.getByText("2025학년도 스케줄").parentElement?.textContent).toBe(
      "연도: 2025학년도 스케줄 → 2026학년도 스케줄",
    );
  });

  it("표에 없는 칸은 그 값 그대로 이름표가 된다 — Teams 메시지와 같다", () => {
    const log = withItems([
      { type: "year", field: "bottom", found: "2025학년도", expect: "2026학년도" },
    ]);
    render(<AutomationLogPanel label="세팅 점검" loading={false} error={null} runs={[]} log={log as never} />);
    expect(screen.getByText("2025학년도").parentElement?.textContent).toBe(
      "bottom: 2025학년도 → 2026학년도",
    );
  });
});

/**
 * 실행 시각은 공통 형식(`kstDateTime`)을 쓴다.
 *
 * `toLocaleString("ko-KR")` 은 **12시간제이고 시간대를 안 준다** — 설계 규칙이
 * 금지한 호출이다(`.claude/rules/design.md`). 실제로 `2026. 9. 4. 오후 5:17:04`
 * 로 찍혀 에이전트 화면과 견줄 수 없었다(2026-09-07).
 */
describe("실행 시각 형식", () => {
  const src = readFileSync(
    join(
      process.cwd(),
      "src/app/dashboard/automations/_components/AutomationLogPanel.tsx",
    ),
    "utf8",
  );

  it("공통 포맷터를 쓴다", () => {
    expect(src).toContain("kstDateTime");
  });

  it("toLocaleString 을 직접 부르지 않는다", () => {
    // 주석에는 남는다(왜 안 쓰는지를 적어 둔 자리다) — 실행되는 줄만 본다.
    const code = src.replace(/^\s*\*.*$/gm, "");
    expect(code).not.toContain('toLocaleString("ko-KR")');
  });
});
