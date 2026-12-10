"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentOperator } from "@/features/auth/queries";
import { canViewMenu } from "@/features/auth/permission";
import { logActivity } from "@/features/worklog/log";
import {
  getItemMeta,
  downloadItem,
  moveItem,
  findChildByName,
} from "@/lib/microsoft/drive-items";
import { sendGraphMailWithLargeAttachment } from "@/lib/microsoft/sendmail-large";
import { getSmsSenderData } from "../queries";
import { SMS_ROOT_PATH, DOCS_FOLDER } from "../types";
import {
  getSubmission,
  upsertQueued,
  updateSubmission,
  claimForSending,
} from "./store";
import { schoolOfFile } from "./queries";
import { submittedFolderFor, archiveName, kstToday } from "./destination";
import { judgeSubmission } from "./judge";
import { FIXED_CC, mergeRecipients, bodyToHtml } from "./mail";

const PAGE = "/dashboard/internal-admin";
const DOCS_PATH = `${SMS_ROOT_PATH}/${DOCS_FOLDER}`;
const ARCHIVE_PATH = `${SMS_ROOT_PATH}/99. 이전 자료/제출서류 원본`;
const REFUSAL = "권한 없음 — 내부관리자 메뉴를 볼 수 없습니다.";

type Fail = { ok: false; error: string };

/** server action 은 라우트 가드를 물려받지 않는다 — 페이지와 같은 판정을 다시 본다. */
async function authorized() {
  const me = await getCurrentOperator();
  return me && canViewMenu("internal-admin", me) ? me : null;
}

function driveId(): string | null {
  return process.env.SHAREPOINT_DRIVE_ID ?? null;
}

/** [서류 검증] — 회사 PC 판독 대기열에 넣는다. 이미 대기·판독 중이면 그대로 둔다. */
export async function requestVerify(
  itemId: string,
): Promise<{ ok: true } | Fail> {
  const me = await authorized();
  if (!me) return { ok: false, error: REFUSAL };
  const id = z.string().min(1).safeParse(itemId);
  const drive = driveId();
  if (!id.success || !drive)
    return { ok: false, error: "요청이 올바르지 않습니다" };

  const row = await getSubmission(id.data);
  if (row && (row.status === "queued" || row.status === "verifying"))
    return { ok: true };
  if (row?.status === "sending") return { ok: false, error: "발송 중입니다" };
  if (row?.status === "sent")
    return { ok: false, error: "이미 발송한 파일입니다" };

  const meta = await getItemMeta(drive, id.data);
  if (!meta.ok)
    return { ok: false, error: `파일을 찾지 못했습니다: ${meta.error}` };
  if (!meta.item.parentPath.startsWith(DOCS_PATH)) {
    return { ok: false, error: "제출 서류 폴더의 파일이 아닙니다" };
  }
  const queued = await upsertQueued({
    drive_item_id: id.data,
    school: schoolOfFile(meta.item.name),
    file_name: meta.item.name,
  });
  if (!queued.ok)
    return {
      ok: false,
      error: `검증 요청을 저장하지 못했습니다: ${queued.error}`,
    };

  revalidatePath(PAGE);
  return { ok: true };
}

const sendSchema = z.object({
  itemId: z.string().min(1),
  extraTo: z.array(z.string()).max(20),
  subject: z.string().trim().min(1, "제목을 입력하세요").max(200),
  body: z.string().trim().min(1, "본문을 입력하세요").max(10_000),
  warningsAcknowledged: z.boolean(),
});

/** 같은 이름이 대상 폴더에 있으면 99 로 먼저 비킨 뒤 옮긴다(덮어쓰지 않는다). */
async function moveToSubmitted(
  drive: string,
  itemId: string,
  fileName: string,
  school: string,
): Promise<string | null> {
  // 한 학교가 구분별로 여러 줄일 수 있다 — 어느 줄이든 켜져 있으면 켜진 것으로 본다.
  const data = await getSmsSenderData();
  const rows = data.ok
    ? data.data.schools.filter((s) => s.name === school)
    : [];
  const sub = submittedFolderFor(
    rows.length > 0
      ? { apply: rows.some((r) => r.apply), pims: rows.some((r) => r.pims) }
      : null,
  );
  if (!sub) return "제출완료 폴더를 정하지 못했습니다(현황표 학교 정보 확인)";
  const dest = `${DOCS_PATH}/완료/제출완료/${sub}`;

  const clash = await findChildByName(drive, dest, fileName);
  if (!clash.ok) return `제출완료 폴더를 확인하지 못했습니다: ${clash.error}`;
  if (clash.id && clash.id !== itemId) {
    // 재정렬 원본 보관(`{날짜}_{이름}`)과 구분하고, 그래도 겹치면 Graph 가 번호를 붙인다.
    const aside = await moveItem(drive, clash.id, ARCHIVE_PATH, {
      newName: archiveName(`제출본_${fileName}`),
      conflict: "rename",
    });
    if (!aside.ok)
      return `같은 이름의 기존 파일을 옮기지 못했습니다: ${aside.error}`;
  }
  const moved = await moveItem(drive, itemId, dest);
  return moved.ok ? null : `제출완료 폴더로 옮기지 못했습니다: ${moved.error}`;
}

