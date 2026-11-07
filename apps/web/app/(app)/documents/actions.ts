"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { secureAction, UserError } from "@/lib/action";

const TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  "application/pdf": { ext: "pdf", magic: (b) => b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 },
  "image/png": { ext: "png", magic: (b) => b[0] === 0x89 && b[1] === 0x50 },
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  "image/webp": { ext: "webp", magic: (b) => b[8] === 0x57 && b[9] === 0x45 },
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": { ext: "xlsx", magic: (b) => b[0] === 0x50 && b[1] === 0x4b },
  "text/csv": { ext: "csv", magic: () => true },
};

const upload = secureAction({
  module: "documents", level: "edit",
  schema: z.object({ file: z.instanceof(File), title: z.string().trim().min(2).max(200), jobId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()), expiresOn: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()) }),
}, async ({ file, title, jobId, expiresOn }, { db }) => {
  const t = TYPES[file.type];
  if (!t) throw new UserError("Upload a PDF, image, Excel or CSV file.");
  if (file.size > 50 * 1024 * 1024) throw new UserError("Files must be under 50 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!t.magic(bytes)) throw new UserError("That file does not match its type.");
  // Random path: names never come from the user, so paths can't be guessed or traversed.
  const path = `${jobId ? `jobs/${jobId}` : "company"}/${crypto.randomUUID()}.${t.ext}`;
  const up = await db.storage.from("company-files").upload(path, bytes, { contentType: file.type, upsert: false });
  if (up.error) throw new Error(up.error.message);
  const { data: prev } = await db.from("documents").select("version").eq("title", title).eq("status", "active").order("version", { ascending: false }).limit(1).maybeSingle();
  const { error } = await db.from("documents").insert({ title, job_id: jobId ?? null, storage_path: path, expires_on: expiresOn ?? null, version: (prev?.version ?? 0) + 1 });
  if (error) throw new Error(error.message);
  revalidatePath("/documents");
  return { ok: true };
});

export async function uploadDocument(fd: FormData) {
  return upload({ file: fd.get("file"), title: fd.get("title"), jobId: fd.get("jobId"), expiresOn: fd.get("expiresOn") });
}

/** Short-lived signed link, created only after RLS lets this user read the document row. */
export const documentLink = secureAction({ module: "documents", level: "view", schema: z.object({ id: z.uuid() }) }, async ({ id }, { db }) => {
  const { data: doc } = await db.from("documents").select("storage_path").eq("id", id).maybeSingle();
  if (!doc) throw new UserError("Document not found");
  const { data, error } = await db.storage.from("company-files").createSignedUrl(doc.storage_path, 60);
  if (error || !data) throw new Error(error?.message ?? "No link");
  return { url: data.signedUrl };
});

export const archiveDocument = secureAction({ module: "documents", level: "edit", schema: z.object({ id: z.uuid() }) }, async ({ id }, { db }) => {
  const { error } = await db.from("documents").update({ status: "archived" }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/documents");
  return { ok: true };
});
