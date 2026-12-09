"use server";

import { getCurrentOperator } from "@/features/auth/queries";
import {
  getIncidentReportByIncidentId,
  listRecipientCandidates,
  resolveApprovalChain,
  type ApprovalChain,
} from "./queries";
import type { IncidentReportRow } from "./schemas";
import { currentApproverEmail } from "./approval-flow";

export type IncidentReportBundle = {
  report: IncidentReportRow | null;
  recipients: Awaited<ReturnType<typeof listRecipientCandidates>>;
  approvalChain: ApprovalChain | null;
  /** 현재 사용자가 **지금 단계**의 승인자인지 — 팀장 대기는 팀장, 부장 대기는 부장(승인/반려 가드) */
  isApprover: boolean;
  /** 현재 사용자가 결재선의 팀장·부장인지 (승인 취소 가드) */
  isSigner: boolean;
  /** 현재 사용자가 발송 가능한지 (작성자 또는 admin) */
  canSend: boolean;
  /** 현재 사용자가 admin인지 (발송 취소 가드) */
  isAdmin: boolean;
};

const EMPTY_BUNDLE: IncidentReportBundle = {
  report: null,
  recipients: [],
  approvalChain: null,
  isApprover: false,
  isSigner: false,
  canSend: false,
  isAdmin: false,
};

/**
 * 사고 인스펙터 경위서 탭에서 lazy 로드하는 번들.
 * 연결 경위서 + 발송 수신 후보 + 결재선을 한 번에 가져온다.
 */
export async function getIncidentReportBundle(
  incidentId: string,
): Promise<IncidentReportBundle> {
  const me = await getCurrentOperator();
  if (!me) return EMPTY_BUNDLE;

  const report = await getIncidentReportByIncidentId(incidentId);
  if (!report) return EMPTY_BUNDLE;

  const [recipients, approvalChain] = await Promise.all([
    listRecipientCandidates(report.recipient_university),
    resolveApprovalChain(report.author_email).catch(() => null),
  ]);

  const isApprover = !!me.email && currentApproverEmail(report) === me.email;
  const isSigner =
    !!me.email &&
    (report.approver_email === me.email || report.director_email === me.email);
  const isAdmin = me.permission === "admin";
  const canSend = report.author_email === me.email || isAdmin;

  return {
    report,
    recipients,
    approvalChain,
    isApprover,
    isSigner,
    canSend,
    isAdmin,
  };
}
