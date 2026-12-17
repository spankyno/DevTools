/// <reference types="vite/client" />
declare const __APP_VERSION__: string;

/** Los `.md` se importan ya convertidos a HTML (ver build/markdown-plugin.ts). */
declare module '*.md' {
  const html: string;
  export default html;
}
