import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm, symlink, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { run } from '../lib/upload.mjs';

const base = 'https://test.ephemeral-files.appcache.net/v1/files/';
const gateway = 'https://gateway.ephemeral-files.appcache.net/v1/files/reserve';
const link = base + 'download?id=demo';

async function setup(t, bytes = Buffer.from('sales,öğeler\r\n')) {
  const dir = await mkdtemp(join(tmpdir(), 'ff-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'report'));
  const root = join(dir, 'report');
  const file = join(root, 'test.csv');
  await writeFile(file, bytes);
  const env = { WORK_DIR: root, FILEFERRY_TOKEN: 'mock-token', FILE_PATH: 'test.csv' };
  const seen = [];
  const api = { env, seen, root, file, bytes };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    const action = url.split('/').pop();
    seen.push({ action, body, url, key: options.headers['X-Api-Key'], redirect: options.redirect });
    if (api.error === action) return new Response('mock-token', { status: api.status || 500 });
    const ok = data => Response.json({ success: true, ...data });
    if (url === gateway) return ok({
      objectId: 'demo', satelliteToken: 'temp-token',
      satelliteUriToUploadParts: base + 'part', satelliteUriToCalculateHash: base + 'hash',
      satelliteUriToFinishUpload: base + 'finish', ...api.ticket
    });
    if (url === base + 'part') return ok();
    if (url === base + 'hash') {
      if (api.retry) { api.retry = false; return new Response('', { status: 503 }); }
      return ok({ hash: api.hash || createHash('sha256').update(bytes).digest('hex') });
    }
    if (url === base + 'finish') return ok({ downloadUri: api.url || link });
    throw new Error('Unexpected endpoint');
  });
  return api;
}

test('default one-day link, separate keys and exact binary chunks', async t => {
  const a = await setup(t, Buffer.alloc(4194304 + 17, 232));
  assert.equal(await run(a.env), link);
  assert.deepEqual(a.seen.map(x => x.action), ['reserve', 'part', 'part', 'hash', 'finish']);
  assert.deepEqual(a.seen[0].body, { fileName: 'test.csv', length: a.bytes.length, daysToExpire: 1, whiteLabelId: 'FileFerry' });
  assert.deepEqual(a.seen.map(x => x.key), ['mock-token', ...Array(4).fill('temp-token')]);
  assert.ok(a.seen.every(x => x.redirect === 'error'));
  const parts = a.seen.filter(x => x.action === 'part');
  assert.deepEqual(parts.map(p => p.body.offset), [0, 4194304]);
  assert.deepEqual(Buffer.concat(parts.map(p => Buffer.from(p.body.data, 'base64'))), a.bytes);
});

test('password, branding, direct mode and read-only retry', async t => {
  const a = await setup(t);
  a.retry = true;
  await run({ ...a.env, KEEP_FOR_DAYS: '7', PASSWORD: 'secret', DIRECT_DOWNLOAD: 'true',
    LOGO_URL: 'https://example.org/icon.svg' });
  assert.deepEqual(a.seen[0].body, { fileName: 'test.csv', length: a.bytes.length,
    daysToExpire: 7, password: 'secret', logoUri: 'https://example.org/icon.svg' });
  assert.deepEqual(a.seen.map(x => x.action), ['reserve', 'part', 'hash', 'hash', 'finish']);
});

