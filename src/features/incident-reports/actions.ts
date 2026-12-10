"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentOperator } from "@/features/auth/queries";
import { logActivity } from "@/features/worklog/log";
import { resolveApprovalChain, type ApprovalChain } from "./queries";
import { defaultApology } from "./apology";
import { canCreateReport, canEditReport } from "./permissions";
import { currentApproverEmail, statusAfterTeamApproval } from "./approval-flow";
import { sendApprovalNotice, type ApprovalNoticeKind } from "./approval-notify";
import {
  assignDocNumber,
  releaseDocNumber,
  type RegisterInput,
} from "./sharepoint-register";
import { getIncidentById } from "@/features/incidents/queries";
import {
  incidentReportCreateSchema,
  incidentReportUpdateSchema,
  type IncidentReportRow,
} from "./schemas";

export type ReportActionResult =
  | { ok: true; row: IncidentReportRow }
  | { ok: false; error: string };

const AUTH_ERROR = "로그인이 필요합니다.";
const PATH = "/dashboard/incident-reports";
const NO_APPROVER_ERROR =
  "결재선의 팀장을 찾지 못했습니다. 관리자에게 문의해 주세요.";
const CHAIN_LOAD_ERROR =
  "결재선을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.";
const EDITABLE_STATUSES = ["draft", "rejected"];
const NOT_EDITABLE_ERROR = "작성 중이거나 반려된 경위서만 고칠 수 있습니다.";

/** 결재선 → 저장 칼럼(approver_*=팀장, director_*=부장, ceo_*=본부장). 생성·제출 공용. */
function chainColumns(chain: ApprovalChain | null) {
  return {
    approver_name: chain?.approver?.name ?? null,
    approver_email: chain?.approver?.email ?? null,
    approver_role: chain?.approver?.role ?? null,
    director_name: chain?.director?.name ?? null,
    director_email: chain?.director?.email ?? null,
    director_role: chain?.director?.role ?? null,
    ceo_name: chain?.ceo?.name ?? null,
    ceo_role: chain?.ceo?.role ?? null,
  };
}

export async function createIncidentReport(
  input: unknown,
): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const parsed = incidentReportCreateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "invalid" };
  }

  const supabase = await createClient();
  // 생성은 admin client 라 RLS 가 없다 — 사고 등록과 같은 기준(활성 + admin·member)을 여기서 본다.
  const { data: op } = await supabase
    .from("operators")
    .select("permission,status")
    .eq("email", me.email)
    .maybeSingle();
  if (!canCreateReport(op)) {
    return { ok: false, error: "경위서 작성 권한이 없습니다." };
  }

  let prefill = { ...parsed.data };
  // 결재라인 기준 인물 = 사고 담당자(없으면 작성자) — 편집 화면·PDF·발송과 같은 규칙.
  let dutyEmail = me.email;

  if (parsed.data.incident_id) {
    const { data: inc } = await supabase
      .from("incidents")
      .select(
        "university_name,title,cause_summary,root_cause,resolution,prevention,assignee_email",
      )
      .eq("id", parsed.data.incident_id)
      .maybeSingle();
    if (inc) {
      dutyEmail = inc.assignee_email ?? me.email;
      prefill = {
        ...prefill,
        recipient_university:
          prefill.recipient_university || inc.university_name,
        title: prefill.title || inc.title,
        gyeongwi: prefill.gyeongwi ?? inc.cause_summary,
        cause: prefill.cause ?? inc.root_cause,
        handling: prefill.handling ?? inc.resolution,
        prevention: prefill.prevention ?? inc.prevention,
      };
    }
  }

  // 수신대학·제목은 입력 또는 사고에서 채워져야 함. 사고 미발견 등으로 비면 차단
  // (DB NOT NULL 위반 방지).
  if (!prefill.recipient_university || !prefill.title) {
    return { ok: false, error: "연결된 사고 정보를 불러올 수 없습니다." };
  }

  // 운영자 조회가 실패하면 승인자 없이 만든다 — 제출 때 같은 기준으로 다시 계산한다.
  const chain = await resolveApprovalChain(dutyEmail, me.email).catch(
    () => null,
  );

  // 생성은 서버만 — authenticated 에게 insert 권한이 없다(20261126_incident_reports_write_lock.sql).
  // 작성자·상태·결재선은 위에서 서버가 정한 값이다.
  const { data, error } = await createAdminClient()
    .from("incident_reports")
    .insert({
      incident_id: parsed.data.incident_id ?? null,
      recipient_university: prefill.recipient_university,
      title: prefill.title,
      gyeongwi: prefill.gyeongwi ?? null,
      cause: prefill.cause ?? null,
      handling: prefill.handling ?? null,
      prevention: prefill.prevention ?? null,
      apology: prefill.apology ?? defaultApology(prefill.recipient_university),
      author_name: me.displayName ?? me.email,
      author_email: me.email,
      ...chainColumns(chain),
      status: "draft",
    })
    .select()
    .single();

  if (error) return { ok: false, error: error.message };

  await logActivity({
    domain: "incident-reports",
    action: "create",
    target_type: "incident_reports",
    target_id: data.id,
    target_name: data.title,
    msg: `경위서 생성 — ${data.recipient_university}`,
  });

  revalidatePath(PATH);
  return { ok: true, row: data as IncidentReportRow };
}

