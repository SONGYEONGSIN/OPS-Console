import type {
  RatioAuditIngest,
  RatioFinding,
  RatioFindingItem,
  RatioLinkError,
} from "./schemas";
import { groupSkipped, skippedStage } from "./skipped";

/**
 * 점검 결과 집계 + Teams 메시지 HTML 조립 (순수 함수).
 *
 * 이상 건이 수십 개일 수 있어 메시지에는 상위 N건만 넣고 나머지는 건수로 줄인다.
 * 전체 상세는 ratio_audit_runs.payload 에 남는다.
 */

export const SUMMARY_TOP_N = 10;

const FIELD_LABEL: Record<string, string> = {
  pre_open: "오픈전 내용",
  top: "상단 내용",
  schedule: "스케줄",
};

const TYPE_LABEL: Record<string, string> = {
  year: "연도",
  schedule: "일정",
  missing_schedule: "스케줄 미설정",
};

export function summarizeRatioAudit(input: RatioAuditIngest): {
  scannedCount: number;
  findingCount: number;
  linkErrorCount: number;
  /** 판정 단계에서 빠진 건 — 이 건수만큼은 '이상 없음'이 아니라 '모름'이다. */
  judgeFailedCount: number;
  /** 수집 단계에서 빠진 건 — 판정 실패와 같은 사실을 두 번 말하지 않으려 따로 센다. */
  collectSkippedCount: number;
  status: "ok" | "partial";
} {
  const judgeFailedCount = input.skipped.filter(
    (k) => skippedStage(k) === "judge",
  ).length;
  return {
    scannedCount: input.scannedCount,
    findingCount: input.findings.length,
    linkErrorCount: input.linkErrors.length,
    judgeFailedCount,
    collectSkippedCount: input.skipped.length - judgeFailedCount,
    status: input.skipped.length > 0 ? "partial" : "ok",
  };
}

/** Teams 메시지는 HTML로 전송되므로 문구·인용문을 그대로 넣지 않는다. */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 스케줄이 하루 단위로 쪼개져 오면 셀이 터지므로 표에 싣는 줄 수를 묶는다. */
export const SCHEDULE_LINES_MAX = 5;

/**
 * 기준선 — Moa에 실제로 박혀 있는 스케줄 세팅 원문.
 *
 * claude가 요약한 기대값(items[].expect)을 쓰면 '무엇으로 고쳐야 하는지'가
 * 판정자의 말로 바뀐다. 담당자가 세팅 화면과 그대로 대조할 수 있게 원문을 싣는다.
 */
function scheduleBlock(lines: string[]): string {
  if (lines.length === 0) return "";
  const shown = lines.slice(0, SCHEDULE_LINES_MAX);
  const rest = lines.length - shown.length;
  const [head, ...tail] = shown;
  return [
    `<b>경쟁률 세팅</b>: ${escapeHtml(head)}`,
    ...tail.map((line) => `&nbsp;&nbsp;${escapeHtml(line)}`),
    ...(rest > 0 ? [`&nbsp;&nbsp;외 ${rest}줄`] : []),
  ].join("<br>");
}

type FieldGroup = {
  key: string;
  field: string;
  type: string;
  founds: string[];
};

/** 같은 문구의 같은 종류 이상은 한 줄로 모은다(한국체육대: 문구별 2건씩). */
function groupByField(items: RatioFindingItem[]): FieldGroup[] {
  return items.reduce<FieldGroup[]>((groups, item) => {
    const key = `${item.field} ${item.type}`;
    return groups.some((g) => g.key === key)
      ? groups.map((g) =>
          g.key === key ? { ...g, founds: [...g.founds, item.found] } : g,
        )
      : [
          ...groups,
          { key, field: item.field, type: item.type, founds: [item.found] },
        ];
  }, []);
}

function fieldLabel(group: FieldGroup): string {
  return (
    `&nbsp;└ ${FIELD_LABEL[group.field] ?? group.field}` +
    `(${TYPE_LABEL[group.type] ?? group.type}): ` +
    group.founds.map(escapeHtml).join(" / ")
  );
}

