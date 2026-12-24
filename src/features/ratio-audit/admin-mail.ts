import {
  renderReportMail,
  type KvRow,
  type ReportMail,
  type ReportSection,
} from "@/features/automations/report-mail/layout";
import type { RatioAuditIngest, RatioFinding, RatioLinkError } from "./schemas";
import { groupSkipped } from "./skipped";
import {
  FIELD_LABEL,
  SCHEDULE_LINES_MAX,
  SUMMARY_TOP_N,
  TYPE_LABEL,
  groupByField,
  summarizeRatioAudit,
} from "./summary";

/**
 * 경쟁률 점검 관리자 요약 메일 — 개인 발송으로 닿지 않은 것만 모은다.
 *
 * 담당 미상·발송 실패·링크오류·건너뜀은 아무에게도 가지 않으면 그대로 묻힌다. 발송 인원을
 * 함께 적어 "몇 명에게 나갔는지"를 실행자가 바로 확인할 수 있게 한다. 스케줄·페이지 점검이
 * 같은 틀을 쓴다(설계 D1). 담당자 1:1 Teams 메시지는 `summary.ts` 에 그대로 있다.
 *
 * 이상 건이 수십 개일 수 있어 상위 N건만 싣고 나머지는 건수로 줄인다 — 전체는
 * `ratio_audit_runs.payload` 에 남는다. 글은 맨 글로 넘긴다(escape 는 메일 틀이 한다).
 */

/** 관리자 요약 메일의 고정 글 — 윤문은 여기만 고친다. 문구 라벨(오픈전 내용·연도 …)은 summary.ts 의 표를 쓴다. */
export const RATIO_ADMIN_COPY = {
  /** 제목·작은 줄 — 자동화 화면 이름과 같다(#1339) */
  kind: { schedule: "경쟁률 스케줄 점검", page: "경쟁률 페이지 점검" },
  title: (scanned: number, findings: number, links: number) =>
    `순회 ${scanned} · 이상 ${findings} · 링크오류 ${links}`,
  sent: (n: number) => `개인 채팅 발송 ${n}명`,
  excluded: (n: number) => `예외 ${n}건 제외`,
  collectSkipped: (n: number) => `건너뜀 ${n}건`,
  noFinding: "이상 없음.",
  /** 순회 0건(전량 실패) — '이상 없음' 이 정상으로 오독되지 않게 */
  notScanned: "점검이 이뤄지지 않았습니다 — 순회 대상 0건.",
  /** 판정 못 한 건이 있으면 몇 건을 보고 한 말인지 밝힌다 */
  judgedNoFinding: (n: number) => `판정된 ${n}건 중 이상 없음.`,
  nothingJudged: "판정이 이뤄진 건이 없습니다.",
  /** 사람이 보낸 것으로 오해하면 회신이 온다 — 왜 받았는지 밝힌다 */
  notes: [
    "경쟁률 세팅에 운영자 확인이 필요한 건이 있을 때 자동으로 알려드립니다.",
    "데이터 기반으로 확인한 내용이니 업무에 참고해 주세요!",
  ],
  judgeFailed: {
    title: (n: number) => `판정 못 함 ${n}건`,
    why: "이 건들은 이상 여부를 모릅니다. 다시 실행해 주세요.",
    reason: "사유",
    otherReasons: (n: number) => `외 사유 ${n}종`,
  },
  failed: {
    title: (n: number) => `발송 실패 ${n}명`,
  },
  unassigned: {
    title: (n: number) => `담당 미상 ${n}건`,
    why: "담당자를 확인해 직접 전달해야 합니다.",
    /** 같은 serviceId 도 1차/2차가 별도 설정 페이지다(홍익대 1172089) */
    serviceSeq: (service: string, seq: number) => `${service} · ${seq}차`,
    operator: (name: string) => `담당 ${name}`,
    /** Moa 에 박힌 스케줄 세팅 원문 첫 줄 — claude 요약(expect)이 아니라 세팅 화면과 대조할 글 */
    schedule: (line: string) => `경쟁률 세팅: ${line}`,
    moreLines: (n: number) => `외 ${n}줄`,
    moreRows: (n: number) => `외 ${n}건`,
  },
  links: {
    title: (n: number) => `링크오류 ${n}건`,
  },
  /** 이름이 빈 칸 — 빈칸으로 두면 앞 줄에 이어진 것처럼 읽힌다 */
  empty: "—",
} as const;

