/**
 * Settings: the `config` block of plugin.json, checked here (arra checks it against `configSchema` too), with
 * environment overrides. Chroma needs no key and no embedder: the chroma-mcp sidecar embeds with its own default function.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface Settings {
  /** The persistent ChromaDB directory (`--data-dir` of chroma-mcp). Default: arra's own, `~/.chromadb`. */
  dataPath: string;
  /** The Python `uvx --python` runs chroma-mcp with. */
  pythonVersion: string;
  /** The collection a request without `x-arra-collection` means. */
  collection: string;
}

export const DEFAULT_COLLECTION = 'oracle_knowledge'; // arra src/const.ts COLLECTION_NAME
export const DEFAULT_PYTHON = '3.12'; // arra src/vector/factory.ts

const text = (value: unknown, field: string): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new Error(`config.${field} must be a non-empty string, got: ${JSON.stringify(value)}`);
  return value.trim();
};

export function loadSettings(path = join(import.meta.dir, '..', 'plugin.json'), env: Record<string, string | undefined> = process.env): Settings {
  const config = (JSON.parse(readFileSync(path, 'utf8')).config ?? {}) as Record<string, unknown>;
  const collection = env.ORACLE_VECTOR_COLLECTION || text(config.collection, 'collection') || DEFAULT_COLLECTION;
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(collection)) throw new Error(`config.collection must match [A-Za-z0-9_.-]{1,128}, got: ${JSON.stringify(collection)}`);
  const pythonVersion = env.ARRA_CHROMA_PYTHON || text(config.pythonVersion, 'pythonVersion') || DEFAULT_PYTHON;
  if (!/^\d+(\.\d+){0,2}$/.test(pythonVersion)) throw new Error(`config.pythonVersion must look like 3.12, got: ${JSON.stringify(pythonVersion)}`);
  return {
    dataPath: env.ARRA_CHROMA_DATA_DIR || text(config.dataPath, 'dataPath') || join(env.HOME || homedir(), '.chromadb'),
    pythonVersion,
    collection,
  };
}
