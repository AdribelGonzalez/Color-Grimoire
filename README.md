# Color Grimoire

A cozy, installable web app for your coloring supplies: **stash & swatch book**, **palettes from screenshots**,
**page planner with color pins**, **paper lab**, and your **coloring book library**.
Day theme = Coco Wyo lavender paper; night theme = Grimoire plum-and-candlelight.

Built with Next.js (App Router), React, Tailwind, Lucide and Supabase (Auth, Postgres, Storage). Deploys to Vercel.

---

## One-time setup (about 15 minutes)

### 1. Create the Supabase project
1. Go to [supabase.com](https://supabase.com) → **New project** (the free tier is plenty).
2. Open **SQL Editor** → **New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), and click **Run**.
3. New query → paste [`supabase/seed-catalog.sql`](supabase/seed-catalog.sql) → **Run**.
   This loads the shared catalog: 25 sets (Ohuhu Honolulu 344 / Oahu 320 with all colors), 11 papers and 41 coloring books.

### 1b. Updates
When an update adds a file to [`supabase/migrations/`](supabase/migrations/), run it once in the SQL Editor
(**before** the new version deploys). Fresh installs: run `schema.sql`, then every file in `migrations/` in order.

| File | What it adds |
|---|---|
| `002_shared_paper_tags_pair_notes.sql` | Shared "on paper" colors and tags, pairing notes, palette reference images and source links |
| `003_book_pages_sharing_covers.sql` | Book pages from PDFs/photos, physical/scanned/digital, covers, sharing planned pages |
| `004_fix_parent_owner_check.sql` | Fixes the "record new has no field project_id" error when saving palettes |
| `005_book_details.sql` | Book publisher, imprint, description, release date, editions, link |
| `006_coco_wyo_catalog.sql` | The Coco Wyo catalog (50 books; 16 Penguin Random House editions) from cocowyo.com + penguinrandomhouse.com |
| `007_fill_pins.sql` | Paint-bucket "fill" pins in the planner |

### 2. Lock sign-in to invited people and create your logins
1. **Authentication → Sign In / Providers**: turn **off** "Allow new users to sign up". Keep **Email** enabled.
2. **Authentication → Users → Add user → Create new user**: enter your email and a password, tick **Auto Confirm User**.
   Do the same for your friend. You both sign in on the **Password** tab (the default).
3. *Optional, email codes:* Supabase only lets you edit email templates after you add custom SMTP
   (**Authentication → Emails → SMTP Settings**, e.g. Gmail with an app password). Then edit the **Magic Link** template to
   `<p>Your Color Grimoire code: <strong>{{ .Token }}</strong></p>` and the "Email me a code" tab will work.

### 3. Load your personal library
1. Open [`supabase/seed-my-library.sql`](supabase/seed-my-library.sql), replace `YOUR-EMAIL@example.com` (line 9) with your login email.
2. Paste it into the SQL Editor and **Run**. This marks your sets as owned, adds your open-stock pencils, tools,
   papers with your test notes, and your 41 books linked to your Google Drive PDFs.
   (Your friend doesn't run this; they pick their own sets in the app.)

### 4. Deploy to Vercel
1. Push this repo to GitHub (it's already there) and in [vercel.com](https://vercel.com) → **Add New → Project** → import it.
2. Add the two environment variables from [`.env.local.example`](.env.local.example)
   (Supabase → Project Settings → API: *Project URL* and *anon public* key).
3. Deploy. Share the `*.vercel.app` link with your friend.

### 5. Install it on iPhone / iPad
Open the link in **Safari** → **Share** → **Add to Home Screen**. On a laptop (Chrome/Edge) use the install icon in the address bar.

---

## Day-to-day

| Where | What |
|---|---|
| **Stash** | Every color you own, grouped by color family. Filter by family, medium, set, tag or "needs a swatch". Type a hex to find your closest marker, pen and pencil. Tap a flower → ✏️ to set **how it looks on your paper** (private), fix the **shared chart color**, tags and notes. |
| **More → My sets** | Mark sets as Own / Incoming / Wishlist. **Add a set**, paste its codes, then use **Swatch card** to photograph your swatched card and tap each square to fill in colors. |
| **Palettes** | Read marker codes off a shared palette screenshot (on-device OCR), tap colors with a magnifier, auto-extract the 5 main ones, pick from your supplies, or use the color-theory **Generator** (harmony + vibe + locked colors). Colors snap to your chosen sets (Honolulu/Oahu by default). Add a reference image and source link. |
| **Planner** | Plan from a book page or a photo; quick-add a book, palette or paper. **Fill** taps paint the white area (bounded by the lines) with the marker color, or drop plain pins; drag to move, hide pins/colors to see the art. **Share** a page with your friend (they see it under *Shared with me* and can copy it), and **Print** it with optional pins + legend. |
| **Paper** | Your papers and test notes, a paper simulator (white / cream / toothy + your own papers) with split compare, and real photo tests. |
| **Books** | Covers, physical / scanned / digital, and each book's **pages**: import them from the PDF (rendered on your device) or from photos, then Plan or Print any page. Drive links and pages are private. |
| **More** | Day/Night/Match-device theme (syncs across devices), **backup download** (full JSON + stash CSV), shared edit history with **Undo**, password, sign out. |

### Sharing rules
* **Shared by everyone:** sets, colors, papers, book titles. Anyone can add or edit; every edit is saved in history and can be undone from **More**.
  Only whoever added an entry can delete it; the seeded entries can't be deleted from the app.
* **Private to you:** your stash, paper-color tweaks, tags, notes, palettes, projects, pins, photos, Drive links.
* Photos are shrunk to 1600px WebP in the browser before upload and stored in a private bucket (only your folder is readable by you).

---

## Developing

```bash
cp .env.local.example .env.local   # fill in your Supabase URL + anon key
npm install
npm run dev                         # http://localhost:3000
```

* `npm run build` – production build (also type-checks).
* `npm run seed:build` – regenerates `supabase/seed-*.sql` from `data/*.json` after editing the data files.
* `prototype/` – the original HTML prototype the design is based on.

Color matching uses CIEDE2000 (ΔE): **Twin** < 2.5, **Very close** < 5, **Close** < 8, **Near** < 12, otherwise **Stand-in**.
