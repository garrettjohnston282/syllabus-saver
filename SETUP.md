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

## 2b. Automatic helper updates (do this once, about 5 minutes)
After this, every change Claude makes to `worker/` goes live by itself, and the per-visitor speed limit is switched on.
1. In Cloudflare, click your profile icon (top right), then **Profile**, then **API Tokens**, then **Create Token**.
2. Next to **Edit Cloudflare Workers**, click **Use template**. Under **Account Resources**, pick your account. Under **Zone Resources**, pick **All zones**. Click **Continue to summary**, then **Create Token**. Copy the token.
   (If you saved the token you made for Fork U, you can reuse it instead.)
3. On GitHub, open the syllabus-saver repo, then **Settings**, then **Secrets and variables**, then **Actions**, then **New repository secret**.
   Name: `CLOUDFLARE_API_TOKEN`. Value: the token. Click **Add secret**.
4. Tell Claude. Claude starts the first deploy and checks it.

## 3. Affiliate programs (how you get paid)
Apply to each one. Use https://garrettjohnston282.github.io/syllabus-saver/ as your website. Send Claude each ID when it's approved.

| Program | Where to apply | What to send Claude |
|---|---|---|
| Amazon Associates | https://affiliate-program.amazon.com | Your tracking ID, like `name-20` |
| eBay Partner Network | https://partnernetwork.ebay.com | Your campaign ID |
| eCampus (on Awin) | https://www.ecampus.com/affiliate-program | Your Awin publisher ID |
| AbeBooks and ThriftBooks | Check each store's "Affiliates" page at the bottom of its site | The deep-link format they give you |

Amazon closes new accounts that make no sales in their first 180 days, so share the app before you apply there.

### Real rent and buy prices from BooksRun (do this first, about 5 minutes)
This is what makes the app show actual dollar prices for rentals, used, new and ebooks.
1. Sign up free at https://booksrun.com/affiliate. Use the website above.
2. Once approved, find your **API key** in your BooksRun affiliate dashboard.
3. In Cloudflare, open the `syllabus-saver` Worker, then **Settings**, then **Variables and Secrets**, then **+ Add**. Type `Secret`, name `BOOKSRUN_KEY`, and paste the key as the value. Click **Deploy**.
4. Check https://syllabus-saver.garrettjohnston282.workers.dev/health. It should say `"booksrun":true`.

Don't paste the key into chat. It works like a password.

### Live eBay prices (optional, after eBay Partner Network)
1. Create a free developer account at https://developer.ebay.com and make a **Production** keyset.
2. Add three more Worker variables: `EBAY_CLIENT_ID` (Secret), `EBAY_CLIENT_SECRET` (Secret), `EBAY_CAMPAIGN_ID` (Text).

### Google Play ebook prices and better book matching (about 5 minutes)
Google's shared free allowance is used up most days, so this needs your own free key.
1. Open https://console.cloud.google.com/apis/library/books.googleapis.com and click **Enable**.
2. Open https://console.cloud.google.com/apis/credentials, click **Create credentials**, then **API key**. Restrict it to the **Books API**.
3. Add it to the `syllabus-saver` Worker as `GOOGLE_BOOKS_KEY` (Secret) and click **Deploy**.
4. https://syllabus-saver.garrettjohnston282.workers.dev/health should say `"google":true`.
