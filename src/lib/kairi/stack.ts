/**
 * The technology Talentra actually uses, for the "Behind the Magic" explorer.
 * Sources: package.json, backend/requirements*.txt, prisma/schema.prisma, backend/app, src/app/api,
 * docker-compose.yml, .github/workflows and docs/DEPLOY_FREE.md. `status: "prepared"` marks things
 * that are written and configured but not running live yet. Never list anything that is not in the code.
 */
export type Tech = {
  name: string;
  /** Monogram and colour for the badge (official logos are not bundled). */
  mark: string;
  colour: string;
  purpose: string;
  where: string;
  talksTo: string;
  status?: "prepared";
};

export type StackGroup = { id: string; title: string; blurb: string; tint: string; items: Tech[] };

export const STACK: StackGroup[] = [
  {
    id: "frontend",
    title: "Frontend",
    blurb: "Everything you see and click.",
    tint: "from-pink/60",
    items: [
      { name: "Next.js 16", mark: "N", colour: "#000000", purpose: "The web framework: pages, routing, server rendering and the website's own API.", where: "src/app (App Router)", talksTo: "Renders pages on the server with data from PostgreSQL via Prisma; forwards /api/v1 calls to the FastAPI service." },
      { name: "React 19", mark: "R", colour: "#0a7ea4", purpose: "Builds the interface out of reusable components.", where: "Every page and component", talksTo: "Server components fetch data directly; client components call the APIs." },
      { name: "TypeScript", mark: "TS", colour: "#3178c6", purpose: "Types catch mistakes before the code runs.", where: "All website code", talksTo: "Shares types between pages, API routes and Prisma's generated client." },
      { name: "Tailwind CSS 4", mark: "Tw", colour: "#0ea5e9", purpose: "Styling with design tokens: the pastel palette, radii, shadows and motion.", where: "src/app/globals.css and every component", talksTo: "Compiled at build time; no runtime cost." },
      { name: "Radix UI", mark: "Rx", colour: "#161618", purpose: "Accessible building blocks for dialogs, menus, tooltips and more.", where: "src/components/ui", talksTo: "Wrapped by Talentra's own UI components." },
      { name: "TanStack Query", mark: "TQ", colour: "#ef4444", purpose: "Fetches and caches data in the browser, with loading and error states.", where: "Interactive pages", talksTo: "Calls the website's API routes." },
      { name: "React Hook Form + Zod", mark: "Z", colour: "#3e67b1", purpose: "Forms with validation; the same Zod rules are checked again on the server.", where: "Sign-up, profile, job and other forms", talksTo: "Sends validated data to the API routes." },
      { name: "Recharts", mark: "Rc", colour: "#22b5bf", purpose: "Charts for analytics and workforce intelligence.", where: "Dashboards and intelligence pages", talksTo: "Draws data returned by the APIs." },
      { name: "Kairi (SVG + CSS)", mark: "K", colour: "#b9a7f5", purpose: "This companion: drawn in SVG, animated with CSS, honouring reduced motion.", where: "src/components/kairi", talksTo: "Chats through the FastAPI /kairi/chat endpoint." },
    ],
  },
  {
    id: "backend",
    title: "Backend",
    blurb: "The rules and the thinking.",
    tint: "from-sky/70",
    items: [
      { name: "Next.js route handlers", mark: "API", colour: "#28243a", purpose: "The core API: accounts, jobs, applications, interviews, offers, organisations, billing and administration.", where: "src/app/api, logic in src/server", talksTo: "Reads and writes PostgreSQL through Prisma; checks the session and role on every call." },
      { name: "FastAPI", mark: "FA", colour: "#009688", purpose: "A Python service for the AI features: resume processing, search, matching, agents, analytics and Kairi.", where: "backend/app", talksTo: "Receives /api/v1 calls via the website, which passes the session cookie; uses the same database." },
      { name: "Pydantic", mark: "Py", colour: "#e92063", purpose: "Validates every request and response in the Python service.", where: "backend/app/api, backend/app/schemas", talksTo: "Sits between FastAPI and the business logic." },
      { name: "Celery + Redis", mark: "Ce", colour: "#37814a", purpose: "Background work: resume parsing, indexing, re-scoring and data pipelines run without making you wait.", where: "backend/app/workers", talksTo: "FastAPI queues jobs in Redis; workers pick them up and write results to PostgreSQL." },
      { name: "LangGraph", mark: "LG", colour: "#1c3c3c", purpose: "Runs multi-step AI agents, with a person approving sensitive steps.", where: "backend/app/agents", talksTo: "Calls the model gateway and Talentra's own tools." },
    ],
  },
  {
    id: "database",
    title: "Database",
    blurb: "Talentra's memory.",
    tint: "from-mint/70",
    items: [
      { name: "PostgreSQL 16", mark: "PG", colour: "#336791", purpose: "The single source of truth for users, jobs, applications, audit logs and more, with constraints that protect the data.", where: "prisma/schema.prisma", talksTo: "Used by both the website (Prisma) and the AI service (SQLAlchemy)." },
      { name: "pgvector", mark: "vec", colour: "#5b6ee1", purpose: "Stores embeddings so text can be searched by meaning, not just keywords.", where: "RAG chunks and indexes", talksTo: "Queried by the retrieval engine alongside full-text and trigram indexes." },
      { name: "Prisma 7", mark: "Pr", colour: "#2d3748", purpose: "Type-safe database access and migrations for the website.", where: "prisma/, src/lib/db.ts", talksTo: "Generates the TypeScript client the API routes use." },
      { name: "SQLAlchemy 2 (async)", mark: "SA", colour: "#d71f00", purpose: "Database access for the Python service.", where: "backend/app/database", talksTo: "Connects with asyncpg to the same PostgreSQL." },
      { name: "File storage", mark: "FS", colour: "#7c6f64", purpose: "Uploaded resumes: on disk locally, with a Supabase Storage option for hosting.", where: "backend/app/rag/storage.py", talksTo: "Written by uploads, read by the parsing workers." },
    ],
  },
  {
    id: "ai",
    title: "AI / ML",
    blurb: "Where the magic is mostly maths.",
    tint: "from-brand-100",
    items: [
      { name: "Model gateway", mark: "AI", colour: "#6e55cb", purpose: "One door to Google Gemini, xAI Grok or OpenAI, chosen by an administrator, with fallback, daily token budgets and cost records.", where: "backend/app/ai/llm.py", talksTo: "Every AI feature, including Kairi, calls through it." },
      { name: "Personal-data guard", mark: "DP", colour: "#12825a", purpose: "Blocks personal data from going to external AI providers unless an administrator allows it, and masks emails and phone numbers.", where: "backend/app/ai/privacy.py", talksTo: "Checked inside the gateway before any model call." },
      { name: "sentence-transformers", mark: "ST", colour: "#ff9d00", purpose: "Turns text into embeddings locally (all-MiniLM-L6-v2), and a local cross-encoder re-ranks search results.", where: "backend/app/ai/embeddings.py, backend/app/rag", talksTo: "Feeds vectors to pgvector." },
      { name: "Resume intelligence", mark: "CV", colour: "#c25aa0", purpose: "Reads PDF (PyMuPDF) and Word (python-docx) resumes, finds sections and skills, chunks and indexes them.", where: "backend/app/rag/document_parser.py, ingestion.py", talksTo: "Runs on Celery workers; results appear on the Resumes page." },
      { name: "Hybrid retrieval (RAG)", mark: "RAG", colour: "#2563c9", purpose: "Finds the right passages by meaning and keywords, then answers with citations.", where: "backend/app/rag", talksTo: "Powers AI Intelligence; respects who may see what." },
      { name: "Explainable matching", mark: "M", colour: "#b25e09", purpose: "Scores job fit from skills, overall fit, experience, qualification and location, and shows why. It never uses name, gender, age, religion or caste.", where: "backend/app/matching", talksTo: "Shown to hiring teams; people make every decision." },
    ],
  },
  {
    id: "auth",
    title: "Authentication",
    blurb: "Who you are and what you may do.",
    tint: "from-butter/80",
    items: [
      { name: "Sessions + Argon2", mark: "Ar", colour: "#28243a", purpose: "Passwords hashed with Argon2; server-side sessions in an HttpOnly cookie, with device limits and sign-in history.", where: "src/lib/auth, src/server/auth-service.ts", talksTo: "Every page and API route (and the FastAPI service) checks the same session." },
      { name: "Google sign-in", mark: "G", colour: "#4285f4", purpose: "Optional \"Continue with Google\" using OpenID Connect with PKCE.", where: "src/lib/auth/google.ts, src/app/api/auth/google", talksTo: "Google's sign-in service, then Talentra's own session." },
      { name: "Role permissions + audit", mark: "RB", colour: "#6e55cb", purpose: "Nine roles, each allowed only what it needs; views of candidate data are written to an audit log.", where: "src/lib/auth/permissions.ts, policy.ts", talksTo: "Mirrored in the Python service so both sides enforce the same rules." },
    ],
  },
  {
    id: "infra",
    title: "Infrastructure",
    blurb: "The plumbing that keeps it all running.",
    tint: "from-peach/70",
    items: [
      { name: "Docker Compose", mark: "Dk", colour: "#2496ed", purpose: "Runs the database, Redis, API and worker together for development.", where: "docker-compose.yml", talksTo: "The website runs alongside and connects to these services." },
      { name: "GitHub + Actions", mark: "GH", colour: "#24292f", purpose: "Version control, plus workflows to deploy the API and keep it awake.", where: ".github/workflows", talksTo: "Triggered by pushes to the main branch." },
      { name: "Vitest + pytest", mark: "T", colour: "#6e9f18", purpose: "Automated tests for the website and the Python service.", where: "tests/, backend/tests", talksTo: "Run against a separate test database." },
    ],
  },
  {
    id: "deploy",
    title: "Deployment",
    blurb: "Written and configured, not switched on yet.",
    tint: "from-sky/50",
    items: [
      { name: "Vercel", mark: "▲", colour: "#000000", purpose: "Would host the website for free.", where: "docs/DEPLOY_FREE.md", talksTo: "Supabase for data and the Hugging Face Space for AI.", status: "prepared" },
      { name: "Supabase", mark: "Sb", colour: "#3ecf8e", purpose: "Would host PostgreSQL and resume storage.", where: "docs/DEPLOY_FREE.md", talksTo: "The website and the API.", status: "prepared" },
      { name: "Hugging Face Space", mark: "HF", colour: "#ffb000", purpose: "Would run the API, worker and Redis in one private container.", where: "deploy/space", talksTo: "Reached by the website with a server-side token.", status: "prepared" },
    ],
  },
];

