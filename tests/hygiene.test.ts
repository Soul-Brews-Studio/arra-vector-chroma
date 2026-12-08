/** The plugin repo's own shape: manifest, settings, the service's refusal, and "the adapter is arra's, unchanged". */
import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createService } from '../serve.ts';
import { status } from '../index.ts';
import { loadSettings } from '../src/settings.ts';

const root = join(import.meta.dir, '..');
const manifest = JSON.parse(readFileSync(join(root, 'plugin.json'), 'utf8'));
const sha = (path: string) => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');

/** Copied from arra-oracle-v3 43983c53 (src/vector/...). Verbatim: a change here is a change to the engine. */
const COPIED: Record<string, string> = {
  'src/adapters/chroma-mcp.ts': 'd5af0d9507fd60d4485653467df93f31e75e3756f002a04bff2559108cf664eb',
  'src/chroma-mcp.ts': '515057b339df2c14621a4197360bf93295d20fac9e672738f508efb11fb2033c',
  'src/const.ts': 'c237cb65507dbe4f64eb8e00c001ade606ef07437d757f7401f01cb21b35c4fb',
  'src/adapter.ts': '76ff16832bac07ac03e51e71e5efc26f77183eb5c5066f59e2f8a0be7f7385d6',
  'src/types.ts': '070b2abe9b17af86a368cebc615d59e99ec4928e5dc08f29b8386254ff76e7d2', // lines 1-19 of src/vector/types.ts
};

describe('plugin.json', () => {
  test('declares the engine, the server and the status route the way arra reads them', () => {
    expect(manifest.name).toBe('arra-vector-chroma');
    expect(manifest.vectorEngines).toEqual([{ name: 'chroma', protocol: 'vector-proxy-v1' }]);
    expect(manifest.server).toMatchObject({ command: 'bun', args: ['serve.ts'], healthPath: '/health' });
    expect(manifest.apiRoutes[0]).toMatchObject({ path: '/api/plugins/arra-vector-chroma/status', handler: 'status' });
    expect(existsSync(join(root, manifest.entry))).toBe(true);
    expect(typeof status).toBe('function');
  });
  test('config has no secret: a key never sits in a file', () => {
    expect(JSON.stringify(manifest.config)).not.toMatch(/key|token|secret/i);
    expect(Object.keys(manifest.configSchema.properties)).toEqual(expect.arrayContaining(Object.keys(manifest.config)));
  });
});

describe('the copied adapter files are unchanged', () => {
  test.each(Object.entries(COPIED))('%s matches the pinned sha256', (path, expected) => {
    expect(sha(path)).toBe(expected);
  });
});

describe('size and imports', () => {
  test('every file of ours is at most 250 lines and nothing imports arra core', () => {
    const files: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { if (name === 'node_modules' || name === '.git') continue; const p = join(dir, name); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
    walk(root);
    for (const file of files.filter((f) => /\.(ts|json|md)$/.test(f) && !f.endsWith('bun.lock'))) {
      const rel = file.slice(root.length + 1);
      if (rel in COPIED) continue;
      expect([rel, readFileSync(file, 'utf8').split('\n').length <= 250]).toEqual([rel, true]);
    }
    // an `@/x` import must be a file of this repo (tsconfig maps `@/*` to `src/*`), never arra core
    for (const file of files.filter((f) => f.endsWith('.ts') && !f.includes('/tests/'))) {
      for (const [, target] of readFileSync(file, 'utf8').matchAll(/from ['"]@\/([^'"]+)['"]/g)) expect([file.slice(root.length + 1), target, existsSync(join(root, 'src', target))]).toEqual([file.slice(root.length + 1), target, true]);
    }
  });
});

describe('settings and the service', () => {
  const write = (config: unknown) => { const dir = mkdtempSync(join(tmpdir(), 'arra-vc-')); const path = join(dir, 'plugin.json'); writeFileSync(path, JSON.stringify({ config })); return path; };
  test('the config block, then the environment on top; bad values name the field', () => {
    const path = write({ dataPath: '/data/chroma', pythonVersion: '3.11', collection: 'docs' });
    expect(loadSettings(path, {})).toEqual({ dataPath: '/data/chroma', pythonVersion: '3.11', collection: 'docs' });
    expect(loadSettings(path, { ARRA_CHROMA_DATA_DIR: '/env', ARRA_CHROMA_PYTHON: '3.13', ORACLE_VECTOR_COLLECTION: 'c2' })).toEqual({ dataPath: '/env', pythonVersion: '3.13', collection: 'c2' });
    expect(() => loadSettings(write({ pythonVersion: 'latest' }), {})).toThrow('config.pythonVersion must look like 3.12');
    expect(() => loadSettings(write({ collection: '../x' }), {})).toThrow('config.collection must match');
    expect(() => loadSettings(write({ dataPath: 5 }), {})).toThrow('config.dataPath must be a non-empty string');
  });
  test('the defaults are arra\'s: ~/.chromadb, python 3.12, oracle_knowledge', () => {
    expect(loadSettings(write({}), { HOME: '/home/u' })).toEqual({ dataPath: '/home/u/.chromadb', pythonVersion: '3.12', collection: 'oracle_knowledge' });
    expect(loadSettings(join(root, 'plugin.json'), { HOME: '/home/u' })).toEqual({ dataPath: '/home/u/.chromadb', pythonVersion: '3.12', collection: 'oracle_knowledge' });
  });
  test('status answers what chroma-mcp will run with, and the service is a vector-proxy-v1 handler', async () => {
    expect(await status()).toMatchObject({ engine: 'chroma', ready: true, pythonVersion: '3.12' });
    const handler = createService({ dataPath: '/d', pythonVersion: '3.12', collection: 'c' }, '1.2.3');
    expect(await (await handler(new Request('http://plugin.test/health'))).json()).toEqual({ status: 'ok', name: 'chroma', version: '1.2.3', protocol: 'vector-proxy-v1', collection: 'c', ready: false });
  });
});
