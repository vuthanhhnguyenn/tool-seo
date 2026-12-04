import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/modules/competitor-research/db/schema.ts',
  out: './drizzle/competitor-research',
  dbCredentials: {
    url: process.env.DATABASE_PATH ?? './data/app.db',
  },
});