export async function updateIncidentReport(
  id: string,
  input: unknown,
): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const parsed = incidentReportUpdateSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "invalid" };
  }

  // 본문 저장만 사용자 client 로 한다 — DB 도 같은 기준(칼럼 grant + 작성자/admin·작성 중/반려 RLS)으로
  // 막아 두 겹이다. 여기서 먼저 걸러야 사용자에게 한국어 문구가 간다.
  const supabase = await createClient();
  const { data: cur } = await supabase
    .from("incident_reports")
    .select("author_email,status")
    .eq("id", id)
    .maybeSingle();
  if (!cur) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  if (!canEditReport(cur, me)) {
    return { ok: false, error: "수정 권한이 없습니다." };
  }
  if (!EDITABLE_STATUSES.includes(cur.status)) {
    return { ok: false, error: NOT_EDITABLE_ERROR };
  }

  // 읽은 뒤 제출·승인됐으면 0행(PGRST116) — 승인된 본문을 덮어쓰지 않는다.
  const { data, error } = await supabase
    .from("incident_reports")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", EDITABLE_STATUSES)
    .select()
    .single();

  if (error?.code === "PGRST116") {
    return { ok: false, error: NOT_EDITABLE_ERROR };
  }
  if (error) return { ok: false, error: error.message };

  revalidatePath(PATH);
  return { ok: true, row: data as IncidentReportRow };
}

/**
 * 상태 전이 — 결재 칸은 DB 에서 서버(service_role)만 쓴다(20261126_incident_reports_write_lock.sql).
 * admin client 는 RLS 를 안 타므로 권한은 호출자의 검사가 전부다. update 에 상태 조건을 같이 걸어
 * 읽은 뒤 상태가 바뀌었으면 0행(PGRST116)으로 막는다.
 */
async function transition(
  id: string,
  from: string[],
  patch: Record<string, unknown>,
  errMsg: string,
): Promise<ReportActionResult> {
  const supabase = await createClient();
  const { data: cur } = await supabase
    .from("incident_reports")
    .select("status")
    .eq("id", id)
    .maybeSingle();
  if (!cur) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  if (!from.includes(cur.status)) return { ok: false, error: errMsg };

  const { data, error } = await createAdminClient()
    .from("incident_reports")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .in("status", from)
    .select()
    .single();

  if (error?.code === "PGRST116") return { ok: false, error: errMsg };
  if (error) return { ok: false, error: error.message };
  return { ok: true, row: data as IncidentReportRow };
}

/**
 * 승인자가 비어 있는 경위서의 결재선을 생성 때와 같은 기준(사고 담당자 → 작성자)으로
 * 다시 계산한다. 조회 실패는 '못 찾음' 과 다른 문구로 돌려준다(아무것도 저장하지 않는다).
 */
async function recomputeChainColumns(
  supabase: Awaited<ReturnType<typeof createClient>>,
  rep: { author_email: string; incident_id: string | null },
): Promise<
  { ok: true; cols: ReturnType<typeof chainColumns> } | { ok: false; error: string }
> {
  let dutyEmail = rep.author_email;
  if (rep.incident_id) {
    const { data: inc, error } = await supabase
      .from("incidents")
      .select("assignee_email")
      .eq("id", rep.incident_id)
      .maybeSingle();
    if (error) return { ok: false, error: CHAIN_LOAD_ERROR };
    dutyEmail = inc?.assignee_email ?? rep.author_email;
  }
  let chain: ApprovalChain | null;
  try {
    chain = await resolveApprovalChain(dutyEmail, rep.author_email);
  } catch {
    return { ok: false, error: CHAIN_LOAD_ERROR };
  }
  if (!chain?.approver) return { ok: false, error: NO_APPROVER_ERROR };
  return { ok: true, cols: chainColumns(chain) };
}

