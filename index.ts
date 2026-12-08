/** Handlers arra calls in its own process. The engine itself runs in serve.ts (plugin.json `server`). */
import { loadSettings } from './src/settings.ts';

/** GET /api/plugins/arra-vector-chroma/status: what this engine will use. */
export function status() {
  try {
    const settings = loadSettings();
    return { engine: 'chroma', protocol: 'vector-proxy-v1', ready: true, ...settings, runs: `uvx --python ${settings.pythonVersion} chroma-mcp --client-type persistent --data-dir ${settings.dataPath}` };
  } catch (error) {
    return { engine: 'chroma', ready: false, error: error instanceof Error ? error.message : String(error) };
  }
}
