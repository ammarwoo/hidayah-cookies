import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { createAccessAuth } from '../src/server/auth';
import { createApp } from '../src/server/index';

describe('Cloudflare Access auth & local dev bypass', () => {
  it('keeps /api/health public without authentication', async () => {
    const app = createApp();
    const res = await app.request('http://example.com/api/health', {}, { DB: env.DB });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('rejects /api/me with 401 when neither Cloudflare Access nor DEV_USER_EMAIL is set', async () => {
    const app = createApp();
    const res = await app.request('http://example.com/api/me', {}, { DB: env.DB });
    expect(res.status).toBe(401);
  });

  it('allows local dev bypass via DEV_USER_EMAIL when Cloudflare Access is not configured', async () => {
    const app = createApp();
    const res = await app.request(
      'http://example.com/api/me',
      {},
      {
        DB: env.DB,
        DEV_USER_EMAIL: 'owner@hidayahcookies.local',
      }
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      email: 'owner@hidayahcookies.local',
      mode: 'dev',
    });
  });

  it('enforces Cloudflare Access JWT and disables dev bypass when CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD are set', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'test-key-1';
    jwk.alg = 'RS256';
    const jwks = createLocalJWKSet({ keys: [jwk] });

    const app = createApp(createAccessAuth({ jwks }));
    const prodEnv = {
      DB: env.DB,
      CF_ACCESS_TEAM_DOMAIN: 'hidayah.cloudflareaccess.com',
      CF_ACCESS_AUD: 'aud-12345',
      DEV_USER_EMAIL: 'should-not-bypass@local',
    };

    // Missing token -> 401 even when DEV_USER_EMAIL is present
    const missingRes = await app.request('http://example.com/api/me', {}, prodEnv);
    expect(missingRes.status).toBe(401);

    // Wrong audience -> 401
    const wrongAudToken = await new SignJWT({ email: 'hidayah@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer('https://hidayah.cloudflareaccess.com')
      .setAudience('wrong-aud')
      .setExpirationTime('1h')
      .sign(privateKey);

    const wrongAudRes = await app.request(
      'http://example.com/api/me',
      { headers: { 'Cf-Access-Jwt-Assertion': wrongAudToken } },
      prodEnv
    );
    expect(wrongAudRes.status).toBe(401);

    // Valid token -> 200
    const validToken = await new SignJWT({ email: 'hidayah@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer('https://hidayah.cloudflareaccess.com')
      .setAudience('aud-12345')
      .setExpirationTime('30d')
      .sign(privateKey);

    const okRes = await app.request(
      'http://example.com/api/me',
      { headers: { 'Cf-Access-Jwt-Assertion': validToken } },
      prodEnv
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      email: 'hidayah@example.com',
      mode: 'access',
    });

    // When CF_ACCESS_OWNER_EMAIL is set, non-owner valid JWT is rejected with 403
    const otherToken = await new SignJWT({ email: 'intruder@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key-1' })
      .setIssuer('https://hidayah.cloudflareaccess.com')
      .setAudience('aud-12345')
      .setExpirationTime('1h')
      .sign(privateKey);

    const forbiddenRes = await app.request(
      'http://example.com/api/me',
      { headers: { 'Cf-Access-Jwt-Assertion': otherToken } },
      { ...prodEnv, CF_ACCESS_OWNER_EMAIL: 'hidayah@example.com' }
    );
    expect(forbiddenRes.status).toBe(403);
  });
});
