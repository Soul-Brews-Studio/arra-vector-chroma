# arra-vector-chroma

ChromaDB as an [arra-oracle](https://github.com/Soul-Brews-Studio/arra-oracle-v3) vector engine. arra's own `ChromaMcpAdapter` and `ChromaMcpClient` (`src/adapters/chroma-mcp.ts`, `src/chroma-mcp.ts`, copied unchanged from arra-oracle-v3 `43983c53`) run in a small plugin server that speaks `vector-proxy-v1`; arra's factory builds `adapter: "chroma"` as a client of it (plugin.json `vectorEngines`). Chroma embeds with its own default function, so no embedding service is needed.

## Install

```
maw plugin install Soul-Brews-Studio/arra-vector-chroma
```

Update: `maw plugin update arra-vector-chroma`

## Quick start

Needs `uvx` (uv) on the PATH: the engine starts `chroma-mcp` with it. Check what it will run, then choose it for a collection (Studio, Vector; or `oracle_vector_set`; or `ORACLE_VECTOR_DB=chroma`):

```
curl http://127.0.0.1:47778/api/plugins/arra-vector-chroma/status
oracle_vector_set  collection=<name>  adapter=chroma
```

| Route | What it does |
|---|---|
| `GET /api/plugins/arra-vector-chroma/status` | the data dir, the Python version, the exact `uvx` command, `ready` |
| `GET /api/plugins/arra-vector-chroma/server/health` | the engine server's health (`vector-proxy-v1`) |
| `POST .../server/vectors/add` `/query`, `GET .../stats` `/export`, `DELETE .../collection` | the `vector-proxy-v1` routes arra's client calls |

## Configuration

| Key | Default | Meaning |
|---|---|---|
| `dataPath` | `~/.chromadb` | the persistent ChromaDB directory (arra's own default, so existing data opens unchanged); `ARRA_CHROMA_DATA_DIR` overrides |
| `pythonVersion` | `3.12` | passed to `uvx --python`; `ARRA_CHROMA_PYTHON` overrides |
| `collection` | `oracle_knowledge` | the collection a request without `x-arra-collection` means; `ORACLE_VECTOR_COLLECTION` overrides |

`ORACLE_CHROMA_TIMEOUT` (ms, default 10000) is read by the client as before.

Chroma needs no secret: there is no key or token to place. Nothing secret crosses the `x-arra-engine-config` header (it never carries one).

## Notes

- Moved out of core in arra-oracle-v3 #3143 (phase B): core no longer builds `chroma`, so this plugin is what answers `adapter: "chroma"`. Without it installed, a collection naming it fails with "moved to plugin ... which is not installed"; a config that uses only `lancedb` or `sqlite-vec` never needs it. See `PHASE-B.md`.
- arra's client sends `x-arra-collection` on every request, so one engine server serves all of a deployment's collections (the `collection` setting is only the default for a caller that sends none). It also sends `x-arra-engine-config` (the collection's `model`, `dataPath`, `pythonVersion`, a credential-free `qdrantUrl`, `cfAccountId`; never a key). This server does not read that header yet: its own settings and environment win. For Chroma that means `dataPath` and `pythonVersion` come from this plugin's `config`, not from the collection.
- Core scoped Chroma's data dir per tenant (`tenants/<id>/.chromadb`); this engine does not read the tenant header yet.
- Settings come from `plugin.json`; a value saved on the Plugins page reaches `status`, not the server process.
- The `chromadb-internal` embedder is not this engine and stays in core.
- The four copied files are pinned by sha256 in `tests/hygiene.test.ts`; with `ARRA_SRC` set a test compares them with arra's.

## Development

```
git clone https://github.com/Soul-Brews-Studio/arra-vector-chroma && cd arra-vector-chroma
bun install
just check
just test      # an in-memory chroma-mcp stands in: no uvx, no Python
just prove     # also runs arra's loader and factory (ARRA_SRC=/path/to/arra-oracle-v3); the checkout needs src/vector/engine-registry.ts (arra-oracle-v3 delta or later)
```

Versioning: CalVer `yy.m.d-alpha.HMM`, `just calver` to bump.
