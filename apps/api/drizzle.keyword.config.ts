import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/modules/keyword-research/db/schema.ts',
  out: './drizzle/keyword-research',
  dbCredentials: {
    url: process.env.DATABASE_PATH ?? './data/app.db',
  },
});
