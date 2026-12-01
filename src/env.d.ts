interface ImportMetaEnv {
  // Public Turnstile site key (Cloudflare dashboard), set as a build variable in Cloudflare Pages
  readonly PUBLIC_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
