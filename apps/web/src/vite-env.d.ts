/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HIDE_TEST_TOOLS?: string;
  readonly VITE_MEDIA_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