const C = RATIO_ADMIN_COPY;

export type AdminRatioAuditArgs = {
  input: RatioAuditIngest;
  unassigned: RatioFinding[];
  /** 페이지 점검에서 담당자를 못 찾은 링크오류 */
  unassignedLinks?: RatioLinkError[];
  sentCount: number;
  /** 예외 등록으로 발송에서 제외한 건수 */
  excludedCount?: number;
  failed: { operatorName: string; reason: string }[];
};

type Summary = ReturnType<typeof summarizeRatioAudit>;

export function adminRatioAuditMail(
  args: AdminRatioAuditArgs,
  now: Date,
): ReportMail {
  const s = summarizeRatioAudit(args.input);
  const kind = C.kind[args.input.kind];
  const title = C.title(s.scannedCount, s.findingCount, s.linkErrorCount);
  return renderReportMail(
    {
      subject: kind,
      // 판정 못 한 건은 '이상 없음'이 아니라 '모름'이다 — 목록에서 '이상 0' 보다 먼저 보이게(run-message 와 같은 원칙).
      preheader:
        s.judgeFailedCount > 0
          ? `${C.judgeFailed.title(s.judgeFailedCount)} · ${title}`
          : title,
      kind,
      title,
      lines: heroLines(args, s).map((text) => ({ text })),
      notes: [...C.notes],
      sections: [
        ...judgeFailedSection(args.input, s.judgeFailedCount),
        ...failedSection(args.failed),
        ...unassignedSection(args.unassigned, args.unassignedLinks ?? []),
        ...linksSection(args.input.linkErrors),
      ],
    },
    now,
  );
}

/** 머리 줄 — 조건(이상이 0건이어도 어떤 조건으로 돌렸는지) · 발송 인원 · 건너뜀 · 이상 없을 때 문장 */
function heroLines(args: AdminRatioAuditArgs, s: Summary): string[] {
  // 예외로 걸러진 건은 '조용히 사라진 것'이 아니라는 걸 실행자가 알아야 한다.
  const dispatch =
    C.sent(args.sentCount) +
    (args.excludedCount ? ` · ${C.excluded(args.excludedCount)}` : "");
  return [
    ...(args.input.condition ? [args.input.condition.line] : []),
    dispatch,
    // 판정 실패는 섹션이 따로 말한다 — 수집 단계 건너뜀만 센다.
    ...(s.collectSkippedCount ? [C.collectSkipped(s.collectSkippedCount)] : []),
    ...noFindingLine(s),
  ];
}

function noFindingLine(s: Summary): string[] {
  if (s.findingCount > 0 || s.linkErrorCount > 0) return [];
  if (s.judgeFailedCount > 0) {
    const judged = Math.max(0, s.scannedCount - s.judgeFailedCount);
    return [judged === 0 ? C.nothingJudged : C.judgedNoFinding(judged)];
  }
  return [s.scannedCount === 0 ? C.notScanned : C.noFinding];
}

/** 판정 못 함 — 대표 사유는 가장 큰 묶음, 나머지는 종류 수로 줄인다. */
function judgeFailedSection(
  input: RatioAuditIngest,
  count: number,
): ReportSection[] {
  if (count === 0) return [];
  const groups = groupSkipped(input.skipped).filter((g) => g.stage === "judge");
  const top = groups.reduce((a, b) =>
    b.serviceIds.length > a.serviceIds.length ? b : a,
  );
  const rest = groups.length - 1;
  return [
    {
      title: C.judgeFailed.title(count),
      why: C.judgeFailed.why,
      rows: [
        {
          label: C.judgeFailed.reason,
          values: [
            top.reason,
            ...(rest > 0 ? [`\t${C.judgeFailed.otherReasons(rest)}`] : []),
          ],
        },
      ],
    },
  ];
}

