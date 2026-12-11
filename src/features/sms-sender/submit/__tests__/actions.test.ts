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
  claimForSending: vi.fn(),
}));
vi.mock("@/lib/microsoft/drive-items", () => ({
  getItemMeta: vi.fn(),
  downloadItem: vi.fn(),
  moveItem: vi.fn(),
  findChildByName: vi.fn(),
}));
vi.mock("@/lib/microsoft/sendmail-large", () => ({
  sendGraphMailWithLargeAttachment: vi.fn(),
}));

import { getCurrentOperator } from "@/features/auth/queries";
import { getSmsSenderData } from "../../queries";
import {
  getSubmission,
  upsertQueued,
  updateSubmission,
  claimForSending,
} from "../store";
import {
  getItemMeta,
  downloadItem,
  moveItem,
  findChildByName,
} from "@/lib/microsoft/drive-items";
import { sendGraphMailWithLargeAttachment } from "@/lib/microsoft/sendmail-large";
import { requestVerify, sendSubmission } from "../actions";

const ROOT = "내부관리자/01. SMS 발신번호 사전등록";
const DOCS = `${ROOT}/03. 학교별 제출 서류`;
const FILE = "(가천대학교) SMS 발신용 대학 전화번호 등록 서류.pdf";

const me = (over: Record<string, unknown> = {}) =>
  ({
    id: "o1",
    email: "me@jinhakapply.com",
    name: "홍길동",
    displayName: "홍길동",
    permission: "admin",
    allowedMenus: [],
    ...over,
  }) as never;

const PAGES = [
  { page: 1, kind: "위임장", issueDate: null },
  { page: 2, kind: "신청서", issueDate: null },
  { page: 3, kind: "법인인감증명서", issueDate: "2026-11-20" },
  { page: 4, kind: "사업자등록증", issueDate: null },
  { page: 5, kind: "이용증명원", issueDate: "2026-11-20" },
  { page: 6, kind: "신분증", issueDate: null },
  { page: 7, kind: "재직증명서", issueDate: "2026-11-20" },
  { page: 8, kind: "위탁계약서", issueDate: null, bothSeals: true },
];

const passedRow = (over: Record<string, unknown> = {}) => ({
  drive_item_id: "A",
  school: "가천대학교",
  file_name: FILE,
  status: "passed",
  verified_etag: "E1",
  verify_result: {
    pages: PAGES,
    judgement: { verdict: "passed", failures: [], warnings: [], reorder: null },
    readAt: "x",
  },
  ...over,
});

const meta = (eTag = "E1", parentPath = `${DOCS}/완료/검토완료`) => ({
  ok: true,
  item: { id: "A", name: FILE, eTag, size: 10, webUrl: "u", parentPath },
});

