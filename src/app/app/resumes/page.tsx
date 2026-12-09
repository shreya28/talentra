import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { requireUser } from "@/lib/auth/session";
import { ResumeManager } from "./resume-manager";

export const metadata: Metadata = { title: "Resumes" };

export default async function ResumesPage() {
  const user = await requireUser();
  if (!user.candidateProfileId) redirect("/app");
  return (
    <>
      <PageHeader
        title="Resumes"
        description="Upload your resume as a PDF or Word file. We read it to find your sections and skills; you decide what goes on your profile."
      />
      <ResumeManager />
    </>
  );
}