/** 스케줄 자체가 없으면 대조할 '경쟁률 세팅'이 없어 세팅/문구 2단으로 쓰지 않는다. */
function scheduleItemLabel(item: RatioFindingItem): string {
  return (
    `<b>${TYPE_LABEL[item.type] ?? item.type}</b>: ` +
    `${escapeHtml(item.found)} → ${escapeHtml(item.expect)}`
  );
}

function itemsLabel(finding: RatioFinding): string {
  // 스케줄 미설정이 연도·일정 불일치보다 심각해 위에 둔다(schemas.ts 주석 참조).
  const standalone = finding.items.filter((i) => i.field === "schedule");
  const compared = finding.items.filter((i) => i.field !== "schedule");
  const block = [
    scheduleBlock(finding.scheduleLines),
    ...groupByField(compared).map(fieldLabel),
  ]
    .filter(Boolean)
    .join("<br>");
  return [...standalone.map(scheduleItemLabel), block]
    .filter(Boolean)
    .join("<br><br>");
}

/** 순회 0건(전량 실패)이면 "이상 없음"이 정상으로 오독되지 않도록 별도 문구를 쓴다. */
function noFindingText(scannedCount: number): string {
  return scannedCount === 0
    ? "<p>점검이 이뤄지지 않았습니다 — 순회 대상 0건.</p>"
    : "<p>이상 없음.</p>";
}

/**
 * 판정 못 한 건이 있으면 '이상 없음'이 아니라 몇 건을 보고 한 말인지 밝힌다.
 * 판정된 건이 하나도 없으면 '0건 중 이상 없음'이 아니라 그 사실을 적는다.
 */
function judgedNoFindingText(judgedCount: number): string {
  return judgedCount === 0
    ? "<p>판정이 이뤄진 건이 없습니다.</p>"
    : `<p>판정된 ${judgedCount}건 중 이상 없음.</p>`;
}

/** 판정 실패 단락 — 대표 사유는 가장 큰 묶음, 나머지는 종류 수로 줄인다. */
function judgeFailedBlock(input: RatioAuditIngest, failedCount: number): string {
  if (failedCount === 0) return "";
  const groups = groupSkipped(input.skipped).filter((g) => g.stage === "judge");
  const top = groups.reduce((a, b) =>
    b.serviceIds.length > a.serviceIds.length ? b : a,
  );
  const rest = groups.length - 1;
  const reason =
    `사유: ${escapeHtml(top.reason)}` + (rest > 0 ? ` 외 사유 ${rest}종` : "");
  return (
    `<p><b>판정 못 함 ${failedCount}건 — 이 건들은 이상 여부를 모릅니다. ` +
    `다시 실행해 주세요.</b><br>${reason}</p>`
  );
}

const BRAND_PREFIX = "<b>[운영부 상황실]</b>";
const SCHEDULE_TITLE = `${BRAND_PREFIX} 경쟁률 스케줄 점검`;
const PAGE_TITLE = `${BRAND_PREFIX} 경쟁률 페이지 점검`;

/**
 * 이상 건 표.
 *
 * 담당 열은 관리자 취합에만 넣는다 — 본인에게 보내는 메시지에서 '담당: 본인'은
 * 한 칸을 통째로 낭비한다.
 *
 * 같은 serviceId라도 1차/2차 설정이 별도 페이지라 seq 없이는 어느 쪽을 고쳐야
 * 하는지 알 수 없다(홍익대 1172089 재현) — 열은 늘리지 않고 서비스명 옆에 붙인다.
 */
function findingsTable(
  findings: RatioFinding[],
  opts: { withOperator: boolean },
): string {
  if (findings.length === 0) return "";
  const shown = findings.slice(0, SUMMARY_TOP_N);
  const rest = findings.length - shown.length;
  const rows = shown
    .map(
      (f) =>
        `<tr><td>${escapeHtml(f.universityName)}</td>` +
        `<td>${escapeHtml(f.serviceName)} · ${f.seq}차</td>` +
        (opts.withOperator ? `<td>${escapeHtml(f.operatorName)}</td>` : "") +
        `<td>${itemsLabel(f)}</td></tr>`,
    )
    .join("");
  const head =
    `<tr><th>대학</th><th>서비스</th>` +
    (opts.withOperator ? `<th>담당</th>` : "") +
    `<th>내용</th></tr>`;
  const more = rest > 0 ? `<p>외 ${rest}건</p>` : "";
  return `<table border="1" cellpadding="4">${head}${rows}</table>${more}`;
}

