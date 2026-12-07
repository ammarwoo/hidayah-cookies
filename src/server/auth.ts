import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { Env } from '../env';

export interface AuthVariables {
  userEmail: string;
  authMode: 'access' | 'dev';
}

export function normalizeIssuer(teamDomain: string): string {
  const trimmed = teamDomain.trim().replace(/\/+$/, '');
  return trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
}

export function createAccessAuth(options?: { jwks?: JWTVerifyGetKey }) {
  return createMiddleware<{
    Bindings: Env;
    Variables: AuthVariables;
  }>(async (c, next) => {
    const teamDomain = c.env.CF_ACCESS_TEAM_DOMAIN?.trim();
    const aud = c.env.CF_ACCESS_AUD?.trim();

    // Local development bypass only when Cloudflare Access is not configured
    if (!teamDomain || !aud) {
      const devEmail = c.env.DEV_USER_EMAIL?.trim();
      if (devEmail) {
        c.set('userEmail', devEmail);
        c.set('authMode', 'dev');
        await next();
        return;
      }
      return c.json({ error: 'Unauthorized: Cloudflare Access not configured' }, 401);
    }

    const token =
      c.req.header('Cf-Access-Jwt-Assertion') ||
      getCookie(c, 'CF_Authorization') ||
      c.req.header('Authorization')?.replace(/^Bearer\s+/i, '');

    if (!token) {
      return c.json({ error: 'Unauthorized: Missing Cloudflare Access token' }, 401);
    }

    try {
      const issuer = normalizeIssuer(teamDomain);
      const jwks =
        options?.jwks ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
      const { payload } = await jwtVerify(token, jwks, {
        issuer,
        audience: aud,
      });

      const email = typeof payload.email === 'string' ? payload.email.trim() : '';
      if (!email) {
        return c.json({ error: 'Unauthorized: Missing email claim' }, 401);
      }

      const allowedOwner = c.env.CF_ACCESS_OWNER_EMAIL?.trim();
      if (allowedOwner && email.toLowerCase() !== allowedOwner.toLowerCase()) {
        return c.json({ error: 'Forbidden: Not the authorized business owner' }, 403);
      }

      c.set('userEmail', email);
      c.set('authMode', 'access');
      await next();
    } catch {
      return c.json({ error: 'Unauthorized: Invalid Cloudflare Access token' }, 401);
    }
  });
}

export const accessAuth = createAccessAuth();
