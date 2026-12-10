import { PDFDocument } from "pdf-lib";

/**
 * PDF 쪽을 `order` 순서(1-based 원래 쪽 번호)로 다시 묶는다.
 * 목록에 없는 쪽은 결과에서 빠진다(위탁계약서 여분 등).
 */
export async function reorderPdf(
  bytes: Uint8Array,
  order: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pageCount = src.getPageCount();
  const bad = order.find((n) => !Number.isInteger(n) || n < 1 || n > pageCount);
  if (bad !== undefined) {
    throw new Error(`쪽 번호 ${bad} 은(는) 범위(1~${pageCount}) 밖입니다`);
  }
  const out = await PDFDocument.create();
  const pages = await out.copyPages(
    src,
    order.map((n) => n - 1),
  );
  for (const page of pages) out.addPage(page);
  return out.save();
}
