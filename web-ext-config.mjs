export default {
  ignoreFiles: ["package.json", "pnpm-lock.yaml", "web-ext-config.mjs", "amo-metadata.json", "store", "docs", "README.md", "test", "node_modules"],
  build: { overwriteDest: true },
  // Credentials come from WEB_EXT_API_KEY / WEB_EXT_API_SECRET.
  sign: { channel: "listed", amoMetadata: "amo-metadata.json", "store", "docs", approvalTimeout: 0 },
};
