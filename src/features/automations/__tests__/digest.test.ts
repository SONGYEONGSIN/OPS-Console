import { describe, it, expect } from "vitest";
import {
  DIGEST_COPY,
  buildDigest,
  renderDigestMail,
  isSameKstDay,
} from "../digest";
import type { DigestInput } from "../digest";
import { POLLER_COPY, type PollerLine } from "../digest-pollers";

const NOW = new Date("2026-08-06T11:00:00+09:00");

/** parts 가 html 안에 이 순서로 나오는가 — 문구에 정규식 기호가 들어가도 깨지지 않게 indexOf 로 본다 */
function expectInOrder(html: string, parts: string[]): void {
  let from = 0;
  for (const part of parts) {
    const at = html.indexOf(part, from);
    expect(at, `순서대로 나오지 않음: ${part}`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}

function input(over: Partial<DigestInput> = {}): DigestInput {
  return {
    job: { id: "job-a", label: "잡 A", cadence: "weekday" },
    enabled: true,
    lastRunAt: "2026-08-06T09:00:00+09:00",
    todayRuns: [],
    ...over,
  };
}

const run = (over: Partial<DigestInput["todayRuns"][number]> = {}) => ({
  ranAt: "2026-08-06T09:00:00+09:00",
  ok: true,
  skipped: false,
  message: "",
  ...over,
});

describe("buildDigest", () => {
  it("오늘 실패가 있으면 failed — 최신 실패 사유를 싣는다", () => {
    const [state] = buildDigest(
      [
        input({
          todayRuns: [
            run({
              ok: false,
              message: "엑셀 다운로드 타임아웃",
              ranAt: "2026-08-06T09:08:00+09:00",
            }),
            run({
              ok: false,
              message: "예전 실패",
              ranAt: "2026-08-06T08:00:00+09:00",
            }),
          ],
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("failed");
    expect(state.message).toBe("엑셀 다운로드 타임아웃");
    expect(state.failCount).toBe(2);
  });

  it("오늘 성공만 있으면 ok — 실행 횟수를 센다 (매시간 잡)", () => {
    const [state] = buildDigest(
      [
        input({
          job: { id: "match", label: "입금 매칭", cadence: "hourly" },
          todayRuns: [run(), run(), run()],
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("ok");
    expect(state.runCount).toBe(3);
    expect(state.failCount).toBe(0);
  });

  it("오늘 기록이 없고 마지막 실행이 주기 임계를 넘으면 stale", () => {
    // 매시간 잡인데 5시간째 기록이 없다 — 스케줄러가 죽은 신호.
    const [state] = buildDigest(
      [
        input({
          job: { id: "match", label: "입금 매칭", cadence: "hourly" },
          lastRunAt: "2026-08-06T06:00:00+09:00",
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("stale");
  });

  it("오늘 기록이 없어도 주기 임계 이내면 idle — 주간·월간 잡 오탐 방지", () => {
    const [state] = buildDigest(
      [
        input({
          job: { id: "insights", label: "인사이트 수집", cadence: "weekly" },
          lastRunAt: "2026-08-03T10:00:00+09:00",
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("idle");
  });

  it("평일 잡은 주말 공백(금→월)으로 stale이 되지 않는다", () => {
    // 금요일 10:00 실행 → 월요일 11:00 판정 시점까지 73시간.
    const [state] = buildDigest(
      [
        input({
          job: { id: "mail", label: "미수채권 알림", cadence: "weekday" },
          lastRunAt: "2026-08-03T10:00:00+09:00",
        }),
      ],
      new Date("2026-08-06T11:00:00+09:00"),
    );
    expect(state.status).toBe("idle");
  });

  it("자동 실행 OFF면 off — 미실행으로 잡지 않는다", () => {
    const [state] = buildDigest(
      [input({ enabled: false, lastRunAt: "2026-01-01T09:00:00+09:00" })],
      NOW,
    );
    expect(state.status).toBe("off");
  });

  it("수동 전용 잡은 오래 안 돌아도 stale이 아니다", () => {
    const [state] = buildDigest(
      [
        input({
          job: {
            id: "ratio",
            label: "경쟁률 점검",
            cadence: "manual",
            manualOnly: true,
          },
          lastRunAt: "2026-01-01T09:00:00+09:00",
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("idle");
  });

  it("실행 기록이 아예 없으면 stale", () => {
    const [state] = buildDigest([input({ lastRunAt: null })], NOW);
    expect(state.status).toBe("stale");
    expect(state.message).toBe(DIGEST_COPY.staleNever);
  });

  it("오늘 skipped만 있으면 skipped", () => {
    const [state] = buildDigest(
      [
        input({
          todayRuns: [run({ skipped: true, message: "자동 실행 OFF" })],
        }),
      ],
      NOW,
    );
    expect(state.status).toBe("skipped");
  });

  it("문제 건(failed·stale)을 앞으로 정렬한다", () => {
    const states = buildDigest(
      [
        input({
          job: { id: "ok-job", label: "정상 잡", cadence: "weekday" },
          todayRuns: [run()],
        }),
        input({
          job: { id: "stale-job", label: "미실행 잡", cadence: "weekday" },
          lastRunAt: null,
        }),
        input({
          job: { id: "fail-job", label: "실패 잡", cadence: "weekday" },
          todayRuns: [run({ ok: false, message: "터짐" })],
        }),
      ],
      NOW,
    );
    expect(states.map((s) => s.jobId)).toEqual([
      "fail-job",
      "stale-job",
      "ok-job",
    ]);
  });
});

/**
 * 메일 꼴(틀·크기·색)은 layout 테스트가 본다. 여기서는 매핑 ② 의 자리마다 무엇이 들어가는지 본다.
 * 문구는 DIGEST_COPY·POLLER_COPY 로 단언한다 — 윤문으로 글이 바뀌어도 안 깨지게.
 */
describe("renderDigestMail", () => {
  const job = (
    id: string,
    label: string,
    cadence: DigestInput["job"]["cadence"] = "weekday",
  ) => ({ id, label, cadence });

  // 실패 1 · 미실행 2(주기 넘김 · 기록 없음) · 정상 2(두 번 · 한 번) · 건너뜀 1 · 꺼짐 1 · 조용함(idle) 1
  const states = buildDigest(
    [
      input({
        job: job("closing-scrape", "서비스 마감 스크래핑"),
        lastRunAt: "2026-08-06T09:08:00+09:00",
        todayRuns: [
          run({
            ok: false,
            message: "엑셀 다운로드 타임아웃",
            ranAt: "2026-08-06T09:08:00+09:00",
          }),
        ],
      }),
      input({
        job: job("match", "입금 매칭 자동화", "hourly"),
        todayRuns: [run(), run()],
      }),
      input({ job: job("insights", "인사이트 수집"), todayRuns: [run()] }),
      input({
        job: job("mail-operator", "미수채권 알림", "hourly"),
        lastRunAt: "2026-08-06T06:00:00+09:00",
      }),
      input({ job: job("never", "경쟁률 집계"), lastRunAt: null }),
      input({
        job: job("skip", "건너뛴 잡"),
        todayRuns: [run({ skipped: true, message: "자동 실행 OFF" })],
      }),
      input({
        job: job("off", "꺼놓은 잡"),
        enabled: false,
        lastRunAt: "2026-01-01T09:00:00+09:00",
      }),
      input({
        job: job("quiet", "조용한 잡", "weekly"),
        lastRunAt: "2026-08-03T10:00:00+09:00",
      }),
    ],
    NOW,
  );

  const alive: PollerLine = {
    id: "assistant",
    label: "어시스턴트",
    verdict: "working",
    detail: "살아 있습니다 — 심박 1분 전",
    hint: "작업 스케줄러를 확인하세요",
  };
  const dead: PollerLine = {
    id: "postal-extract",
    label: "우편물 판독",
    verdict: "stopped",
    detail: "12시간 전부터 소식이 없습니다",
    hint: "회사 PC의 우편물 판독 폴러를 확인하세요",
  };

  const COUNTS = [
    DIGEST_COPY.counts.ok(2),
    DIGEST_COPY.counts.failed(1),
    DIGEST_COPY.counts.stale(2),
    DIGEST_COPY.counts.skipped(1),
    DIGEST_COPY.counts.off(1),
  ].join(" · ");

  const mail = () => renderDigestMail(states, NOW, [alive, dead]);
  /** 섹션 머리 수 — 머리는 `<b>…</b>` 이고 꼬리말은 `<b style=…>` 라 섞이지 않는다 */
  const sectionCount = (html: string) => html.split("<b>").length - 1;

  it("제목은 「자동화 일일 보고 — MM. DD.」 — 접두는 틀이 한 번만 붙인다", () => {
    expect(mail().subject).toBe(
      `[운영부 상황실] ${DIGEST_COPY.subject("08. 06.")}`,
    );
  });

  it("제목 날짜는 한국 날짜다 — 자정 직후도 그날", () => {
    const justAfterMidnight = new Date("2026-08-05T15:30:00Z"); // KST 08-06 00:30
    expect(renderDigestMail([], justAfterMidnight, null).subject).toBe(
      `[운영부 상황실] ${DIGEST_COPY.subject("08. 06.")}`,
    );
  });

  it("작은 줄 종류는 일일 보고", () => {
    expect(mail().html).toContain(`운영부 상황실 · ${DIGEST_COPY.kind} · `);
  });

  it("미리보기는 다섯 수 + 멈춘 폴러 수", () => {
    expect(mail().html).toContain(
      `opacity:0">${COUNTS} · ${DIGEST_COPY.pollersStopped(1)}&#8199;`,
    );
  });

  it("멈춘 폴러가 없거나 폴러를 못 읽었으면 미리보기는 다섯 수뿐", () => {
    for (const pollers of [[alive], null]) {
      expect(renderDigestMail(states, NOW, pollers).html).toContain(
        `opacity:0">${COUNTS}&#8199;`,
      );
    }
  });

  it("큰 제목은 「실패 n건 · 미실행 n건 · 폴러 n개 멈춤」", () => {
    expect(mail().html).toContain(
      `>${DIGEST_COPY.failed(1)} · ${DIGEST_COPY.stale(2)} · ${DIGEST_COPY.pollersStopped(1)}</h1>`,
    );
  });

  it("큰 제목에서 0 인 것은 뺀다", () => {
    const onlyFailed = buildDigest(
      [input({ todayRuns: [run({ ok: false, message: "터짐" })] })],
      NOW,
    );
    const onlyStale = buildDigest([input({ lastRunAt: null })], NOW);
    expect(renderDigestMail(onlyFailed, NOW, null).html).toContain(
      `>${DIGEST_COPY.failed(1)}</h1>`,
    );
    expect(renderDigestMail(onlyStale, NOW, null).html).toContain(
      `>${DIGEST_COPY.stale(1)}</h1>`,
    );
    // 정상이 0개면 정상 섹션은 머리째 없다 — ok.map 이 [] 라 틀(hasContent)이 거른다
    expect(renderDigestMail(onlyFailed, NOW, null).html).not.toContain(
      `<b>${DIGEST_COPY.okSection(0)}</b>`,
    );
  });

  it("잡이 모두 정상이어도 폴러가 멈췄으면 큰 제목은 「폴러 n개 멈춤」 — 「이상 없음」이 아니다", () => {
    const okOnly = buildDigest([input({ todayRuns: [run()] })], NOW);
    const { html } = renderDigestMail(okOnly, NOW, [alive, dead]);
    expect(html).toContain(`>${DIGEST_COPY.pollersStopped(1)}</h1>`);
    expect(html).not.toContain(`>${DIGEST_COPY.allClear}</h1>`);
  });

  it("실패와 멈춘 폴러가 함께면 큰 제목은 「실패 n건 · 폴러 n개 멈춤」", () => {
    const onlyFailed = buildDigest(
      [input({ todayRuns: [run({ ok: false, message: "터짐" })] })],
      NOW,
    );
    expect(renderDigestMail(onlyFailed, NOW, [dead]).html).toContain(
      `>${DIGEST_COPY.failed(1)} · ${DIGEST_COPY.pollersStopped(1)}</h1>`,
    );
  });

  it("멈춘 폴러가 없거나 폴러를 못 읽었으면(null) 큰 제목에 폴러 조각이 없다 — 잡이 정상이면 「이상 없음」", () => {
    const okOnly = buildDigest([input({ todayRuns: [run()] })], NOW);
    for (const pollers of [[alive], null]) {
      expect(renderDigestMail(okOnly, NOW, pollers).html).toContain(
        `>${DIGEST_COPY.allClear}</h1>`,
      );
    }
  });

  it("건수 줄은 회색 「자동화」 뒤에 다섯 수 — 조용한(idle) 잡은 어디에도 세지 않는다", () => {
    expect(mail().html).toContain(
      `>${DIGEST_COPY.countsLabel}</span>&nbsp; ${COUNTS}</p>`,
    );
  });

  it("안내 두 문장을 싣는다", () => {
    const { html } = mail();
    expect(DIGEST_COPY.notes).toHaveLength(2);
    for (const note of DIGEST_COPY.notes) {
      expect(html).toContain(`>${note}</p>`);
    }
  });

  it("섹션은 실패 → 미실행 → 회사 PC 폴러 → 정상 순서", () => {
    const { html } = mail();
    expect(sectionCount(html)).toBe(4);
    expectInOrder(html, [
      `<b>${DIGEST_COPY.failed(1)}</b>`,
      `<b>${DIGEST_COPY.stale(2)}</b>`,
      `<b>${POLLER_COPY.title}</b>`,
      `<b>${DIGEST_COPY.okSection(2)}</b>`,
    ]);
  });

  it("실패는 「{잡} │ {HH:mm}」 다음 줄에 사유", () => {
    expectInOrder(mail().html, [
      `<b>${DIGEST_COPY.failed(1)}</b>`,
      ">서비스 마감 스크래핑</span>",
      ">09:08</p>",
      ">엑셀 다운로드 타임아웃</p>",
    ]);
  });

  it("미실행은 「{잡} │ 마지막 {HH:mm ‖ —}」 다음 줄에 내용", () => {
    expectInOrder(mail().html, [
      `<b>${DIGEST_COPY.stale(2)}</b>`,
      ">미수채권 알림</span>",
      `>${DIGEST_COPY.lastRun("06:00")}</p>`,
      `>${DIGEST_COPY.staleOverdue}</p>`,
      ">경쟁률 집계</span>",
      `>${DIGEST_COPY.lastRun("—")}</p>`,
      `>${DIGEST_COPY.staleNever}</p>`,
    ]);
  });

  it("회사 PC 폴러는 개수 한 줄 + 멈춘 것만 이름·내용·할 일", () => {
    const { html } = mail();
    expectInOrder(html, [
      `<b>${POLLER_COPY.title}</b>`,
      `>${POLLER_COPY.working(1)} · ${POLLER_COPY.stoppedCount(1)}</p>`,
      ">우편물 판독</span>",
      `>${POLLER_COPY.stopped}</p>`,
      `>${dead.detail}</p>`,
      `>${dead.hint}</p>`,
    ]);
    expect(html).not.toContain(alive.label);
  });

  it("폴러를 못 읽었으면(null) 폴러 섹션이 없다", () => {
    const { html } = renderDigestMail(states, NOW, null);
    expect(html).not.toContain(`<b>${POLLER_COPY.title}</b>`);
    expect(sectionCount(html)).toBe(3);
  });

  it("폴러가 하나도 없으면 폴러 섹션이 없다", () => {
    expect(renderDigestMail(states, NOW, []).html).not.toContain(
      `<b>${POLLER_COPY.title}</b>`,
    );
  });

  it("정상은 표 없이 잡 하나당 한 줄 「▪ 잡」 — 오늘 여러 번 돈 잡만 횟수를 단다", () => {
    const { html } = mail();
    expectInOrder(html, [
      `<b>${DIGEST_COPY.okSection(2)}</b>`,
      `>${DIGEST_COPY.okItem(DIGEST_COPY.runCount("입금 매칭 자동화", 2))}</p>`,
      `>${DIGEST_COPY.okItem("인사이트 수집")}</p>`,
    ]);
    expect(html).not.toContain(
      `${DIGEST_COPY.runCount("입금 매칭 자동화", 2)} · 인사이트 수집`,
    );
    // 기호 ▪ 는 사용자가 고른 모양이라 글자 그대로 고정한다(파일 관례의 예외 — 문구가 아니라 결정) · 이름이 실리는지도 함께 본다
    expect(DIGEST_COPY.okItem("인사이트 수집")).toBe("▪ 인사이트 수집");
  });

  it("건너뜀·꺼짐은 개수만 — 이름은 안 나오고, 조용한(idle) 잡도 안 보인다", () => {
    const { html } = mail();
    for (const name of ["건너뛴 잡", "꺼놓은 잡", "조용한 잡"]) {
      expect(html).not.toContain(name);
    }
  });

  it("문제가 없으면 큰 제목은 「이상 없음」 — 실패·미실행 섹션은 없다", () => {
    const okOnly = buildDigest([input({ todayRuns: [run()] })], NOW);
    const { html } = renderDigestMail(okOnly, NOW, null);
    expect(html).toContain(`>${DIGEST_COPY.allClear}</h1>`);
    expect(sectionCount(html)).toBe(1);
    expect(html).toContain(`<b>${DIGEST_COPY.okSection(1)}</b>`);
  });

  it("그림을 넣지 않는다", () => {
    expect(mail().html).not.toContain("<img");
  });

  it("외부 글(실패 사유·폴러 내용)을 한 번만 escape 한다", () => {
    const risky = buildDigest(
      [input({ todayRuns: [run({ ok: false, message: "<script>a & b" })] })],
      NOW,
    );
    const { html } = renderDigestMail(risky, NOW, [
      { ...dead, detail: "<i>멈춤</i>" },
    ]);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<i>");
    expect(html).toContain(">&lt;script&gt;a &amp; b</p>");
    expect(html).toContain(">&lt;i&gt;멈춤&lt;/i&gt;</p>");
  });
});

describe("isSameKstDay", () => {
  const now = new Date("2026-08-06T11:00:00+09:00");

  it("같은 KST 날짜면 true", () => {
    expect(isSameKstDay("2026-08-06T00:05:00+09:00", now)).toBe(true);
    expect(isSameKstDay("2026-08-06T23:59:00+09:00", now)).toBe(true);
  });

  it("전날이면 false", () => {
    expect(isSameKstDay("2026-08-05T23:59:00+09:00", now)).toBe(false);
  });

  it("UTC 표기여도 KST 기준으로 판정한다", () => {
    // 2026-08-05T16:00Z = 2026-08-06 01:00 KST → 오늘.
    expect(isSameKstDay("2026-08-05T16:00:00Z", now)).toBe(true);
    // 2026-08-05T14:00Z = 2026-08-05 23:00 KST → 어제.
    expect(isSameKstDay("2026-08-05T14:00:00Z", now)).toBe(false);
  });

  it("깨진 값은 false", () => {
    expect(isSameKstDay("", now)).toBe(false);
    expect(isSameKstDay("nope", now)).toBe(false);
  });
});
