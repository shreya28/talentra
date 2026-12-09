import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api/handler";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";

const body = z.object({
  visibility: z.enum(["public", "employers_only", "private"]),
  showContactToRecruiters: z.boolean(),
  openToWork: z.boolean(),
});

export const PATCH = route(async (req: NextRequest) => {
  const user = await requirePermission("candidate:own_profile");
  const input = await parseJson(req, body);
  await db.candidateProfile.update({ where: { id: user.candidateProfileId! }, data: input });
  await audit({ actor: user, action: "privacy.updated", entityType: "candidate_profile", entityId: user.candidateProfileId, metadata: input });
  return ok(input);
});