/** 결재 칸의 사람 — 메일이 없으면 받을 사람이 없다(알림은 건너뛴다). */
function person(email: string | null, name: string | null) {
  return email ? { email, name: name ?? email } : null;
}

/**
 * 결재 알림 메일 — 동작한 사람 메일함에서 보낸다. 실패해도 전이는 그대로 두고,
 * 활동 로그 msg 에 붙일 꼬리말만 돌려준다(성공·건너뜀은 빈 문자열).
 */
async function notifyStep(
  kind: ApprovalNoticeKind,
  senderEmail: string,
  to: { email: string; name: string } | null,
  row: IncidentReportRow,
  reason?: string,
): Promise<string> {
  const res = await sendApprovalNotice({
    kind,
    senderEmail,
    to,
    report: {
      title: row.title,
      university: row.recipient_university ?? null,
      authorName: row.author_name,
    },
    ...(reason ? { reason } : {}),
  });
  return res.status === "failed" ? ` (알림 메일 실패: ${res.error})` : "";
}

export async function submitForApproval(
  id: string,
): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const supabase = await createClient();
  const { data: rep } = await supabase
    .from("incident_reports")
    .select("author_email,approver_email,director_name,director_email,incident_id")
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  if (rep.author_email !== me.email && me.permission !== "admin") {
    return { ok: false, error: "제출 권한이 없습니다." };
  }
  // 승인자가 없으면 아무도 승인할 수 없어 영구 대기가 된다 — 다시 계산하고,
  // 그래도 없으면 제출 단계에서 막는다. 찾으면 상태 전이와 같은 update 로 저장한다.
  // 부장 이름만 있고 메일이 없는 결재선(부장 단계 도입 전에 만든 경위서)도 다시 계산한다 —
  // 그대로 두면 팀장 승인이 '부장 미지정' 으로 처리돼 부장 단계를 건너뛴다.
  let chainPatch = {};
  if (!rep.approver_email || (rep.director_name && !rep.director_email)) {
    const re = await recomputeChainColumns(supabase, rep);
    if (!re.ok) return { ok: false, error: re.error };
    chainPatch = re.cols;
  }

  const r = await transition(
    id,
    ["draft", "rejected"],
    // 다시 요청하면 팀장부터 다시 — 이전 팀장 승인 시각을 비운다.
    {
      status: "pending_approval",
      reject_reason: null,
      team_approved_at: null,
      ...chainPatch,
    },
    "제출할 수 없는 상태입니다.",
  );
  if (r.ok) {
    const mailNote = await notifyStep(
      "request",
      me.email,
      person(r.row.approver_email, r.row.approver_name),
      r.row,
    );
    await logActivity({
      domain: "incident-reports",
      action: "submit",
      target_type: "incident_reports",
      target_id: id,
      target_name: r.row.title,
      msg: `승인 요청${mailNote}`,
    });
    revalidatePath(PATH);
  }
  return r;
}

