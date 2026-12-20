import { describe, it, expect } from "vitest";
import {
  summarizeRatioAudit,
  buildAdminRatioAuditHtml,
  buildOperatorRatioAuditHtml,
  groupFindingsByOperator,
  SUMMARY_TOP_N,
  SCHEDULE_LINES_MAX,
  groupLinkErrorsByOperator,
  buildOperatorPageCheckHtml,
} from "../summary";

/**
 * 관리자 취합 메시지는 '담당 미상' 표 + 링크오류 + 건너뜀을 싣는다.
 * 전체 표 렌더 검증은 여기(unassigned = 전체 findings)로 이어간다.
 */
function buildRatioAuditHtml(input: RatioAuditIngest): string {
  return buildAdminRatioAuditHtml({
    input,
    unassigned: input.findings,
    sentCount: 0,
    failed: [],
  });
}
import type { RatioAuditIngest, RatioFinding } from "../schemas";

function finding(id: number, university: string, seq = 1): RatioFinding {
  return {
    serviceId: id,
    seq,
    universityName: university,
    serviceName: "수시",
    operatorName: "홍길동",
    scheduleLines: [
      "2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
    ],
    items: [
      {
        type: "year",
        field: "top",
        found: "2025학년도",
        expect: "2026",
        quote: "2025학년도 경쟁률",
      },
    ],
  };
}

const base: RatioAuditIngest = {
  kind: "schedule",
  scannedCount: 231,
  findings: [],
  linkErrors: [],
  skipped: [],
};

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** Teams가 렌더한 뒤 사람이 읽는 문자열 — 강조·들여쓰기 마크업은 검증 대상이 아니다. */
function rendered(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ");
}

describe("summarizeRatioAudit", () => {
  it("건수를 집계한다", () => {
    const s = summarizeRatioAudit({
      ...base,
      findings: [finding(1, "가대"), finding(2, "나대")],
      linkErrors: [
        {
          serviceId: 3,
          url: "https://x.test/a.html",
          status: 404,
          reason: "",
          universityName: "",
          serviceName: "",
          operatorName: "",
        },
      ],
    });
    expect(s).toEqual({
      scannedCount: 231,
      findingCount: 2,
      linkErrorCount: 1,
      judgeFailedCount: 0,
      collectSkippedCount: 0,
      status: "ok",
    });
  });

  it("건너뛴 서비스가 있으면 status는 partial", () => {
    const s = summarizeRatioAudit({
      ...base,
      skipped: [{ serviceId: 9, reason: "진입 실패" }],
    });
    expect(s.status).toBe("partial");
    expect(s.judgeFailedCount).toBe(0);
  });

  it("stage=judge 인 건너뜀을 판정 실패로 센다", () => {
    const s = summarizeRatioAudit({
      ...base,
      skipped: [
        { serviceId: 1, reason: "판정 실패: x", stage: "judge" },
        { serviceId: 2, reason: "판정 실패: x", stage: "judge" },
        { serviceId: 3, reason: "진입 실패", stage: "collect" },
      ],
    });
    expect(s.judgeFailedCount).toBe(2);
    expect(s.collectSkippedCount).toBe(1);
    expect(s.status).toBe("partial");
  });

  it("stage 없는 옛 payload 는 reason 접두 '판정 실패'로 센다", () => {
    const s = summarizeRatioAudit({
      ...base,
      skipped: [
        { serviceId: 1, reason: "판정 실패: claude 실패(1)" },
        { serviceId: 2, reason: "진입 실패" },
      ],
    });
    expect(s.judgeFailedCount).toBe(1);
  });
});

