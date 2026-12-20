// Test-only accounts that e2e/global-setup.ts creates in the e2e database. e2e/auth.setup.ts signs each in
// once and saves the session to `file`, so specs can start signed in without hitting the sign-in rate limit.
export const ADMIN = { email: "owner@e2e.test", name: "Olivia Owner", password: "e2e-admin-pass-1", file: "e2e/.auth/admin.json" };
export const USER = { email: "viewer@e2e.test", name: "Victor Viewer", password: "e2e-user-pass-1", file: "e2e/.auth/user.json" };