export async function approveIncidentReport(
  id: string,
): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const supabase = await createClient();
  const { data: rep } = await supabase
    .from("incident_reports")
    .select("status,approver_email,director_email,title,incident_id")
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  // 지금 단계의 승인자만 — 팀장 대기는 팀장, 부장 대기는 부장(approval-flow).
  if (!me.email || currentApproverEmail(rep) !== me.email) {
    return { ok: false, error: "승인 권한이 없습니다." };
  }

  // 팀장 단계면 부장이 따로 있을 때 부장 대기로 넘기고, 동결은 최종 승인 때만 한다.
  // 부장이 비활성(퇴사·휴직)이면 아무도 승인 못 하는 대기가 되므로 바로 승인한다.
  let logMsg = "최종 승인";
  if (rep.status === "pending_approval") {
    if (!rep.director_email) {
      logMsg = "팀장 승인 — 부장 미지정으로 바로 승인";
    } else if (statusAfterTeamApproval(rep) === "pending_director") {
      if (await isActiveOperator(supabase, rep.director_email)) {
        return forwardToDirector(id, rep.title, me.email);
      }
      logMsg = "팀장 승인 — 부장 비활성으로 바로 승인";
    }
  }

  // 승인 시 동결 — 연결 사고의 공유 필드를 경위서 스냅샷 컬럼으로 복사한다.
  // 이후 사고를 수정해도 승인된 경위서는 불변(스냅샷 표시).
  let snapshot: Record<string, unknown> = {};
  if (rep.incident_id) {
    const { data: inc } = await supabase
      .from("incidents")
      .select(
        "university_name,service_name,title,cause_summary,root_cause,handling_rows,resolution,prevention",
      )
      .eq("id", rep.incident_id)
      .maybeSingle();
    if (inc) {
      snapshot = {
        recipient_university: inc.university_name,
        service_name: inc.service_name,
        title: inc.title,
        gyeongwi: inc.cause_summary,
        cause: inc.root_cause,
        handling: inc.resolution,
        handling_rows: inc.handling_rows ?? [],
        prevention: inc.prevention,
      };
    }
  }

  const now = new Date().toISOString();
  // 팀장 단계에서 바로 최종 승인하면 그 시각이 팀장 승인 시각이기도 하다.
  // 부장 단계 승인은 이미 남은 팀장 승인 시각을 덮지 않는다.
  const teamStamp =
    rep.status === "pending_approval" ? { team_approved_at: now } : {};
  const r = await transition(
    id,
    [rep.status],
    { status: "approved", approved_at: now, ...teamStamp, ...snapshot },
    "승인할 수 없는 상태입니다.",
  );
  if (r.ok) {
    const mailNote = await notifyStep(
      "approved",
      me.email,
      person(r.row.author_email, r.row.author_name),
      r.row,
    );
    await logActivity({
      domain: "incident-reports",
      action: "approve",
      target_type: "incident_reports",
      target_id: id,
      target_name: rep.title,
      msg: `${logMsg}${mailNote}`,
    });
    revalidatePath(PATH);
  }
  return r;
}

/** 결재선의 그 사람이 지금 승인할 수 있는(활성) 운영자인지. 행이 없으면 아니다. */
async function isActiveOperator(
  supabase: Awaited<ReturnType<typeof createClient>>,
  email: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("operators")
    .select("status")
    .eq("email", email)
    .maybeSingle();
  return data?.status === "active";
}

/** 팀장 승인 → 부장 승인 대기. 아직 최종 승인이 아니라 사고 값을 동결하지 않는다. */
async function forwardToDirector(
  id: string,
  title: string,
  senderEmail: string,
): Promise<ReportActionResult> {
  const r = await transition(
    id,
    ["pending_approval"],
    { status: "pending_director", team_approved_at: new Date().toISOString() },
    "승인할 수 없는 상태입니다.",
  );
  if (r.ok) {
    const mailNote = await notifyStep(
      "director-request",
      senderEmail,
      person(r.row.director_email, r.row.director_name),
      r.row,
    );
    await logActivity({
      domain: "incident-reports",
      action: "approve",
      target_type: "incident_reports",
      target_id: id,
      target_name: title,
      msg: `팀장 승인 — 부장 승인 대기${mailNote}`,
    });
    revalidatePath(PATH);
  }
  return r;
}

export async function rejectIncidentReport(
  id: string,
  reason: string,
): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const supabase = await createClient();
  const { data: rep } = await supabase
    .from("incident_reports")
    .select("status,approver_email,director_email,title")
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  // 어느 단계에서 반려하든 작성자에게 돌아간다(rejected) — 다시 요청하면 팀장부터.
  if (!me.email || currentApproverEmail(rep) !== me.email) {
    return { ok: false, error: "반려 권한이 없습니다." };
  }

  const r = await transition(
    id,
    [rep.status],
    { status: "rejected", reject_reason: reason },
    "반려할 수 없는 상태입니다.",
  );
  if (r.ok) {
    const mailNote = await notifyStep(
      "rejected",
      me.email,
      person(r.row.author_email, r.row.author_name),
      r.row,
      reason,
    );
    await logActivity({
      domain: "incident-reports",
      action: "reject",
      target_type: "incident_reports",
      target_id: id,
      target_name: rep.title,
      level: "WARN",
      msg: `반려: ${reason}${mailNote}`,
    });
    revalidatePath(PATH);
  }
  return r;
}

/**
 * 승인 취소 — 승인완료(approved) 경위서를 작성중(draft)으로 되돌린다.
 * 승인자(팀장·부장) 본인 또는 admin만. 발송완료(sent)는 취소 불가(approved에서만 전이).
 */