describe("buildAdminRatioAuditHtml — 전체 표", () => {
  it("이상 0건이면 이상 없음 문구", () => {
    const html = buildRatioAuditHtml(base);
    expect(html).toContain("이상 없음");
    expect(html).not.toContain("<table");
  });

  it("헤더에 순회·이상·링크오류 건수를 담는다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      findings: [finding(1, "가대")],
      linkErrors: [
        {
          serviceId: 3,
          url: "https://x.test/a.html",
          status: 404,
          reason: "",
          universityName: "",
          serviceName: "",
          operatorName: "",
        },
      ],
    });
    expect(html).toContain("순회 231");
    expect(html).toContain("이상 1");
    expect(html).toContain("링크오류 1");
  });

  it("이상 건은 대학·서비스·담당자·발견값을 표로 낸다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      findings: [finding(1, "성신여자대학교")],
    });
    expect(html).toContain("<table");
    expect(html).toContain("성신여자대학교");
    expect(html).toContain("홍길동");
    expect(html).toContain("2025학년도");
  });

  it("같은 serviceId라도 차수(seq)가 다르면 표에서 구분된다 (홍익대 1172089 1차/2차 재현)", () => {
    const html = buildRatioAuditHtml({
      ...base,
      findings: [
        finding(1172089, "홍익대학교", 1),
        finding(1172089, "홍익대학교", 2),
      ],
    });
    expect(html).toContain("1차");
    expect(html).toContain("2차");
  });

  it(`상위 ${SUMMARY_TOP_N}건만 표에 넣고 나머지는 '외 N건'으로 줄인다`, () => {
    const many = Array.from({ length: SUMMARY_TOP_N + 3 }, (_, i) =>
      finding(i + 1, `대학${i + 1}`),
    );
    const html = buildRatioAuditHtml({ ...base, findings: many });
    expect(html).toContain(`대학${SUMMARY_TOP_N}`);
    expect(html).not.toContain(`대학${SUMMARY_TOP_N + 1}`);
    expect(html).toContain("외 3건");
  });

  it("HTML 특수문자를 이스케이프한다", () => {
    const f = finding(1, "가대");
    f.items[0].found = '<script>alert("x")</script>';
    const html = buildRatioAuditHtml({ ...base, findings: [f] });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("이상과 링크오류가 모두 0이면 '이상 없음'만 나오고 건너뜀은 없다", () => {
    const html = buildRatioAuditHtml(base);
    expect(html).toContain("이상 없음");
    expect(html).not.toContain("건너뜀");
  });

  it("경쟁률 세팅은 스케줄 세팅 원문을 그대로 싣고, 어긋난 문구를 그 아래에 붙인다 (한국체육대 재현)", () => {
    const f: RatioFinding = {
      serviceId: 1000,
      seq: 1,
      universityName: "한국체육대학교",
      serviceName: "수시",
      operatorName: "김지나",
      scheduleLines: [
        "2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
      ],
      items: [
        {
          type: "schedule",
          field: "pre_open",
          found: "9월 9일(화) ~ 9월 11일(목)",
          expect: "9월 8일 ~ 9월 10일",
          quote: "",
        },
        {
          type: "schedule",
          field: "pre_open",
          found: "9월 11일(목) 마감일에는 15시까지",
          expect: "9월 10일 16시까지",
          quote: "",
        },
        {
          type: "schedule",
          field: "top",
          found: "9월 9일(화) ~ 9월 11일(목)",
          expect: "9월 8일 ~ 9월 10일",
          quote: "",
        },
        {
          type: "schedule",
          field: "top",
          found: "9월 11일(목) 마감일에는 15시까지",
          expect: "9월 10일 16시까지",
          quote: "",
        },
      ],
    };
    const out = rendered(buildRatioAuditHtml({ ...base, findings: [f] }));
    // 기준은 claude가 요약한 기대값이 아니라 Moa에 실제로 박혀 있는 스케줄 원문이다.
    expect(
      occurrences(
        out,
        "경쟁률 세팅: 2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
      ),
    ).toBe(1);
    // 같은 문구의 여러 이상은 한 줄로 모은다.
    expect(out).toContain(
      "오픈전 내용(일정): 9월 9일(화) ~ 9월 11일(목) / 9월 11일(목) 마감일에는 15시까지",
    );
    expect(out).toContain(
      "상단 내용(일정): 9월 9일(화) ~ 9월 11일(목) / 9월 11일(목) 마감일에는 15시까지",
    );
    // claude 기대값(expect)은 더 이상 메시지에 나오지 않는다.
    expect(out).not.toContain("9월 8일 ~ 9월 10일");
    expect(out).not.toContain("9월 10일 16시까지");
  });

  it("스케줄 라인이 여러 줄이면 상한까지만 싣고 나머지는 '외 N줄'로 줄인다", () => {
    const lines = Array.from(
      { length: SCHEDULE_LINES_MAX + 2 },
      (_, i) => `2026-09-0${i + 1} 오전 9:00:00 : 60분 반복`,
    );
    const out = rendered(
      buildRatioAuditHtml({
        ...base,
        findings: [{ ...finding(1, "가대"), scheduleLines: lines }],
      }),
    );
    expect(out).toContain(lines[SCHEDULE_LINES_MAX - 1]);
    expect(out).not.toContain(lines[SCHEDULE_LINES_MAX]);
    expect(out).toContain("외 2줄");
  });

  it("연도 이상은 문구 줄에 연도 라벨을 붙인다", () => {
    const out = rendered(
      buildRatioAuditHtml({ ...base, findings: [finding(1, "가대")] }),
    );
    expect(out).toContain("상단 내용(연도): 2025학년도");
  });

  it("스케줄 미설정은 대조할 세팅이 없으므로 2단으로 쓰지 않는다", () => {
    const f: RatioFinding = {
      serviceId: 1046110,
      seq: 1,
      universityName: "대구가톨릭대학교",
      serviceName: "수시모집",
      operatorName: "이해영",
      scheduleLines: [],
      items: [
        {
          type: "missing_schedule",
          field: "schedule",
          found: "스케줄 세팅 없음",
          expect: "경쟁률 스케줄 설정 필요",
          quote: "",
        },
      ],
    };
    const out = rendered(buildRatioAuditHtml({ ...base, findings: [f] }));
    expect(out).toContain(
      "스케줄 미설정: 스케줄 세팅 없음 → 경쟁률 스케줄 설정 필요",
    );
    expect(out).not.toContain("경쟁률 세팅(스케줄 미설정)");
  });

  it("missing_schedule(스케줄 미설정) 이상은 한국어 라벨로 표에 나온다 (대구가톨릭대 1046110 재현)", () => {
    const f: RatioFinding = {
      serviceId: 1046110,
      seq: 1,
      universityName: "대구가톨릭대학교",
      serviceName: "수시모집",
      operatorName: "홍길동",
      scheduleLines: [],
      items: [
        {
          type: "missing_schedule",
          field: "schedule",
          found: "스케줄 세팅 없음",
          expect: "경쟁률 스케줄 설정 필요",
          quote: "",
        },
      ],
    };
    const html = buildRatioAuditHtml({ ...base, findings: [f] });
    expect(html).toContain("스케줄 미설정");
    expect(html).toContain("스케줄 세팅 없음");
  });

  it("이상과 링크오류는 0이지만 건너뜀이 있으면 '이상 없음'과 '건너뜀'이 둘 다 나온다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      skipped: [{ serviceId: 9, reason: "진입 실패" }],
    });
    expect(html).toContain("이상 없음");
    expect(html).toContain("건너뜀 1건");
  });

  it("순회 0건이면 '이상 없음' 대신 점검 미실시 문구가 나온다", () => {
    const html = buildRatioAuditHtml({ ...base, scannedCount: 0 });
    expect(html).not.toContain("이상 없음");
    expect(html).toContain("점검이 이뤄지지 않았습니다");
  });

  it("순회 0건 + 건너뜀이 있어도 '이상 없음'은 나오지 않고 건너뜀은 그대로 표시된다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 0,
      skipped: [{ serviceId: 9, reason: "진입 실패" }],
    });
    expect(html).not.toContain("이상 없음");
    expect(html).toContain("점검이 이뤄지지 않았습니다");
    expect(html).toContain("건너뜀 1건");
  });
});

