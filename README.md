# ONE MILLION PIXELS

A collaborative 1,000,000 × 1,000,000 sparse pixel canvas. Only occupied pixels are stored; the canvas does not allocate a trillion database rows.

## Stack
- Node.js 20+
- Express, PostgreSQL
- Stripe Checkout with signed webhook crediting
- Responsive HTML Canvas frontend

## Local setup
1. Create a PostgreSQL database.
2. Run `psql "$DATABASE_URL" -f schema.sql`.
3. Copy `.env.example` to `.env` and set `DATABASE_URL` and a long random `SESSION_SECRET`.
4. Run `npm install`.
5. Run `npm start` and open http://localhost:3000.

## Real payments (Stripe)
Set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the public `BASE_URL`. In Stripe, register a webhook endpoint at `/api/stripe/webhook` for `checkout.session.completed`. Configure payment methods in the Stripe dashboard. Apple Pay / Google Pay availability depends on Stripe settings, domain verification, device, browser and country. Never grant credits from the success redirect; credits are granted only after a verified webhook confirms `payment_status=paid`.

The €20 Creator pack contains 20,000 pixels + 200 erasers. Other packs are defined in `server.js`. Prices and credit quantities must be reviewed and clearly disclosed before launch.

## Deploy
Deploy as a Node web service on a host such as Render, Railway or another provider. Provision PostgreSQL, set the environment variables, run `npm install`, and use `npm start`. Run `schema.sql` once against the production database. Set `BASE_URL` to the final HTTPS origin. Keep secrets out of Git.

## Important launch blockers
This repository is a functional starter, **not yet a legally or operationally certified production service**. Before taking public payments:
- Complete all legal identity, VAT, price/tax, hosting and contact placeholders in `legal.html`.
- Obtain legal review of consumer information, digital-content withdrawal/consent, GDPR, Belgian/EU obligations and DSA applicability.
- Implement account deletion/data export, content reporting and moderation workflows, consent management where required, and support/refund processes.
- Add CSRF protection, email verification, password reset, stronger abuse controls, monitoring, backups and automated tests.
- Review scalability, indexing, caching and canvas viewport loading under load.
- Configure Stripe in test mode first, then verify webhooks and refunds before live mode.

No fake payment flow is included. Without Stripe secrets, checkout returns a configuration error and no credits are added.