export async function revokeApproval(id: string): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const supabase = await createClient();
  const { data: rep } = await supabase
    .from("incident_reports")
    .select("approver_email,director_email,title,doc_number,draft_date")
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };
  const isSigner =
    rep.approver_email === me.email || rep.director_email === me.email;
  if (!isSigner && me.permission !== "admin") {
    return { ok: false, error: "승인 취소 권한이 없습니다." };
  }

  // 시행번호 회수 — 공문관리대장 행 삭제는 best-effort. 실패해도 상태는 draft로 되돌린다
  // (사용자가 재승인/재발급 가능해야 하므로). doc_number는 아래 update에서 null로 비운다.
  if (rep.doc_number) {
    try {
      await releaseDocNumber(rep.doc_number, rep.draft_date);
    } catch (e) {
      console.warn(
        "[revokeApproval] 공문관리대장 행 삭제 실패 — 상태는 draft로 되돌림:",
        e instanceof Error ? e.message : e,
      );
    }
  }

  const r = await transition(
    id,
    ["approved"],
    {
      status: "draft",
      approved_at: null,
      team_approved_at: null,
      doc_number: null,
      sharepoint_url: null,
    },
    "승인 취소할 수 없는 상태입니다.",
  );
  if (r.ok) {
    await logActivity({
      domain: "incident-reports",
      action: "revoke",
      target_type: "incident_reports",
      target_id: id,
      target_name: rep.title,
      level: "WARN",
      msg: "승인 취소",
    });
    revalidatePath(PATH);
  }
  return r;
}

/**
 * 발송 취소 — 발송완료(sent) 경위서를 승인완료(approved)로 되돌린다(재발송 가능).
 * admin만. 시행번호(doc_number)·공문관리대장 행은 그대로 유지(이미 발번된 공식 번호).
 * 주의: 이미 발송된 이메일은 회수 불가 — 내부 상태만 되돌린다.
 */
export async function revokeSend(id: string): Promise<ReportActionResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };
  if (me.permission !== "admin") {
    return { ok: false, error: "발송 취소는 관리자만 가능합니다." };
  }

  const supabase = await createClient();
  const { data: rep } = await supabase
    .from("incident_reports")
    .select("title")
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };

  // doc_number / sharepoint_url / 대장 행은 건드리지 않는다 — 상태만 sent → approved.
  const r = await transition(
    id,
    ["sent"],
    { status: "approved" },
    "발송 취소할 수 없는 상태입니다.",
  );
  if (r.ok) {
    await logActivity({
      domain: "incident-reports",
      action: "revoke-send",
      target_type: "incident_reports",
      target_id: id,
      target_name: rep.title,
      level: "WARN",
      msg: "발송 취소",
    });
    revalidatePath(PATH);
  }
  return r;
}

export type IssueDocNumberResult =
  | { ok: true; docNumber: string | null }
  | { ok: false; error: string };

/**
 * 발번 — PDF 버튼 클릭 시점에 1회 호출. 승인완료(approved) + 미발번일 때만 채번한다.
 * 이미 doc_number 있으면 재사용(멱등), approved 아니면 no-op(docNumber:null).
 * 채번 = 시행번호 + 공문관리대장 행기록(F=파일링크 빈칸). 파일 업로드는 발송 시점.
 */
export async function issueIncidentReportDocNumber(
  id: string,
): Promise<IssueDocNumberResult> {
  const me = await getCurrentOperator();
  if (!me) return { ok: false, error: AUTH_ERROR };

  const admin = createAdminClient();
  const { data: rep } = await admin
    .from("incident_reports")
    .select(
      "id,status,doc_number,recipient_university,title,author_name,author_email,draft_date,approver_name,approver_role,director_name,director_role,ceo_name,ceo_role,apology,gyeongwi,cause,handling,handling_rows,prevention,incident_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (!rep) return { ok: false, error: "경위서를 찾을 수 없습니다." };

  if (rep.doc_number) return { ok: true, docNumber: rep.doc_number };
  // approved 또는 sent(번호 없이 발송된 과거 건 복구)일 때만 채번. draft/pending/rejected는 no-op.
  if (rep.status !== "approved" && rep.status !== "sent")
    return { ok: true, docNumber: null };

  // 대장 작성자 = 사고보고 담당자(사고 assignee). 없으면 리포트 작성자 폴백.
  const incident = rep.incident_id
    ? await getIncidentById(rep.incident_id).catch(() => null)
    : null;
  const assigned = await assignDocNumber(rep as RegisterInput, new Date(), {
    ledgerAuthor: incident?.assignee_name ?? rep.author_name,
  });
  if (!assigned) return { ok: true, docNumber: null };

  await admin
    .from("incident_reports")
    .update({ doc_number: assigned.docNumber })
    .eq("id", id);

  revalidatePath(PATH);
  return { ok: true, docNumber: assigned.docNumber };
}