test('reject invalid inputs, paths and settings before reservation', async t => {
  const a = await setup(t);
  await writeFile(join(a.root, 'empty'), '');
  await writeFile(join(a.root, '..', 'outside'), 'unrelated');
  if (process.platform !== 'win32') {
    await symlink('../outside', join(a.root, 'alias'));
    await assert.rejects(run({ ...a.env, FILE_PATH: 'alias' }));
  }
  for (const input of [{ FILE_PATH: '../outside' }, { FILE_PATH: 'empty' }, { FILE_PATH: join(a.root, '..', 'outside') },
    { PASSWORD: ' ' }, { PASSWORD: 'mock-token' }, { FILEFERRY_TOKEN: '' },
    { KEEP_FOR_DAYS: '0' }, { KEEP_FOR_DAYS: '366' },
    { LOGO_URL: 'http://test.example' }, { LOGO_URL: 'https://bad@example.org/' }, { DIRECT_DOWNLOAD: 'on' }])
    await assert.rejects(run({ ...a.env, ...input }));
  assert.equal(a.seen.length, 0);
  assert.deepEqual(await readFile(a.file), a.bytes);
});

test('reject unexpected destinations and reused account key', async t => {
  const a = await setup(t);
  for (a.ticket of [{ satelliteUriToUploadParts: 'https://example.com/part' },
    { satelliteUriToFinishUpload: base + 'wrong' }, { satelliteToken: 'mock-token' }])
    await assert.rejects(run(a.env), /ticket/);
  assert.ok(a.seen.every(x => x.action === 'reserve'));
});

test('hash mismatch blocks finalization', async t => {
  const a = await setup(t);
  a.hash = 'wrong';
  await assert.rejects(run(a.env), /SHA-256/);
  assert.equal(a.seen.at(-1).action, 'hash');
});

test('failed POSTs never replay or leak error bodies', async t => {
  const a = await setup(t);
  for (const [action, status] of [['reserve', 401], ['reserve', 402], ['part', 503], ['finish', 502]]) {
    a.seen.length = 0;
    Object.assign(a, { error: action, status });
    await assert.rejects(run(a.env), e => !e.message.includes('mock-token'));
    assert.equal(a.seen.filter(x => x.action === action).length, 1);
  }
});

test('empty optional fields omit password and logo on a 30-day share', async t => {
  const a = await setup(t);
  await run({ ...a.env, PASSWORD: '', LOGO_URL: '', KEEP_FOR_DAYS: '30', DIRECT_DOWNLOAD: 'false' });
  assert.deepEqual(a.seen[0].body, { fileName: 'test.csv', length: a.bytes.length,
    daysToExpire: 30, whiteLabelId: 'FileFerry' });
});

test('reject a forged download URL', async t => {
  const a = await setup(t);
  a.url = 'https://example.org/untrusted';
  await assert.rejects(run(a.env), /Unexpected download URL/);
});

test('accept absolute files from both Bitrise locations', async t => {
  const a = await setup(t);
  assert.equal(await run({ ...a.env, FILE_PATH: a.file }), link);
  assert.equal(await run({ ...a.env, WORK_DIR: join(a.root, 'missing'),
    DEPLOY_DIR: a.root, FILE_PATH: a.file }), link);
});

test('pass the exact URL to envman on stdin and keep it out of logs', async t => {
  const { execFileSync } = await import('node:child_process');
  const { copyFile } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'ff-step-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'lib'));
  await copyFile(new URL('../step.sh', import.meta.url), join(dir, 'step.sh'));
  await copyFile(new URL('../lib/main.mjs', import.meta.url), join(dir, 'lib/main.mjs'));
  await writeFile(join(dir, 'lib/upload.mjs'),
    'export class Failure extends Error {}\nexport async function run() { return ' + JSON.stringify(link) + '; }');
  await writeFile(join(dir, 'envman'), [
    '#!/bin/sh', 'set -eu', 'test -p /dev/stdin',
    'test "$*" = "add --key FILEFERRY_DOWNLOAD_URL --sensitive --no-expand"',
    'cat > received'
  ].join('\n'), { mode: 0o700 });
  const logs = execFileSync('bash', ['step.sh'], {
    cwd: dir, encoding: 'utf8', env: { PATH: dir + ':' + process.env.PATH }
  });
  assert.equal(await readFile(join(dir, 'received'), 'utf8'), link);
  assert.ok(!logs.includes(link));
});
