import { describe, it, expect } from "vitest";
import { POLLER_COPY, pollerSection } from "../digest-pollers";

const alive = {
  id: "assistant",
  label: "어시스턴트",
  verdict: "working" as const,
  detail: "살아 있습니다 — 심박 1분 전",
  hint: "작업 스케줄러를 확인하세요",
};
const dead = {
  id: "postal-extract",
  label: "우편물 판독",
  verdict: "stopped" as const,
  detail: "12시간 전부터 소식이 없습니다",
  hint: "회사 PC의 'OPS-Console 우편물 판독 폴러'를 확인하세요",
};
const unsure = {
  id: "ratio-audit",
  label: "경쟁률 점검",
  verdict: "unknown" as const,
  detail: "대기 중인 요청이 없어 살아 있는지 알 수 없습니다",
  hint: "폴러 등록 상태를 확인하세요",
};

/**
 * 폴러 생사를 일일 보고에 얹는다.
 *
 * 2026-08-20 밤 어시스턴트 폴러가 죽었고 20:49 질문이 12시간 뒤에야 답을 받았다.
 * 심박(#1054)으로 화면에는 드러나지만 **누가 설정 화면을 열어야** 보인다.
 * 매일 11시 보고가 그걸 대신 들여다본다.
 *
 * 여기서는 메일 섹션 데이터만 본다 — 그리는 것(escape 포함)은 틀(layout)이 하고,
 * 그려진 모양은 digest.test 의 renderDigestMail 이 본다.
 */
describe("pollerSection", () => {
  /** 섹션이 담은 글 전부 — 이름이 어디에도 없는지 볼 때 */
  const textOf = (s: ReturnType<typeof pollerSection>) =>
    JSON.stringify(s ?? "");

  it("머리는 「회사 PC 폴러」", () => {
    expect(pollerSection([alive])?.title).toBe(POLLER_COPY.title);
  });

  it("멈춘 폴러만 「{폴러} │ 멈춤」 표로 — 무엇을 할지(hint)까지", () => {
    const section = pollerSection([alive, dead]);
    // 상태만 알려주면 소용없다 — 무엇을 해야 하는지가 붙어야 한다.
    expect(section?.rows).toEqual([
      {
        label: "우편물 판독",
        values: [
          POLLER_COPY.stopped,
          "12시간 전부터 소식이 없습니다",
          "회사 PC의 'OPS-Console 우편물 판독 폴러'를 확인하세요",
        ],
      },
    ]);
  });

  it("15px 한 줄에 개수 — 정상 폴러는 이름 없이 개수로만 센다", () => {
    const section = pollerSection([alive, dead]);
    expect(section?.lines).toEqual([
      `${POLLER_COPY.working(1)} · ${POLLER_COPY.stoppedCount(1)}`,
    ]);
    // 읽을 것은 멈춘 것뿐이다.
    expect(textOf(section)).not.toContain("어시스턴트");
  });

  it("전부 살아 있으면 한 줄로 — 표 없이, 매일 같은 목록을 늘어놓지 않는다", () => {
    const section = pollerSection([alive]);
    expect(section?.lines).toEqual([POLLER_COPY.working(1)]);
    expect(section?.rows).toEqual([]);
    expect(textOf(section)).not.toContain(alive.hint);
  });

  it("알 수 없는 것은 정상으로 세지 않되, 이름을 늘어놓지도 않는다 — 개수만", () => {
    // 심박을 안 보내는 폴러(PowerShell 쪽)는 **매일** unknown 이다. 이름을 매일
    // 늘어놓으면 읽지 않게 되고, 그러면 정작 멈춘 날에도 안 읽는다.
    const section = pollerSection([alive, unsure]);
    expect(section?.lines).toEqual([
      `${POLLER_COPY.working(1)} · ${POLLER_COPY.unsure(1)}`,
    ]);
    expect(section?.rows).toEqual([]);
    expect(textOf(section)).not.toContain("경쟁률 점검");
  });

  it("셋이 섞이면 정상 · 멈춤 · 판정 불가 순으로 세고, 표에는 멈춘 것만", () => {
    const section = pollerSection([alive, unsure, dead]);
    expect(section?.lines).toEqual([
      `${POLLER_COPY.working(1)} · ${POLLER_COPY.stoppedCount(1)} · ${POLLER_COPY.unsure(1)}`,
    ]);
    expect(section?.rows?.map((r) => r.label)).toEqual(["우편물 판독"]);
    expect(textOf(section)).not.toContain("경쟁률 점검");
  });

  it("살아 있는 것이 없어도 「0개 정상」 을 적는다 — 지금 보고와 같다", () => {
    expect(pollerSection([dead])?.lines).toEqual([
      `${POLLER_COPY.working(0)} · ${POLLER_COPY.stoppedCount(1)}`,
    ]);
  });

  it("폴러가 없으면 섹션을 만들지 않는다", () => {
    expect(pollerSection([])).toBeNull();
  });

  it("글을 미리 escape 하지 않는다 — 틀이 escape 하므로 두 번 바뀌면 안 된다", () => {
    const section = pollerSection([
      { ...dead, detail: "<script>alert(1)</script>" },
    ]);
    expect(section?.rows?.[0].values).toContain("<script>alert(1)</script>");
  });
});
