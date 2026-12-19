import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { AssessmentRunner } from "./runner";

export const metadata: Metadata = { title: "Assessment" };

/** The attempt starts only when the candidate presses Start, so opening this page costs nothing. */
export default async function AssessmentPage({ params }: PageProps<"/app/assessments/[id]">) {
  await requirePermission("candidate:own_profile");
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const a = await db.assessment.findFirst({ where: { id, isActive: true }, select: { id: true, title: true, description: true, durationMin: true } });
  if (!a) notFound();
  return (
    <>
      <PageHeader title={a.title} description={a.description ?? undefined} breadcrumbs={[{ label: "Assessments", href: "/app/assessments" }, { label: a.title }]} />
      <AssessmentRunner id={a.id} durationMin={a.durationMin ?? 10} />
    </>
  );
}
