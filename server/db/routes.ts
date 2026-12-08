import type { FastifyInstance } from 'fastify';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { createSessionCookie, isValidSessionCookie, registerAuthMiddleware } from '../middleware/auth.js';
import { getAllMeta, upsertMeta } from './metaStore.js';

const loginSchema = z.object({
  password: z.string().min(1)
});

const providerMetaSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  active: z.boolean(),
  dashboardUrl: z.string()
});

const providerIdSchema = z.string().min(1);

export async function registerCoreRoutes(app: FastifyInstance): Promise<void> {
  await registerAuthMiddleware(app);

  app.post('/api/auth/login', async (request, reply) => {
    const parsedBody = loginSchema.safeParse(request.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: 'Invalid request body' });
    }

    if (process.env.DEPLOY_MODE !== 'vps') {
      return { authenticated: true };
    }

    const password = process.env.DASHBOARD_PASSWORD;
    if (!password) {
      request.log.error('DASHBOARD_PASSWORD is not configured');
      return reply.code(500).send({ error: 'Authentication is not configured' });
    }

    const submittedDigest = createHash('sha256').update(parsedBody.data.password).digest();
    const configuredDigest = createHash('sha256').update(password).digest();

    if (!timingSafeEqual(submittedDigest, configuredDigest)) {
      return reply.code(401).send({ error: 'Invalid password' });
    }

    const session = createSessionCookie(password);
    reply.setCookie('oc_session', session.value, {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.protocol === 'https',
      path: '/',
      maxAge: session.maxAge
    });

    return { authenticated: true };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie('oc_session', { path: '/' });
    return { authenticated: false };
  });

  app.get('/api/auth/me', async (request, reply) => {
    if (process.env.DEPLOY_MODE !== 'vps') {
      return { authenticated: true };
    }

    const authenticated = isValidSessionCookie(
      request.cookies.oc_session,
      process.env.DASHBOARD_PASSWORD
    );
    if (!authenticated) {
      return reply.code(401).send({ authenticated: false });
    }

    return { authenticated: true };
  });

  app.get('/api/meta', async () => getAllMeta());

  app.put<{ Params: { id: string }; Body: unknown }>('/api/meta/:id', async (request, reply) => {
    const parsedId = providerIdSchema.safeParse(request.params.id);
    const parsedMeta = providerMetaSchema.safeParse(request.body);

    if (!parsedId.success || !parsedMeta.success || parsedMeta.data.id !== parsedId.data) {
      return reply.code(400).send({ error: 'Invalid provider metadata' });
    }

    return upsertMeta(parsedMeta.data);
  });
}
