#!/usr/bin/env node
// NFR-09: release APK (arm64) must be <= 40 MB.
// Usage: node tools/check-apk-size.mjs [apk-path] [limit-mb]
// With no APK present it reports SKIPPED and exits 0, so it can run in CI jobs
// that do not build Android (this repo's CI has no Android SDK); a build job
// passes the APK path and the check becomes strict.
import { existsSync, statSync } from 'node:fs';

const apk = process.argv[2] ?? 'android/app/build/outputs/apk/release/app-arm64-v8a-release.apk';
const limitMb = Number(process.argv[3] ?? 40);
const strict = process.argv[2] !== undefined;

if (!existsSync(apk)) {
  if (strict) {
    console.error(`APK size: ${apk} not found`);
    process.exit(1);
  }
  console.log(`APK size: SKIPPED (no APK at ${apk})`);
  process.exit(0);
}
const mb = statSync(apk).size / (1024 * 1024);
const line = `APK size: ${mb.toFixed(1)} MB (limit ${limitMb} MB)`;
if (mb > limitMb) {
  console.error(`${line} — FAIL`);
  process.exit(1);
}
console.log(`${line} — OK`);
