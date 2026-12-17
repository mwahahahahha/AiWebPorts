// Browser stand-in for Node-only modules referenced by Emscripten's glue code
// (fs, node:fs, ws, node:child_process). The browser never takes the Node or
// WebSocket-server code paths, but bundlers still need a resolvable module.
function unavailable(): never {
  throw new Error('Node.js APIs are not available in the browser build.');
}

const nodeStub = {
  readFileSync: unavailable,
  writeFileSync: unavailable,
  existsSync: () => false,
  Server: undefined as unknown,
};

export default nodeStub;
export const readFileSync = unavailable;
export const writeFileSync = unavailable;
export const existsSync = () => false;
export const Server = undefined;
