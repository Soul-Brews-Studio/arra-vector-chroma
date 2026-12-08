/**
 * Through arra's real loader and factory (ARRA_SRC): `adapter: "chroma"` resolves to this plugin's engine when the plugin
 * is loaded. Phase A (core still has its own qdrant): the loader refuses our name, core's built-in wins. Phase B is
 * simulated by taking "qdrant" off arra's built-in list for the test; PHASE-B.md says what that edit is in core.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createService } from '../serve.ts';
import { ARRA_SRC, arra } from './_arra.ts';
import { mockMcpSdk, state } from './_fake-chroma.ts';

const root = join(import.meta.dir, '..');
const NAME = 'arra-vector-chroma';
const PREFIX = `/api/plugins/${NAME}/server`;

mockMcpSdk(); // the unchanged ChromaMcpClient talks to an in-memory chroma-mcp

describe.skipIf(!ARRA_SRC)('arra loads the plugin and the factory resolves adapter "chroma"', () => {
  let plugins: string;
  let host: ReturnType<typeof Bun.serve>;
  const builtin: string[] = [];
  let names: any;

  beforeAll(async () => {
    plugins = mkdtempSync(join(tmpdir(), 'arra-vq-plugins-'));
    cpSync(root, join(plugins, NAME), { recursive: true, filter: (src) => !/node_modules|\.git(\/|$)/.test(src) });
    names = await arra('vector/engine-names.ts');
    builtin.push(...names.BUILTIN_VECTOR_ENGINES);
    // arra's server forwards /api/plugins/<name>/server/* to the plugin's own server: do the same, in this process
    const service = createService({ dataPath: '/data/chroma', pythonVersion: '3.12', collection: 'oracle_knowledge' });
    host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: (request) => {
      const url = new URL(request.url);
      return url.pathname.startsWith(PREFIX) ? service(new Request(`${url.origin}${url.pathname.slice(PREFIX.length)}${url.search}`, request)) : new Response('not found', { status: 404 });
    } });
  });
  afterEach(async () => {
    state.reset();
    names.BUILTIN_VECTOR_ENGINES.splice(0, names.BUILTIN_VECTOR_ENGINES.length, ...builtin);
    const registry = await arra('vector/engine-registry.ts');
    for (const engine of registry.listVectorEngines()) registry.unregisterVectorEngine(engine.name);
  });
  afterAll(() => { host?.stop(true); if (plugins) rmSync(plugins, { recursive: true, force: true }); });

  async function load(warnings: string[] = []) {
    const { loadUnifiedPlugins } = await arra('plugins/unified-loader.ts');
    const { syncPluginVectorEngines } = await arra('plugins/vector-engine-registration.ts');
    const runtime = await loadUnifiedPlugins({ dirs: [plugins], warn: (m: string) => warnings.push(m) });
    return { runtime, sync: () => syncPluginVectorEngines(runtime.vectorEngines, { baseUrl: `http://127.0.0.1:${host.port}` }) };
  }

  test('today (core keeps its own qdrant): the loader refuses our name, the plugin does not load and core\'s adapter serves "qdrant"', async () => {
    const warnings: string[] = [];
    const { runtime } = await load(warnings);
    expect(runtime.pluginCount).toBe(0);
    expect(warnings.join('\n')).toContain('vectorEngines.chroma is a built-in engine name');
    const { createVectorStore } = await arra('vector/factory.ts');
    const { ChromaMcpAdapter } = await arra('vector/adapters/chroma-mcp.ts');
    expect(createVectorStore({ type: 'chroma', collectionName: 'docs', embeddingProvider: 'ollama' })).toBeInstanceOf(ChromaMcpAdapter);
    const { registerVectorEngine } = await arra('vector/engine-registry.ts');
    expect(() => registerVectorEngine({ name: 'chroma', plugin: NAME, create: () => { throw new Error('unused'); } })).toThrow('is built in');
  });

  test('once core stops claiming the name: the plugin loads, registers "qdrant", and the factory builds the plugin\'s engine', async () => {
    names.BUILTIN_VECTOR_ENGINES.splice(names.BUILTIN_VECTOR_ENGINES.indexOf('chroma'), 1); // phase B, step 1
    const { runtime, sync } = await load();
    expect(runtime.pluginCount).toBe(1);
    expect(runtime.servers.map((s: any) => s.plugin)).toEqual([NAME]);
    expect(runtime.vectorEngines.map((e: any) => [e.plugin, e.engine.name, e.routePrefix])).toEqual([[NAME, 'chroma', PREFIX]]);
    expect(sync()).toEqual({ registered: ['chroma'], skipped: [], removed: [] });
    const { createVectorStore } = await arra('vector/factory.ts');
    const { getVectorEngine } = await arra('vector/engine-registry.ts');
    expect(getVectorEngine('chroma').plugin).toBe(NAME);
    const store = createVectorStore({ type: 'chroma', collectionName: 'docs' });
    expect(store.name).toBe('chroma');
    expect((store as any).endpoint).toBe(`http://127.0.0.1:${host.port}${PREFIX}`);
    const { ChromaMcpAdapter } = await arra('vector/adapters/chroma-mcp.ts');
    expect(store).not.toBeInstanceOf(ChromaMcpAdapter);
  });

  test('end to end: arra\'s proxy client, the plugin server, the unchanged adapter and ChromaMcpClient, an in-memory chroma-mcp', async () => {
    names.BUILTIN_VECTOR_ENGINES.splice(names.BUILTIN_VECTOR_ENGINES.indexOf('chroma'), 1);
    (await load()).sync();
    const { createVectorStore } = await arra('vector/factory.ts');
    const store = createVectorStore({ type: 'chroma', collectionName: 'oracle_knowledge' });
    await store.connect(); // GET /health
    await store.addDocuments([
      { id: 'a', document: 'alpha note', metadata: { type: 'note' } },
      { id: 'b', document: 'beta', metadata: { type: 'principle' } },
    ]);
    expect(await store.getStats()).toEqual({ count: 2 });
    const hits = await store.query('alpha query', 5, { type: 'note' });
    expect(hits).toEqual({ ids: ['a'], documents: ['alpha note'], distances: [0], metadatas: [{ type: 'note' }] });
    expect((await store.getAllEmbeddings!(1)).ids).toEqual(['a']);
    expect([...state.collections.keys()]).toEqual(['oracle_knowledge']);
    expect(state.transports[0].options.args).toEqual(['--python', '3.12', 'chroma-mcp', '--client-type', 'persistent', '--data-dir', '/data/chroma']);
    await store.deleteCollection();
    expect(state.collections.has('oracle_knowledge')).toBe(false);
  });

  // The plugin side takes x-arra-collection (tests/proxy-server.test.ts); arra's ProxyVectorAdapter does not send it yet: PHASE-B.md item 1.
  test.todo('a collection other than the default reaches the plugin (needs core to send the collection)');

  test('uninstall: a reload without the plugin unregisters the engine, and the factory falls back to the switch', async () => {
    names.BUILTIN_VECTOR_ENGINES.splice(names.BUILTIN_VECTOR_ENGINES.indexOf('chroma'), 1);
    const { runtime, sync } = await load();
    sync();
    const registry = await arra('vector/engine-registry.ts');
    expect(registry.registeredVectorEngineNames()).toEqual(['chroma']);
    rmSync(join(plugins, NAME), { recursive: true, force: true });
    await runtime.reload();
    const { syncPluginVectorEngines } = await arra('plugins/vector-engine-registration.ts');
    expect(syncPluginVectorEngines(runtime.vectorEngines).removed).toEqual(['chroma']);
    expect(registry.registeredVectorEngineNames()).toEqual([]);
    cpSync(root, join(plugins, NAME), { recursive: true, filter: (src) => !/node_modules|\.git(\/|$)/.test(src) }); // for the next test
  });
});
