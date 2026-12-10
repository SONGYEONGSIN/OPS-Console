import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/features/auth/queries", () => ({ getCurrentOperator: vi.fn() }));
vi.mock("@/features/worklog/log", () => ({ logActivity: vi.fn() }));
vi.mock("../../queries", () => ({ getSmsSenderData: vi.fn() }));
vi.mock("../store", () => ({
  getSubmission: vi.fn(),
  upsertQueued: vi.fn(),
  updateSubmission: vi.fn(),
}));
vi.mock("@/lib/microsoft/drive-items", () => ({
  getItemMeta: vi.fn(),
  downloadItem: vi.fn(),
  moveItem: vi.fn(),
  findChildByName: vi.fn(),
}));
vi.mock("@/lib/microsoft/sendmail-large", () => ({ sendGraphMailWithLargeAttachment: vi.fn() }));

import { getCurrentOperator } from "@/features/auth/queries";
import { getSmsSenderData } from "../../queries";
import { getSubmission, upsertQueued, updateSubmission } from "../store";
import { getItemMeta, downloadItem, moveItem, findChildByName } from "@/lib/microsoft/drive-items";
import { sendGraphMailWithLargeAttachment } from "@/lib/microsoft/sendmail-large";
import { requestVerify, sendSubmission } from "../actions";

const ROOT = "내부관리자/01. SMS 발신번호 사전등록";
const DOCS = `${ROOT}/03. 학교별 제출 서류`;
const FILE = "(가천대학교) SMS 발신용 대학 전화번호 등록 서류.pdf";

const me = (over: Record<string, unknown> = {}) =>
  ({ id: "o1", email: "me@jinhakapply.com", name: "홍길동", displayName: "홍길동", permission: "admin", allowedMenus: [], ...over }) as never;

const passedRow = (over: Record<string, unknown> = {}) => ({
  drive_item_id: "A", school: "가천대학교", file_name: FILE, status: "passed",
  verified_etag: "E1",
  verify_result: { pages: [], judgement: { verdict: "passed", failures: [], warnings: [], reorder: null }, readAt: "x" },
  ...over,
});

const meta = (eTag = "E1", parentPath = `${DOCS}/완료/검토완료`) =>
  ({ ok: true, item: { id: "A", name: FILE, eTag, size: 10, webUrl: "u", parentPath } });

const input = { itemId: "A", extraTo: ["extra@x.com"], subject: "제목", body: "본문", warningsAcknowledged: false };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("SHAREPOINT_DRIVE_ID", "DRV");
  vi.stubEnv("MAIL_DRY_RUN", "false");
  vi.mocked(getCurrentOperator).mockResolvedValue(me());
  vi.mocked(getSubmission).mockResolvedValue(passedRow() as never);
  vi.mocked(getItemMeta).mockResolvedValue(meta() as never);
  vi.mocked(downloadItem).mockResolvedValue({ ok: true, bytes: Buffer.from("pdf"), eTag: "E1" });
  vi.mocked(sendGraphMailWithLargeAttachment).mockResolvedValue({ ok: true, messageId: "M1" });
  vi.mocked(findChildByName).mockResolvedValue({ ok: true, id: null });
  vi.mocked(moveItem).mockResolvedValue({ ok: true });
  vi.mocked(updateSubmission).mockResolvedValue({ ok: true });
  vi.mocked(upsertQueued).mockResolvedValue({ ok: true });
  vi.mocked(getSmsSenderData).mockResolvedValue({
    ok: true, data: { schools: [{ name: "가천대학교", apply: true, pims: false }] },
  } as never);
});
afterEach(() => vi.unstubAllEnvs());

describe("requestVerify", () => {
  it("권한 없으면 거절", async () => {
    vi.mocked(getCurrentOperator).mockResolvedValue(me({ permission: "member", allowedMenus: ["services"] }));
    expect((await requestVerify("A")).ok).toBe(false);
    expect(upsertQueued).not.toHaveBeenCalled();
  });

  it("검증 중이면 그대로 ok", async () => {
    vi.mocked(getSubmission).mockResolvedValue(passedRow({ status: "verifying" }) as never);
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).not.toHaveBeenCalled();
  });

  it("제출 서류 폴더 밖 파일은 거절", async () => {
    vi.mocked(getSubmission).mockResolvedValue(null);
    vi.mocked(getItemMeta).mockResolvedValue(meta("E1", "내부관리자/다른 폴더") as never);
    expect((await requestVerify("A")).ok).toBe(false);
  });

  it("새 파일은 학교·이름과 함께 대기열에 넣는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(null);
    vi.mocked(getItemMeta).mockResolvedValue(meta("E1", `${DOCS}/진행 중`) as never);
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).toHaveBeenCalledWith({ drive_item_id: "A", school: "가천대학교", file_name: FILE });
  });
});

