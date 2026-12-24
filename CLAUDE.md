# Color Grimoire: notes for Claude sessions

## Branches and deploys
- `claude/practical-johnson-uidtos` is the main/production branch (there is no `main`). Vercel publishes it to production, and builds a preview for every other branch.
- Vercel (Hobby plan) blocks production deploys of commits made by anyone outside the owner's Vercel team. So Carla (the owner's friend, GitHub `Ebonakid`) never pushes to the main branch directly. Her changes arrive on the branch `carla`.
- Database changes are numbered SQL files in `supabase/migrations/`. The owner runs each one by hand in the Supabase SQL Editor before the code that needs it deploys. Number new ones after the highest existing file, and give the owner the SQL to run.

## When the owner says Carla has something ready
1. `git fetch origin carla claude/practical-johnson-uidtos`, merge `origin/carla` into `claude/practical-johnson-uidtos`, and push. That publishes the change under the owner's Vercel account.
2. If the owner has unfinished work on a Claude branch that touches the same files, merge `claude/practical-johnson-uidtos` into that branch before continuing on it.
3. Run `npx tsc --noEmit` after a merge. If the merge conflicts, or `carla` adds a new migration, tell the owner before pushing.

## Saving blends and book pages into the owner's library
Use `scripts/cg-import.mjs` (needs CG_SUPABASE_URL, CG_SUPABASE_ANON_KEY and CG_IMPORT_KEY, which live in the "Color-Grimoire" cloud environment). The key comes from More > Import key in the app and saves as its owner, so no SQL hand-off is needed. Blends and palettes (`palettes`, migrations 039-040: `append` adds to an existing palette, `line` links another marker set such as Kahuku 120): link codes to the owner's markers, skip ones already saved. Pages: `books` to find the book id, then `page` per picture; broaden tags with `src/lib/tagGroups.ts` first.
