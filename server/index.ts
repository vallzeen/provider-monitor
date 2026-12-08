import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { registerCoreRoutes } from './db/routes.js';
import { registerPollerRoutes } from './pollers/routes.js';
import { registerSyncRoutes } from './sync/routes.js';

dotenv.config();

const app = fastify({ logger: true });

await app.register(cors);
await app.register(cookie);
await registerCoreRoutes(app);
await registerSyncRoutes(app);
await registerPollerRoutes(app);

app.get('/api/health', async () => ({ status: 'ok' }));

await app.register(fastifyStatic, {
  root: resolve(process.cwd(), 'dist', 'client'),
  prefix: '/'
});

app.setNotFoundHandler((request, reply) => {
  if (request.method === 'GET' && !request.url.startsWith('/api')) {
    return reply.sendFile('index.html');
  }

  return reply.code(404).send({ error: 'Not Found' });
});

const port = Number(process.env.PORT ?? 4090);
const host = process.env.HOST ?? '127.0.0.1';

await app.listen({ port, host });