describe("groupFindingsByOperator", () => {
  it("담당자별로 묶고 등장 순서를 유지한다", () => {
    const a = { ...finding(1, "가대"), operatorName: "김지나" };
    const b = { ...finding(2, "나대"), operatorName: "이해영" };
    const c = { ...finding(3, "다대"), operatorName: "김지나" };
    const groups = groupFindingsByOperator([a, b, c]);
    expect(groups.map((g) => g.operatorName)).toEqual(["김지나", "이해영"]);
    expect(groups[0].findings).toHaveLength(2);
    expect(groups[1].findings).toHaveLength(1);
  });

  it("담당자 이름이 비어 있어도 하나의 그룹으로 남긴다", () => {
    const groups = groupFindingsByOperator([
      { ...finding(1, "가대"), operatorName: "" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].operatorName).toBe("");
  });
});

describe("buildOperatorRatioAuditHtml", () => {
  it("헤더에 본인 이름과 담당 건수를 담는다", () => {
    const html = buildOperatorRatioAuditHtml({
      operatorName: "김지나",
      findings: [finding(1, "가대"), finding(2, "나대")],
    });
    expect(html).toContain("김지나");
    expect(html).toContain("2건");
  });

  it("본인에게 보내는 메시지에는 담당 열을 넣지 않는다", () => {
    const html = buildOperatorRatioAuditHtml({
      operatorName: "김지나",
      findings: [{ ...finding(1, "가대"), operatorName: "김지나" }],
    });
    expect(html).toContain("가대");
    expect(html).not.toContain("<th>담당</th>");
  });

  it("세팅 원문 2단 구조는 개인 메시지에도 그대로 적용된다", () => {
    const out = rendered(
      buildOperatorRatioAuditHtml({
        operatorName: "김지나",
        findings: [finding(1, "가대")],
      }),
    );
    expect(out).toContain(
      "경쟁률 세팅: 2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
    );
    expect(out).toContain("상단 내용(연도): 2025학년도");
  });

  it(`상위 ${SUMMARY_TOP_N}건만 표에 넣고 나머지는 '외 N건'으로 줄인다`, () => {
    const many = Array.from({ length: SUMMARY_TOP_N + 2 }, (_, i) =>
      finding(i + 1, `대학${i + 1}`),
    );
    const html = buildOperatorRatioAuditHtml({
      operatorName: "김지나",
      findings: many,
    });
    expect(html).toContain(`대학${SUMMARY_TOP_N}`);
    expect(html).not.toContain(`대학${SUMMARY_TOP_N + 1}`);
    expect(html).toContain("외 2건");
  });
});

describe("buildAdminRatioAuditHtml — 발송 결과", () => {
  it("개인 발송 인원과 실패를 함께 싣는다", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, findings: [finding(1, "가대")] },
      unassigned: [],
      sentCount: 3,
      failed: [{ operatorName: "김지나", reason: "graph 500" }],
    });
    expect(html).toContain("3명");
    expect(html).toContain("김지나");
    expect(html).toContain("graph 500");
  });

  it("담당 미상이 없으면 미상 표를 만들지 않는다", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, findings: [finding(1, "가대")] },
      unassigned: [],
      sentCount: 1,
      failed: [],
    });
    expect(html).not.toContain("<table");
  });
});

