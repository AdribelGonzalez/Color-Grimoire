// Which build is live, so an app left open can tell a newer one has been published.
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ build: process.env.NEXT_PUBLIC_BUILD ?? 'dev' }, { headers: { 'cache-control': 'no-store' } });
}
