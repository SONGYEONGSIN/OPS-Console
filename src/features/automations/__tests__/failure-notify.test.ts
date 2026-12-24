import { describe, it, expect } from "vitest";
import {
  FAILURE_COPY,
  shouldNotifyFailure,
  renderFailureMail,
} from "../failure-notify";
import type { AutomationRunEntry } from "../types";

const entry = (over: Partial<AutomationRunEntry> = {}): AutomationRunEntry => ({
  ranAt: "2026-08-06T09:08:00+09:00",
  ok: true,
  skipped: false,
  message: "",
  ...over,
});

/** parts 가 html 안에 이 순서로 나오는가 — 문구에 정규식 기호가 들어가도 깨지지 않게 indexOf 로 본다 */
function expectInOrder(html: string, parts: string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = html.indexOf(part, from);
    expect(at, `순서대로 나오지 않음: ${part}`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

describe("shouldNotifyFailure", () => {
  it("첫 실패면 알린다", () => {
    expect(
      shouldNotifyFailure([
        entry({ ok: false, message: "터짐" }),
        entry({ ok: true }),
      ]),
    ).toBe(true);
  });

  it("직전도 실패였으면 다시 알리지 않는다 — 매시간 잡이 하루 24통을 보내는 걸 막는다", () => {
    expect(
      shouldNotifyFailure([
        entry({ ok: false, message: "또 터짐" }),
        entry({ ok: false, message: "터짐" }),
      ]),
    ).toBe(false);
  });

  it("복구 후 재발이면 다시 알린다", () => {
    expect(
      shouldNotifyFailure([
        entry({ ok: false, message: "재발" }),
        entry({ ok: true }),
        entry({ ok: false, message: "예전 실패" }),
      ]),
    ).toBe(true);
  });

  it("이력에 이번 실행뿐이어도 알린다", () => {
    expect(shouldNotifyFailure([entry({ ok: false, message: "터짐" })])).toBe(
      true,
    );
  });

  it("성공은 알리지 않는다", () => {
    expect(shouldNotifyFailure([entry({ ok: true })])).toBe(false);
  });

  it("skipped는 알림 대상도, 직전 판정 대상도 아니다", () => {
    // 자동 실행 OFF로 스킵된 호출이 사이에 끼어도 '직전 실패' 판정이 흐려지면 안 된다.
    expect(
      shouldNotifyFailure([
        entry({ ok: false, message: "또 터짐" }),
        entry({ skipped: true, ok: true }),
        entry({ ok: false, message: "터짐" }),
      ]),
    ).toBe(false);
    expect(shouldNotifyFailure([entry({ skipped: true, ok: false })])).toBe(
      false,
    );
  });

  it("기록이 비어 있으면 알리지 않는다", () => {
    expect(shouldNotifyFailure([])).toBe(false);
  });
});

/**
 * 메일 꼴(틀·크기·색)은 layout 테스트가 본다. 여기서는 매핑 ① 의 자리마다 무엇이 들어가는지 본다.
 * 문구는 FAILURE_COPY 로 단언한다 — 윤문으로 글이 바뀌어도 안 깨지게.
 */
describe("renderFailureMail", () => {
  const LABEL = "서비스 마감 스크래핑";
  const REASON = "RuntimeError: 엑셀 다운로드 타임아웃";
  const NOW = new Date("2026-08-06T09:08:30+09:00");
  const failed = entry({ ok: false, message: REASON });

  it("제목은 「{잡 이름} 실패」 — 접두는 틀이 한 번만 붙인다", () => {
    expect(renderFailureMail(LABEL, failed, NOW).subject).toBe(
      `[운영부 상황실] ${FAILURE_COPY.subject(LABEL)}`,
    );
  });

  it("미리보기에 잡 이름과 사유를 싣는다 — 받은편지함 목록에서 바로 읽힌다", () => {
    expect(renderFailureMail(LABEL, failed, NOW).html).toContain(
      `opacity:0">${FAILURE_COPY.preheader(LABEL, REASON)}`,
    );
  });

  it("작은 줄 종류는 실패 알림, 큰 제목은 「{잡 이름} 실패」", () => {
    const { html } = renderFailureMail(LABEL, failed, NOW);
    expect(html).toContain(`운영부 상황실 · ${FAILURE_COPY.kind} · `);
    expect(html).toContain(`>${FAILURE_COPY.title(LABEL)}</h1>`);
  });

  it("안내 두 문장을 싣는다 — 같은 실패는 처음 한 번만 온다는 것까지", () => {
    const { html } = renderFailureMail(LABEL, failed, NOW);
    expect(FAILURE_COPY.notes).toHaveLength(2);
    for (const note of FAILURE_COPY.notes) {
      expect(html).toContain(`>${note}</p>`);
    }
  });

  it("「실패 내용」 섹션에 사유와 실패 시각(MM. DD. HH:mm, 한국 시각)을 싣는다", () => {
    const { html } = renderFailureMail(LABEL, failed, NOW);
    expectInOrder(html, [
      `<b>${FAILURE_COPY.section}</b>`,
      `>${FAILURE_COPY.reasonLabel}</span>`,
      `>${REASON}</p>`,
      `>${FAILURE_COPY.timeLabel}</span>`,
      ">08. 06. 09:08</p>",
    ]);
  });

  it("사유가 비면 「사유 없음」 — 미리보기에도", () => {
    const { html } = renderFailureMail(LABEL, entry({ ok: false }), NOW);
    expect(html).toContain(`>${FAILURE_COPY.noReason}</p>`);
    expect(html).toContain(
      `opacity:0">${FAILURE_COPY.preheader(LABEL, FAILURE_COPY.noReason)}`,
    );
  });

  it("실행 시각이 깨졌으면 — 를 쓴다", () => {
    const { html } = renderFailureMail(
      LABEL,
      entry({ ok: false, message: REASON, ranAt: "nope" }),
      NOW,
    );
    expectInOrder(html, [`>${FAILURE_COPY.timeLabel}</span>`, ">—</p>"]);
  });

  it("⚠ 를 쓰지 않는다 — 정보는 '실패' 라는 글자에 있다", () => {
    const mail = renderFailureMail(LABEL, failed, NOW);
    expect(mail.subject).not.toContain("⚠");
    expect(mail.html).not.toContain("⚠");
  });

  it("HTML을 이스케이프한다 — 실패 메시지는 외부 문자열이다", () => {
    const { html } = renderFailureMail(
      "잡",
      entry({ ok: false, message: "<script>alert(1)</script>" }),
      NOW,
    );
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
