import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSalesTeam } from "@/features/auth/operators";
import {
  ensureOneOnOneChat,
  sendTeamsChatMessage,
} from "@/lib/microsoft/teams";
import {
  sendReportMail,
  type ReportSendResult,
} from "@/features/automations/report-send";
import type {
  RatioAuditIngest,
  RatioFinding,
  RatioLinkError,
} from "./schemas";
import { isExcluded, loadRatioAuditExceptions } from "./exceptions";
import { adminRatioAuditMail, type AdminRatioAuditArgs } from "./admin-mail";
import {
  buildOperatorPageCheckHtml,
  buildOperatorRatioAuditHtml,
  groupFindingsByOperator,
  groupLinkErrorsByOperator,
} from "./summary";

/**
 * 점검 결과 발송 — 담당 운영자 개인 1:1 채팅으로 본인 담당 건만 보낸다.
 *
 * 그룹방 일괄 발송은 "내 건이 뭔지" 각자 찾아야 해서 아무도 안 고친다. 대신
 * 담당자에게 직접 보내되, 닿지 않은 것(담당 미상·발송 실패·링크오류·건너뜀)은
 * 관리자 요약 메일로 모아 알린다 — 조용히 묻히는 경로를 만들지 않는다.
 *
 * 1:1 채팅 발신자는 팀 브리핑과 같은 계정(위임 토큰 보유 운영자)이다. 관리자 요약은
 * 자동화 보고 메일(`sendReportMail` — 보내는 사람 = 받는 사람 = `reportSender()`)로 간다.
 */

// 팀 브리핑과 동일 발신 계정 (team-briefing.ts BRIEFING_SENDER_DEFAULT).
const SENDER_DEFAULT = "ys1114@jinhakapply.com";
/** 관리자 요약을 DRY RUN 으로 안 보냈을 때 남기는 사정 — 응답의 notifyError 로 나간다. */
const ADMIN_MAIL_DRY_RUN =
  "AUTOMATION_REPORT_DRY_RUN — 관리자 요약 메일을 보내지 않았습니다";

export type RatioDispatchResult = {
  /** 개인 채팅 발송에 성공한 운영자 수 */
  sent: number;
  failed: { operatorName: string; reason: string }[];
  /** 담당 미상 + operators 미매칭 이상 건수 */
  unassignedCount: number;
  /** 예외 등록으로 발송에서 제외한 건수 */
  excludedCount: number;
  /** 관리자 요약 메일을 보냈는지 — 실패·DRY RUN 이면 false 이고 사정은 adminError */
  adminNotified: boolean;
  adminError?: string;
};

function sender(): string {
  return (
    process.env.TEAMS_RATIO_AUDIT_SENDER ||
    process.env.TEAMS_BRIEFING_SENDER ||
    SENDER_DEFAULT
  );
}

/**
 * 운영자 이름 → 메일. Moa 표기(closing_services.operator_name)와 대조한다.
 * 영업팀은 뺀다 — 영업자는 사고보고 메일만 받는다(2026-11-24).
 */
async function operatorEmails(): Promise<Map<string, string>> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("operators")
    .select("name, email, team");
  if (error)
    throw new Error(`[ratio-audit] 운영자 조회 실패: ${error.message}`);
  return new Map(
    (data ?? [])
      .filter((r) => r.name && r.email && !isSalesTeam(r.team))
      .map((r) => [r.name as string, r.email as string]),
  );
}

function reasonOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * 관리자 요약 렌더 + 발송 — 렌더가 던져도 결과로 돌려준다. 렌더가 보호 밖이면 렌더 오류 하나가
 * 이미 끝난 개인 발송 결과(sent·failed)까지 묻는다(옛 Teams 발송도 렌더가 try 안이었다).
 */
async function sendAdminSummary(
  args: AdminRatioAuditArgs,
): Promise<ReportSendResult> {
  try {
    return await sendReportMail(adminRatioAuditMail(args, new Date()));
  } catch (e) {
    return { sent: false, error: reasonOf(e) };
  }
}

export async function dispatchRatioAudit(
  input: RatioAuditIngest,
): Promise<RatioDispatchResult> {
  const nothingToReport =
    input.findings.length === 0 &&
    input.linkErrors.length === 0 &&
    input.skipped.length === 0;
  if (nothingToReport) {
    return {
      sent: 0,
      failed: [],
      unassignedCount: 0,
      excludedCount: 0,
      adminNotified: false,
    };
  }

  const from = sender();
  const emails = await operatorEmails();
  const isPage = input.kind === "page";

  // 합의된 정상(예: 마감 후 수동 공개)은 발송에서 뺀다 — 판정 결과에는 남아 있다.
  const exceptions = await loadRatioAuditExceptions();
  const findings = input.findings.filter(
    (f) => !isExcluded(exceptions, f.serviceId, f.seq),
  );
  const linkErrors = input.linkErrors.filter(
    (e) => !isExcluded(exceptions, e.serviceId, 1),
  );
  const excludedCount =
    input.findings.length -
    findings.length +
    (input.linkErrors.length - linkErrors.length);

  // 점검 종류에 따라 '담당자에게 보낼 것'이 다르다 — 스케줄은 이상 건, 페이지는 링크오류.
  const groups: { operatorName: string; html: string }[] = isPage
    ? groupLinkErrorsByOperator(linkErrors).map((g) => ({
        operatorName: g.operatorName,
        html: buildOperatorPageCheckHtml({
          operatorName: g.operatorName,
          linkErrors: g.linkErrors,
        }),
      }))
    : groupFindingsByOperator(findings).map((g) => ({
        operatorName: g.operatorName,
        html: buildOperatorRatioAuditHtml({
          operatorName: g.operatorName,
          findings: g.findings,
        }),
      }));

  const failed: RatioDispatchResult["failed"] = [];
  const unassigned: RatioFinding[] = [];
  const unassignedLinks: RatioLinkError[] = [];
  let sent = 0;

  // 순차 발송 — 대상이 20명 내외라 병렬로 Graph 스로틀을 살 이유가 없다.
  for (const group of groups) {
    const email = emails.get(group.operatorName);
    if (!email) {
      if (isPage) {
        unassignedLinks.push(
          ...linkErrors.filter((e) => e.operatorName === group.operatorName),
        );
      } else {
        unassigned.push(
          ...findings.filter((f) => f.operatorName === group.operatorName),
        );
      }
      continue;
    }
    try {
      const chatId = await ensureOneOnOneChat({
        operatorEmail: from,
        targetEmail: email,
      });
      await sendTeamsChatMessage({
        operatorEmail: from,
        chatId,
        html: group.html,
      });
      sent += 1;
    } catch (e) {
      // 한 명이 실패해도 나머지는 계속 보낸다. 실패는 관리자 메시지로 드러낸다.
      failed.push({ operatorName: group.operatorName, reason: reasonOf(e) });
    }
  }

  const unassignedTotal = unassigned.length + unassignedLinks.length;
  // 던지지 않는다 — 실패·DRY RUN 은 결과로만 돌아온다(보고는 관측용이라 개인 발송 결과를 뒤집지 않는다).
  const mail = await sendAdminSummary({
    input,
    unassigned,
    unassignedLinks,
    sentCount: sent,
    excludedCount,
    failed,
  });
  const adminError = mail.dryRun ? ADMIN_MAIL_DRY_RUN : mail.error;
  return {
    sent,
    failed,
    unassignedCount: unassignedTotal,
    excludedCount,
    adminNotified: mail.sent,
    ...(adminError ? { adminError } : {}),
  };
}
