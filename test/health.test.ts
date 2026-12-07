import { describe, it, expect } from 'vitest';
import { SELF } from 'cloudflare:test';

describe('health', () => {
  it('health returns ok', async () => {
    const res = await SELF.fetch('http://example.com/api/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });
});