export type ArchNode = {
  id: string;
  label: string;
  sub: string;
  x: number;
  y: number;
  colour: string;
  simple: string;
  technical: string;
};

/** The architecture diagram (coordinates in a 1000 x 560 view box). */
export const NODES: ArchNode[] = [
  { id: "user", label: "You", sub: "Browser or phone", x: 500, y: 50, colour: "#ffd6e7",
    simple: "That's you! Everything starts with a click or a question.",
    technical: "The browser loads server-rendered pages and keeps a session cookie (HttpOnly, SameSite=Lax). Kairi's chat history stays in this tab's session storage." },
  { id: "web", label: "Website", sub: "Next.js 16 · React 19", x: 500, y: 165, colour: "#cdebff",
    simple: "The face of Talentra: it draws the pages and passes your requests to the right place.",
    technical: "App Router with server components. A proxy redirects signed-out visitors, and requests to /api/v1/* are forwarded to FastAPI with the cookie and a request id, never a browser-supplied service token." },
  { id: "api", label: "Core API", sub: "Route handlers · Prisma", x: 260, y: 300, colour: "#fff0b3",
    simple: "The rule-keeper: it checks who you are and what you're allowed to do, then saves your changes.",
    technical: "Next.js route handlers with Zod validation, CSRF origin checks, role policies and audit logging. Business logic lives in src/server and uses Prisma 7 with the pg driver adapter." },
  { id: "ai", label: "AI service", sub: "FastAPI · Python", x: 740, y: 300, colour: "#e6ddff",
    simple: "The brain for the clever stuff: reading resumes, finding matches, answering questions, and me!",
    technical: "FastAPI with Pydantic and async SQLAlchemy. It validates the same session cookie, rate-limits, and routes model calls through one gateway that enforces the personal-data policy and token budgets." },
  { id: "db", label: "PostgreSQL", sub: "pgvector · full-text", x: 380, y: 455, colour: "#c8f2dc",
    simple: "The memory: every profile, job and application lives here, safe and organised.",
    technical: "PostgreSQL 16 with pgvector embeddings, trigram and full-text indexes, CHECK constraints and an audit log. Prisma migrations own the schema." },
  { id: "worker", label: "Workers", sub: "Celery · Redis", x: 620, y: 455, colour: "#ffd8c2",
    simple: "The helpers who work in the background, so you never wait for slow jobs.",
    technical: "Celery workers consume a Redis queue: resume parsing (PyMuPDF, python-docx), chunking, local embeddings (sentence-transformers), indexing and re-scoring." },
  { id: "llm", label: "AI models", sub: "Gemini · Grok · OpenAI", x: 880, y: 455, colour: "#f3e8ff",
    simple: "The language models I talk to. Your contact details are masked before anything is sent.",
    technical: "External providers chosen in AI operations, with priority-ordered fallback. Personal data is blocked unless an administrator allows it; usage and cost are recorded as metadata only." },
];

