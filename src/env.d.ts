/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<Record<string, unknown>, Record<string, unknown>, unknown>;
  export default component;
}

declare module '@goodtools/wiregasm/dist/wiregasm.js' {
  const loadWiregasm: (overrides: Record<string, unknown>) => Promise<Record<string, unknown>>;
  export default loadWiregasm;
}
