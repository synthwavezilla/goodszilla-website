# Content changes vs the WordPress site

The new site is a copy of goodszilla.ca. Below is everything that looks or reads different, for Anton to approve.

## Changed

1. **FAQ, "How will donations be processed?"**
   - Removed CanadaHelps from the partner list, and removed its link.
   - Removed the sentence "CanadaHelps and Make My Donation deduct a 2.5% donation processing fee."
   - Now reads: "Our partners include PayPal Giving Fund and Make My Donation. Charities receive 100% of funds donated to PayPal Giving Fund…"
   - Nothing new was claimed about fees.
2. **Broken headings now show as headings.** The live site prints raw code like `[et_pb_heading title="Strategy and Results" …]` in these places:
   - Contact page: "Let's Talk!" and "Join Our Community".
   - FAQ: "Ready to Make a Difference?"
   - Four stories: "Strategy and Results" and "Lessons Learned" (Make a Wish, UHB Partnership, BC Cancer Foundation, A Good Cause).
3. **Case Studies page** shows all 10 case studies at once. It used to show 9, with a "Load More" button that needed WordPress.
4. **"Older Entries" under the related posts** now opens the Case Studies archive. The old link only worked on WordPress.
5. **Hidden casino spam removed.** The WordPress hack put about 50 hidden casino links into the Conscious Cart page, plus a visible spam link (`https://spna.org.uk/`) at the top of Case Studies. Both are gone. The live WordPress site still has them.
6. **Search descriptions added.** WordPress had no meta descriptions, so Google picked random text. Every page and post now has a short description, which is what Google and link previews (LinkedIn, Slack, etc.) show. Page ones are in `src/lib/seo.ts`; post ones are the `description:` line at the top of each post.
7. **Link previews and accessibility.** No visible change:
   - Pages now show a title, description and image when shared.
   - "Learn More" and "Read More" links now tell screen readers and Google where they go.
   - Pinch-zoom works on phones again.
8. **Small colour and spacing tweaks, so text is readable for everyone (accessibility checks).** Nothing moved; up close you may notice:
   - The light brand blues used for text and buttons are a shade darker. Decorative blues and the footer are unchanged.
   - Orange dates and categories on posts are a darker orange.
   - The grey footer text is a little lighter.
   - Links inside paragraphs and post info are underlined.
   - The slider dots are a bit further apart, so they're easier to tap on phones.
9. **Faster pages.** No visible change: images are now WebP (about 34 MB smaller), styles load as one file, and nothing jumps around while the page loads.
10. **Footer on "page 2" of Case Studies and Stories now looks like every other footer.** WordPress serves an empty stylesheet there, so it showed unstyled on the live site.
11. **The YouTube video (FAQ, Our Mission) shows its thumbnail with a play button and loads the player when clicked.** It looks the same and plays the same, but YouTube no longer loads (and sets cookies) for visitors who don't press play.
12. **The Privacy Policy's dead "here" link** (`/partner.html`, a 404 on WordPress too) now goes to the For Charities page.
13. **Terms of Use and Privacy Policy name the current donation partners.** CanadaHelps is replaced with PayPal Giving Fund and Make My Donation, the same as the FAQ:
    - Terms 3.3: charities must be registered with PayPal Giving Fund, Make My Donation or another agreed payment method.
    - Terms 6.1: donations go through PayPal Giving Fund and Make My Donation; "a donation partner may deduct a fee in accordance with its policy".
    - Privacy, third parties: PayPal Giving Fund and Make My Donation process donations and provide tax receipts.
    - The GivingTuesday post still cites CanadaHelps as the source of a statistic; that's left as is.
14. **Two posts moved off WordPress placeholder addresses.** The old addresses redirect:
    - `/auto-draft/` → `/a-good-cause-automated-comprehensive-solution/`
    - `/hello-world/` → `/10-canadian-organizations-to-support-this-black-history-month/`
15. **Captcha.** Google reCAPTCHA is replaced by Cloudflare Turnstile, which is invisible for almost everyone. Form messages go to info@goodszilla.ca as before.

## Removed

- Blog comments: 978, almost all spam. None were shown on the site.
- WordPress-only pages, which now redirect:
  - author pages go to `/blog/`;
  - the old `/project/…` pages go to the matching story or `/case-studies/`.
- The search box in the header of Terms of Use and Privacy Policy no longer searches; it goes to the home page.