const input = {
  itemId: "A",
  extraTo: ["extra@x.com"],
  subject: "제목",
  body: "본문",
  warningsAcknowledged: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-10T03:00:00Z"));
  vi.mocked(claimForSending).mockResolvedValue(true);
  vi.stubEnv("SHAREPOINT_DRIVE_ID", "DRV");
  vi.stubEnv("MAIL_DRY_RUN", "false");
  vi.mocked(getCurrentOperator).mockResolvedValue(me());
  vi.mocked(getSubmission).mockResolvedValue(passedRow() as never);
  vi.mocked(getItemMeta).mockResolvedValue(meta() as never);
  vi.mocked(downloadItem).mockResolvedValue({
    ok: true,
    bytes: Buffer.from("pdf"),
    eTag: "E1",
  });
  vi.mocked(sendGraphMailWithLargeAttachment).mockResolvedValue({
    ok: true,
    messageId: "M1",
  });
  vi.mocked(findChildByName).mockResolvedValue({ ok: true, id: null });
  vi.mocked(moveItem).mockResolvedValue({ ok: true });
  vi.mocked(updateSubmission).mockResolvedValue({ ok: true });
  vi.mocked(upsertQueued).mockResolvedValue({ ok: true });
  vi.mocked(getSmsSenderData).mockResolvedValue({
    ok: true,
    data: { schools: [{ name: "가천대학교", apply: true, pims: false }] },
  } as never);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("requestVerify", () => {
  it("권한 없으면 거절", async () => {
    vi.mocked(getCurrentOperator).mockResolvedValue(
      me({ permission: "viewer", allowedMenus: ["services"] }),
    );
    expect((await requestVerify("A")).ok).toBe(false);
    expect(upsertQueued).not.toHaveBeenCalled();
  });

  it("지정 없는 활성 member 도 검증을 요청할 수 있다", async () => {
    vi.mocked(getCurrentOperator).mockResolvedValue(
      me({ permission: "member", status: "active", allowedMenus: [] }),
    );
    vi.mocked(getSubmission).mockResolvedValue(null);
    vi.mocked(getItemMeta).mockResolvedValue(
      meta("E1", `${DOCS}/진행 중`) as never,
    );
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).toHaveBeenCalled();
  });

  it("통과한 파일도 다시 검증할 수 있다(파일이 바뀌었을 때)", async () => {
    vi.mocked(getItemMeta).mockResolvedValue(
      meta("E2", `${DOCS}/완료/검토완료`) as never,
    );
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).toHaveBeenCalled();
  });

  it("발송 중이면 거절", async () => {
    vi.mocked(getSubmission).mockResolvedValue(
      passedRow({ status: "sending" }) as never,
    );
    expect((await requestVerify("A")).ok).toBe(false);
  });

  it("검증 중이면 그대로 ok", async () => {
    vi.mocked(getSubmission).mockResolvedValue(
      passedRow({ status: "verifying" }) as never,
    );
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).not.toHaveBeenCalled();
  });

  it("제출 서류 폴더 밖 파일은 거절", async () => {
    vi.mocked(getSubmission).mockResolvedValue(null);
    vi.mocked(getItemMeta).mockResolvedValue(
      meta("E1", "내부관리자/다른 폴더") as never,
    );
    expect((await requestVerify("A")).ok).toBe(false);
  });

  it("새 파일은 학교·이름과 함께 대기열에 넣는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(null);
    vi.mocked(getItemMeta).mockResolvedValue(
      meta("E1", `${DOCS}/진행 중`) as never,
    );
    expect(await requestVerify("A")).toEqual({ ok: true });
    expect(upsertQueued).toHaveBeenCalledWith({
      drive_item_id: "A",
      school: "가천대학교",
      file_name: FILE,
    });
  });
});

