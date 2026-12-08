/** A chroma-mcp that lives in memory: the unchanged ChromaMcpClient runs against it through a mocked MCP SDK (no uvx, no Python). */
import { mock } from 'bun:test';

export interface Call { name: string; arguments: any }
export const state = {
  calls: [] as Call[],
  transports: [] as any[],
  clients: [] as any[],
  collections: new Map<string, Array<{ id: string; document: string; metadata: any }>>(),
  failOnce: new Map<string, string>(), // tool name -> error message, thrown once
  connectError: undefined as string | undefined,
  reset() { this.calls = []; this.transports = []; this.clients = []; this.collections = new Map(); this.failOnce = new Map(); this.connectError = undefined; },
};
const text = (value: unknown) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] });

class FakeClient {
  constructor(public info: unknown) { state.clients.push(this); }
  async connect(transport: unknown) { if (state.connectError) throw new Error(state.connectError); state.transports.push(transport); }
  async close() {}
  async callTool(call: Call) {
    state.calls.push(call);
    const failure = state.failOnce.get(call.name);
    if (failure) { state.failOnce.delete(call.name); throw new Error(failure); }
    const args = call.arguments;
    const docs = state.collections.get(args.collection_name);
    const need = () => { if (!docs) throw new Error(`Collection ${args.collection_name} does not exist`); return docs; };
    switch (call.name) {
      case 'chroma_get_collection_info': return text({ name: args.collection_name, count: need().length });
      case 'chroma_create_collection': state.collections.set(args.collection_name, []); return text('ok');
      case 'chroma_delete_collection': need(); state.collections.delete(args.collection_name); return text('ok');
      case 'chroma_add_documents': args.ids.forEach((id: string, i: number) => need().push({ id, document: args.documents[i], metadata: args.metadatas[i] })); return text('ok');
      case 'chroma_get_collection_count': return text(String(need().length));
      case 'chroma_query_documents': {
        const where = args.where ? JSON.parse(args.where) : undefined;
        const hits = need().filter((d) => !where || Object.entries(where).every(([k, v]) => d.metadata[k] === v)).slice(0, args.n_results);
        return text({ ids: [hits.map((d) => d.id)], documents: [hits.map((d) => d.document)], distances: [hits.map((_, i) => i / 10)], metadatas: [hits.map((d) => d.metadata)] });
      }
      case 'chroma_get_documents': {
        const picked = args.ids ? need().filter((d) => args.ids.includes(d.id)) : need().slice(0, args.limit);
        return text({ ids: picked.map((d) => d.id), embeddings: picked.map(() => [1, 2, 3]), metadatas: picked.map((d) => d.metadata) });
      }
      default: throw new Error(`unknown tool ${call.name}`);
    }
  }
}
class FakeTransport { constructor(public options: any) {} async close() {} }

/** Call before the first import of anything that imports the MCP SDK. */
export function mockMcpSdk() {
  mock.module('@modelcontextprotocol/sdk/client/index.js', () => ({ Client: FakeClient }));
  mock.module('@modelcontextprotocol/sdk/client/stdio.js', () => ({ StdioClientTransport: FakeTransport }));
}
