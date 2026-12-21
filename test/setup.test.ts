import "./request-mocks.test";

// Start every test file from a known environment, whatever the developer's shell exports.
for (const key of [
  "MONGODB_URI",
  "MONGODB_DB",
  "AUTH_SECRET",
  "SETUP_CODE",
  "CRON_SECRET",
  "RESEND_API_KEY",
  "ALERT_EMAIL_FROM",
  "ALERT_EMAIL_TO",
  "APP_URL",
  "VERCEL",
  "VERCEL_ENV",
  "USD_INR_RATE",
  "SPIKE_THRESHOLD",
  "SPIKE_MIN_DELTA",
  "TEAM_TAG_KEYS",
]) {
  delete process.env[key];
}