describe("sendSubmission", () => {
  it("검증 통과가 아니면 막는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(
      passedRow({ status: "failed" }) as never,
    );
    expect(await sendSubmission(input)).toEqual({
      ok: false,
      error: "검증을 통과한 파일만 보낼 수 있습니다",
    });
  });

  it("경고를 확인하지 않으면 막는다", async () => {
    vi.mocked(getSubmission).mockResolvedValue(
      passedRow({
        verify_result: {
          pages: PAGES,
          judgement: {
            verdict: "passed",
            failures: [],
            warnings: ["신분증 없음"],
            reorder: null,
          },
          readAt: "x",
        },
      }) as never,
    );
    expect(await sendSubmission(input)).toEqual({
      ok: false,
      error: "경고를 확인해 주세요",
    });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
  });

  it("검증 뒤 파일이 바뀌었으면(eTag) 막는다", async () => {
    vi.mocked(getItemMeta).mockResolvedValue(meta("E2") as never);
    expect(await sendSubmission(input)).toEqual({
      ok: false,
      error: "검증 뒤 파일이 바뀌었습니다 — 다시 검증하세요",
    });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
  });

  it("MAIL_DRY_RUN 이면 발송·이동 없이 기록만", async () => {
    vi.stubEnv("MAIL_DRY_RUN", "true");
    expect(await sendSubmission(input)).toEqual({
      ok: true,
      moved: false,
      dryRun: true,
    });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
    expect(moveItem).not.toHaveBeenCalled();
    expect(updateSubmission).toHaveBeenCalledWith(
      "A",
      expect.objectContaining({
        error: expect.stringContaining("MAIL_DRY_RUN"),
      }),
    );
  });

  it("정상: 내 메일함에서 고정 2명+추가에게, 참조 송영신, 제출완료/접수 로 이동", async () => {
    expect(await sendSubmission(input)).toEqual({
      ok: true,
      moved: true,
      dryRun: false,
    });
    const args = vi.mocked(sendGraphMailWithLargeAttachment).mock.calls[0][0];
    expect(args.senderUserId).toBe("me@jinhakapply.com");
    expect(args.to.map((r) => r.email)).toEqual([
      "tpals101228@sejongnetworks.com",
      "bumm73@sejongtelecom.net",
      "extra@x.com",
    ]);
    expect(args.cc).toEqual([
      { email: "ys1114@jinhakapply.com", name: "송영신" },
    ]);
    expect(args.attachment).toMatchObject({
      name: FILE,
      contentType: "application/pdf",
    });
    expect(moveItem).toHaveBeenCalledWith(
      "DRV",
      "A",
      `${DOCS}/완료/제출완료/접수`,
    );
    expect(updateSubmission).toHaveBeenCalledWith(
      "A",
      expect.objectContaining({
        status: "sent",
        sent_by: "me@jinhakapply.com",
        sent_message_id: "M1",
        error: null,
      }),
    );
  });

  it("대상 폴더에 같은 이름이 있으면 기존 파일을 99 로 먼저 옮긴다", async () => {
    vi.mocked(findChildByName).mockResolvedValue({ ok: true, id: "OLD" });
    await sendSubmission(input);
    const calls = vi.mocked(moveItem).mock.calls;
    expect(calls[0][0]).toBe("DRV");
    expect(calls[0][1]).toBe("OLD");
    expect(calls[0][2]).toBe(`${ROOT}/99. 이전 자료/제출서류 원본`);
    // 재정렬 원본 보관(`{날짜}_{이름}`)과 구분되고, 그래도 겹치면 번호를 붙인다
    expect(calls[0][3]?.newName).toMatch(/^\d{8}_제출본_\(가천대학교\)/);
    expect(calls[0][3]?.conflict).toBe("rename");
    expect(calls[1][1]).toBe("A");
  });

  it("현황표에 학교가 없으면 메일은 보내고 이동만 실패로 남긴다", async () => {
    vi.mocked(getSmsSenderData).mockResolvedValue({
      ok: true,
      data: { schools: [] },
    } as never);
    expect(await sendSubmission(input)).toEqual({
      ok: true,
      moved: false,
      dryRun: false,
    });
    expect(sendGraphMailWithLargeAttachment).toHaveBeenCalled();
    expect(moveItem).not.toHaveBeenCalled();
    expect(updateSubmission).toHaveBeenCalledWith(
      "A",
      expect.objectContaining({
        status: "sent",
        error: "제출완료 폴더를 정하지 못했습니다(현황표 학교 정보 확인)",
      }),
    );
  });

  it("같은 학교가 _학교에 여러 줄이면 접수·PIMS 를 합쳐 판정한다", async () => {
    vi.mocked(getSmsSenderData).mockResolvedValue({
      ok: true,
      data: {
        schools: [
          { name: "가천대학교", apply: true, pims: false },
          { name: "가천대학교", apply: false, pims: true },
        ],
      },
    } as never);
    await sendSubmission(input);
    expect(moveItem).toHaveBeenCalledWith(
      "DRV",
      "A",
      `${DOCS}/완료/제출완료/접수+PIMS`,
    );
  });

  it("다른 사람이 먼저 발송을 잡았으면 보내지 않는다(중복 발송 방지)", async () => {
    vi.mocked(claimForSending).mockResolvedValue(false);
    expect(await sendSubmission(input)).toEqual({
      ok: false,
      error: "이미 발송 중이거나 발송한 파일입니다",
    });
    expect(sendGraphMailWithLargeAttachment).not.toHaveBeenCalled();
  });

  it("발송 시점에 발급기한이 지났으면 막는다", async () => {
    vi.setSystemTime(new Date("2026-12-25T03:00:00Z"));
    const r = await sendSubmission(input);
    expect(r).toEqual({
      ok: false,
      error:
        "발급기한이 지났습니다 — 서류를 바꿔 다시 검증하세요(이용증명원 발급기한 초과(2026-11-20 발급, 1개월))",
    });
    expect(claimForSending).not.toHaveBeenCalled();
  });

  it("메일은 나갔는데 발송 기록을 못 남기면 그 사실을 알린다", async () => {
    vi.mocked(updateSubmission).mockResolvedValue({
      ok: false,
      error: "db down",
    });
    const r = await sendSubmission(input);
    expect(r).toEqual({
      ok: false,
      error:
        "메일은 보냈지만 발송 기록을 남기지 못했습니다 — 다시 보내지 마세요(db down)",
    });
  });

  it("메일 실패면 sent 로 바꾸지 않는다", async () => {
    vi.mocked(sendGraphMailWithLargeAttachment).mockResolvedValue({
      ok: false,
      error: "403",
    });
    const r = await sendSubmission(input);
    expect(r.ok).toBe(false);
    expect(updateSubmission).not.toHaveBeenCalledWith(
      "A",
      expect.objectContaining({ status: "sent" }),
    );
    expect(moveItem).not.toHaveBeenCalled();
  });
});
