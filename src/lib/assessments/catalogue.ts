/**
 * Sample assessments seeded as reference data. Each answer is the index of the correct option.
 * The answers stay on the server: candidates receive the prompts and options only.
 */
export type Question = { prompt: string; options: string[]; answer: number };
export type AssessmentSeed = { title: string; skillArea: string; description: string; durationMin: number; questions: Question[] };

export const SAMPLE_ASSESSMENTS: AssessmentSeed[] = [
  {
    title: "SQL basics",
    skillArea: "SQL",
    description: "Filtering, joins, grouping and keys in standard SQL.",
    durationMin: 10,
    questions: [
      { prompt: "Which clause filters groups after GROUP BY?", options: ["WHERE", "HAVING", "ORDER BY", "LIMIT"], answer: 1 },
      { prompt: "Which join returns only rows that have a match in both tables?", options: ["INNER JOIN", "LEFT JOIN", "FULL OUTER JOIN", "CROSS JOIN"], answer: 0 },
      { prompt: "What does COUNT(column) leave out?", options: ["Duplicate values", "NULL values", "Zero values", "Empty strings"], answer: 1 },
      { prompt: "Which statement removes every row but keeps the table?", options: ["DROP TABLE", "TRUNCATE TABLE", "ALTER TABLE", "DROP SCHEMA"], answer: 1 },
      { prompt: "A primary key column holds:", options: ["Duplicate values", "NULL values", "Unique, non-null values", "Only integers"], answer: 2 },
      { prompt: "Which keyword removes duplicate rows from a SELECT result?", options: ["UNIQUE", "DISTINCT", "SINGLE", "ONLY"], answer: 1 },
    ],
  },
  {
    title: "JavaScript fundamentals",
    skillArea: "JavaScript",
    description: "Types, arrays and equality in modern JavaScript.",
    durationMin: 10,
    questions: [
      { prompt: "What does typeof null return?", options: ['"null"', '"undefined"', '"object"', '"number"'], answer: 2 },
      { prompt: "Which array method adds an element to the end?", options: ["shift", "unshift", "push", "pop"], answer: 2 },
      { prompt: "What is the value of 0.1 + 0.2 === 0.3?", options: ["true", "false", "It throws an error", "undefined"], answer: 1 },
      { prompt: "Which declaration cannot be reassigned?", options: ["var", "let", "const", "function"], answer: 2 },
      { prompt: "What does === compare?", options: ["Value only", "Value and type", "Type only", "Memory address only"], answer: 1 },
      { prompt: "What does [1, 2, 3].map(x => x * 2) return?", options: ["[1, 2, 3]", "[2, 4, 6]", "6", "undefined"], answer: 1 },
    ],
  },
  {
    title: "Workplace English",
    skillArea: "Communication",
    description: "Clear, correct English for emails and meetings.",
    durationMin: 10,
    questions: [
      { prompt: "Choose the correct sentence.", options: ["Please find the report attached.", "Please find attached with the report.", "Kindly find the attached report herewith attached.", "Please found the report attached."], answer: 0 },
      { prompt: "I look forward to ___ from you.", options: ["hear", "hearing", "heard", "be hearing"], answer: 1 },
      { prompt: "Which is the most suitable way to decline a meeting?", options: ["Thank you for the invitation; unfortunately I have a prior commitment at that time.", "I can't come.", "Not possible.", "Why is this meeting needed?"], answer: 0 },
      { prompt: "Neither the manager nor the team members ___ available.", options: ["is", "are", "was being", "be"], answer: 1 },
      { prompt: "The company updated ___ leave policy.", options: ["it's", "its", "its'", "it is"], answer: 1 },
      { prompt: 'What does "ASAP" stand for?', options: ["As simple as possible", "As soon as possible", "As shown and planned", "At some agreed point"], answer: 1 },
    ],
  },
];
