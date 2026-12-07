/// <reference types="@cloudflare/vitest-pool-workers/types" />

import type { D1Migration } from 'cloudflare:test';

export interface Env {
  DB: D1Database;
  ASSETS?: Fetcher;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  CF_ACCESS_OWNER_EMAIL?: string;
  DEV_USER_EMAIL?: string;
}

declare global {
  namespace Cloudflare {
    interface Env {
      DB: D1Database;
      ASSETS?: Fetcher;
      CF_ACCESS_TEAM_DOMAIN?: string;
      CF_ACCESS_AUD?: string;
      CF_ACCESS_OWNER_EMAIL?: string;
      DEV_USER_EMAIL?: string;
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
