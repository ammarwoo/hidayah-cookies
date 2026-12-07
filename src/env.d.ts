/// <reference types="@cloudflare/vitest-pool-workers/types" />

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
}
