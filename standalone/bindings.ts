/** Build-only replacement for cloudflare:workers. No network adapters. */
export const env: Cloudflare.Env = {}
export const privateReader = () => undefined
