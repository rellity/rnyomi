#!/usr/bin/env node
// Checks that a release tag matches app.json before CI builds it, and prints the version.
//   node tools/release-version.mjs v0.2.0
// The tag must be v<expo.version>, and expo.android.versionCode must be
// major*10000 + minor*100 + patch so that every release installs over the last.
import { readFileSync } from 'node:fs';

const app = JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')).expo;
const version = app.version;
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? '');
const fail = (msg) => {
  console.error(`release-version: ${msg}`);
  process.exit(1);
};
if (!m) fail(`app.json expo.version "${version}" is not MAJOR.MINOR.PATCH`);
const [maj, min, pat] = m.slice(1).map(Number);
if (min > 99 || pat > 99) fail('minor and patch must be at most 99');
const code = maj * 10000 + min * 100 + pat;
if (app.android?.versionCode !== code) fail(`app.json expo.android.versionCode is ${app.android?.versionCode}, expected ${code} for ${version}`);
const tag = process.argv[2];
if (tag !== undefined && tag !== `v${version}`) fail(`tag ${tag} does not match app.json version ${version} (expected v${version})`);
console.log(version);