/**
 * 메시지 공통 안내 — 왜 이 알림을 받았는지를 밝힌다.
 *
 * 사람이 보낸 것으로 오해하면 회신이 온다.
 * 이미지는 넣지 않는다 — Teams 채팅 본문의 이미지는 크기·위치를 지정해도 블록으로
 * 떨어져 글자 옆에 서지 않는다(96/40/28px × 문장중간·인용블록·문단맨앞 라이브 확인).
 */
function footerHtml(): string {
  return (
    `<blockquote><p>경쟁률 세팅에 운영자 확인이 필요한 건이 있을 때 ` +
    `자동으로 알려드려요.<br>` +
    `데이터 기반으로 확인한 내용이니 업무에 참고해 주세요!</p></blockquote>`
  );
}

export type OperatorFindingGroup = {
  operatorName: string;
  findings: RatioFinding[];
};

/** 담당자별로 묶는다. 이름이 비어도 그룹을 만든다 — 조용히 사라지면 안 된다. */
export function groupFindingsByOperator(
  findings: RatioFinding[],
): OperatorFindingGroup[] {
  return findings.reduce<OperatorFindingGroup[]>((groups, f) => {
    const name = f.operatorName;
    return groups.some((g) => g.operatorName === name)
      ? groups.map((g) =>
          g.operatorName === name
            ? { ...g, findings: [...g.findings, f] }
            : g,
        )
      : [...groups, { operatorName: name, findings: [f] }];
  }, []);
}

/** 담당 운영자 1:1 채팅으로 보내는 메시지 — 본인 담당 건만 담는다. */
export function buildOperatorRatioAuditHtml(args: {
  operatorName: string;
  findings: RatioFinding[];
}): string {
  const header =
    `<p>${SCHEDULE_TITLE} — ${escapeHtml(args.operatorName)}님 담당 ` +
    `${args.findings.length}건</p>`;
  return (
    `${header}${findingsTable(args.findings, { withOperator: false })}` +
    footerHtml()
  );
}

/**
 * 링크 상태 표 — 페이지 점검 결과.
 *
 * 상태코드만 있으면 어느 대학인지 알 수 없어 고칠 수 없다. 대학·서비스와 실제 주소를
 * 함께 낸다(주소는 눌러서 바로 확인할 수 있어야 한다).
 */
function linkErrorsTable(
  errors: RatioLinkError[],
  opts: { withOperator: boolean },
): string {
  if (errors.length === 0) return "";
  const shown = errors.slice(0, SUMMARY_TOP_N);
  const rest = errors.length - shown.length;
  const rows = shown
    .map(
      (e) =>
        `<tr><td>${escapeHtml(e.universityName)}</td>` +
        `<td>${escapeHtml(e.serviceName)}</td>` +
        (opts.withOperator ? `<td>${escapeHtml(e.operatorName)}</td>` : "") +
        `<td>${e.status}</td>` +
        `<td>${escapeHtml(e.url)}</td></tr>`,
    )
    .join("");
  const head =
    `<tr><th>대학</th><th>서비스</th>` +
    (opts.withOperator ? `<th>담당</th>` : "") +
    `<th>상태</th><th>주소</th></tr>`;
  const more = rest > 0 ? `<p>외 ${rest}건</p>` : "";
  return `<table border="1" cellpadding="4">${head}${rows}</table>${more}`;
}

export type OperatorLinkErrorGroup = {
  operatorName: string;
  linkErrors: RatioLinkError[];
};

/** 링크오류를 담당자별로 묶는다. 이름이 비어도 그룹을 만든다. */
export function groupLinkErrorsByOperator(
  errors: RatioLinkError[],
): OperatorLinkErrorGroup[] {
  return errors.reduce<OperatorLinkErrorGroup[]>((groups, e) => {
    const name = e.operatorName;
    return groups.some((g) => g.operatorName === name)
      ? groups.map((g) =>
          g.operatorName === name
            ? { ...g, linkErrors: [...g.linkErrors, e] }
            : g,
        )
      : [...groups, { operatorName: name, linkErrors: [e] }];
  }, []);
}

