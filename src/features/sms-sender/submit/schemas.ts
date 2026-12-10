import { z } from "zod";
import { PAGE_KINDS, type PageKind } from "./submit-rules";
import type { Judgement, PageRead } from "./judge";

export const SUBMISSION_STATUS = [
  "unverified",
  "queued",
  "verifying",
  "passed",
  "failed",
  "sending",
  "sent",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUS)[number];

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const pageReadSchema = z.object({
  page: z.number().int().positive(),
  kind: z.enum(PAGE_KINDS as [PageKind, ...PageKind[]]),
  issueDate: isoDate.nullable(),
  bothSeals: z.boolean().optional(),
}) satisfies z.ZodType<PageRead>;

export const judgementSchema = z.object({
  verdict: z.enum(["passed", "failed"]),
  failures: z.array(z.string()),
  warnings: z.array(z.string()),
  reorder: z.array(z.number().int().positive()).nullable(),
}) satisfies z.ZodType<Judgement>;

export const verifyResultSchema = z.object({
  pages: z.array(pageReadSchema),
  judgement: judgementSchema,
  readAt: z.string(),
});
export type VerifyResult = z.infer<typeof verifyResultSchema>;

export type SubmissionRow = {
  drive_item_id: string;
  school: string;
  file_name: string;
  status: SubmissionStatus;
  verified_etag: string | null;
  verify_result: VerifyResult | null;
  claimed_at: string | null;
  verified_at: string | null;
  sent_at: string | null;
  sent_by: string | null;
  sent_message_id: string | null;
  sent_to: string[] | null;
  error: string | null;
  updated_at: string;
};
