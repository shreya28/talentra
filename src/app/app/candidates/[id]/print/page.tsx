import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { format } from "date-fns";
import { requirePermission } from "@/lib/auth/session";
import { ApiError } from "@/lib/api/errors";
import { experienceLabel } from "@/lib/utils";
import { assertHasDownload, viewCandidate } from "@/server/candidates";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Candidate profile" };

/** A printable copy of a profile the viewer's company has downloaded in the last 30 days. */
export default async function PrintCandidatePage({ params }: PageProps<"/app/candidates/[id]/print">) {
  const user = await requirePermission("candidate:download");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const c = await (async () => {
    await assertHasDownload(user, id);
    return viewCandidate(user, id, "search");
  })().catch((e) => {
    if (e instanceof ApiError) notFound();
    throw e;
  });
  const span = (s: Date | null, e: Date | null, cur: boolean) => `${s ? format(s, "MMM yyyy") : "—"} – ${cur ? "present" : e ? format(e, "MMM yyyy") : "—"}`;
  return (
    <article className="mx-auto max-w-3xl bg-surface p-8 text-sm print:p-0">
      <div className="mb-4 flex justify-end print:hidden"><PrintButton /></div>
      <h1 className="text-2xl font-semibold">{c.fullName}</h1>
      {c.headline && <p className="text-fg-muted">{c.headline}</p>}
      <p className="mt-2">{[c.contact?.email, c.contact?.phone, c.city?.name].filter(Boolean).join(" · ")}</p>
      <p className="text-fg-muted">{experienceLabel(c.totalExperienceMonths)} experience{c.noticePeriodDays !== null ? ` · notice ${c.noticePeriodDays} days` : ""}</p>
      {c.summary && <><h2 className="mt-6 font-semibold">About</h2><p className="whitespace-pre-line">{c.summary}</p></>}
      <h2 className="mt-6 font-semibold">Experience</h2>
      <ul className="space-y-2">{c.experiences.map((e) => <li key={e.id}><b>{e.title}</b>, {e.companyName} ({span(e.startDate, e.endDate, e.isCurrent)}){e.description && <p className="text-fg-muted">{e.description}</p>}</li>)}</ul>
      <h2 className="mt-6 font-semibold">Education</h2>
      <ul className="space-y-1">{c.educations.map((e) => <li key={e.id}>{[e.qualification?.name, e.fieldOfStudy].filter(Boolean).join(", ")}, {e.institutionName} ({span(e.startDate, e.endDate, e.isCurrent)})</li>)}</ul>
      <h2 className="mt-6 font-semibold">Skills</h2>
      <p>{c.skills.map((s) => s.skill.name).join(", ") || "—"}</p>
      <p className="mt-8 text-xs text-fg-subtle">Downloaded from Talentra on {format(new Date(), "d MMM yyyy")} for recruitment only. Handle under the Digital Personal Data Protection Act, 2023.</p>
    </article>
  );
}
