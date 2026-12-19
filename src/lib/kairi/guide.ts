import type { KairiExpression } from "@/components/kairi/kairi-character";

/**
 * Kairi's script for each real page. Routes mirror `src/components/shell/nav-config.ts`; the tour is
 * built from the signed-in user's own navigation, so a step exists only when the page does.
 * Keep the facts here in step with the pages (and with backend/app/kairi/knowledge.py).
 */
export type PageGuide = {
  name: string;
  /** Short line Kairi says when the user lands on the page (shown once per page per session). */
  greeting: string;
  expression: KairiExpression;
  /** Tour copy: what it is, why it exists, how to use it. Conversational, accurate. */
  tour: string;
  /** Questions offered as one-tap chips in the chat. */
  suggestions: string[];
};

export const PAGE_GUIDES: Record<string, PageGuide> = {
  "/app": {
    name: "Overview",
    greeting: "Look who's back! Ready to see how things are going?",
    expression: "happy",
    tour: "Welcome to your career headquarters! Think of it as mission control, except the mission is your next big move. Everything here is your real data: what's moving, what needs you, and what to do next.",
    suggestions: ["What should I focus on this week?", "How do I make my profile stand out?", "Explain this dashboard to me"],
  },
  "/app/jobs": {
    name: "Find jobs",
    greeting: "Ooh, new opportunities! Let's investigate.",
    expression: "excited",
    tour: "Your opportunity hub! Search and filter published jobs by keyword, place and work type. Open one to read the skills and screening questions, then apply with the resume you choose.",
    suggestions: ["How do I read a job description?", "Which skills do recruiters look for?", "How do I tailor my application?"],
  },
  "/app/applications": {
    name: "Applications",
    greeting: "Let's see where your applications stand.",
    expression: "curious",
    tour: "No more wondering whether you applied to that company three weeks ago! Every application lives here with its current status (applied, shortlisted, interview, offered and so on) and its full history. You can withdraw one if plans change.",
    suggestions: ["How long should I wait before following up?", "What does 'shortlisted' mean?", "How do I prepare for an interview?"],
  },
  "/app/saved": {
    name: "Saved jobs",
    greeting: "Your little treasure chest of jobs.",
    expression: "happy",
    tour: "Spotted something interesting but not ready to apply? Save it and it waits for you here.",
    suggestions: ["How do I decide which job to apply for first?"],
  },
  "/app/intelligence": {
    name: "AI Intelligence",
    greeting: "Brainy mode activated. Ask away!",
    expression: "explaining",
    tour: "Ask questions and get answers drawn from documents you're allowed to see, each with its sources, plus explained match scores. It's search with receipts.",
    suggestions: ["How does matching work?", "What is RAG, in simple words?"],
  },
  "/app/profile": {
    name: "My profile",
    greeting: "Let's give your professional profile a little glow-up!",
    expression: "excited",
    tour: "Your professional story: headline, summary, experience, education and skills, with a completion score. A complete profile is how employers find you, so it's worth the polish.",
    suggestions: ["Write me a strong headline", "Which skills should I add?", "How do I describe my experience?"],
  },
  "/app/resumes": {
    name: "Resumes",
    greeting: "Resume glow-up? Say less. Let's get started!",
    expression: "excited",
    tour: "Your resume studio! Upload a PDF or Word resume and Talentra reads it in the background: it pulls out the sections and skills, and you can add the skills it finds to your profile in one click.",
    suggestions: ["How do I make my resume better?", "What happens when I upload a resume?", "Which format should I use?"],
  },
  "/app/assessments": {
    name: "Assessments",
    greeting: "Time to level up those skills!",
    expression: "curious",
    tour: "Short timed skill tests. Your latest score appears on your profile for hiring teams who can see it, and you can retake a test after a short wait.",
    suggestions: ["How should I prepare for a skills test?"],
  },
  "/app/privacy": {
    name: "Privacy & blocking",
    greeting: "Your data, your rules.",
    expression: "explaining",
    tour: "You decide who sees you: set your profile's visibility, choose whether recruiters see your contact details, and block companies or people. Your current employer never needs to know you're looking!",
    suggestions: ["Who can see my profile?", "What does blocking a company do?"],
  },
  "/app/notifications": {
    name: "Notifications",
    greeting: "Here's what's new.",
    expression: "curious",
    tour: "Status changes, interview invitations, offers and other updates land here, so nothing slips past you.",
    suggestions: ["What do these updates mean?"],
  },
  "/app/settings": {
    name: "Settings & security",
    greeting: "Safety check time.",
    expression: "explaining",
    tour: "Your password, signed-in devices and sessions, recent sign-ins, and the option to link a Google account.",
    suggestions: ["How is my account kept secure?"],
  },
  "/app/employer/jobs": {
    name: "Jobs",
    greeting: "Let's find someone wonderful for these roles.",
    expression: "excited",
    tour: "Create job requirements with skills, experience, salary and screening questions, then publish when they're ready and close them when they're filled.",
    suggestions: ["How do I write a great job description?", "Which screening questions work well?"],
  },
  "/app/employer/pipeline": {
    name: "Pipeline",
    greeting: "Career chaos detected. Deploying organisational skills!",
    expression: "explaining",
    tour: "A board of applicants by stage. Move people from applied to shortlisted, interview, offer and joined, and every move is recorded in their history.",
    suggestions: ["How should I use the pipeline stages?", "How are match scores worked out?"],
  },
  "/app/employer/interviews": {
    name: "Interviews",
    greeting: "Interview day energy!",
    expression: "happy",
    tour: "Schedule interview rounds for shortlisted applicants with someone from your team, and reschedule or cancel when plans change.",
    suggestions: ["What makes a fair interview process?"],
  },
  "/app/employer/offers": {
    name: "Offers",
    greeting: "The best part of hiring!",
    expression: "celebrating",
    tour: "Make offers and keep track of whether they're accepted.",
    suggestions: ["How do I write a clear offer?"],
  },
  "/app/candidates": {
    name: "Candidates",
    greeting: "Let's meet some talent.",
    expression: "curious",
    tour: "Search the candidate profiles you're allowed to see. Candidates' privacy choices are respected, and every view of their data is recorded.",
    suggestions: ["How do I search candidates well?"],
  },
  "/app/sourcing": {
    name: "Sourcing requests",
    greeting: "Teamwork makes the hiring work.",
    expression: "happy",
    tour: "Ask consultants to find candidates for a role, and follow each request.",
    suggestions: ["When should I use a consultant?"],
  },
  "/app/outreach": {
    name: "Outreach",
    greeting: "Time to say hello to great people.",
    expression: "excited",
    tour: "Campaigns that invite candidates to apply for your roles.",
    suggestions: ["How do I write an outreach message people reply to?"],
  },
  "/app/workforce": {
    name: "Workforce intelligence",
    greeting: "Let's see what those numbers are telling us.",
    expression: "explaining",
    tour: "Numbers, but make them useful! Your hiring funnel, recruitment trends, which skills are in demand against the talent available, and forecasts once there's enough data.",
    suggestions: ["How do I read the hiring funnel?"],
  },
  "/app/organisation": {
    name: "Organisation",
    greeting: "Home base for your team.",
    expression: "happy",
    tour: "Your organisation's details and the people in your team.",
    suggestions: ["How do I invite a teammate?"],
  },
  "/app/billing": {
    name: "Billing",
    greeting: "The money corner.",
    expression: "explaining",
    tour: "Your organisation's plan and licences.",
    suggestions: ["What does my plan include?"],
  },
  "/app/students": {
    name: "Students",
    greeting: "Your future stars!",
    expression: "excited",
    tour: "Your institution's students and how their placements are going.",
    suggestions: ["How can I help students get placed?"],
  },
  "/app/admin/users": { name: "Users", greeting: "Keeping the platform tidy.", expression: "explaining", tour: "Every account on the platform: roles, status and access.", suggestions: [] },
  "/app/admin/organisations": { name: "Organisations", greeting: "All the teams in one place.", expression: "explaining", tour: "Employers, consultancies and institutions on the platform.", suggestions: [] },
  "/app/admin/audit": { name: "Audit trail", greeting: "Every important action, on the record.", expression: "explaining", tour: "A record of sensitive actions, such as views of candidate data and changes to access.", suggestions: [] },
  "/app/admin/pipelines": { name: "Data pipelines", greeting: "Data, flowing nicely.", expression: "explaining", tour: "Data jobs with their last run, freshness and any data-quality issues to review.", suggestions: [] },
  "/app/admin/ai-operations": { name: "AI operations", greeting: "My control room!", expression: "excited", tour: "Which AI providers are connected, how much they're used and what it costs, latency and errors. Prompts and answers are never stored here, only metadata.", suggestions: [] },
  "/app/admin/billing": { name: "Plans", greeting: "Plans and pricing.", expression: "explaining", tour: "The plans organisations can subscribe to.", suggestions: [] },
  "/app/admin/hackathon-db": { name: "Hackathon database", greeting: "Big data corner.", expression: "curious", tour: "A read-only explorer for the large hackathon dataset.", suggestions: [] },
  "/app/admin/master-data": { name: "Reference data", greeting: "The building blocks.", expression: "explaining", tour: "Lists the whole platform uses: skills, cities, industries, qualifications and more.", suggestions: [] },
  "/app/admin/restrictions": { name: "Restrictions", greeting: "Safety rails.", expression: "explaining", tour: "Restrictions placed on accounts or organisations.", suggestions: [] },
  "/app/behind-the-magic": {
    name: "Behind the Magic",
    greeting: "Welcome behind the scenes. Time to get technical!",
    expression: "explaining",
    tour: "Curious what powers all this? Peek behind the curtain at the real technology: the website, the API, the database and the AI, and how they talk to each other.",
    suggestions: ["Explain the architecture simply", "How does the backend talk to the frontend?", "What happens when I upload a resume?", "How is authentication done?"],
  },
};

