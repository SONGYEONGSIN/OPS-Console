import { describe, it, expect, vi, afterEach } from "vitest";
import { renderReportMail } from "@/features/automations/report-mail/layout";
import {
  groupMembership,
  groupsUnchanged,
  renewalReminder,
  proposalBatchMail,
  PROPOSAL_COPY,
} from "../report";
import type { WorkloadGroup } from "../../workload";

/**
 * 보고 — **판정이 끝난 것을 사람에게 알리는 유일한 경로**다.
 *
 * `finish` 는 성공 시 `recordAutomationRun` 을 부르지 않는다(판정은 잡이 아니다).
 * 그래서 이 메시지가 없으면 배치가 만들어진 사실이 제안 탭 안에만 있고, 그 탭을
 * 누가 열어 볼 이유가 생기지 않는다.
 */
const group = (name: string, emails: string[]): WorkloadGroup =>
  ({
    group: name,
    target: { universities: 10, density: 2 },
    rows: emails.map((email) => ({ email })),
  }) as unknown as WorkloadGroup;

describe("groupMembership", () => {
  it("그룹 → 정렬된 주소 목록으로 접는다", () => {
    expect(groupMembership([group("g2", ["b@x.com", "a@x.com"])])).toEqual({
      g2: ["a@x.com", "b@x.com"],
    });
  });
});

describe("groupsUnchanged", () => {
  it("구성이 같으면 참이다", () => {
    expect(
      groupsUnchanged(
        { g2: ["a@x.com", "b@x.com"] },
        { g2: ["b@x.com", "a@x.com"] },
      ),
    ).toBe(true);
  });

  it("사람이 바뀌면 거짓이다", () => {
    expect(groupsUnchanged({ g2: ["a@x.com"] }, { g2: ["c@x.com"] })).toBe(
      false,
    );
  });

  it("그룹이 늘거나 줄면 거짓이다", () => {
    expect(
      groupsUnchanged(
        { g2: ["a@x.com"] },
        { g2: ["a@x.com"], g3: ["b@x.com"] },
      ),
    ).toBe(false);
  });

  it("비교 대상이 없으면 거짓이다 — 첫 해에는 상기하지 않는다", () => {
    // 직전 annual 배치가 없는 해다. '같다' 로 답하면 첫 배정에 3월 갱신 경고가 뜬다.
    expect(groupsUnchanged(null, { g2: ["a@x.com"] })).toBe(false);
  });

  it("양쪽이 다 비어도 거짓이다 — 견줄 것이 없는 것과 같다", () => {
    expect(groupsUnchanged({}, {})).toBe(false);
  });
});

describe("renewalReminder", () => {
  it("직전 배치와 구성이 같으면 그 학년도를 짚어 상기한다", () => {
    const line = renewalReminder({
      previousYear: 2026,
      previous: { g2: ["a@x.com"] },
      current: { g2: ["a@x.com"] },
    });
    expect(line).toMatch(/2026/);
    expect(line).toMatch(/3월/);
  });

  it("구성이 다르면 아무 말도 하지 않는다", () => {
    expect(
      renewalReminder({
        previousYear: 2026,
        previous: { g2: ["a@x.com"] },
        current: { g2: ["b@x.com"] },
      }),
    ).toBe("");
  });

  it("직전 배치가 없으면 아무 말도 하지 않는다", () => {
    expect(
      renewalReminder({
        previousYear: null,
        previous: null,
        current: { g2: ["a@x.com"] },
      }),
    ).toBe("");
  });
});

