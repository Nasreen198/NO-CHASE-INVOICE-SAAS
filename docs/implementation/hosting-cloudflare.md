# Moving the web app to Cloudflare Pages (decision D41)

**Decided:** Nasreen, 2026-11-26, at Razeen's request. **Done 2026-11-26:** live at `https://nochase.pages.dev`; Render deleted. The web app moves to **Cloudflare Pages**, and **nothing runs on Render** afterwards.

## What runs where after the move
| Part | Where |
|---|---|
| Web app (React static build) | **Cloudflare Pages** |
| API | Supabase Edge Function on the demo project (D42, already live) |
| Database, sign-in, scheduled jobs | Supabase (already live) |
| Render | Nothing. The suspended API service and the static site are deleted at the end |

## Steps for Nasreen
Agents never create accounts or type credentials, so these are yours. Do them in order, and tell me after each numbered step.

1. **Create a free Cloudflare account** at https://dash.cloudflare.com/sign-up.
2. Go to **Workers & Pages → Create → Pages → Connect to Git**, and pick the GitHub repository `Nasreen198/NO-CHASE-INVOICE-SAAS`.
3. **Project settings:**

   | Setting | Value |
   |---|---|
   | Project name | `nochase` (gives `https://nochase.pages.dev`; if it's taken, tell me the address you get) |
   | Production branch | `main` |
   | Framework preset | None |
   | Build command | `npm ci --include=dev && npm run build -w @nochase/web` |
   | Build output directory | `apps/web/dist` |
   | Root directory | *(leave empty)* |

4. **Environment variables (Production):** before the first build, under **Settings → Variables**:

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `24` |
   | `VITE_API_URL` | `https://ikaavqmrfbjlokujauag.supabase.co/functions/v1/api` |
   | `VITE_API_REGION` | `eu-west-1` |
   | `VITE_SUPABASE_URL` | `https://ikaavqmrfbjlokujauag.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | the demo project's **publishable** key (`sb_publishable_…`), the same as on Render. **Never** the secret key; the build refuses a secret key |

5. **Allow the new address in the API.** I add `https://nochase.pages.dev` to `apps/api/.env.edge-demo`; you then run:
   ```powershell
   npx supabase secrets set --project-ref ikaavqmrfbjlokujauag --env-file apps/api/.env.edge-demo
   ```
6. **Allow sign-in from the new address.** In Supabase, open the **demo** project → **Authentication → URL Configuration**:
   - Set **Site URL** to `https://nochase.pages.dev`.
   - Add it under **Redirect URLs**.
7. **I check the Pages site, read-only:** security headers, the sign-in page, the API answering, no console errors. Then you sign in once and look around.
8. **Finally, Render:** delete the suspended `nochase-api` service and the `nochase-web` static site, in each service's **Settings → Delete**. I then remove `render.yaml` from the repository.

## What's already done in the code
- **`apps/web/public/_headers`:** the same security headers as Render. The browser may only talk to `*.supabase.co`.
- **Single-page app:** Pages serves `index.html` for app paths by itself, so no redirect rules are needed.

## Notes
- **Cloudflare preview builds** (one per branch, `<hash>.nochase.pages.dev`) **can't call the API.** That's on purpose: the API allows exact addresses only.
- **Free plan:** 500 builds a month and unlimited visits. Pages never sleeps.