/** 담당 운영자 1:1 채팅으로 보내는 페이지 점검 메시지. */
export function buildOperatorPageCheckHtml(args: {
  operatorName: string;
  linkErrors: RatioLinkError[];
}): string {
  const header =
    `<p>${PAGE_TITLE} — ${escapeHtml(args.operatorName)}님 담당 ` +
    `${args.linkErrors.length}건</p>`;
  return (
    `${header}${linkErrorsTable(args.linkErrors, { withOperator: false })}` +
    footerHtml()
  );
}

/**
 * 관리자 취합 메시지 — 개인 발송으로 닿지 않은 것만 모은다.
 *
 * 담당 미상·발송 실패·링크오류·건너뜀은 아무에게도 가지 않으면 그대로 묻힌다.
 * 발송 인원을 함께 적어 "몇 명에게 나갔는지"를 실행자가 바로 확인할 수 있게 한다.
 */
export function buildAdminRatioAuditHtml(args: {
  input: RatioAuditIngest;
  unassigned: RatioFinding[];
  /** 페이지 점검에서 담당자를 못 찾은 링크오류 */
  unassignedLinks?: RatioLinkError[];
  sentCount: number;
  /** 예외 등록으로 발송에서 제외한 건수 */
  excludedCount?: number;
  failed: { operatorName: string; reason: string }[];
}): string {
  const s = summarizeRatioAudit(args.input);
  const isPage = args.input.kind === "page";
  const title = isPage ? PAGE_TITLE : SCHEDULE_TITLE;
  const header =
    `<p>${title} — ` +
    `순회 ${s.scannedCount} / 이상 ${s.findingCount} / 링크오류 ${s.linkErrorCount}</p>`;
  // 이상이 0건이어도 어떤 조건으로 돌렸는지 보이도록 제목 바로 아래에 둔다.
  const conditionHtml = args.input.condition
    ? `<p>${escapeHtml(args.input.condition.line)}</p>`
    : "";

  const failedText = args.failed.length
    ? ` · 발송 실패 ${args.failed.length}명 — ` +
      args.failed
        .map((f) => `${escapeHtml(f.operatorName)}(${escapeHtml(f.reason)})`)
        .join(", ")
    : "";
  // 예외로 걸러진 건은 '조용히 사라진 것'이 아니라는 걸 실행자가 알아야 한다.
  const excludedText = args.excludedCount
    ? ` · 예외 ${args.excludedCount}건 제외`
    : "";
  const dispatch = `<p>개인 채팅 발송 ${args.sentCount}명${excludedText}${failedText}</p>`;

  const unassignedLinks = args.unassignedLinks ?? [];
  const unassignedCount = args.unassigned.length + unassignedLinks.length;
  const unassigned = unassignedCount
    ? `<p>담당 미상 ${unassignedCount}건 — 담당자를 확인해 직접 전달해야 합니다.</p>` +
      findingsTable(args.unassigned, { withOperator: true }) +
      linkErrorsTable(unassignedLinks, { withOperator: true })
    : "";

  const links = args.input.linkErrors.length
    ? `<p>링크오류 ${args.input.linkErrors.length}건 — ` +
      args.input.linkErrors
        .slice(0, SUMMARY_TOP_N)
        .map((e) => `${e.serviceId}(${e.status})`)
        .join(", ") +
      `</p>`
    : "";
  // 판정 실패는 위 단락이 이미 말했다 — 수집 단계 건너뜀만 센다.
  const skipped = s.collectSkippedCount
    ? `<p>건너뜀 ${s.collectSkippedCount}건</p>`
    : "";
  const judgeFailed = judgeFailedBlock(args.input, s.judgeFailedCount);
  const noFinding =
    s.findingCount === 0 && s.linkErrorCount === 0
      ? s.judgeFailedCount > 0
        ? judgedNoFindingText(
            Math.max(0, s.scannedCount - s.judgeFailedCount),
          )
        : noFindingText(s.scannedCount)
      : "";

  return (
    `${header}${conditionHtml}${judgeFailed}${dispatch}${unassigned}${noFinding}${links}${skipped}` +
    footerHtml()
  );
}
