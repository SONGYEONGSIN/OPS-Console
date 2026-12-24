import { describe, it, expect } from "vitest";
import { renderReportMail } from "@/features/automations/report-mail/layout";
import {
  adminRatioAuditMail,
  RATIO_ADMIN_COPY as C,
  type AdminRatioAuditArgs,
} from "../admin-mail";
import {
  FIELD_LABEL,
  SCHEDULE_LINES_MAX,
  SUMMARY_TOP_N,
  TYPE_LABEL,
} from "../summary";
import type {
  RatioAuditIngest,
  RatioFinding,
  RatioLinkError,
} from "../schemas";

/**
 * 경쟁률 점검 관리자 요약 메일 — 개인 발송으로 닿지 않은 것(담당 미상·발송 실패·링크오류·건너뜀)을
 * 모은다. 옛 Teams 메시지(buildAdminRatioAuditHtml)가 담던 사실을 하나도 빼지 않고 옮긴 테스트다.
 * 글은 RATIO_ADMIN_COPY 로 단언한다 — 윤문으로 문구가 바뀌어도 사실 단언은 그대로다.
 */

const NOW = new Date("2026-12-24T11:00:00+09:00");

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

function linkError(
  serviceId: number,
  university: string,
  operatorName: string,
): RatioLinkError {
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

const base: RatioAuditIngest = {
  kind: "schedule",
  scannedCount: 231,
  findings: [],
  linkErrors: [],
  skipped: [],
};

function mail(
  args: Partial<AdminRatioAuditArgs> & { input: RatioAuditIngest },
) {
  return adminRatioAuditMail(
    { unassigned: [], sentCount: 0, failed: [], ...args },
    NOW,
  );
}

/** 표 렌더를 보려고 담당 미상 = 전체 이상 건으로 둔다(옛 테스트의 buildRatioAuditHtml 과 같다). */
function htmlOf(input: RatioAuditIngest): string {
  return mail({ input, unassigned: input.findings }).html;
}

/** 메일 앱이 그린 뒤 사람이 읽는 글 — <head>·미리보기 글을 빼고 단락마다 줄을 바꾼다. */
function text(html: string): string {
  return html
    .replace(/<head>[\s\S]*?<\/head>/, "")
    .replace(/<div style="display:none[\s\S]*?<\/div>/, "")
    .replace(/<\/(p|h1)>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
}

/** 한 줄씩 — 줄 전체가 그 글인지(다른 문장의 일부가 아닌지) 볼 때 쓴다. */
function lines(html: string): string[] {
  return text(html)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

/** 표(「항목 │ 값」)가 있는지 — 메일 틀 자체도 table 이라 kv 표의 고정 칸으로 가른다. */
const KV_TABLE = "table-layout:fixed";

describe("adminRatioAuditMail — 매핑", () => {
  it("머리 줄·안내·섹션을 지금 Teams 메시지 순서대로 옮긴다", () => {
    const condition = "조건: 4년제 · 수시 · 접수 마감 전 — 대상 20건";
    const input: RatioAuditIngest = {
      ...base,
      scannedCount: 20,
      condition: {
        requestId: "6f1c1f3e-2b7a-4c1e-9a55-3d2f0b8e4a11",
        line: condition,
      },
      findings: [finding(1, "가대")],
      linkErrors: [linkError(7, "나대", "")],
      skipped: [
        { serviceId: 2, reason: "판정 실패: 타임아웃", stage: "judge" },
        { serviceId: 3, reason: "진입 실패", stage: "collect" },
      ],
    };

    const actual = adminRatioAuditMail(
      {
        input,
        unassigned: input.findings,
        unassignedLinks: input.linkErrors,
        sentCount: 2,
        excludedCount: 1,
        failed: [{ operatorName: "김지나", reason: "graph 500" }],
      },
      NOW,
    );

    expect(actual).toEqual(
      renderReportMail(
        {
          subject: C.kind.schedule,
          preheader: `${C.judgeFailed.title(1)} · ${C.title(20, 1, 1)}`,
          kind: C.kind.schedule,
          title: C.title(20, 1, 1),
          lines: [
            { text: condition },
            { text: `${C.sent(2)} · ${C.excluded(1)}` },
            { text: C.collectSkipped(1) },
          ],
          notes: [...C.notes],
          sections: [
            {
              title: C.judgeFailed.title(1),
              why: C.judgeFailed.why,
              rows: [
                {
                  label: C.judgeFailed.reason,
                  values: ["판정 실패: 타임아웃"],
                },
              ],
            },
            {
              title: C.failed.title(1),
              rows: [{ label: "김지나", values: ["graph 500"] }],
            },
            {
              title: C.unassigned.title(2),
              why: C.unassigned.why,
              rows: [
                {
                  label: "가대",
                  values: [
                    C.unassigned.serviceSeq("수시", 1),
                    C.unassigned.operator("홍길동"),
                    C.unassigned.schedule(
                      "2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
                    ),
                    `${FIELD_LABEL.top}(${TYPE_LABEL.year}): 2025학년도`,
                  ],
                },
                {
                  label: "나대",
                  values: [
                    "수시모집",
                    C.unassigned.operator(C.empty),
                    "404 · https://addon.test/RatioH/Ratio71.html",
                  ],
                },
              ],
            },
            {
              title: C.links.title(1),
              rows: [{ label: "7", values: ["404"] }],
            },
          ],
        },
        NOW,
      ),
    );
  });
});

describe("adminRatioAuditMail — 제목·머리", () => {
  it("제목은 지금 화면 이름 — 경쟁률 스케줄 점검", () => {
    const { subject, html } = mail({ input: base });
    expect(subject).toBe(`[운영부 상황실] ${C.kind.schedule}`);
    expect(html).toContain(`운영부 상황실 · ${C.kind.schedule} · `);
  });

  it("관리자 요약 제목은 점검 종류를 따른다 — 페이지 점검", () => {
    const { subject, html } = mail({ input: { ...base, kind: "page" } });
    expect(subject).toBe(`[운영부 상황실] ${C.kind.page}`);
    expect(html).toContain(`운영부 상황실 · ${C.kind.page} · `);
    expect(html).not.toContain(C.kind.schedule);
  });

  it("큰 제목에 순회·이상·링크오류 건수를 담는다", () => {
    const html = htmlOf({
      ...base,
      findings: [finding(1, "가대")],
      linkErrors: [linkError(3, "", "")],
    });
    expect(html).toContain(`>${C.title(231, 1, 1)}</h1>`);
  });

  it("미리보기는 건수다 — 판정 못 한 건이 있으면 '이상 0' 보다 그 수가 먼저 보인다", () => {
    expect(mail({ input: base }).html).toContain(
      `opacity:0">${C.title(231, 0, 0)}&#8199;`,
    );
    const judged = mail({
      input: {
        ...base,
        scannedCount: 10,
        skipped: [{ serviceId: 1, reason: "판정 실패: x", stage: "judge" }],
      },
    }).html;
    expect(judged).toContain(
      `opacity:0">${C.judgeFailed.title(1)} · ${C.title(10, 0, 0)}&#8199;`,
    );
  });

  it("공통 안내 두 문장을 안내 줄로 싣는다 — 인용 블록·그림 없이", () => {
    const html = htmlOf({ ...base, findings: [finding(1, "가대")] });
    for (const note of C.notes) {
      expect(html).toContain(`color:#9a3412;word-break:keep-all;">${note}</p>`);
    }
    expect(html).not.toContain("<blockquote");
    expect(html).not.toContain("<img");
  });

  it("개인 발송 인원 뒤에 예외 제외 건수를 붙인다 — 예외는 조용히 사라진 게 아니다", () => {
    expect(
      lines(mail({ input: base, sentCount: 2, excludedCount: 1 }).html),
    ).toContain(`${C.sent(2)} · ${C.excluded(1)}`);
  });

  it("예외가 없으면 발송 인원만 적는다", () => {
    expect(lines(mail({ input: base, sentCount: 2 }).html)).toContain(
      C.sent(2),
    );
  });
});

describe("adminRatioAuditMail — 이상 건 표(담당 미상)", () => {
  it("이상 0건이면 이상 없음 문구, 표는 없다", () => {
    const html = htmlOf(base);
    expect(lines(html)).toContain(C.noFinding);
    expect(html).not.toContain(KV_TABLE);
  });

  it("이상 건은 대학·서비스·담당자·발견값을 표로 낸다", () => {
    const html = htmlOf({ ...base, findings: [finding(1, "성신여자대학교")] });
    expect(html).toContain(KV_TABLE);
    expect(html).toContain(">성신여자대학교</span>");
    expect(html).toContain(`>${C.unassigned.operator("홍길동")}</p>`);
    expect(text(html)).toContain("2025학년도");
  });

  it("담당 미상 섹션은 건수와 '직접 전달' 안내를 단다", () => {
    const html = htmlOf({ ...base, findings: [finding(1, "가대")] });
    expect(html).toContain(`<b>${C.unassigned.title(1)}</b>`);
    expect(lines(html)).toContain(C.unassigned.why);
  });

  it("같은 serviceId라도 차수(seq)가 다르면 표에서 구분된다 (홍익대 1172089 1차/2차 재현)", () => {
    const out = lines(
      htmlOf({
        ...base,
        findings: [
          finding(1172089, "홍익대학교", 1),
          finding(1172089, "홍익대학교", 2),
        ],
      }),
    );
    expect(out).toContain(C.unassigned.serviceSeq("수시", 1));
    expect(out).toContain(C.unassigned.serviceSeq("수시", 2));
  });

  it(`상위 ${SUMMARY_TOP_N}건만 표에 넣고 나머지는 '외 N건'으로 줄인다`, () => {
    const many = Array.from({ length: SUMMARY_TOP_N + 3 }, (_, i) =>
      finding(i + 1, `대학${i + 1}`),
    );
    const html = htmlOf({ ...base, findings: many });
    expect(html).toContain(`>대학${SUMMARY_TOP_N}</span>`);
    expect(html).not.toContain(`대학${SUMMARY_TOP_N + 1}`);
    expect(lines(html)).toContain(`· ${C.unassigned.moreRows(3)}`);
  });

  it("HTML 특수문자를 이스케이프한다", () => {
    const f = finding(1, "가대");
    f.items[0].found = '<script>alert("x")</script>';
    const html = htmlOf({ ...base, findings: [f] });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("이상과 링크오류가 모두 0이면 '이상 없음'만 나오고 건너뜀은 없다", () => {
    const out = lines(htmlOf(base));
    expect(out).toContain(C.noFinding);
    // 건너뜀 0건은 적지 않는다 — 머리 줄은 발송 인원과 이상 없음 둘뿐이다.
    expect(out).not.toContain(C.collectSkipped(0));
    expect(
      out.slice(out.indexOf(C.title(231, 0, 0)) + 1, out.indexOf(C.notes[0])),
    ).toEqual([C.sent(0), C.noFinding]);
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
    const html = htmlOf({ ...base, findings: [f] });
    const out = lines(html);
    // 기준은 claude가 요약한 기대값이 아니라 Moa에 실제로 박혀 있는 스케줄 원문이다.
    const setting = C.unassigned.schedule(
      "2026-09-08 오전 9:00:00 ~ 2026-09-10 오후 4:03:00 : 60분 반복",
    );
    expect(occurrences(text(html), setting)).toBe(1);
    // 같은 문구의 여러 이상은 한 줄로 모은다 — 세팅 줄 다음에 온다.
    const preOpen = `${FIELD_LABEL.pre_open}(${TYPE_LABEL.schedule}): 9월 9일(화) ~ 9월 11일(목) / 9월 11일(목) 마감일에는 15시까지`;
    const top = `${FIELD_LABEL.top}(${TYPE_LABEL.schedule}): 9월 9일(화) ~ 9월 11일(목) / 9월 11일(목) 마감일에는 15시까지`;
    expect(out).toContain(preOpen);
    expect(out).toContain(top);
    expect(out.indexOf(setting)).toBeLessThan(out.indexOf(preOpen));
    // claude 기대값(expect)은 메일에 나오지 않는다.
    expect(text(html)).not.toContain("9월 8일 ~ 9월 10일");
    expect(text(html)).not.toContain("9월 10일 16시까지");
  });

  it(`스케줄 라인이 여러 줄이면 상한(${SCHEDULE_LINES_MAX}줄)까지만 싣고 나머지는 '외 N줄'로 줄인다`, () => {
    const scheduleLines = Array.from(
      { length: SCHEDULE_LINES_MAX + 2 },
      (_, i) => `2026-09-0${i + 1} 오전 9:00:00 : 60분 반복`,
    );
    const out = lines(
      htmlOf({
        ...base,
        findings: [{ ...finding(1, "가대"), scheduleLines }],
      }),
    );
    // 첫 줄은 「경쟁률 세팅: 」 값 줄, 나머지는 13px 「·」 들인 줄
    expect(out).toContain(C.unassigned.schedule(scheduleLines[0]));
    expect(out).toContain(`· ${scheduleLines[1]}`);
    expect(out).toContain(`· ${scheduleLines[SCHEDULE_LINES_MAX - 1]}`);
    expect(out.join("\n")).not.toContain(scheduleLines[SCHEDULE_LINES_MAX]);
    expect(out).toContain(`· ${C.unassigned.moreLines(2)}`);
  });

  it("연도 이상은 문구 줄에 연도 라벨을 붙인다", () => {
    expect(
      lines(htmlOf({ ...base, findings: [finding(1, "가대")] })),
    ).toContain(`${FIELD_LABEL.top}(${TYPE_LABEL.year}): 2025학년도`);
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
    const html = htmlOf({ ...base, findings: [f] });
    expect(lines(html)).toContain(
      `${TYPE_LABEL.missing_schedule}: 스케줄 세팅 없음 → 경쟁률 스케줄 설정 필요`,
    );
    expect(text(html)).not.toContain(
      `경쟁률 세팅(${TYPE_LABEL.missing_schedule})`,
    );
    expect(text(html)).not.toContain(C.unassigned.schedule(""));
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
    const html = htmlOf({ ...base, findings: [f] });
    expect(html).toContain(TYPE_LABEL.missing_schedule);
    expect(html).toContain("스케줄 세팅 없음");
    expect(html).not.toContain("missing_schedule");
  });

  it("담당자 이름이 비어 있으면 빈칸 대신 —", () => {
    const html = htmlOf({
      ...base,
      findings: [{ ...finding(1, "가대"), operatorName: "" }],
    });
    expect(lines(html)).toContain(C.unassigned.operator(C.empty));
  });

  it("이상과 링크오류는 0이지만 건너뜀이 있으면 '이상 없음'과 '건너뜀'이 둘 다 나온다", () => {
    const out = lines(
      htmlOf({ ...base, skipped: [{ serviceId: 9, reason: "진입 실패" }] }),
    );
    expect(out).toContain(C.noFinding);
    expect(out).toContain(C.collectSkipped(1));
  });

  it("순회 0건이면 '이상 없음' 대신 점검 미실시 문구가 나온다", () => {
    const out = lines(htmlOf({ ...base, scannedCount: 0 }));
    expect(out).not.toContain(C.noFinding);
    expect(out).toContain(C.notScanned);
  });

  it("순회 0건 + 건너뜀이 있어도 '이상 없음'은 나오지 않고 건너뜀은 그대로 표시된다", () => {
    const out = lines(
      htmlOf({
        ...base,
        scannedCount: 0,
        skipped: [{ serviceId: 9, reason: "진입 실패" }],
      }),
    );
    expect(out).not.toContain(C.noFinding);
    expect(out).toContain(C.notScanned);
    expect(out).toContain(C.collectSkipped(1));
  });
});

describe("adminRatioAuditMail — 발송 결과", () => {
  it("개인 발송 인원과 실패를 함께 싣는다 — 실패는 사람마다 「이름 │ 사유」", () => {
    const html = mail({
      input: { ...base, findings: [finding(1, "가대")] },
      sentCount: 3,
      failed: [{ operatorName: "김지나", reason: "graph 500" }],
    }).html;
    expect(lines(html)).toContain(C.sent(3));
    expect(html).toContain(`<b>${C.failed.title(1)}</b>`);
    expect(html).toContain(">김지나</span>");
    expect(html).toContain(">graph 500</p>");
  });

  it("담당 미상이 없으면 미상 표를 만들지 않는다", () => {
    const html = mail({
      input: { ...base, findings: [finding(1, "가대")] },
      sentCount: 1,
    }).html;
    expect(html).not.toContain(KV_TABLE);
    expect(html).not.toContain(C.unassigned.why);
  });
});

describe("adminRatioAuditMail — 페이지 점검", () => {
  it("담당 미상 링크오류는 「대학 │ 서비스 · 담당 · 상태 · 주소」로 나온다", () => {
    const html = mail({
      input: { ...base, kind: "page" },
      unassignedLinks: [linkError(9, "미상대학교", "")],
    }).html;
    expect(html).toContain(`<b>${C.unassigned.title(1)}</b>`);
    expect(html).toContain(">미상대학교</span>");
    const out = lines(html);
    expect(out).toContain("수시모집");
    expect(out).toContain(C.unassigned.operator(C.empty));
    expect(out).toContain("404 · https://addon.test/RatioH/Ratio91.html");
  });

  it("담당자 이름이 있으면 그 이름을 적는다 — operators 에 없을 뿐이다", () => {
    const html = mail({
      input: { ...base, kind: "page" },
      unassignedLinks: [linkError(9, "미상대학교", "없는사람")],
    }).html;
    expect(lines(html)).toContain(C.unassigned.operator("없는사람"));
  });

  it("대학·서비스 이름이 비면 빈칸 대신 —", () => {
    const html = mail({
      input: { ...base, kind: "page" },
      unassignedLinks: [{ ...linkError(9, "", ""), serviceName: "" }],
    }).html;
    expect(html).toContain(`>${C.empty}</span>`);
    expect(lines(html)).toContain(C.empty);
  });

  it(`담당 미상 링크오류도 ${SUMMARY_TOP_N}건까지 — 나머지는 '외 N건'`, () => {
    const links = Array.from({ length: SUMMARY_TOP_N + 2 }, (_, i) =>
      linkError(i + 1, `링크대학${i + 1}`, ""),
    );
    const html = mail({
      input: { ...base, kind: "page" },
      unassignedLinks: links,
    }).html;
    expect(html).toContain(`>링크대학${SUMMARY_TOP_N}</span>`);
    expect(html).not.toContain(`링크대학${SUMMARY_TOP_N + 1}`);
    expect(lines(html)).toContain(`· ${C.unassigned.moreRows(2)}`);
  });

  it("이상 건과 링크오류가 함께 미상이면 이상 건이 먼저다", () => {
    const html = mail({
      input: base,
      unassigned: [finding(1, "이상대학")],
      unassignedLinks: [linkError(9, "링크대학", "")],
    }).html;
    expect(html).toContain(`<b>${C.unassigned.title(2)}</b>`);
    expect(html.indexOf(">이상대학</span>")).toBeLessThan(
      html.indexOf(">링크대학</span>"),
    );
  });
});

describe("adminRatioAuditMail — 링크오류 섹션", () => {
  it(`링크오류는 「serviceId │ 상태」로 상위 ${SUMMARY_TOP_N}건 — 제목에는 전체 건수`, () => {
    const errors = Array.from({ length: SUMMARY_TOP_N + 2 }, (_, i) => ({
      ...linkError(1001 + i, "", ""),
      status: i === 0 ? 0 : 404,
    }));
    const html = mail({ input: { ...base, linkErrors: errors } }).html;
    expect(html).toContain(`<b>${C.links.title(SUMMARY_TOP_N + 2)}</b>`);
    expect(html).toContain(">1001</span>");
    expect(html).toContain(`>${1000 + SUMMARY_TOP_N}</span>`);
    expect(html).not.toContain(`>${1001 + SUMMARY_TOP_N}</span>`);
    // 요청 자체가 실패하면 상태 0 — 그대로 적는다
    expect(html).toContain(">0</p>");
    expect(html).toContain(">404</p>");
  });

  it("링크오류가 없으면 섹션도 없다", () => {
    expect(mail({ input: base }).html).not.toContain(KV_TABLE);
  });
});

describe("adminRatioAuditMail — 판정 실패", () => {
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

  it("판정 실패가 있으면 '판정 못 함 N건'을 이유·다시 실행 안내와 함께 첫 섹션으로 적는다", () => {
    const html = htmlOf(sept4);
    expect(html).toContain(`<b>${C.judgeFailed.title(66)}</b>`);
    expect(lines(html)).toContain(C.judgeFailed.why);
    expect(html.indexOf(`<b>${C.judgeFailed.title(66)}</b>`)).toBeGreaterThan(
      html.indexOf(`>${C.title(116, 0, 0)}</h1>`),
    );
    expect(html).toContain(`>${C.judgeFailed.reason}</span>`);
    expect(lines(html)).toContain("판정 실패: claude 응답 없음");
  });

  it("이상 0건이어도 '이상 없음.'이 아니라 판정된 수 기준으로 적고, 건너뜀 줄은 없다", () => {
    const out = lines(htmlOf(sept4));
    expect(out).toContain(C.judgedNoFinding(50));
    expect(out).not.toContain(C.noFinding);
    expect(out).not.toContain(C.collectSkipped(66));
  });

  it("전량 판정 실패면 '판정된 0건 중'이 아니라 판정된 건이 없다고 적는다", () => {
    const out = lines(
      htmlOf({ ...base, scannedCount: 3, skipped: judgeSkips(3) }),
    );
    expect(out).toContain(C.nothingJudged);
    expect(out).not.toContain(C.judgedNoFinding(0));
  });

  it("수집 단계 건너뜀만 있으면 기존 문구 그대로다", () => {
    const html = htmlOf({
      ...base,
      skipped: [{ serviceId: 9, reason: "진입 실패", stage: "collect" }],
    });
    expect(lines(html)).toContain(C.noFinding);
    expect(lines(html)).toContain(C.collectSkipped(1));
    expect(html).not.toContain(C.judgeFailed.why);
  });

  it("둘 다 있으면 건너뜀은 수집 건수만 센다", () => {
    const out = lines(
      htmlOf({
        ...base,
        scannedCount: 20,
        skipped: [
          ...judgeSkips(3),
          { serviceId: 9, reason: "진입 실패", stage: "collect" },
          { serviceId: 10, reason: "진입 실패", stage: "collect" },
        ],
      }),
    );
    expect(out).toContain(C.judgeFailed.title(3));
    expect(out).toContain(C.collectSkipped(2));
    expect(out).not.toContain(C.collectSkipped(5));
    expect(out).toContain(C.judgedNoFinding(17));
  });

  it("stage 없는 옛 형태의 '판정 실패: …' 사유도 판정 실패로 본다", () => {
    const out = lines(
      htmlOf({
        ...base,
        scannedCount: 10,
        skipped: [{ serviceId: 1, reason: "판정 실패: 타임아웃" }],
      }),
    );
    expect(out).toContain(C.judgeFailed.title(1));
    expect(out).not.toContain(C.collectSkipped(1));
  });

  it("묶음이 여럿이면 가장 큰 사유 하나와 '외 사유 N종'을 적는다", () => {
    const html = htmlOf({
      ...base,
      scannedCount: 30,
      skipped: [
        ...judgeSkips(1, "판정 실패: 작은 사유"),
        ...judgeSkips(5, "판정 실패: 큰 사유"),
        ...judgeSkips(2, "판정 실패: 중간 사유"),
      ],
    });
    const out = lines(html);
    expect(out).toContain("판정 실패: 큰 사유");
    expect(html).not.toContain("작은 사유");
    expect(html).not.toContain("중간 사유");
    expect(out).toContain(`· ${C.judgeFailed.otherReasons(2)}`);
  });

  it("사유가 하나뿐이면 '외 사유'를 붙이지 않는다", () => {
    expect(text(htmlOf(sept4))).not.toContain(C.judgeFailed.otherReasons(0));
  });

  it("사유는 HTML 이스케이프한다", () => {
    const html = htmlOf({
      ...base,
      scannedCount: 5,
      skipped: judgeSkips(1, "판정 실패: <script>&</script>"),
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;&amp;&lt;/script&gt;");
  });

  it("이상이 있으면 noFinding 문구 없이 이상 표와 판정 못 함을 함께 낸다", () => {
    const html = htmlOf({
      ...base,
      scannedCount: 10,
      findings: [finding(1, "가대")],
      skipped: judgeSkips(2),
    });
    const out = lines(html);
    expect(out).toContain(C.judgeFailed.title(2));
    expect(html).toContain(KV_TABLE);
    expect(out).not.toContain(C.noFinding);
    expect(out).not.toContain(C.judgedNoFinding(8));
  });

  it("판정 실패가 없으면 판정 못 함 섹션이 없다", () => {
    const html = htmlOf(base);
    expect(html).not.toContain(C.judgeFailed.why);
    expect(lines(html)).toContain(C.noFinding);
  });

  it("페이지 점검(판정 없음)은 동작이 그대로다", () => {
    const html = mail({
      input: { ...base, kind: "page", scannedCount: 40 },
    }).html;
    expect(lines(html)).toContain(C.noFinding);
    expect(text(html)).not.toContain("판정");
  });
});

describe("adminRatioAuditMail — 실행 조건 줄", () => {
  const ID = "6f1c1f3e-2b7a-4c1e-9a55-3d2f0b8e4a11";
  const LINE = "조건: 2년제 · 수시 · 접수 마감 전 — 대상 3건";

  it("큰 제목 바로 아래에 조건 한 줄 — 발송 인원보다 먼저", () => {
    const html = mail({
      input: { ...base, condition: { requestId: ID, line: LINE } },
    }).html;
    const head = html.indexOf("</h1>");
    const cond = html.indexOf(`>${LINE}</p>`);
    expect(head).toBeGreaterThanOrEqual(0);
    expect(cond).toBeGreaterThan(head);
    expect(cond).toBeLessThan(html.indexOf(`>${C.sent(0)}</p>`));
  });

  it("조건 줄도 이스케이프", () => {
    const html = mail({
      input: { ...base, condition: { requestId: ID, line: "조건: <b>" } },
    }).html;
    expect(html).toContain("조건: &lt;b&gt;");
    expect(html).not.toContain("조건: <b>");
  });

  it("조건이 없으면 조건 줄이 없다", () => {
    expect(mail({ input: base }).html).not.toContain("조건:");
  });
});

describe("adminRatioAuditMail — 섹션 순서", () => {
  it("판정 못 함 → 발송 실패 → 담당 미상 → 링크오류", () => {
    const html = mail({
      input: {
        ...base,
        scannedCount: 10,
        findings: [finding(1, "가대")],
        linkErrors: [linkError(7, "나대", "")],
        skipped: [{ serviceId: 2, reason: "판정 실패: x", stage: "judge" }],
      },
      unassigned: [finding(1, "가대")],
      failed: [{ operatorName: "김지나", reason: "graph 500" }],
    }).html;
    const at = [
      html.indexOf(`<b>${C.judgeFailed.title(1)}</b>`),
      html.indexOf(`<b>${C.failed.title(1)}</b>`),
      html.indexOf(`<b>${C.unassigned.title(1)}</b>`),
      html.indexOf(`<b>${C.links.title(1)}</b>`),
    ];
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});
