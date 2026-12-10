import "server-only";
import { getGraphToken } from "./auth";
import { ensureFolder, uploadLargeFileToFolder } from "./drive-upload";

/**
 * 드라이브 항목 하나를 다루는 Graph 헬퍼 — 메타·내려받기·이동·복사·덮어쓰기.
 *
 * **던지지 않는다.** 호출자(판독 보고·발송 action)는 한 단계가 실패해도 상태를
 * 기록하고 다음 판단을 해야 하므로, 실패는 `{ ok:false, error }` 로 돌려준다.
 *
 * 경로 인자(`destFolderPath`·`folderPath`)는 드라이브 루트 기준 상대 경로다
 * (예: `내부관리자/01. SMS 발신번호 사전등록/완료/검토완료`).
 */

const GRAPH = "https://graph.microsoft.com/v1.0";

/** 단순 PUT 한도 — Graph 규격상 4MB 를 넘으면 업로드 세션이어야 한다. */
const SIMPLE_PUT_LIMIT = 4 * 1024 * 1024;
/** 조각 크기는 320KiB 배수여야 한다(drive-upload.ts 와 같은 규격). */
const CHUNK_SIZE = 10 * 320 * 1024;

export type DriveItemMeta = {
  id: string;
  name: string;
  eTag: string;
  size: number;
  webUrl: string;
  /** 부모 폴더의 루트 기준 경로 (`/drive/root:` 를 뗀 것) */
  parentPath: string;
};

type Fail = { ok: false; error: string };

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function failOf(res: Response, label: string): Promise<Fail> {
  let text = "";
  try {
    text = (await res.text()).slice(0, 200);
  } catch {
    // 본문을 못 읽어도 상태 코드는 남긴다
  }
  return { ok: false, error: `[drive-items] ${label} ${res.status}: ${text}` };
}