describe("sendSubmission", () => {
  it("검증 통과가 아니면 막는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(passedRow({ status: "failed" }) as never);
    expect(await sendSubmission(input)).toEqual({ ok: false, error: "검증을 통과한 파일만 보낼 수 있습니다" });
  });

  it("경고를 확인하지 않으면 막는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(passedRow({
      verify_result: { pages: [], judgement: { verdict: "passed", failures: [], warnings: ["신분증 없음"], reorder: null }, readAt: "x" },
    }) as never);
    expect(await sendSubmission(input)).toEqual({ ok: false, error: "경고를 확인해 주세요" });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
  });

  it("검증 뒤 파일이 바뀌었으면(eTag) 막는다", async () => {
    vi.mocked(getItemMeta).mockResolvedValue(meta("E2") as never);
    expect(await sendSubmission(input)).toEqual({ ok: false, error: "검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요" });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
  });

  it("MAIL_DRY_RUN 이면 발송·이동 없이 기록만", async () => {
    vi.stubEnv("MAIL_DRY_RUN", "true");
    expect(await sendSubmission(input)).toEqual({ ok: true, moved: false, dryRun: true });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
    expect(moveItem).not.toHaveBeenCalled();
    expect(updateSubmission).toHaveBeenCalledWith("A", expect.objectContaining({ error: expect.stringContaining("MAIL_DRY_RUN") }));
  });

  it("정상: 내 메일함에서 고정 2명+추가에게, 참조 송영신, 제출완료/접수 로 이동", async () => {
    expect(await sendSubmission(input)).toEqual({ ok: true, moved: true, dryRun: false });
    const args = vi.mocked(sendGraphMailWithLargeAttachment).mock.calls[0][0];
    expect(args.senderUserId).toBe("me@jinhakapply.com");
    expect(args.to.map((r) => r.email)).toEqual([
      "tpals101228@sejongnetworks.com", "bumm73@sejongtelecom.net", "extra@x.com",
    ]);
    expect(args.cc).toEqual([{ email: "ys1114@jinhakapply.com", name: "송영신" }]);
    expect(args.attachment).toMatchObject({ name: FILE, contentType: "application/pdf" });
    expect(moveItem).toHaveBeenCalledWith("DRV", "A", `${DOCS}/완료/제출완료/접수`);
    expect(updateSubmission).toHaveBeenCalledWith("A", expect.objectContaining({
      status: "sent", sent_by: "me@jinhakapply.com", sent_message_id: "M1", error: null,
    }));
  });

  it("대상 폴더에 같은 이름이 있으면 기존 파일을 99 로 먼저 옮긴다", async () => {
    vi.mocked(findChildByName).mockResolvedValue({ ok: true, id: "OLD" });
    await sendSubmission(input);
    const calls = vi.mocked(moveItem).mock.calls;
    expect(calls[0][0]).toBe("DRV");
    expect(calls[0][1]).toBe("OLD");
    expect(calls[0][2]).toBe(`${ROOT}/99. 이전 자료/제출서류 원본`);
    expect(calls[0][3]?.newName).toMatch(/^\d{8}_\(가천대학교\)/);
    expect(calls[1][1]).toBe("A");
  });

  it("현황표에 학교가 없으면 메일은 보내고 이동만 실패로 남긴다", async () => {
    vi.mocked(getSmsSenderData).mockResolvedValue({ ok: true, data: { schools: [] } } as never);
    expect(await sendSubmission(input)).toEqual({ ok: true, moved: false, dryRun: false });
    expect(sendGraphMailWithLargeAttachment).toHaveBeenCalled();
    expect(moveItem).not.toHaveBeenCalled();
    expect(updateSubmission).toHaveBeenCalledWith("A", expect.objectContaining({
      status: "sent", error: "제출완료 폴더를 정하지 못했습니다(현황표 학교 정보 확인)",
    }));
  });

  it("메일 실패면 sent 로 바꾸지 않는다", async () => {
    vi.mocked(sendGraphMailWithLargeAttachment).mockResolvedValue({ ok: false, error: "403" });
    const r = await sendSubmission(input);
    expect(r.ok).toBe(false);
    expect(updateSubmission).not.toHaveBeenCalledWith("A", expect.objectContaining({ status: "sent" }));
    expect(moveItem).not.toHaveBeenCalled();
  });
});