function failedSection(failed: AdminRatioAuditArgs["failed"]): ReportSection[] {
  if (failed.length === 0) return [];
  return [
    {
      title: C.failed.title(failed.length),
      rows: failed.map((f) => ({ label: f.operatorName, values: [f.reason] })),
    },
  ];
}

/** 담당 미상 — 이상 건 다음 링크오류, 각각 상위 N건 */
function unassignedSection(
  findings: RatioFinding[],
  links: RatioLinkError[],
): ReportSection[] {
  const count = findings.length + links.length;
  if (count === 0) return [];
  return [
    {
      title: C.unassigned.title(count),
      why: C.unassigned.why,
      rows: [...topRows(findings, findingRow), ...topRows(links, linkRow)],
    },
  ];
}

/** 링크오류 — serviceId 와 상태만, 상위 N건(제목에 전체 건수) */
function linksSection(errors: RatioLinkError[]): ReportSection[] {
  if (errors.length === 0) return [];
  return [
    {
      title: C.links.title(errors.length),
      rows: errors.slice(0, SUMMARY_TOP_N).map((e) => ({
        label: String(e.serviceId),
        values: [String(e.status)],
      })),
    },
  ];
}

/** 상위 N건 + 넘친 건수 줄(항목 칸 없이 값 칸에) */
function topRows<T>(items: T[], row: (item: T) => KvRow): KvRow[] {
  const shown = items.slice(0, SUMMARY_TOP_N);
  const rest = items.length - shown.length;
  return [
    ...shown.map(row),
    ...(rest > 0
      ? [{ label: "", values: [`\t${C.unassigned.moreRows(rest)}`] }]
      : []),
  ];
}

const orEmpty = (s: string) => s || C.empty;

function findingRow(f: RatioFinding): KvRow {
  return {
    label: f.universityName,
    values: [
      C.unassigned.serviceSeq(orEmpty(f.serviceName), f.seq),
      C.unassigned.operator(orEmpty(f.operatorName)),
      ...findingLines(f),
    ],
  };
}

/**
 * 이상 내용 — 스케줄 미설정(대조할 세팅이 없다)이 먼저, 이어서 세팅 원문, 그 아래 어긋난 문구.
 * 같은 문구의 같은 종류 이상은 한 줄로 모은다.
 */
function findingLines(f: RatioFinding): string[] {
  const standalone = f.items.filter((i) => i.field === "schedule");
  const compared = f.items.filter((i) => i.field !== "schedule");
  return [
    ...standalone.map(
      (i) => `${TYPE_LABEL[i.type] ?? i.type}: ${i.found} → ${i.expect}`,
    ),
    ...scheduleLines(f.scheduleLines),
    ...groupByField(compared).map(
      (g) =>
        `${FIELD_LABEL[g.field] ?? g.field}(${TYPE_LABEL[g.type] ?? g.type}): ` +
        g.founds.join(" / "),
    ),
  ];
}

/** 세팅 원문 — 첫 줄은 값 줄, 나머지는 들인 줄로 상한까지. 하루 단위로 쪼개져 오면 칸이 터진다. */
function scheduleLines(lines: string[]): string[] {
  if (lines.length === 0) return [];
  const shown = lines.slice(0, SCHEDULE_LINES_MAX);
  const rest = lines.length - shown.length;
  const [head, ...tail] = shown;
  return [
    C.unassigned.schedule(head),
    ...tail.map((line) => `\t${line}`),
    ...(rest > 0 ? [`\t${C.unassigned.moreLines(rest)}`] : []),
  ];
}

/** 링크오류 — 상태코드만으로는 고칠 수 없어 대학·서비스·실제 주소를 함께 낸다. */
function linkRow(e: RatioLinkError): KvRow {
  return {
    label: orEmpty(e.universityName),
    values: [
      orEmpty(e.serviceName),
      C.unassigned.operator(orEmpty(e.operatorName)),
      `${e.status} · ${e.url}`,
    ],
  };
}