export const EDGES: [string, string][] = [
  ["user", "web"], ["web", "api"], ["web", "ai"], ["api", "db"], ["ai", "db"], ["ai", "worker"], ["worker", "db"], ["ai", "llm"],
];

export type Journey = { id: string; label: string; steps: { node: string; text: string }[] };

export const JOURNEYS: Journey[] = [
  {
    id: "apply",
    label: "Apply for a job",
    steps: [
      { node: "user", text: "You press Apply and choose a resume." },
      { node: "web", text: "The website sends the request with your session cookie." },
      { node: "api", text: "The core API checks your session, your role and the job's rules." },
      { node: "db", text: "The application and its first status are saved together, and the employer is notified." },
    ],
  },
  {
    id: "resume",
    label: "Upload a resume",
    steps: [
      { node: "user", text: "You upload a PDF or Word file." },
      { node: "web", text: "The website forwards it to the AI service." },
      { node: "ai", text: "FastAPI checks the file type and size, stores it and queues the work." },
      { node: "worker", text: "A worker extracts the text, finds sections and skills, masks contact details and embeds the chunks." },
      { node: "db", text: "Chunks and vectors are saved, and the Resumes page shows what was found." },
    ],
  },
  {
    id: "kairi",
    label: "Ask Kairi",
    steps: [
      { node: "user", text: "You type a question." },
      { node: "web", text: "The website forwards it with your recent messages and the page you're on." },
      { node: "ai", text: "Kairi's service adds the platform guide, masks contact details and checks your daily budget." },
      { node: "llm", text: "A language model writes the reply and picks my expression." },
      { node: "user", text: "I answer, with the face to match!" },
    ],
  },
  {
    id: "signin",
    label: "Sign in",
    steps: [
      { node: "user", text: "You enter your email and password (or continue with Google)." },
      { node: "web", text: "The sign-in request is rate-limited and checked for its origin." },
      { node: "api", text: "The password is verified against its Argon2 hash; device limits are checked." },
      { node: "db", text: "A session is created and the sign-in is recorded in your history." },
    ],
  },
];