const FALLBACK: PageGuide = {
  name: "this page",
  greeting: "Hey superstar! What's the career mission today?",
  expression: "happy",
  tour: "",
  suggestions: ["What can you help me with?", "Give me a tour of Talentra"],
};

/** The guide for a path: exact match first, then the longest matching parent route. */
export function guideFor(path: string): PageGuide {
  if (PAGE_GUIDES[path]) return PAGE_GUIDES[path];
  let best: string | null = null;
  for (const route of Object.keys(PAGE_GUIDES)) {
    if (route !== "/app" && path.startsWith(`${route}/`) && (!best || route.length > best.length)) best = route;
  }
  return best ? PAGE_GUIDES[best] : FALLBACK;
}

export const KAIRI_SIGN_OFF = "Big dreams, little steps, endless possibilities. I'm rooting for you! 🌸";
export const KAIRI_TAGLINE = "Your little guide to big career moves.";

/** Midnight Serenity: the same Kairi, a little calmer. Only the words change; what Kairi can do does not. */
export const KAIRI_MIDNIGHT = {
  hello: "It's a peaceful little moment. What shall we work on today? 🌙",
  clarity: "Need a little clarity? I'm right here.",
  signOff: "Take a breath. You're doing just fine. Let's make tomorrow a little brighter, one small step at a time. 🌙",
};
