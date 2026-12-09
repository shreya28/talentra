import "server-only";
import type { Tx } from "@/lib/db";
import { PROFILE_SCORE_SELECT, scoreProfile } from "@/lib/profile-score";

/** Completion score derived from stored data (never trusted from the client). */
export async function recomputeCompletion(tx: Tx, candidateProfileId: string) {
  const p = await tx.candidateProfile.findUniqueOrThrow({ where: { id: candidateProfileId }, select: PROFILE_SCORE_SELECT });
  const score = scoreProfile(p);
  await tx.candidateProfile.update({ where: { id: candidateProfileId }, data: { completionScore: score } });
  return score;
}
