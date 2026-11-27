// "Read with Claude": reads marker codes (handwritten, tilted, on caps, "new/old" pairs) off a screenshot.
// Server-only: the Anthropic API key lives in Vercel env vars (ANTHROPIC_API_KEY), never in the browser.
// The app turns the returned text into markers with the same resolver as the keypad.
import Anthropic from '@anthropic-ai/sdk';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items', 'brand'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['code', 'paired_code', 'name'],
        properties: {
          code: { type: 'string', description: 'Marker code exactly as written, e.g. Y040, YR4, E44, BV05. Empty string if only a name is shown.' },
          paired_code: { type: ['string', 'null'], description: 'Second code when shown as a pair like "E44/E160", else null.' },
          name: { type: ['string', 'null'], description: 'Color name printed with it (e.g. on a marker cap: "Goldenrod"), else null.' },
        },
      },
    },
    brand: { type: ['string', 'null'], description: 'Marker brand or set if the image says so (e.g. "Ohuhu"), else null.' },
  },
} as const;

const PROMPT = `This picture shows the markers someone used for a coloring page: a TikTok/Instagram/Reddit screenshot, a handwritten swatch card, a "you will need" list, or photos of marker caps.

List every marker color code you can read, in reading order (top to bottom, then left to right).
- Copy each code exactly as written (keep letters and digits as they appear, e.g. "Y040", "YR4", "BV05"). Handwritten codes count.
- When two codes are written together as a pair like "E44/E160", put the first in "code" and the second in "paired_code".
- If a color name is printed with the code (marker caps often say e.g. "Goldenrod"), put it in "name". If only a name is shown, leave "code" empty.
- Ignore app interface text, usernames, like counts, captions and pencils/paints that have no code.
- Do not guess: skip any code you cannot read.`;

export async function POST(req: Request) {
  // only signed-in Color Grimoire users may use the key
  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: 'Please sign in again.' }, { status: 401 });

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: 'not_configured' }, { status: 501 });
  }

  const body = (await req.json().catch(() => null)) as { image?: string } | null;
  const m = body?.image?.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
  if (!m) return NextResponse.json({ error: 'Send a JPEG, PNG or WebP image.' }, { status: 400 });
  if (m[2].length > 7_000_000) return NextResponse.json({ error: 'Image is too large.' }, { status: 413 });

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA as unknown as Record<string, unknown> } },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: m[1] as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: m[2] } },
            { type: 'text', text: PROMPT },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal') {
      return NextResponse.json({ error: 'Claude could not read this image.' }, { status: 422 });
    }
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return NextResponse.json({ error: 'No answer from Claude.' }, { status: 502 });
    const parsed = JSON.parse(text.text) as { items: { code: string; paired_code: string | null; name: string | null }[]; brand: string | null };
    return NextResponse.json(parsed);
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return NextResponse.json({ error: 'The Anthropic API key is not valid.' }, { status: 502 });
    if (e instanceof Anthropic.RateLimitError) return NextResponse.json({ error: 'Too many requests, try again in a minute.' }, { status: 429 });
    if (e instanceof Anthropic.APIError) return NextResponse.json({ error: `Claude API error (${e.status}).` }, { status: 502 });
    if (e instanceof SyntaxError) return NextResponse.json({ error: 'Could not understand Claude’s answer.' }, { status: 502 });
    throw e;
  }
}