async function authHeader(): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${await getGraphToken()}` };
}

function encodePath(path: string): string {
  return path.split("/").filter(Boolean).map(encodeURIComponent).join("/");
}

function toParentPath(raw: string | undefined): string {
  // `/drive/root:/…` 또는 `/drives/{id}/root:/…` — drives 단위로 부르면 뒤의 것이 온다.
  const stripped = (raw ?? "").replace(
    /^\/(?:drive|drives\/[^/]+)\/root:?\/?/,
    "",
  );
  try {
    return decodeURIComponent(stripped);
  } catch {
    return stripped;
  }
}

/** 루트부터 경로의 폴더를 하나씩 보장한다 — 없으면 만든다. */
async function ensurePath(
  driveId: string,
  folderPath: string,
): Promise<string> {
  let parent = "root";
  for (const seg of folderPath.split("/").filter(Boolean)) {
    parent = await ensureFolder(driveId, parent, seg);
  }
  return parent;
}

/**
 * 바이트를 경로의 폴더에 새 파일로 올린다(업로드 세션 — 크기 무관). 같은 이름이 있으면
 * Graph 가 번호를 붙인다(덮어쓰지 않음). 원본 보관용 — `copyItem` 은 비동기라 곧이어
 * 원본을 덮어쓰면 덮어쓴 뒤의 내용을 복사할 수 있다.
 */
export async function uploadBytesToPath(
  driveId: string,
  folderPath: string,
  name: string,
  bytes: Buffer,
): Promise<{ ok: true } | Fail> {
  try {
    const folderId = await ensurePath(driveId, folderPath);
    await uploadLargeFileToFolder(driveId, folderId, name, bytes);
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      error: `[drive-items] uploadBytesToPath: ${errorText(e)}`,
    };
  }
}

export async function getItemMeta(
  driveId: string,
  itemId: string,
): Promise<{ ok: true; item: DriveItemMeta } | Fail> {
  try {
    const res = await fetch(
      `${GRAPH}/drives/${driveId}/items/${itemId}?$select=id,name,eTag,size,webUrl,parentReference`,
      { headers: await authHeader() },
    );
    if (!res.ok) return failOf(res, "getItemMeta");
    const j = (await res.json()) as {
      id: string;
      name: string;
      eTag: string;
      size: number;
      webUrl: string;
      parentReference?: { path?: string };
    };
    return {
      ok: true,
      item: {
        id: j.id,
        name: j.name,
        eTag: j.eTag,
        size: j.size,
        webUrl: j.webUrl,
        parentPath: toParentPath(j.parentReference?.path),
      },
    };
  } catch (e) {
    return { ok: false, error: `[drive-items] getItemMeta: ${errorText(e)}` };
  }
}

export async function getDownloadUrl(
  driveId: string,
  itemId: string,
): Promise<{ ok: true; url: string; eTag: string } | Fail> {
  try {
    // `content.downloadUrl` 로 골라야 응답에 `@microsoft.graph.downloadUrl` 이 실린다 —
    // $select 에 그 이름을 그대로 쓰면 Graph 가 조용히 빼고 준다(운영 실측 2026-12-11).
    const res = await fetch(
      `${GRAPH}/drives/${driveId}/items/${itemId}?$select=id,eTag,content.downloadUrl`,
      { headers: await authHeader() },
    );
    if (!res.ok) return failOf(res, "getDownloadUrl");
    const j = (await res.json()) as {
      eTag: string;
      "@microsoft.graph.downloadUrl"?: string;
    };
    const url = j["@microsoft.graph.downloadUrl"];
    if (!url) {
      return {
        ok: false,
        error: "[drive-items] getDownloadUrl: 다운로드 주소가 없습니다",
      };
    }
    return { ok: true, url, eTag: j.eTag };
  } catch (e) {
    return {
      ok: false,
      error: `[drive-items] getDownloadUrl: ${errorText(e)}`,
    };
  }
}

export async function downloadItem(
  driveId: string,
  itemId: string,
): Promise<{ ok: true; bytes: Buffer; eTag: string } | Fail> {
  const link = await getDownloadUrl(driveId, itemId);
  if (!link.ok) return link;
  try {
    // 사전 인증된 주소다 — Authorization 을 붙이지 않는다.
    const res = await fetch(link.url);
    if (!res.ok) return failOf(res, "download");
    return {
      ok: true,
      bytes: Buffer.from(await res.arrayBuffer()),
      eTag: link.eTag,
    };
  } catch (e) {
    return { ok: false, error: `[drive-items] download: ${errorText(e)}` };
  }
}

export async function moveItem(
  driveId: string,
  itemId: string,
  destFolderPath: string,
  opts?: { newName?: string; conflict?: "rename" },
): Promise<{ ok: true } | Fail> {
  try {
    // 대상은 폴더 id 로 준다 — parentReference.path 는 읽기 전용 값이라 쓰기에 보장이 없다.
    const folderId = await ensurePath(driveId, destFolderPath);
    const body: Record<string, unknown> = {
      parentReference: { id: folderId },
      ...(opts?.newName ? { name: opts.newName } : {}),
      ...(opts?.conflict
        ? { "@microsoft.graph.conflictBehavior": opts.conflict }
        : {}),
    };
    const res = await fetch(`${GRAPH}/drives/${driveId}/items/${itemId}`, {
      method: "PATCH",
      headers: { ...(await authHeader()), "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return failOf(res, "moveItem");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `[drive-items] moveItem: ${errorText(e)}` };
  }
}

/**
 * 복사는 비동기 작업이라 Graph 가 202 + 모니터 주소를 준다. 모니터는 기다리지 않는다 —
 * 원본 보관용 사본이라 접수(202)됐으면 다음 단계로 간다.
 */
export async function copyItem(
  driveId: string,
  itemId: string,
  destFolderPath: string,
  newName: string,
): Promise<{ ok: true } | Fail> {
  try {
    const folderId = await ensurePath(driveId, destFolderPath);
    const res = await fetch(`${GRAPH}/drives/${driveId}/items/${itemId}/copy`, {
      method: "POST",
      headers: { ...(await authHeader()), "content-type": "application/json" },
      body: JSON.stringify({
        parentReference: { driveId, id: folderId },
        name: newName,
      }),
    });
    if (res.status !== 202) return failOf(res, "copyItem");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: `[drive-items] copyItem: ${errorText(e)}` };
  }
}

type ReplaceResult =
  { ok: true; eTag: string } | (Fail & { conflict?: boolean });

/**
 * 내용 덮어쓰기. **If-Match 필수** — 판독한 뒤 사람이 파일을 바꿨으면 412 로
 * 막혀야 한다(남이 고친 파일을 재정렬본으로 소리 없이 덮지 않는다).
 */
export async function replaceContent(
  driveId: string,
  itemId: string,
  bytes: Buffer,
  ifMatch: string,
): Promise<ReplaceResult> {
  try {
    return bytes.length <= SIMPLE_PUT_LIMIT
      ? await replaceSimple(driveId, itemId, bytes, ifMatch)
      : await replaceBySession(driveId, itemId, bytes, ifMatch);
  } catch (e) {
    return {
      ok: false,
      error: `[drive-items] replaceContent: ${errorText(e)}`,
    };
  }
}

async function conflictOrFail(
  res: Response,
  label: string,
): Promise<ReplaceResult> {
  const fail = await failOf(res, label);
  return res.status === 412 ? { ...fail, conflict: true } : fail;
}

async function replaceSimple(
  driveId: string,
  itemId: string,
  bytes: Buffer,
  ifMatch: string,
): Promise<ReplaceResult> {
  const res = await fetch(
    `${GRAPH}/drives/${driveId}/items/${itemId}/content`,
    {
      method: "PUT",
      headers: {
        ...(await authHeader()),
        "content-type": "application/octet-stream",
        "If-Match": ifMatch,
      },
      body: new Uint8Array(bytes),
    },
  );
  if (!res.ok) return conflictOrFail(res, "PUT content");
  return { ok: true, eTag: ((await res.json()) as { eTag: string }).eTag };
}

async function replaceBySession(
  driveId: string,
  itemId: string,
  bytes: Buffer,
  ifMatch: string,
): Promise<ReplaceResult> {
  const sessionRes = await fetch(
    `${GRAPH}/drives/${driveId}/items/${itemId}/createUploadSession`,
    {
      method: "POST",
      headers: {
        ...(await authHeader()),
        "content-type": "application/json",
        "If-Match": ifMatch,
      },
      body: JSON.stringify({
        item: { "@microsoft.graph.conflictBehavior": "replace" },
      }),
    },
  );
  if (!sessionRes.ok) return conflictOrFail(sessionRes, "createUploadSession");
  const { uploadUrl } = (await sessionRes.json()) as { uploadUrl: string };

  const total = bytes.length;
  for (let start = 0; start < total; start += CHUNK_SIZE) {
    const end = Math.min(start + CHUNK_SIZE, total) - 1;
    const res = await fetch(uploadUrl, {
      method: "PUT",
      // 세션 URL 자체가 인증이다 — Authorization 을 붙이면 Graph 가 거절한다.
      headers: { "Content-Range": `bytes ${start}-${end}/${total}` },
      body: new Uint8Array(bytes.subarray(start, end + 1)),
    });
    if (res.status === 200 || res.status === 201) {
      return { ok: true, eTag: ((await res.json()) as { eTag: string }).eTag };
    }
    if (res.status !== 202) return conflictOrFail(res, `chunk ${start}-${end}`);
  }
  return {
    ok: false,
    error: "[drive-items] 업로드가 끝났는데 파일 정보를 못 받았습니다",
  };
}

export async function findChildByName(
  driveId: string,
  folderPath: string,
  name: string,
): Promise<{ ok: true; id: string | null } | Fail> {
  try {
    const path = [encodePath(folderPath), encodeURIComponent(name)]
      .filter(Boolean)
      .join("/");
    const res = await fetch(
      `${GRAPH}/drives/${driveId}/root:/${path}?$select=id,name`,
      {
        headers: await authHeader(),
      },
    );
    if (res.status === 404) return { ok: true, id: null };
    if (!res.ok) return failOf(res, "findChildByName");
    return { ok: true, id: ((await res.json()) as { id: string }).id };
  } catch (e) {
    return {
      ok: false,
      error: `[drive-items] findChildByName: ${errorText(e)}`,
    };
  }
}
