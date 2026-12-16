# Server v2 — what changed

Unzip over your existing `Server/`, then:

```bash
npm install                                   # Express 5, express-rate-limit
npx prisma migrate dev --name compliance_dates   # adds vehicle inspection/insurance expiry
npm run create-staff -- "Your Name" you@company.com "a-long-password"
npm run dev
```

Set `JWT_SECRET` in `.env` (the server now refuses to start without it) and use the same value in the Client's `.env.local`.

New: `/api/drivers`, `/api/fleet`, Kenyan phone normalisation (+254), Africa's Talking SMS
(Twilio kept as fallback), rate limits on login and the quote form, HTML-escaping in emails,
and an error handler (duplicate plate => 409, missing record => 404).
