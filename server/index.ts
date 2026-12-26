import cookie from '@fastify/cookie';
import fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { registerAnalyticsRoutes } from './analytics/routes.js';
import { registerConfigRoutes } from './config/routes.js';
import { registerCoreRoutes } from './db/routes.js';
import { registerGeminiRoutes } from './gemini/routes.js';
import { registerHistoryRoutes } from './history/routes.js';
import { registerHostPolicy } from './middleware/host.js';
import { registerOriginPolicy } from './middleware/origin.js';
import { registerPlaygroundRoutes } from './playground/routes.js';
import { registerPollerRoutes } from './pollers/routes.js';
import { registerFreeChineseRoutes } from './providers/freeChineseRoutes.js';
import { registerRoutingRoutes } from './routing/routes.js';
import { registerSyncRoutes } from './sync/routes.js';

dotenv.config();

const app = fastify({ logger: true });

registerHostPolicy(app);
await registerOriginPolicy(app);
await app.register(cookie);
await registerCoreRoutes(app);
await registerSyncRoutes(app);
await registerPollerRoutes(app);
await registerFreeChineseRoutes(app);
await registerGeminiRoutes(app);
await registerHistoryRoutes(app);
await registerAnalyticsRoutes(app);
await registerRoutingRoutes(app);
await registerConfigRoutes(app);
await registerPlaygroundRoutes(app);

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
