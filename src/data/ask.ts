import { withBase } from '../lib/url';

// Ask, the portfolio agent (v2): three prewritten questions answered locally, free questions sent to the Worker.

export type AskState = 'idle' | 'think' | 'answer' | 'unsure' | 'asleep';

export const askImages: Record<AskState, string> = {
  idle: withBase('/ask/ask-idle.webp'),
  think: withBase('/ask/ask-think.webp'),
  answer: withBase('/ask/ask-answer.webp'),
  unsure: withBase('/ask/ask-unsure.webp'),
  asleep: withBase('/ask/ask-asleep.webp'),
};

export const rules = [
  'Never speaks first.',
  'Two lines, then offers more.',
  'Points to the source instead of paraphrasing it.',
  'Says “I don’t know” and hands you to Enzo.',
  'Speaks about Enzo, never as Enzo.',
  'Stays still while you read.',
  'Forgets you when you leave.',
  'Stays on topic: Enzo and his work.',
];

export type AskQuestion = {
  id: string;
  question: string;
  /** Answer text; omitted for an unsure answer (the fixed "I don't know" line is used). */
  answer?: string;
  unsure?: boolean;
  /** CTA to the source; for an unsure answer the CTA is "Email Enzo". */
  cta?: { label: string; href: string };
  /** 1-based index into rules. */
  rule: number;
  why: string;
};

export const unsureAnswer = 'I don’t know, and I won’t guess. Enzo will answer that himself.';

export const askCopy = {
  label: 'Ask about Enzo’s work',
  hint: 'Ask about my work',
  header: 'Ask · an agent, not Enzo',
  intro: 'Ask about Enzo’s work. I answer in two lines and show you where it comes from.',
  thinking: 'Reading the case studies…',
  why: 'Why this answer',
  emailCta: 'Email Enzo',
  placeholder: 'Ask about Enzo’s work',
  inputLabel: 'Your question',
  showMe: 'Show me →',
  limited: 'That’s enough questions for today. Enzo will happily answer the rest.',
  offline: 'I can’t reach my notes right now.',
  limitedWhy: 'A daily limit keeps Ask calm and cheap to run. Enzo answers the rest himself.',
  offlineWhy: 'Without my notes I could only guess, so I hand you to Enzo.',
  rulesToggle: 'How Ask behaves',
  close: 'Close',
};

export const questions: AskQuestion[] = [
  {
    id: 'tourism-agent',
    question: 'What did he do on the tourism agent?',
    answer: 'He launched it end to end: the conversation design first, then the data analysis that shaped its next version.',
    cta: { label: 'Read the case', href: withBase('/work/dpt-agent/') },
    rule: 3,
    why: 'The full story lives in the case study. I give the gist and send you there rather than retelling it.',
  },
  {
    id: 'code',
    question: 'Does he actually code?',
    answer: 'Yes. He builds his products alone, from Figma to release: SwiftUI for Nosh, Astro for this site.',
    cta: { label: 'See Nosh', href: withBase('/work/nosh/') },
    rule: 2,
    why: 'You asked a yes/no question. Two lines answer it; the link is there if you want depth.',
  },
  {
    id: 'salary',
    question: 'What salary is he looking for?',
    unsure: true,
    rule: 4,
    why: 'Nothing in the portfolio covers this. Guessing would cost your trust, so I hand you to the person who knows.',
  },
];
