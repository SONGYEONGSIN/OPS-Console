import type { ReportSection } from "./report-mail/layout";

/**
 * 폴러 생사를 일일 보고에 얹는다.
 *
 * 2026-08-20 밤 어시스턴트 폴러가 죽었고 20:49 질문이 12시간 뒤에야 답을 받았다.
 * 심박으로 화면에는 드러나지만 **누가 설정 화면을 열어야** 보인다. 매일 11시
 * 보고가 그걸 대신 들여다본다.
 *
 * 살아 있는 것은 한 줄로 줄인다 — 매일 같은 목록을 늘어놓으면 읽지 않게 되고,
 * 그러면 정작 멈춘 날에도 안 읽는다.
 */

/** 일일 보고 메일의 「회사 PC 폴러」 섹션 고정 글 — 윤문은 여기만 고친다. 나머지는 digest.ts 의 DIGEST_COPY */
export const POLLER_COPY = {
  title: "회사 PC 폴러",
  working: (n: number) => `${n}개 정상`,
  stoppedCount: (n: number) => `${n}개 멈춤`,
  unsure: (n: number) => `판정 불가 ${n}개`,
  /** 멈춘 폴러 줄의 첫 값 「{폴러} │ 멈춤」 */
  stopped: "멈춤",
} as const;

export type PollerLine = {
  id: string;
  label: string;
  verdict: "working" | "stopped" | "unknown";
  detail: string;
  /** 멈췄을 때 무엇을 해야 하는지. 상태만 알려주면 소용없다. */
  hint: string;
};

/**
 * 「회사 PC 폴러」 섹션 데이터 — 폴러가 없으면 null(섹션 없음).
 * 글은 escape 하지 않고 넘긴다 — 틀(layout)이 전부 escape 한다.
 */
export function pollerSection(pollers: PollerLine[]): ReportSection | null {
  if (pollers.length === 0) return null;

  const working = pollers.filter((p) => p.verdict === "working").length;
  const stopped = pollers.filter((p) => p.verdict === "stopped");
  // 심박을 안 보내는 폴러(PowerShell 쪽)는 **매일** unknown 이다. 이름을 매일
  // 늘어놓으면 읽지 않게 되고, 그러면 정작 멈춘 날에도 안 읽는다. 개수만 남긴다 —
  // 그것들이 진짜 죽으면 대기 건이 쌓여 stopped 로 잡히므로 잃는 것이 없다.
  const unsure = pollers.filter((p) => p.verdict === "unknown").length;

  const counts = [
    POLLER_COPY.working(working),
    ...(stopped.length > 0 ? [POLLER_COPY.stoppedCount(stopped.length)] : []),
    // 알 수 없는 것은 정상으로 세지 않는다 — 거짓 안심을 주면 안 된다.
    ...(unsure > 0 ? [POLLER_COPY.unsure(unsure)] : []),
  ];

  return {
    title: POLLER_COPY.title,
    lines: [counts.join(" · ")],
    rows: stopped.map((p) => ({
      label: p.label,
      values: [POLLER_COPY.stopped, p.detail, p.hint],
    })),
  };
}
