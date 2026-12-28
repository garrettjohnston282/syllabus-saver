# Turning on Syllabus Saver

The app lives at `/app/` on your site: https://garrettjohnston282.github.io/syllabus-saver/app/

It works a little right away: it finds books from any ISBNs in a pasted syllabus and shows the price links.
Doing the steps below switches on AI reading (any syllabus, PDFs too) and live eBay prices, and makes every link earn you money.

## 1. Anthropic API account (the AI that reads syllabi), about 10 minutes
1. Go to https://platform.claude.com and sign up.
2. Under **Billing**, add $5 of credit. Reading one syllabus costs well under a cent, so $5 lasts a long time.
3. Under **Limits**, set a monthly spend limit (for example $10) so a surprise can't cost you much.
4. Under **API keys**, create a key named `syllabus-saver`. Copy it somewhere safe for step 2. Never paste it into the website code or into chat.

## 2. Cloudflare Worker (the small helper that keeps the key secret), about 10 minutes
1. Sign up free at https://dash.cloudflare.com.
2. Open **Workers & Pages**, choose **Create**, then **Create Worker** (start from "Hello World"). Name it `syllabus-saver` and deploy it.
3. Choose **Edit code**, delete everything in the editor, paste in all of `worker/worker.js` from this repo, then choose **Deploy**.
4. Go to the Worker's **Settings**, then **Variables and Secrets**, and add:
   - `ANTHROPIC_API_KEY`: type **Secret**, value is the key from step 1.
   - `ALLOWED_ORIGINS`: type **Text**, value `https://garrettjohnston282.github.io`
5. Copy the Worker's address (it looks like `https://syllabus-saver.<your-name>.workers.dev`) and send it to Claude. Claude puts it in `app/config.js`.

To check it worked, open the Worker's address in your browser. It should show `"ai":true`.

## 3. Affiliate programs (how you get paid)
Apply to each one. Use https://garrettjohnston282.github.io/syllabus-saver/ as your website. Send Claude each ID when it's approved.

| Program | Where to apply | What to send Claude |
|---|---|---|
| Amazon Associates | https://affiliate-program.amazon.com | Your tracking ID, like `name-20` |
| eBay Partner Network | https://partnernetwork.ebay.com | Your campaign ID |
| eCampus (on Awin) | https://www.ecampus.com/affiliate-program | Your Awin publisher ID |
| AbeBooks and ThriftBooks | Check each store's "Affiliates" page at the bottom of its site | The deep-link format they give you |

Amazon closes new accounts that make no sales in their first 180 days, so share the app before you apply there.

### Live eBay prices (optional, after eBay Partner Network)
1. Create a free developer account at https://developer.ebay.com and make a **Production** keyset.
2. Add three more Worker variables: `EBAY_CLIENT_ID` (Secret), `EBAY_CLIENT_SECRET` (Secret), `EBAY_CAMPAIGN_ID` (Text).

### More Google Books lookups (optional)
Google's free book search is shared by everyone and sometimes runs out. A free key from https://console.cloud.google.com (turn on the "Books API", then create an API key) fixes that. Add it to the Worker as `GOOGLE_BOOKS_KEY` (Secret).
