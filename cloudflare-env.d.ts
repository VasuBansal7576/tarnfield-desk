declare namespace Cloudflare {
  interface Env {
    DB?: D1Database
    BUCKET?: R2Bucket
    TF_SCOPE_GATEWAY?: string
    TF_SCOPE_TOKEN?: string
    TF_SCOPE_PROVIDER?: string
    TF_OPENAI_KEY?: string
    TF_OPENAI_MODEL?: string
  }
}
