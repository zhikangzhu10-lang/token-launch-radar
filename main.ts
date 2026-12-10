// Token launch radar, model "radar-2" (Node 22, standard library only).
//
// Reads the sealed snapshot, scores every pre-token protocol with the model
// in lib/model.ts, writes the ranked board to board.json and the dashboard's
// data to data.js, copies this repository's dashboard/ and screenshots/ into
// the output, and writes dossier.json last with the vendored make.fun
// library. Deterministic: no clock, no randomness, no network, and nothing
// read from the environment except the three directory overrides below.
//
//   MAKEFUN_INPUT_DIR=kit/input MAKEFUN_OUTPUT_DIR=/tmp/out \
//     MAKEFUN_BOT_DIR=. node main.ts
//
// --input <snapshot.json|directory> and --output <directory> do the same.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

/** This file's directory: the repository root, and the bot directory's default. */
const here = fileURLToPath(new URL('.', import.meta.url));

/** The dossier caps the scorer enforces. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const DASHBOARD_CAPS = { max_files: 400, max_bytes: 4_194_304 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> or --name=<value> out of the arguments, else `fallback`. */
function arg(name: string, fallback: string | null): string | null {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (withEquals !== undefined) return withEquals.slice(name.length + 3);
  return fallback;
}

/** A directory override: the flag first, then the environment, then the default. */
function dir(flag: string, envName: string, fallback: string): string {
  return arg(flag, process.env[envName] ?? null) ?? fallback;
}

const inputArg = dir('input', 'MAKEFUN_INPUT_DIR', join(here, 'kit', 'input'));
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(
    `token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or set MAKEFUN_INPUT_DIR\n`,
  );
  process.exit(2);
}
const out = dir('output', 'MAKEFUN_OUTPUT_DIR', join(process.cwd(), 'out'));
const bot = dir('bot', 'MAKEFUN_BOT_DIR', here);

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, early } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });

/** Write a file and set its mode to 0644. */
function writeOut(rel: string, data: string | Uint8Array): void {
  const path = join(out, rel);
  writeFileSync(path, data);
  chmodSync(path, 0o644);
}

writeOut('board.json', `${JSON.stringify({ rows: board })}\n`);
writeOut('data.js', dataScript(radar));

/** Copy a directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  chmodSync(to, 0o755);
  const copied: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    chmodSync(join(to, name), 0o644);
    copied.push(name);
  }
  return copied;
}

const dashboardFiles = copyFiles(join(bot, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(bot, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(
      `token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`,
    );
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this output and compares bytes.
writeOut(
  'dossier.json',
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: DASHBOARD_CAPS }),
);
// Do not chmod the output directory itself: in the grader it is a root-owned
// mount point, so chmod fails with EPERM and the run exits 1. It is already
// world-readable there, and everything inside it is chmodded as it is made.

process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} rows scored (${early} early, ${radar.live.length} live set aside)\n`,
);
process.stdout.write(
  `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ` +
    `${join(out, 'dashboard')} (${dashboardFiles.length} files), ` +
    `${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
