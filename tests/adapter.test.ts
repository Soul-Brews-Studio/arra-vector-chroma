/** ChromaMcpAdapter and ChromaMcpClient, unchanged from arra-oracle-v3, against an in-memory chroma-mcp (no uvx, no Python). */
import { beforeEach, describe, expect, test } from 'bun:test';
import { mockMcpSdk, state } from './_fake-chroma.ts';

mockMcpSdk();
const { ChromaMcpAdapter } = await import('../src/adapters/chroma-mcp.ts');
const { ChromaMcpClient } = await import('../src/chroma-mcp.ts');
beforeEach(() => state.reset());
const docs = [
  { id: 'a', document: 'alpha', metadata: { type: 'note' } },
  { id: 'b', document: 'beta', metadata: { type: 'principle' } },
  { id: 'c', document: 'gamma', metadata: { type: 'note' } },
];

describe('ChromaMcpClient', () => {
  test('connect starts chroma-mcp with uvx, the python version and the data dir, once', async () => {
    const client = new ChromaMcpClient('docs', '/data/chroma', '3.11');
    await client.connect();
    await client.connect();
    expect(state.transports).toHaveLength(1);
    expect(state.transports[0].options).toEqual({ command: 'uvx', args: ['--python', '3.11', 'chroma-mcp', '--client-type', 'persistent', '--data-dir', '/data/chroma'], stderr: 'ignore' });
    expect(state.clients[0].info).toEqual({ name: 'arra-oracle-v3-chroma', version: '1.0.0' });
  });

  test('a failed connection says so and can be retried', async () => {
    state.connectError = 'no uvx';
    const client = new ChromaMcpClient('docs', '/d');
    await expect(client.connect()).rejects.toThrow('Chroma connection failed: no uvx');
    state.connectError = undefined;
    await client.connect();
    expect(state.transports).toHaveLength(1);
  });

  test('ensureCollection creates with the default embedding function only when the collection is missing', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.ensureCollection();
    await client.ensureCollection();
    expect(state.calls.map((c) => c.name)).toEqual(['chroma_get_collection_info', 'chroma_create_collection', 'chroma_get_collection_info']);
    expect(state.calls[1].arguments).toEqual({ collection_name: 'docs', embedding_function_name: 'default' });
  });

  test('addDocuments sends parallel arrays; an empty batch sends nothing', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.addDocuments([]);
    expect(state.calls).toEqual([]);
    await client.addDocuments(docs);
    expect(state.calls.at(-1)).toEqual({ name: 'chroma_add_documents', arguments: { collection_name: 'docs', documents: ['alpha', 'beta', 'gamma'], ids: ['a', 'b', 'c'], metadatas: docs.map((d) => d.metadata) } });
  });

  test('query asks for documents, metadatas and distances, JSON-encodes the filter and unwraps the first row', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.addDocuments(docs);
    const result = await client.query('x', 5, { type: 'note' });
    expect(state.calls.at(-1)!.arguments).toEqual({ collection_name: 'docs', query_texts: ['x'], n_results: 5, include: ['documents', 'metadatas', 'distances'], where: '{"type":"note"}' });
    expect(result).toEqual({ ids: ['a', 'c'], documents: ['alpha', 'gamma'], distances: [0, 0.1], metadatas: [{ type: 'note' }, { type: 'note' }] });
    await client.query('x');
    expect(state.calls.at(-1)!.arguments.n_results).toBe(10);
    expect('where' in state.calls.at(-1)!.arguments).toBe(false);
  });

  test('query reconnects once when the MCP connection died', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.addDocuments(docs);
    state.failOnce.set('chroma_query_documents', 'Not connected');
    expect((await client.query('x', 1)).ids).toEqual(['a']);
    expect(state.transports).toHaveLength(2);
    state.failOnce.set('chroma_query_documents', 'boom');
    await expect(client.query('x')).rejects.toThrow('boom');
  });

  test('getStats reads a bare number, a JSON count, and answers 0 when the call fails', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    expect(await client.getStats()).toEqual({ count: 0 }); // the collection does not exist
    await client.addDocuments(docs);
    expect(await client.getStats()).toEqual({ count: 3 });
    expect(await client.getCollectionInfo()).toEqual({ count: 3, name: 'docs' });
    state.collections.delete('docs');
    expect(await client.getCollectionInfo()).toEqual({ count: 0, name: 'docs' });
  });

  test('queryById embeds nothing itself: it fetches the stored vector, queries n + 1 and leaves the source out', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.addDocuments(docs);
    const result = await client.queryById('a', 2);
    expect(state.calls.at(-2)).toEqual({ name: 'chroma_get_documents', arguments: { collection_name: 'docs', ids: ['a'], include: ['embeddings', 'documents', 'metadatas'] } });
    expect(state.calls.at(-1)!.arguments).toMatchObject({ query_embeddings: [[1, 2, 3]], n_results: 3 });
    expect(result.ids).toEqual(['b', 'c']);
    await expect(client.queryById('ghost')).rejects.toThrow('No embedding found for document: ghost');
  });

  test('getAllEmbeddings asks for embeddings and metadatas with a limit of 5000 by default', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.addDocuments(docs);
    expect(await client.getAllEmbeddings(2)).toEqual({ ids: ['a', 'b'], embeddings: [[1, 2, 3], [1, 2, 3]], metadatas: [{ type: 'note' }, { type: 'principle' }] });
    await client.getAllEmbeddings();
    expect(state.calls.at(-1)!.arguments).toEqual({ collection_name: 'docs', limit: 5000, include: ['embeddings', 'metadatas'] });
  });

  test('deleteCollection swallows a missing collection; close shuts the client down and the next call reconnects', async () => {
    const client = new ChromaMcpClient('docs', '/d');
    await client.deleteCollection();
    await client.close();
    await client.getStats();
    expect(state.transports).toHaveLength(2);
  });
});

describe('ChromaMcpAdapter', () => {
  test('is named chroma and passes every call to the client with its arguments', async () => {
    const adapter = new ChromaMcpAdapter('docs', '/d', '3.12');
    expect(adapter.name).toBe('chroma');
    await adapter.connect();
    await adapter.ensureCollection();
    await adapter.addDocuments(docs);
    expect((await adapter.query('x', 2, { type: 'note' })).ids).toEqual(['a', 'c']);
    expect((await adapter.queryById('a', 1)).ids).toEqual(['b']);
    expect(await adapter.getStats()).toEqual({ count: 3 });
    expect(await adapter.getCollectionInfo()).toEqual({ count: 3, name: 'docs' });
    expect((await adapter.getAllEmbeddings(1)).ids).toEqual(['a']);
    await adapter.deleteCollection();
    expect(state.collections.has('docs')).toBe(false);
    await adapter.close();
  });
});
