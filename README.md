# Meshome (Vercel)

Made by Uttkarsh Verma. Confidential. Contact: uttkarshanshuman@gmail.com

A protected web app. Visitors must create an account or sign in before the data is sent to their browser.
Every sign-up is stored, and an Excel list of all members is emailed to the owner after each new sign-up.

## How it works
- `public/index.html` is the whole front end. It holds no tool data.
- `data/rows.json` holds all 387 entries. It is **not** in `public/`, so it cannot be fetched directly. Only `/api/data` returns it, and only to a signed-in member.
- `/api/signup`, `/api/login`, `/api/logout`, `/api/me`, `/api/data` are serverless functions in `api/`.
- Passwords are stored as salted scrypt hashes. Sessions are signed HttpOnly cookies (12 hours, SameSite Strict, Secure).
- Logins and sign-ups are rate limited. A hidden honeypot field catches simple bots.
- Each member sees a faint watermark with their own email in the tool window, which discourages leaking screenshots.
- `vercel.json` adds security headers (CSP, HSTS, no framing, no indexing).
- The owner signs in with `ADMIN_ID` and `ADMIN_PASSWORD` (or the owner email) and gets a "Members (Excel)" link in the header.

## Deploy in about 10 minutes
1. **Put the project on GitHub.** Create a new private repository and upload everything in this folder (not `node_modules`).
2. **Import it in Vercel.** vercel.com > Add New > Project > pick the repository. Leave the framework as "Other". No build command is needed.
3. **Add storage.** In the project, open Storage > Marketplace > Upstash Redis > create a free database and connect it to the project. Vercel adds the Redis variables for you.
4. **Add email.** Make a free account at resend.com **using uttkarshanshuman@gmail.com**, create an API key and put it in `RESEND_API_KEY`.
   Without a verified domain, Resend only delivers to your own account email, which is exactly what you need here.
5. **Set environment variables** (Settings > Environment Variables), using `.env.example` as the list:
   - `SESSION_SECRET` (random, 32 or more characters, e.g. `openssl rand -base64 48`)
   - `ADMIN_ID`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `OWNER_EMAIL`
   - `BASE_URL` (your Vercel address, e.g. `https://your-project.vercel.app`)
   - `AUTO_APPROVE` (`true` or `false`, see below)
   - `RESEND_API_KEY`
6. **Redeploy** so the variables take effect, then open the site, sign in as the owner and test a sign-up with another email.

## Security settings (do these)
- **Owner password: 12 or more characters.** In production the owner sign-in refuses a shorter `ADMIN_PASSWORD`, so `*123` will not work on the live site. Use a long passphrase.
- **Owner two-step code.** Set `ADMIN_TOTP_SECRET` (see `.env.example`) and add the same key to an authenticator app. The owner then needs a 6-digit code at every sign-in.
- **Approve members yourself.** `AUTO_APPROVE` is `false` by default. Each sign-up emails you a button "Approve this member". Nobody sees the data until you press it.
- **Forgot password.** Members use "Forgot password?" on the sign-in screen. A one-hour, single-use link is created and all of that member's old sessions are signed out when it is used.
  Until you verify your own domain in Resend, Resend can only email you, so the reset link comes **to you** and you forward it to the member. After you verify a domain and set `RESEND_FROM` to an address on it, links go straight to the member.
- **Turn on two-step sign-in** for your GitHub, Vercel, Upstash, Resend and Gmail accounts. They hold the data, the member list and the keys.
- **Custom domain.** Add one in Project > Settings > Domains. Then verify it in Resend.

## Limits to know about
- Anyone you approve can still copy what they see. The watermark and the legal notice deter this but cannot prevent it.
- The Excel file lists name, email, organisation, role, country, purpose, sign-up time and sign-in counts. It never includes passwords. You are responsible for handling this personal data under the privacy law that applies to you.
- Sign-ups are confirmed by your approval, not by an email check, because Resend cannot email members until you verify a domain.
- Tool links and the citations written in the pipelines come from general knowledge. Spot-check them.

## Run it locally
```
npm install
node test/run.js        # automated API tests, in-memory storage
node test/dev-server.js # preview at http://localhost:3001 (owner: kingarthur / *123, local only)
```
The local preview uses memory only and sends no email.
