/**
 * arra-vector-chroma: arra's ChromaDB store (chroma-mcp over MCP), unchanged (src/adapters/chroma-mcp.ts, src/chroma-mcp.ts),
 * served as a `vector-proxy-v1` plugin server. arra's factory builds `adapter: "chroma"` as a client of it (plugin.json `vectorEngines`).
 *
 *   ARRA_PLUGIN_PORT=47912 bun serve.ts      # arra starts it itself from plugin.json `server`
 */
import { ChromaMcpAdapter } from './src/adapters/chroma-mcp.ts';
import { createProxyHandler } from './src/proxy-server.ts';
import { loadSettings, type Settings } from './src/settings.ts';

export function createService(settings: Settings, version = 'dev') {
  return createProxyHandler({
    engine: 'chroma', defaultCollection: settings.collection, version,
    create: (collection) => new ChromaMcpAdapter(collection, settings.dataPath, settings.pythonVersion),
  });
}

if (import.meta.main) {
  const server = Bun.serve({
    hostname: '127.0.0.1', port: Number(process.env.ARRA_PLUGIN_PORT ?? process.env.PORT ?? 0),
    fetch: createService(loadSettings()),
  });
  console.log(`[arra-vector-chroma] listening on ${server.hostname}:${server.port}`);
}
