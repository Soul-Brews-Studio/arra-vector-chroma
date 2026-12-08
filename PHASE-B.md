# PHASE-B for arra-vector-chroma (arra-oracle-v3 #3143)

The shared blockers (collection not carried by `vector-proxy-v1`, per-collection settings, the embedder guard, tenancy, the adapter-name validation fix) and the admin-routes card are in
`arra-vector-qdrant/PHASE-B.md`: do those first. Lines below are in arra-oracle-v3 `43983c53`.

## Core removals

| what | where |
|---|---|
| delete | `src/vector/adapters/chroma-mcp.ts` (58), `src/chroma-mcp.ts` (494) |
| `factory.ts` | import `:5`; `case 'chroma'` `:81-85` (with its `CHROMADB_DIR` and `tenantDataPath` use); `pythonVersion` `:28,37,155` |
| `src/vector/engine-names.ts:2` | drop `'chroma'`; add `chroma: { plugin: 'arra-vector-chroma', repo: 'Soul-Brews-Studio/arra-vector-chroma' }` to `MOVED_VECTOR_ENGINES` (`src/vector/engine-moved.ts`) |
| `tests/build/file-size.test.ts:32` | drop the `'src/chroma-mcp.ts': 494` grandfather entry |
| keep | `src/const.ts` `CHROMADB_DIR_NAME` and `config.ts:80` `CHROMADB_DIR`: `src/indexer/runner.ts:47`, `indexer/cli.ts:37` still pass `chromaPath`. The `chromadb-internal` embedder (`vector/embeddings.ts:9`) is a different thing. `@modelcontextprotocol/sdk` stays in `package.json` (the MCP server uses it) |
| tests | `tests/unit/vector/adapters.test.ts:14` (the `ChromaMcpAdapter` import and its block) and `tests/vector/factory-chroma-default.test.ts` (make it assert the moved-to-plugin message); `tests/vector/engine-registry.test.ts` name list |
| docs | `docs/RETIRED.md` row (restore: `git checkout <last-commit> -- src/chroma-mcp.ts src/vector/adapters/chroma-mcp.ts`, or install the plugin); one line in `docs/design/plugin-embedder-vector.md` |

## Plugin work that waits on core

- Honour the tenant header: `ProxyVectorAdapter` sends `X-Tenant` (`proxy.ts:25-29`); core's `tenantDataPath` (`src/middleware/tenant.ts:157-162`) is `<dirname>/tenants/<id>/<basename>`. The engine server should build the adapter with the same path per tenant.
- Live check on a real machine with `uvx`: add, query, stats, delete one collection through `ORACLE_VECTOR_DB=chroma` after the data dir points at an existing `~/.chromadb` (existing data must open, no re-embedding).
