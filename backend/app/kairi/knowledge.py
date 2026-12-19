"""
What Kairi knows about Talentra itself: its pages, who can use them, and how it is built.

This is the only source Kairi may use to describe the platform. Keep it in step with the code:
the pages mirror `src/components/shell/nav-config.ts`, and the stack mirrors `package.json`,
`backend/requirements*.txt` and the deployment files. Anything planned but not built is listed as
such, so Kairi never presents it as working.
"""

# Route prefix -> (page name, who sees it, what it does). Longest prefix wins when matching.
PAGES: dict[str, tuple[str, str, str]] = {
    "/app": ("Overview (dashboard)", "everyone",
             "Greets the user and summarises their real data. Candidates see applications sent, in progress, "
             "interviews, offers, recent applications, profile completion and recommended jobs. Employers and "
             "recruiters see their jobs and applicants; administrators see platform totals."),
    "/app/jobs": ("Find jobs", "candidates, placement officers, guests",
                  "Search and filter published jobs by keyword, location, work type and more; open a job to read "
                  "the description, skills and screening questions, then apply with a chosen resume."),
    "/app/applications": ("Applications", "candidates",
                          "Every application with its current status (applied, shortlisted, interview, offered, "
                          "joined, rejected, withdrawn) and its history. Candidates can withdraw."),
    "/app/saved": ("Saved jobs", "candidates", "Jobs bookmarked to come back to later."),
    "/app/intelligence": ("AI Intelligence", "candidates, employers, recruiters, consultants, admins",
                          "Ask questions answered from documents the user is allowed to see, with citations "
                          "(retrieval-augmented generation), and see explained job-to-candidate match scores."),
    "/app/profile": ("My profile", "candidates",
                     "Headline, summary, experience, education, skills with proficiency, and a completion score. "
                     "A complete profile helps employers find the candidate."),
    "/app/resumes": ("Resumes", "candidates",
                     "Upload PDF or Word resumes. A background worker extracts the text, finds sections and skills, "
                     "and indexes it for search. Found skills can be added to the profile in one click."),
    "/app/assessments": ("Assessments", "candidates",
                         "Short timed skill tests. The latest score shows on the profile to hiring teams who can see it; "
                         "each test can be retaken after a waiting period."),
    "/app/privacy": ("Privacy & blocking", "candidates",
                     "Profile visibility, whether recruiters see contact details, and blocking companies or people."),
    "/app/notifications": ("Notifications", "everyone", "Status changes, interview invitations, offers and other updates."),
    "/app/settings": ("Settings & security", "everyone",
                      "Password, signed-in devices and sessions, recent sign-ins, and linking a Google account."),
    "/app/employer/jobs": ("Jobs", "employers, recruiters, consultants, admins",
                           "Create, edit, publish and close job requirements with skills, experience, salary and screening questions."),
    "/app/employer/pipeline": ("Pipeline", "employers and recruiters",
                               "A board that moves applicants through the stages, with every change kept in a status history."),
    "/app/employer/interviews": ("Interviews", "employers and recruiters",
                                 "Schedule interview rounds for shortlisted applicants with an interviewer from the team, "
                                 "and reschedule or cancel them."),
    "/app/employer/offers": ("Offers", "employers", "Create offers and track whether they are accepted."),
    "/app/candidates": ("Candidates", "employers and recruiters",
                        "Search candidate profiles the user is allowed to see; every view of candidate data is audited."),
    "/app/sourcing": ("Sourcing requests", "employers and consultants", "Requests to consultants to source candidates for a role."),
    "/app/outreach": ("Outreach", "employers, recruiters, consultants", "Campaigns that invite candidates to apply."),
    "/app/workforce": ("Workforce intelligence", "employers and admins",
                       "Hiring funnel, recruitment trends, skill demand against supply, and forecasts when there is enough data."),
    "/app/organisation": ("Company / Institution", "organisation members", "Organisation details and team members."),
    "/app/billing": ("Billing", "employers and consultants", "The organisation's plan and licences."),
    "/app/students": ("Students", "placement officers", "Students of the institution and their placement progress."),
    "/app/admin": ("Administration", "platform administrators",
                   "Users, organisations, audit trail, data pipelines, AI operations, reference data and restrictions."),
    "/app/behind-the-magic": ("Behind the Magic", "everyone",
                              "An interactive map of Talentra's architecture and technology stack."),
}

STACK = """\
Frontend: Next.js 16 (App Router, React 19, server components) written in TypeScript; Tailwind CSS 4 with
design tokens; Radix UI primitives; lucide icons; TanStack Query for client data; React Hook Form with Zod
for forms and validation; Recharts for charts; Sonner for toasts. Kairi herself is SVG and CSS animation.
Next.js API routes (route handlers) serve the core app: auth, jobs, applications, profiles, interviews,
offers, organisations, billing and admin. They use Prisma 7 (with the pg driver adapter) on PostgreSQL.

AI backend: a separate Python FastAPI service (Pydantic, SQLAlchemy 2 async with asyncpg) reached through
the website at /api/v1/*; the website forwards the browser's session cookie and the backend checks the
same session and role permissions. Background work runs on Celery workers with Redis as the queue.

Database: PostgreSQL 16 with the pgvector extension for embeddings, plus trigram and full-text indexes.
Prisma migrations own the schema; the backend reads and writes the same database.

Authentication: email and password with Argon2 hashing and server-side sessions in an HttpOnly cookie
(device limits, session revocation, login history); optional "Continue with Google" using OpenID Connect
with PKCE. Every page and API route checks the session and the role's permissions on the server; access
to candidate data is written to an audit log.

AI and ML: one model gateway that can use Google Gemini, xAI Grok or OpenAI, chosen by an administrator,
with a per-user daily token budget, usage and cost records, and fallback between providers. A
personal-data policy blocks sending personal data to external providers unless an administrator allows
it. Embeddings run locally with sentence-transformers (all-MiniLM-L6-v2) and a local cross-encoder
reranks search results. Resume intelligence parses PDF (PyMuPDF) and Word (python-docx), chunks and
embeds the text, and extracts skills. Retrieval is hybrid (vector plus keyword) with citations. Job
matching is an explainable weighted score (skills, overall fit, experience, qualification, location)
that never uses name, gender, age, religion or caste. Agent workflows use LangGraph with human approval.

Infrastructure: Docker Compose for local development (database, Redis, backend, worker); GitHub for
version control with GitHub Actions workflows; tests with Vitest (website) and pytest (backend). A free
deployment is prepared but not yet live: Vercel for the website, Supabase for the database and file
storage, and a private Hugging Face Space for the API. Do not say the site is deployed or live.
"""

NOT_BUILT = """\
Talentra does not have: a resume builder or editor, ATS scoring of a resume against a job, a skills
gap analysis page, a career roadmap or goals page, interview-practice tools, a learning-resources
catalogue, or a kanban board for candidates' own applications (the pipeline board is for employers).
If asked, say plainly that it is not built yet, then help with what exists (for example, Kairi can
talk through interview preparation or a learning plan in conversation).
"""


def page_for(path: str) -> tuple[str, str, str] | None:
    """The page entry whose route is the longest prefix of `path`."""
    best = None
    for prefix, entry in PAGES.items():
        if path == prefix or path.startswith(prefix + "/"):
            if best is None or len(prefix) > len(best[0]):
                best = (prefix, entry)
    return best[1] if best else None


def pages_digest() -> str:
    return "\n".join(f"- {name} ({route}; for {who}): {what}" for route, (name, who, what) in PAGES.items())
