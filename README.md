# BK Arrow Capture

Standalone, mobile-first Progressive Web App (PWA) for collecting paired ground-truth arrow training photos (1 verified build sheet + 4 single-arrow zone photos) at an archery pro shop.

- **Pure HTML / CSS / Vanilla JS** — no build step required.
- **Role-gated login** — uses existing Blackstone Kinetics credentials (email + password only, no self-signup). Access is strictly limited to `owner`, `moderator`, and `pro_shop` roles (verified client-side and enforced server-side by Supabase Storage RLS).
- **Cloud upload + offline fallback** — uploads directly to private Supabase Storage bucket `arrow-training-raw` under `<user_id>/<sampleId>/` (`sheet.jpg`, `rear.jpg`, `shaft_a.jpg`, `shaft_b.jpg`, `tip.jpg`, `manifest.json`), and automatically falls back to downloading `${sampleId}.zip` if offline or the network is unavailable.
- **Built-in Captures tab** — browse, preview (via signed URLs), inspect `manifest.json`, download `.zip`, and delete captured samples according to role RLS (`owner`/`moderator` see all team samples; `pro_shop` sees only their own).
- **Offline-capable PWA** via `manifest.json` and `sw.js` (`bk-arrow-capture-v4`).

## 5-Step Guided Flow
1. **Sheet** — Portrait build sheet frame (cover customer name/phone).
2. **Rear** — Wide horizontal box for nock, wrap, and vanes.
3. **Shaft A** — Narrow horizontal box for brand/model text.
4. **Shaft B** — Narrow horizontal box after rotating 120–180° for spine & secondary text.
5. **Tip** — Macro horizontal box for collar, insert/outsert, and point.

Each shutter capture is cropped to the active cutout bounding box, resized to a max long edge of `1280px`, and encoded as JPEG (`0.85`). Each step also includes a gallery/camera file picker fallback and a `Skip` button.

## Access & Security
- Authentication and role verification run against Blackstone Kinetics Supabase Auth (`public.app_admins` and `public.user_roles`).
- Only `owner`, `moderator`, and `pro_shop` accounts can unlock the camera or upload samples.
- All uploads go to the private `arrow-training-raw` bucket with strict RLS policies:
  - `owner` and `moderator` can read/delete all captured samples.
  - `pro_shop` can insert/read/update/delete only inside their own `<user_id>/` folder.

## Deploy to Netlify (No More Drag-and-Drop)

### Option A — One-Command CLI Deploy (Fastest)
One-time setup in PowerShell from `C:\Users\ajdat\.gemini\antigravity\scratch\bk-arrow-capture`:

```powershell
npx netlify-cli login
npx netlify-cli link --id 035d4072-8ac8-4c89-8aea-7a649390380d
```

Then deploy to production anytime with:

```powershell
.\scripts\deploy.ps1
```

Or directly:

```powershell
npx netlify-cli deploy --prod --dir=.
```

> `.netlify/` is already in `.gitignore` so `.netlify/state.json` is never committed.

### Option B — Automatic `git push` Deploys via GitHub
1. Create a new standalone empty GitHub repository (e.g., `bk-arrow-capture` — separate from `blackstone-kinetics`).
2. Initialize and push this folder:
   ```powershell
   git init
   git add .
   git commit -m "Initial BK Arrow Capture PWA"
   git branch -M main
   git remote add origin https://github.com/<your-user>/bk-arrow-capture.git
   git push -u origin main
   ```
3. In Netlify, open `https://app.netlify.com/projects/bk-arrow-capture/configuration/deploys` → **Continuous deployment** → **Link repository**, choose your new `bk-arrow-capture` repo, keep **Build command** blank, and set **Publish directory** to `.`.

Every future push to `main` will deploy automatically.

## Install as a Standalone App
- **iOS (Safari):** Open `https://bk-arrow-capture.netlify.app` → tap **Share** → **Add to Home Screen**.
- **Android (Chrome):** Open `https://bk-arrow-capture.netlify.app` → tap **⋮** → **Add to Home screen** / **Install app**.

## Regenerating Logo & Icons
The source logo is stored at `Capture Flo Green with HEX.jpg`. Regenerate `logo-mark.png`, `favicon.png`, `icon-192.png`, `icon-512.png`, and `apple-touch-icon.png` anytime with:

```powershell
powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
```
