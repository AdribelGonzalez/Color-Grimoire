// Auto-tag: suggests tags for a few coloring book pages at once. The app shows them for approval before saving.
// Server-only: the Anthropic API key lives in Vercel env vars (ANTHROPIC_API_KEY), never in the browser.
import Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_PAGES = 6;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pages'],
  properties: {
    pages: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['page', 'tags'],
        properties: {
          page: { type: 'integer', description: 'The page number as labeled before its image (1, 2, 3...).' },
          tags: { type: 'array', items: { type: 'string' }, description: '3 to 8 short lowercase tags.' },
        },
      },
    },
  },
} as const;

const prompt = (known: string[]) => `These are pages from adult coloring books (black line art, sometimes partly colored). Suggest tags for each page so the person can later find pages by mood or subject.

For each page give 3 to 8 tags covering:
- the main subjects (e.g. "cat", "mushrooms", "cottage", "girl", "food")
- setting or theme (e.g. "kitchen", "forest", "christmas", "halloween", "witchy", "ocean")
- season when clear ("winter", "autumn")
- mood or feel (e.g. "cozy", "spooky", "whimsical", "cute")

Rules:
- Lowercase, 1 or 2 words each, singular nouns where natural.
- The person already uses these tags. When one fits, use it with this exact spelling instead of a synonym or new spelling:
${known.length ? known.slice(0, 300).join(', ') : '(none yet)'}
- Only tag what is clearly in the picture. No tags about coloring itself ("line art", "coloring page", "black and white").
- Answer for every page, using the page numbers given.`;

export async function POST(req: Request) {
  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: 'not_configured' }, { status: 501 });

  const body = (await req.json().catch(() => null)) as { pages?: { image: string; label?: string }[]; known?: string[] } | null;
  const pages = (body?.pages ?? []).slice(0, MAX_PAGES);
  const known = (body?.known ?? []).filter((t) => typeof t === 'string').map((t) => t.slice(0, 40));
  if (!pages.length) return NextResponse.json({ error: 'No pages.' }, { status: 400 });

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  let size = 0;
  for (const [i, p] of pages.entries()) {
    const m = p.image?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
    if (!m) return NextResponse.json({ error: 'Send JPEG, PNG or WebP images.' }, { status: 400 });
    size += m[2].length;
    content.push({ type: 'text', text: `Page ${i + 1}${p.label ? ` (${p.label.slice(0, 120)})` : ''}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: m[1] as 'image/jpeg' | 'image/png' | 'image/webp', data: m[2] } });
  }
  if (size > 7_000_000) return NextResponse.json({ error: 'Images are too large.' }, { status: 413 });
  content.push({ type: 'text', text: prompt(known) });

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      messages: [{ role: 'user', content }],
    });
    if (response.stop_reason === 'refusal') return NextResponse.json({ error: 'Claude could not read these pages.' }, { status: 422 });
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return NextResponse.json({ error: 'No answer from Claude.' }, { status: 502 });
    const parsed = JSON.parse(text.text) as { pages: { page: number; tags: string[] }[] };
    const tags: string[][] = pages.map((_, i) => parsed.pages.find((p) => p.page === i + 1)?.tags ?? []);
    return NextResponse.json({ tags });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: 'The Anthropic API key is not valid.' }, { status: 502 });
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: 'Too many requests, try again in a minute.' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return NextResponse.json({ error: `Claude API error (${e.status}).` }, { status: 502 });
    if (e instanceof SyntaxError) return NextResponse.json({ error: 'Could not understand Claude’s answer.' }, { status: 502 });
    throw e;
  }
}
