// Regains admin access if you're locked out or someone took over the account: npm run reset-admin -- you@example.com
// Point it at the live database with MONGODB_URI (and MONGODB_DB if you set one); otherwise it uses .env.local.
// Prints a new random password, which you can change after signing in (Settings → Your account).
import { randomBytes } from "node:crypto";
import { restoreAdmin } from "../lib/auth";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("Usage: npm run reset-admin -- you@example.com");
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("Set MONGODB_URI to the database's connection string first.");
  const host = uri.replace(/^mongodb(\+srv)?:\/\//, "").replace(/^[^@]*@/, "").split(/[/?]/)[0];
  console.log(`Database: ${host}, ${process.env.MONGODB_DB || "cloud_costs"}`);
  const password = randomBytes(12).toString("base64url");
  const result = await restoreAdmin(email, password);
  console.log(`${result === "created" ? "Re-created" : "Reset"} ${email.trim().toLowerCase()} as the owner, unlocked and signed out everywhere.`);
  console.log(`New password: ${password}`);
  console.log("Sign in, change it under Settings → Your account, and remove any account you don't recognise.");
}
main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });
