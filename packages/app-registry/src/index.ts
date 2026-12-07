import { createApp } from './app.ts';
import type { Env } from './env.ts';

export type { AppType } from './app.ts';

const app = createApp();

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
