/**
 * Delete what the tools here can make again, so the next run starts cold and the disk space
 * comes back.
 *
 *   npm run clean                 # build, cache, test and report output
 *   npm run clean -- --all        # everything `make setup` and `make build` bring back: the above,
 *                                 # node_modules, the copy `make ci` works in, this checkout's
 *                                 # servers and Docker containers (`make clean`)
 *   npm run clean -- --scratch    # also the rest of .cache/: captures, downloads, notes. Nothing
 *                                 # can make those again
 *   npm run clean -- --dry-run    # list, delete nothing
 *
 * Nothing tracked is touched. Left alone on purpose: graphify-out/ (`graphify update .` makes it),
 * the Playwright browsers and Docker images and volumes, which other projects may share.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const ROOT = realpathSync(resolve(import.meta.dirname, '..'));

const OUTPUT = [
  'dist',
  '.astro',
  'node_modules/.astro',
  'test-results',
  'playwright-report',
  'blob-report',
  '.lighthouseci',
  // What the media scripts unpack from git history or encode again when they need it.
  '.cache/legacy',
  '.cache/out',
  '.cache/build',
  '.cache/media-yaml',
];

const FLAGS = ['--all', '--scratch', '--dry-run'];
const args = process.argv.slice(2);
const unknown = args.filter((a) => !FLAGS.includes(a));
if (unknown.length > 0) {
  console.error(
    `✖ unexpected arguments: ${unknown.join(' ')}\nusage: npm run clean [-- ${FLAGS.map((f) => `[${f}]`).join(' ')}]`,
  );
  process.exit(1);
}
const ALL = args.includes('--all');
const SCRATCH = args.includes('--scratch');
const DRY = args.includes('--dry-run');

/** A command's output, or null when it is missing, fails or hangs. */
function run(command: string, commandArgs: string[]): string | null {
  try {
    return execFileSync(command, commandArgs, {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 30_000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/** Bytes under a path. Links count as themselves, as deleting one leaves its target. */
function size(path: string): number {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return stat.size;
  return readdirSync(path).reduce((sum, name) => sum + size(join(path, name)), 0);
}

const mb = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

/**
 * The copy `make ci` works in. Every worktree shares it, so only the main checkout deletes it,
 * and never while a run holds its lock.
 */
function localCi(): string[] {
  const common = run('git', ['rev-parse', '--git-common-dir']);
  if (!common || resolve(ROOT, common) !== join(ROOT, '.git')) return [];
  const dir = join(ROOT, '.git', 'local-ci');
  try {
    process.kill(Number(readFileSync(join(dir, 'lock', 'pid'), 'utf8')), 0);
    console.log('• kept .git/local-ci: a `make ci` run is using it');
    return [];
  } catch {
    return [dir]; // no lock, or its process is gone
  }
}

interface Container {
  Id: string;
  Name: string;
  Mounts: { Type: string; Source: string }[] | null;
  Config: { Labels: Record<string, string> | null };
}

/** Containers that Compose started from this checkout, or that mount a folder of it. */
function removeContainers(): void {
  const ids = run('docker', ['ps', '-aq'])?.split('\n').filter(Boolean) ?? [];
  if (ids.length === 0) return;
  const here = (path: string | undefined) =>
    path !== undefined &&
    (path === ROOT || path.startsWith(ROOT + sep)) &&
    !path.startsWith(join(ROOT, '.claude', 'worktrees') + sep);
  const containers = JSON.parse(run('docker', ['inspect', ...ids]) ?? '[]') as Container[];
  for (const { Id, Name, Mounts, Config } of containers) {
    const ours =
      here(Config.Labels?.['com.docker.compose.project.working_dir']) ||
      (Mounts ?? []).some((m) => m.Type === 'bind' && here(m.Source));
    if (!ours) continue;
    const name = `container ${Name.slice(1)}`;
    if (DRY) console.log(`would remove ${name}`);
    // -v drops the unnamed volumes that go with it; named ones may hold data, so they stay.
    else if (run('docker', ['rm', '-f', '-v', Id]) !== null) console.log(`✓ removed ${name}`);
    else fail(`could not remove ${name}`);
  }
}

function fail(message: string): void {
  console.error(`✖ ${message}`);
  process.exitCode = 1;
}

if (ALL) {
  // A running server would write its files again, and on Windows it blocks the delete.
  execFileSync(
    process.execPath,
    [join(ROOT, 'scripts', 'wt', 'stop-servers.ts'), ...(DRY ? ['--dry-run'] : [])],
    { stdio: 'inherit' },
  );
  removeContainers();
}

const targets = [
  ...OUTPUT.map((path) => join(ROOT, path)),
  ...(ALL ? [join(ROOT, 'node_modules'), ...localCi()] : []),
  ...(SCRATCH ? [join(ROOT, '.cache')] : []),
];

let freed = 0;
const listed: string[] = [];
for (const path of targets) {
  if (!existsSync(path)) continue;
  const name = relative(ROOT, path);
  if (run('git', ['ls-files', '--', name])) {
    fail(`kept ${name}: git tracks files in it`);
    continue;
  }
  try {
    // In a dry run a folder can hold one already listed; count that part once.
    const nested = listed.filter((done) => done.startsWith(path + sep));
    const bytes = size(path) - nested.reduce((sum, done) => sum + size(done), 0);
    if (DRY) listed.push(path);
    else await rm(path, { recursive: true, force: true, maxRetries: 3 });
    freed += bytes;
    console.log(`${DRY ? 'would remove' : '✓ removed'} ${name} (${mb(bytes)})`);
  } catch (error) {
    fail(`could not remove ${name}: ${(error as Error).message}`);
  }
}
console.log(`${DRY ? 'would free' : 'Freed'} about ${mb(freed)}`);

const cache = join(ROOT, '.cache');
if (ALL && !SCRATCH && existsSync(cache)) {
  const left =
    size(cache) -
    listed.filter((p) => p.startsWith(cache + sep)).reduce((sum, p) => sum + size(p), 0);
  console.log(`• kept the rest of .cache/ (${mb(left)}): make clean SCRATCH=1 deletes it for good`);
}