describe("proposalBatchMail", () => {
  const NOW = new Date("2026-12-24T11:00:00+09:00");
  const input = {
    academicYear: 2027,
    kind: "annual" as const,
    proposals: 7,
    universities: 5,
    summary: "이동 5건 · 탈락 2건(G6 2)",
    batchId: "b-1",
  };
  const C = PROPOSAL_COPY;

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("매핑 — 제목·미리보기·머리·안내·단추·'제안 내용' 섹션", () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://ops.example.com");
    expect(proposalBatchMail(input, NOW)).toEqual(
      renderReportMail(
        {
          subject: C.subject(2027),
          preheader: `${C.counts(7, 5)} · 이동 5건 · 탈락 2건(G6 2)`,
          kind: C.kind,
          title: C.title(2027),
          lines: [{ text: C.counts(7, 5) }],
          notes: [C.notApplied],
          action: {
            href: "https://ops.example.com/dashboard/assignments?tab=proposals",
            label: C.action,
          },
          sections: [
            {
              title: C.section,
              rows: [
                { label: C.target, values: [C.wholeYear(2027)] },
                { label: C.check, values: ["이동 5건 · 탈락 2건(G6 2)"] },
              ],
            },
          ],
        },
        NOW,
      ),
    );
  });

  it("제목에 [운영부 상황실] 과 학년도를 단다", () => {
    expect(proposalBatchMail(input, NOW).subject).toBe(
      `[운영부 상황실] ${C.subject(2027)}`,
    );
  });

  it("학년도·제안 건수·변경 대학 수를 적는다", () => {
    const { html } = proposalBatchMail(input, NOW);
    expect(html).toContain(`>${C.title(2027)}</h1>`);
    expect(html).toContain(`>${C.counts(7, 5)}</p>`);
  });

  it("게이트 요약을 함께 적는다 — 탈락이 곧 조치다", () => {
    // 통과만 적으면 '에이전트가 5건만 제안했다' 로 읽고 모델이 멍청하다고 결론 낸다(F11).
    expect(proposalBatchMail(input, NOW).html).toContain(
      ">이동 5건 · 탈락 2건(G6 2)</p>",
    );
  });

  it("제안 탭 단추를 단다 — 승인하러 갈 자리가 있어야 한다", () => {
    const { html } = proposalBatchMail(input, NOW);
    expect(html).toMatch(
      /<a class="btn" href="[^"]*\/dashboard\/assignments\?tab=proposals"/,
    );
    expect(html).toContain(`${C.action}</a>`);
  });

  it("적용 전까지 사실이 아니라고 적는다", () => {
    // 이 메시지만 보고 '배정이 바뀌었다' 로 읽으면 원장을 확인하지 않는다(§5.4).
    expect(proposalBatchMail(input, NOW).html).toContain(
      `>${C.notApplied}</p>`,
    );
  });

  it("상기 문구가 있으면 '적용 전' 안내보다 먼저 싣는다", () => {
    const { html } = proposalBatchMail(
      { ...input, reminder: "⚠ 상기 문구" },
      NOW,
    );
    expect(html).toContain(">⚠ 상기 문구</p>");
    expect(html.indexOf("⚠ 상기 문구")).toBeLessThan(
      html.indexOf(C.notApplied),
    );
  });

  it("상기 문구가 없으면 '적용 전' 안내 하나뿐이다", () => {
    expect(
      proposalBatchMail(input, NOW).html.split("color:#9a3412"),
    ).toHaveLength(2);
  });

  it("제안이 0건이면 그것을 말한다 — 빈 배치도 사람이 알아야 한다", () => {
    const { html } = proposalBatchMail(
      { ...input, proposals: 0, universities: 0 },
      NOW,
    );
    expect(html).toContain(`>${C.counts(0, 0)}</p>`);
  });

  it("연간은 대상을 학년도 전체로 적는다", () => {
    expect(proposalBatchMail(input, NOW).html).toContain(
      `>${C.wholeYear(2027)}</p>`,
    );
  });

  it("단건은 대상 대학과 업무를 적는다", () => {
    const { html } = proposalBatchMail(
      {
        ...input,
        kind: "single",
        target: { university_name: "가대", work_kind: "원서접수" },
      },
      NOW,
    );
    expect(html).toContain(">가대 · 원서접수</p>");
    expect(html).not.toContain(C.wholeYear(2027));
  });

  it("배치 id 는 보이지 않는다", () => {
    expect(proposalBatchMail(input, NOW).html).not.toContain("b-1");
  });

  it("HTML 특수문자를 흘리지 않는다", () => {
    // 대학명은 사람이 적은 값이다. 그대로 끼우면 메일 렌더가 깨진다.
    const { html } = proposalBatchMail(
      {
        ...input,
        kind: "single",
        target: { university_name: "가<b>대", work_kind: "원서접수" },
      },
      NOW,
    );
    expect(html).not.toContain("가<b>대");
    expect(html).toContain("가&lt;b&gt;대");
  });
});
