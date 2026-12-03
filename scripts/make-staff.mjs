// Grants or revokes the platform `isStaff` flag on a user.
// The flag is intentionally not settable through the API, so this script
// (direct DB write) is the only way to promote the first staff member
// or to demote someone.
//
// Usage:
//   node scripts/make-staff.mjs <email>           -> grant
//   node scripts/make-staff.mjs <email> --revoke  -> revoke
//
// Reads MONGODB_URI from .env (Node >= 20.6 native env loading).

import { MongoClient } from "mongodb";

try {
    process.loadEnvFile();
} catch {
    // .env may not exist (e.g. env vars set by the platform) — that's fine.
}

const email = process.argv[2]?.trim().toLowerCase();
const revoke = process.argv.includes("--revoke");

if (!email) {
    console.error("Usage: node scripts/make-staff.mjs <email> [--revoke]");
    process.exit(1);
}

if (!process.env.MONGODB_URI) {
    console.error("MONGODB_URI is not set (check your .env file).");
    process.exit(1);
}

const client = new MongoClient(process.env.MONGODB_URI);

try {
    await client.connect();
    const res = await client
        .db()
        .collection("users")
        .updateOne({ email }, { $set: { isStaff: !revoke } });

    if (!res.matchedCount) {
        console.error(`Aucun utilisateur trouvé pour ${email}.`);
        process.exit(1);
    }

    console.log(
        revoke
            ? `${email} n'est plus staff.`
            : `${email} est maintenant staff et peut ouvrir /admin.`,
    );
} finally {
    await client.close();
}