describe("공통 안내 문구(푸터)", () => {
  it("담당자 메시지 표 아래에 자동 발송 안내가 붙는다", () => {
    const out = rendered(
      buildOperatorRatioAuditHtml({
        operatorName: "김지나",
        findings: [finding(1, "가대")],
      }),
    );
    expect(out).toContain("자동으로 알려드려요");
    expect(out).toContain("업무에 참고해 주세요");
  });

  it("안내는 인용 블록으로 넣고 이미지는 쓰지 않는다", () => {
    // Teams 채팅 본문의 이미지는 크기·위치를 지정해도 블록으로 떨어진다(라이브 확인).
    const html = buildOperatorRatioAuditHtml({
      operatorName: "김지나",
      findings: [finding(1, "가대")],
    });
    expect(html).toContain("<blockquote>");
    expect(html).not.toContain("<img");
  });

  it("관리자 취합 메시지에도 같은 문구가 붙는다", () => {
    const out = rendered(
      buildAdminRatioAuditHtml({
        input: { ...base, findings: [finding(1, "가대")] },
        unassigned: [],
        sentCount: 1,
        failed: [],
      }),
    );
    expect(out).toContain("자동으로 알려드려요");
  });
});

function linkError(serviceId: number, university: string, operatorName: string) {
  return {
    serviceId,
    url: `https://addon.test/RatioH/Ratio${serviceId}1.html`,
    status: 404,
    reason: "",
    universityName: university,
    serviceName: "수시모집",
    operatorName,
  };
}

describe("페이지 점검(링크 404) 메시지", () => {
  it("담당자별로 묶는다", () => {
    const groups = groupLinkErrorsByOperator([
      linkError(1, "가천대학교", "허승철"),
      linkError(2, "연세대학교", "윤지혜"),
      linkError(3, "수원대학교", "허승철"),
    ]);
    expect(groups.map((g) => g.operatorName)).toEqual(["허승철", "윤지혜"]);
    expect(groups[0].linkErrors).toHaveLength(2);
  });

  it("본인 담당 링크만 대학·상태·주소와 함께 낸다", () => {
    const html = buildOperatorPageCheckHtml({
      operatorName: "허승철",
      linkErrors: [linkError(1092059, "가천대학교", "허승철")],
    });
    expect(html).toContain("허승철");
    expect(html).toContain("가천대학교");
    expect(html).toContain("404");
    expect(html).toContain("Ratio10920591.html");
    // 담당 열은 본인 메시지에 불필요
    expect(html).not.toContain("<th>담당</th>");
  });

  it("페이지 점검임을 제목에서 구분할 수 있다", () => {
    const html = buildOperatorPageCheckHtml({
      operatorName: "허승철",
      linkErrors: [linkError(1, "가천대학교", "허승철")],
    });
    expect(html).toContain("페이지 점검");
    expect(html).not.toContain("스케줄 점검");
  });

  it("공통 안내 문구는 페이지 점검에도 붙는다", () => {
    const out = rendered(
      buildOperatorPageCheckHtml({
        operatorName: "허승철",
        linkErrors: [linkError(1, "가천대학교", "허승철")],
      }),
    );
    expect(out).toContain("업무에 참고해 주세요");
  });

  it("관리자 취합 제목은 점검 종류를 따른다", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, kind: "page" },
      unassigned: [],
      sentCount: 0,
      failed: [],
    });
    expect(html).toContain("페이지 점검");
  });

  it("담당 미상 링크오류는 관리자 표에 담당자와 함께 나온다", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, kind: "page" },
      unassigned: [],
      unassignedLinks: [linkError(9, "미상대학교", "")],
      sentCount: 0,
      failed: [],
    });
    expect(html).toContain("미상대학교");
    expect(html).toContain("<th>담당</th>");
  });
});

