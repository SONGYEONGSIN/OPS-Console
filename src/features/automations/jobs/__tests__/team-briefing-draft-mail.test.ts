import { describe, it, expect } from "vitest";
import { renderReportMail } from "@/features/automations/report-mail/layout";
import {
  BRIEFING_DRAFT_COPY as C,
  briefingDraftMail,
  draftNoticeNote,
} from "../team-briefing-draft-mail";

/**
 * 주간 브리핑 초안 알림 — 초안을 만든 사람(본인)에게 미리보기 링크를 메일로 알린다.
 * 그룹채팅 티저가 아니다: 사람이 확인하고 자동화 페이지에서 발행해야 팀에 나간다.
 */

const NOW = new Date("2026-12-24T11:00:00+09:00");
const PREVIEW_URL = "https://ops.example.com/r/briefing/0123abcd";

describe("briefingDraftMail", () => {
  it("매핑 — 제목·미리보기·큰 제목·안내·단추, 섹션 없음", () => {
    expect(briefingDraftMail({ issueNo: 3, url: PREVIEW_URL }, NOW)).toEqual(
      renderReportMail(
        {
          subject: C.subject(3),
          preheader: C.guide,
          kind: C.kind,
          title: C.title(3),
          notes: [C.guide],
          action: { href: PREVIEW_URL, label: C.action },
          sections: [],
        },
        NOW,
      ),
    );
  });

  it("제목에 [운영부 상황실] 과 호수를 단다", () => {
    expect(
      briefingDraftMail({ issueNo: 3, url: PREVIEW_URL }, NOW).subject,
    ).toBe(`[운영부 상황실] ${C.subject(3)}`);
  });

  it("큰 제목에 호수, 그 아래 발행 안내", () => {
    const { html } = briefingDraftMail({ issueNo: 12, url: PREVIEW_URL }, NOW);
    expect(html).toContain(`>${C.title(12)}</h1>`);
    expect(html).toContain(`>${C.guide}</p>`);
  });

  it("미리보기 단추는 초안 링크로 간다 — Outlook 단추와 다른 앱 단추가 같은 주소", () => {
    const { html } = briefingDraftMail({ issueNo: 3, url: PREVIEW_URL }, NOW);
    expect(html).toContain(`<v:roundrect`);
    expect(html.split(`href="${PREVIEW_URL}"`)).toHaveLength(3);
    expect(html).toContain(`${C.action}</a>`);
  });

  it("섹션이 없어 머리 아래 띠 하나로 끝난다", () => {
    const { html } = briefingDraftMail({ issueNo: 3, url: PREVIEW_URL }, NOW);
    expect(html.split('bgcolor="#006547"')).toHaveLength(2);
    expect(html).not.toContain("table-layout:fixed");
  });
});

describe("draftNoticeNote — 실행 기록 꼬리", () => {
  it("보냈으면 아무것도 붙이지 않는다", () => {
    expect(draftNoticeNote({ sent: true })).toBe("");
  });

  it("DRY RUN 이면 보내지 않았다고 적는다", () => {
    expect(draftNoticeNote({ sent: false, dryRun: true })).toBe(
      ` · ${C.run.dryRun}`,
    );
  });

  it("실패면 그 사유를 함께 적는다", () => {
    expect(
      draftNoticeNote({ sent: false, error: "unauthorized: Access denied" }),
    ).toBe(` · ${C.run.failed}: unauthorized: Access denied`);
  });

  it("사유가 없는 실패도 실패라고는 적는다", () => {
    expect(draftNoticeNote({ sent: false })).toBe(` · ${C.run.failed}`);
  });
});
