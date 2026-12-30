#!/usr/bin/env node
/*
 * Grant/revoke Adar's admin custom claim without putting credentials in code.
 *
 * Dry-run by default:
 *   node firebase/scripts/set-admin-claim.mjs --uid ANONYMOUS_UID
 * Apply only in the intended staging/production project, with Application
 * Default Credentials already configured by the project owner:
 *   FIREBASE_PROJECT_ID=adar-sasi-nail-staging \
 *   node firebase/scripts/set-admin-claim.mjs --uid ANONYMOUS_UID --apply
 *
 * Adar must sign in with name + phone once first. Use her anonymous UID;
 * never grant admin by unverified phone number.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const uidIndex = args.indexOf('--uid');
const uid = uidIndex >= 0 ? args[uidIndex + 1] : null;
const apply = args.includes('--apply');
const revoke = args.includes('--revoke');
const projectId = process.env.FIREBASE_PROJECT_ID;

if (!uid) {
  console.error('Usage: --uid ANONYMOUS_UID [--revoke] [--apply]');
  process.exit(2);
}
if (!projectId) {
  console.error('Set FIREBASE_PROJECT_ID explicitly. Refusing to guess a Firebase project.');
  process.exit(2);
}
if (/prod|production/.test(projectId) && !args.includes('--i-understand-production')) {
  console.error('Production-like project detected. Add --i-understand-production only after staging verification.');
  process.exit(2);
}

let admin;
try {
  admin = require('../functions-draft/node_modules/firebase-admin');
} catch {
  console.error('firebase-admin is not installed. Run: cd firebase/functions-draft && npm install');
  process.exit(2);
}

admin.initializeApp({ projectId });
const auth = admin.auth();
const user = await auth.getUser(uid);
const nextClaims = { ...(user.customClaims || {}) };
if (revoke) delete nextClaims.admin;
else nextClaims.admin = true;

console.log(JSON.stringify({
  projectId,
  uid: user.uid,
  phoneNumber: user.phoneNumber || null,
  currentAdmin: user.customClaims?.admin === true,
  nextAdmin: nextClaims.admin === true,
  apply,
}, null, 2));

if (!apply) {
  console.log('Dry-run only. Re-run with --apply to change the claim.');
  process.exit(0);
}

await auth.setCustomUserClaims(user.uid, nextClaims);
console.log('Admin claim updated. Adar should reopen/refresh the app so its ID token picks up the claim; do not log her out.');
