// Ask's backend. POST /ask { question, page, history } -> one short, sourced answer from Claude Haiku.
// The API key stays here (Wrangler secret ANTHROPIC_API_KEY). Logs keep the question and state, never the IP.

import Anthropic from '@anthropic-ai/sdk';
import { ANSWER_TOOL, SYSTEM, contextText, type Context } from './prompt';

interface Env {
  ANTHROPIC_API_KEY: string;
  /** Local tests only: points the SDK at a stub. Unset in production. */
  ANTHROPIC_BASE_URL?: string;
  ASK_KV: KVNamespace;
  CONTEXT_URL: string;
  DAILY_LIMIT?: string;
}

type Exchange = { q: string; a: string };
type Answer = {
  text: string;
  anchor: string | null;
  page: string | null;
  rule: number;
  why: string;
  followup: string | null;
  state: 'answer' | 'unsure' | 'offtopic';
};

const MODEL = 'claude-haiku-5-5';
const MAX_QUESTION = 200;
const MAX_HISTORY = 3;
const MAX_TURN = 600;
const MAX_BODY = 8_000;
const DAY = 86_400;
const SITE = 'https://enzo-buranello.github.io';
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const allowed = (origin: string | null) => !!origin && (origin === SITE || LOCAL.test(origin));

const cors = (origin: string) => ({
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
});

const json = (body: unknown, status: number, origin: string) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...cors(origin) },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// The rate key is a salted hash of the IP and the day: the IP itself is never stored.
async function rateKey(ip: string, day: string) {
  const bytes = new TextEncoder().encode(`${day}:${ip}:ask`);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = [...new Uint8Array(hash)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `rate:${day}:${hex}`;
}

let cached: { at: number; ctx: Context; system: string; anchors: Map<string, string> } | null = null;
async function loadContext(env: Env) {
  if (cached && Date.now() - cached.at < 300_000) return cached;
  const res = await fetch(env.CONTEXT_URL, { cf: { cacheTtl: 300 } } as RequestInit);
  if (!res.ok) throw new Error(`context ${res.status}`);
  const ctx = (await res.json()) as Context;
  cached = {
    at: Date.now(),
    ctx,
    system: contextText(ctx),
    anchors: new Map(ctx.blocks.map((b) => [b.id, b.page])),
  };
  return cached;
}

function userTurn(question: string, page: string, history: Exchange[]) {
  const past = history.map((h) => `Visitor: ${h.q}\nAsk: ${h.a}`).join('\n\n');
  return [
    past && `Earlier in this conversation:\n${past}`,
    `The visitor is on the page: ${page || 'unknown'}.`,
    `Question: ${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

// Never trust the model blindly: the anchor must exist, and its page comes from the context.
function tidy(raw: Partial<Answer>, anchors: Map<string, string>): Answer {
  const state = raw.state === 'unsure' || raw.state === 'offtopic' ? raw.state : 'answer';
  const anchor = typeof raw.anchor === 'string' && anchors.has(raw.anchor) ? raw.anchor : null;
  const rule = Number.isInteger(raw.rule) && raw.rule! >= 1 && raw.rule! <= 8 ? raw.rule! : state === 'answer' ? 3 : state === 'unsure' ? 4 : 8;
  return {
    text: str(raw.text, 400),
    anchor: state === 'unsure' ? null : anchor,
    page: state === 'unsure' || !anchor ? null : anchors.get(anchor)!,
    rule,
    why: str(raw.why, 240),
    followup: state === 'answer' ? str(raw.followup, 120) || null : null,
    state,
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get('Origin');
    const url = new URL(request.url);
    if (url.pathname !== '/ask') return new Response('Not found', { status: 404 });
    if (!allowed(origin)) return new Response('Forbidden', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin!) });
    if (request.method !== 'POST') return json({ error: 'method' }, 405, origin!);

    // Input
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413, origin!);
    let body: { question?: unknown; page?: unknown; history?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'bad_json' }, 400, origin!);
    }
    const question = str(body.question, MAX_QUESTION);
    if (!question) return json({ error: 'empty' }, 400, origin!);
    const page = str(body.page, 64);
    const history: Exchange[] = (Array.isArray(body.history) ? body.history : [])
      .slice(-MAX_HISTORY)
      .map((h: { q?: unknown; a?: unknown }) => ({ q: str(h?.q, MAX_TURN), a: str(h?.a, MAX_TURN) }))
      .filter((h) => h.q && h.a);

    // 20 questions per IP per day (KV is eventually consistent: the cap is approximate, which is fine here).
    const day = new Date().toISOString().slice(0, 10);
    const key = await rateKey(request.headers.get('CF-Connecting-IP') ?? 'local', day);
    const count = Number((await env.ASK_KV.get(key)) ?? 0);
    if (count >= Number(env.DAILY_LIMIT ?? 20)) return json({ limited: true }, 429, origin!);
    ctx.waitUntil(env.ASK_KV.put(key, String(count + 1), { expirationTtl: 2 * DAY }));

    try {
      const context = await loadContext(env);
      const client = new Anthropic({
        apiKey: env.ANTHROPIC_API_KEY,
        baseURL: env.ANTHROPIC_BASE_URL || undefined,
        maxRetries: 1,
        timeout: 15_000,
      });
      const res = await client.messages.create({
        model: MODEL,
        max_tokens: 300,
        system: [
          { type: 'text', text: SYSTEM },
          { type: 'text', text: context.system, cache_control: { type: 'ephemeral' } },
        ],
        tools: [ANSWER_TOOL],
        tool_choice: { type: 'tool', name: 'answer' },
        messages: [{ role: 'user', content: userTurn(question, page, history) }],
      });
      const call = res.content.find((b) => b.type === 'tool_use' && b.name === 'answer');
      if (res.stop_reason === 'refusal' || !call || call.type !== 'tool_use') throw new Error(`no answer (${res.stop_reason})`);
      const answer = tidy(call.input as Partial<Answer>, context.anchors);
      if (!answer.text) throw new Error('empty answer');

      // Anonymous log for a future Lab note: the question, the state, the page. No IP, no id.
      ctx.waitUntil(
        env.ASK_KV.put(
          `log:${Date.now()}:${crypto.randomUUID().slice(0, 8)}`,
          JSON.stringify({ q: question, state: answer.state, page, anchor: answer.anchor, at: new Date().toISOString() }),
          { expirationTtl: 180 * DAY },
        ),
      );
      return json(answer, 200, origin!);
    } catch (err) {
      console.error('ask failed', err instanceof Error ? err.message : err);
      return json({ error: 'upstream' }, 502, origin!);
    }
  },
} satisfies ExportedHandler<Env>;