describe("buildAdminRatioAuditHtml — 판정 실패", () => {
  const judgeSkips = (count: number, reason = "판정 실패: claude 응답 없음") =>
    Array.from({ length: count }, (_, i) => ({
      serviceId: 1000 + i,
      reason,
      stage: "judge" as const,
    }));

  // 2026-09-04: 116건 중 66건이 판정 실패였는데 '이상 없음'으로 적혔다.
  const sept4: RatioAuditIngest = {
    ...base,
    scannedCount: 116,
    skipped: judgeSkips(66),
  };

  it("판정 실패가 있으면 헤더 바로 다음에 '판정 못 함 N건'을 눈에 띄게 적는다", () => {
    const html = buildRatioAuditHtml(sept4);
    expect(html).toContain(
      "<b>판정 못 함 66건 — 이 건들은 이상 여부를 모릅니다. 다시 실행해 주세요.</b>",
    );
    const header = html.indexOf("순회 116");
    expect(header).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("판정 못 함 66건")).toBeGreaterThan(header);
    expect(html.indexOf("판정 못 함 66건")).toBeLessThan(html.indexOf("개인 채팅 발송"));
    expect(rendered(html)).toContain("판정 실패: claude 응답 없음");
  });

  it("이상 0건이어도 '이상 없음.'이 아니라 판정된 수 기준으로 적고, 건너뜀 줄은 없다", () => {
    const out = rendered(buildRatioAuditHtml(sept4));
    expect(out).toContain("판정된 50건 중 이상 없음");
    expect(out).not.toContain("이상 없음.\n");
    expect(out).not.toMatch(/(^|\n)이상 없음\./);
    expect(out).not.toContain("건너뜀");
  });

  it("전량 판정 실패면 '판정된 0건 중'이 아니라 판정된 건이 없다고 적는다", () => {
    const out = rendered(
      buildRatioAuditHtml({ ...base, scannedCount: 3, skipped: judgeSkips(3) }),
    );
    expect(out).toContain("판정이 이뤄진 건이 없습니다.");
    expect(out).not.toContain("판정된 0건 중");
  });

  it("수집 단계 건너뜀만 있으면 기존 문구 그대로다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      skipped: [{ serviceId: 9, reason: "진입 실패", stage: "collect" }],
    });
    expect(html).toContain("<p>이상 없음.</p>");
    expect(html).toContain("건너뜀 1건");
    expect(html).not.toContain("판정 못 함");
  });

  it("둘 다 있으면 건너뜀은 수집 건수만 센다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 20,
      skipped: [
        ...judgeSkips(3),
        { serviceId: 9, reason: "진입 실패", stage: "collect" },
        { serviceId: 10, reason: "진입 실패", stage: "collect" },
      ],
    });
    expect(html).toContain("판정 못 함 3건");
    expect(html).toContain("건너뜀 2건");
    expect(html).not.toContain("건너뜀 5건");
    expect(rendered(html)).toContain("판정된 17건 중 이상 없음");
  });

  it("stage 없는 옛 형태의 '판정 실패: …' 사유도 판정 실패로 본다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 10,
      skipped: [{ serviceId: 1, reason: "판정 실패: 타임아웃" }],
    });
    expect(html).toContain("판정 못 함 1건");
    expect(html).not.toContain("건너뜀");
  });

  it("묶음이 여럿이면 가장 큰 사유 하나와 '외 사유 N종'을 적는다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 30,
      skipped: [
        ...judgeSkips(1, "판정 실패: 작은 사유"),
        ...judgeSkips(5, "판정 실패: 큰 사유"),
        ...judgeSkips(2, "판정 실패: 중간 사유"),
      ],
    });
    expect(html).toContain("판정 실패: 큰 사유");
    expect(html).not.toContain("작은 사유");
    expect(html).not.toContain("중간 사유");
    expect(html).toContain("외 사유 2종");
  });

  it("사유는 HTML 이스케이프한다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 5,
      skipped: judgeSkips(1, "판정 실패: <script>&</script>"),
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;&amp;&lt;/script&gt;");
  });

  it("이상이 있으면 noFinding 문구 없이 이상 표와 판정 못 함을 함께 낸다", () => {
    const html = buildRatioAuditHtml({
      ...base,
      scannedCount: 10,
      findings: [finding(1, "가대")],
      skipped: judgeSkips(2),
    });
    expect(html).toContain("판정 못 함 2건");
    expect(rendered(html)).not.toContain("이상 없음");
  });

  it("판정 실패가 없으면 판정 못 함 단락이 없다", () => {
    const html = buildRatioAuditHtml(base);
    expect(html).not.toContain("판정 못 함");
    expect(html).toContain("<p>이상 없음.</p>");
  });

  it("페이지 점검(판정 없음)은 동작이 그대로다", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, kind: "page", scannedCount: 40 },
      unassigned: [],
      sentCount: 0,
      failed: [],
    });
    expect(html).toContain("<p>이상 없음.</p>");
    expect(html).not.toContain("판정");
  });
});

describe("buildAdminRatioAuditHtml — 실행 조건 줄", () => {
  const ID = "6f1c1f3e-2b7a-4c1e-9a55-3d2f0b8e4a11";
  const LINE = "조건: 2년제 · 수시 · 접수 마감 전 — 대상 3건";

  it("관리자 메시지 제목 바로 아래에 조건 한 줄", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, condition: { requestId: ID, line: LINE } },
      unassigned: [],
      sentCount: 0,
      failed: [],
    });
    const head = html.indexOf("경쟁률 스케줄 점검 — 순회");
    const cond = html.indexOf(`<p>${LINE}</p>`);
    expect(head).toBeGreaterThanOrEqual(0);
    expect(cond).toBeGreaterThan(head);
    expect(cond).toBeLessThan(html.indexOf("개인 채팅 발송"));
  });

  it("조건 줄도 이스케이프", () => {
    const html = buildAdminRatioAuditHtml({
      input: { ...base, condition: { requestId: ID, line: "조건: <b>" } },
      unassigned: [],
      sentCount: 0,
      failed: [],
    });
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("조건: <b>");
  });

  it("조건이 없으면 지금 모양 그대로", () => {
    const html = buildAdminRatioAuditHtml({
      input: base,
      unassigned: [],
      sentCount: 0,
      failed: [],
    });
    expect(html).not.toContain("조건:");
  });
});