/** [발송] — 검증을 통과한 그 파일 그대로를 세종에 보내고 제출완료로 옮긴다. */
export async function sendSubmission(
  input: z.input<typeof sendSchema>,
): Promise<{ ok: true; moved: boolean; dryRun: boolean } | Fail> {
  const me = await authorized();
  if (!me) return { ok: false, error: REFUSAL };
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0].message };
  const { itemId, extraTo, subject, body, warningsAcknowledged } = parsed.data;
  const drive = driveId();
  if (!drive) return { ok: false, error: "SharePoint 연결 설정이 없습니다" };

  const row = await getSubmission(itemId);
  if (!row || row.status !== "passed") {
    return { ok: false, error: "검증을 통과한 파일만 보낼 수 있습니다" };
  }
  if (
    (row.verify_result?.judgement.warnings.length ?? 0) > 0 &&
    !warningsAcknowledged
  ) {
    return { ok: false, error: "경고를 확인해 주세요" };
  }
  // 통과와 발송 사이에 며칠이 낄 수 있다 — 발급기한을 오늘 기준으로 다시 본다.
  if (!row.verify_result)
    return { ok: false, error: "검증 결과가 없습니다 — 다시 검증하세요" };
  const again = judgeSubmission(row.verify_result.pages, kstToday());
  if (again.verdict === "failed") {
    return {
      ok: false,
      error: `발급기한이 지났습니다 — 서류를 바꿔 다시 검증하세요(${again.failures.join(", ")})`,
    };
  }
  const to = mergeRecipients(extraTo);
  if (!to.ok) return to;

  const meta = await getItemMeta(drive, itemId);
  if (!meta.ok)
    return { ok: false, error: `파일을 찾지 못했습니다: ${meta.error}` };
  if (meta.item.eTag !== row.verified_etag) {
    return {
      ok: false,
      error: "검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요",
    };
  }

  if (process.env.MAIL_DRY_RUN === "true") {
    await updateSubmission(itemId, {
      error: "MAIL_DRY_RUN — 실제로 보내지 않았습니다",
    });
    revalidatePath(PAGE);
    return { ok: true, moved: false, dryRun: true };
  }

  if (!(await claimForSending(itemId))) {
    return { ok: false, error: "이미 발송 중이거나 발송한 파일입니다" };
  }
  const release = async (error: string): Promise<Fail> => {
    await updateSubmission(itemId, { status: "passed" });
    return { ok: false, error };
  };

  const file = await downloadItem(drive, itemId);
  if (!file.ok) return release(`파일을 내려받지 못했습니다: ${file.error}`);
  if (file.eTag !== row.verified_etag)
    return release("검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요");
  const mail = await sendGraphMailWithLargeAttachment({
    senderUserId: me.email,
    to: to.to,
    cc: [...FIXED_CC],
    subject,
    html: bodyToHtml(body),
    attachment: {
      name: row.file_name,
      contentType: "application/pdf",
      bytes: file.bytes,
    },
  });
  if (!mail.ok) return release(`메일을 보내지 못했습니다: ${mail.error}`);

  const moveError = await moveToSubmitted(
    drive,
    itemId,
    row.file_name,
    row.school,
  );
  const recorded = await updateSubmission(itemId, {
    status: "sent",
    sent_at: new Date().toISOString(),
    sent_by: me.email,
    sent_to: to.to.map((r) => r.email),
    sent_message_id: mail.messageId,
    error: moveError,
  });
  await logActivity({
    domain: "internal-admin",
    action: "sms-doc-send",
    target_type: "sms_doc_submissions",
    target_id: itemId,
    target_name: row.school,
    msg: `학교 제출서류 발송 — ${row.school}${moveError ? ` (${moveError})` : ""}${recorded.ok ? "" : ` (발송 기록 실패: ${recorded.error})`}`,
  });
  revalidatePath(PAGE);
  if (!recorded.ok) {
    // 선점(sending)이 남아 다시 보내지는 않지만, 사람이 알아야 한다.
    return {
      ok: false,
      error: `메일은 보냈지만 발송 기록을 남기지 못했습니다 — 다시 보내지 마세요(${recorded.error})`,
    };
  }
  return { ok: true, moved: moveError === null, dryRun: false };
}
