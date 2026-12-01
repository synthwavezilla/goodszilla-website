# goodszilla-website

goodszilla.ca as a static Astro site on Cloudflare Pages. It's the same site as the old WordPress/Divi one: same look, same URLs, but no WordPress, PHP or database.

## Run it

Needs Node 22.23.4 or newer (`.node-version` pins it; nvm's 22.23.0 is too old).

```bash
npm ci
npm run dev       # http://localhost:4321
npm run build     # static site in dist/
npm run preview   # serve dist/
```

The forms call a Cloudflare Pages Function, which `astro dev` doesn't run. Use the preview URL to test them.

## How it's built

| Where | What |
|---|---|
| `src/wp/` | Rendered HTML of every WordPress page, plus the shared header and footer, imported from the live site |
| `src/content/posts/*.md` | Blog posts and case studies, one file per post, served at `/<file-name>/` |
| `src/lib/` | Assembles the pages: header/footer active menu, post template, post lists and category archives |
| `public/wp-content/`, `public/wp-includes/` | Images, CSS, JS and fonts copied from WordPress at the **same paths**, so old links keep working |
| `public/_redirects`, `public/_headers` | Old WordPress URLs and caching (Cloudflare Pages format) |
| `functions/api/contact.ts` | Handles the contact form, the "Get The Guide" popup and the newsletter signup |
| `scripts/import-wp.ts` | The one-off importer that created `src/wp/`, the posts and `public/` |
| `scripts/optimize-images.ts` | Makes WebP copies of the uploads and points the pages at them (`npm run optimize:images`) |
| `src/lib/optimize.ts`, `src/lib/seo.ts`, `src/scripts/a11y.ts` | Speed, SEO and accessibility fixes applied to every page when it's built (meta tags, link names, preloads, jQuery moved to the end) |
| `src/integrations/` | Runs after the build on `dist/`: darkens too-light text colours (`contrast.ts`) and merges each page's CSS into one file (`css-bundle.ts`) |

These lists are rebuilt from the posts on every build, so a new post shows up in all of them:
- the home page sliders;
- `/blog/` and `/case-studies/`;
- `/for-charities-2/`;
- the category archives (6 per page);
- the related posts under each post;
- `/feed/` and the sitemap.

## Add a post

Create `src/content/posts/<url-slug>.md`:

```md
---
title: "Store X raised $10k for charity"
description: "One sentence for Google and link previews, about 150 characters."
date: 2026-12-01
categories: ["case-studies"]   # any of: case-studies, highlights, stories, shopping-app
image: "/images/posts/store-x.jpg"   # put the file in public/images/posts/
imageAlt: "Store X storefront"
---
### About Store X

Plain Markdown here.
```

- Case studies get the case-study layout; everything else gets the story layout.
- `highlights` puts the post in the home page slider.
- `draft: true` hides a post.
- Imported posts contain Divi HTML; leave their `wpKey` line alone.

## Change a page

Edit the HTML in `src/wp/pages/<page>/main.html`. It is Divi markup, and rebuilding the pages as clean components is phase 2.

## Re-running the importer

`npm run import:wp` re-copies everything from the live WordPress site and **overwrites** `src/wp/` and `src/content/posts/`. Only use it before cutover, if someone edited the site in wp-admin. The approved content fixes (`CONTENT_FIXES` in the script, listed in `CONTENT-CHANGES.md`) are re-applied automatically. Any other hand edits are lost. Run `npm run optimize:images` afterwards to bring back the WebP images.

## Cloudflare Pages setup

1. In the Cloudflare account that holds the goodszilla.ca DNS, go to **Workers & Pages → Create → Pages → Connect to Git** and pick `GoodsZilla/goodszilla-website`.
2. Use framework preset **Astro**, build command `npm run build`, output `dist`. The Node version comes from `.node-version`.
3. **Turnstile → Add widget.**
   - Hostnames: `goodszilla.ca`, `www.goodszilla.ca`, `<project>.pages.dev`.
   - Mode: Managed.
   - You get a site key and a secret.
4. Set the variables below under **Settings → Variables and secrets**, for Production and Preview:

| Name | Type | Value |
|---|---|---|
| `PUBLIC_TURNSTILE_SITE_KEY` | Plain text (used at build time) | Turnstile site key |
| `TURNSTILE_SECRET` | Secret | Turnstile secret key |
| `ZEPTOMAIL_TOKEN` | Secret | ZeptoMail "Send Mail" token |
| `ZEPTOMAIL_URL` | Plain text, optional | `https://api.zeptomail.ca/v1.1/email` if the Zoho account is in the Canada region (default is `.com`) |
| `MAIL_FROM` | Plain text | A sender on a domain verified in ZeptoMail, e.g. `website@goodszilla.ca` |
| `CONTACT_TO` | Plain text | `info@goodszilla.ca` |
| `HUBSPOT_TOKEN` | Secret, optional | HubSpot private app token with `crm.objects.contacts.write` (newsletter signups) |
| `HUBSPOT_LIST_ID` | Plain text, optional | HubSpot list to add signups to |

- If HubSpot isn't set up or fails, signups are emailed to `CONTACT_TO` instead, so none are lost.
- If the Turnstile or ZeptoMail values are missing, the forms show "please email info@goodszilla.ca".

5. Push to `main` and it deploys. Every other branch gets its own preview URL.
6. **CookieYes is locked to goodszilla.ca.** On `*.pages.dev` the banner doesn't show and the console logs an error. Either add the preview domain in CookieYes or ignore it until cutover.

## Cutover

1. Anton signs off on the preview URL.
2. In Pages → **Custom domains**, add `goodszilla.ca` and `www.goodszilla.ca`. Cloudflare swaps the A records that point to the WordPress box (3.95.237.34).
3. **Leave the MX and TXT records alone** (email, SPF).
4. Check the site:
   - It loads over HTTPS.
   - The forms reach info@.
   - `/sitemap.xml` and `/feed/` work.
5. Resubmit the sitemap in Search Console.
6. Keep WordPress untouched for 30 days as the rollback. Rollback = point the A records back.
