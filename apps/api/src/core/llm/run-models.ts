import { AsyncLocalStorage } from 'node:async_hooks';
import {
  AI_MODELS_HEADER,
  AiRunModelsSchema,
  type AiRunModels,
} from '@seo/shared';
import type { NextFunction, Request, Response } from 'express';

const store = new AsyncLocalStorage<AiRunModels | undefined>();

/** The models the user picked for the request or job being handled. */
export const runModels = (): AiRunModels | undefined => store.getStore();

export const withRunModels = <T>(
  models: AiRunModels | undefined,
  run: () => T,
): T => store.run(models, run);

/** Job data that carries the picked models to the worker; empty when nothing was picked. */
export const runModelsForJob = (): { aiModels?: AiRunModels } => {
  const aiModels = runModels();
  return aiModels ? { aiModels } : {};
};

export function runModelsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const header = req.headers[AI_MODELS_HEADER];
  if (typeof header !== 'string') return next();
  let parsed: AiRunModels | undefined;
  try {
    parsed = AiRunModelsSchema.safeParse(
      JSON.parse(decodeURIComponent(header)),
    ).data;
  } catch {
    /* reported below */
  }
  if (!parsed) {
    res.status(400).json({
      code: 'BAD_AI_MODELS',
      message: 'Model AI đã chọn không hợp lệ, hãy chọn lại.',
    });
    return;
  }
  const { models, reviewModels } = parsed;
  const picked = Boolean(models?.length || reviewModels?.length);
  withRunModels(picked ? parsed : undefined, next);
}
