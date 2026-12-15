import type { Repositories } from '@fphd/db';
import { ENGLAND_AREA_CODE } from '@fphd/utils/observation-series';
import { SLUG_MAX_LENGTH, SLUG_PATTERN } from '@fphd/utils/slug';
import { type RequestHandler, Router } from 'express';
import { pickAreaCodes } from './contract.ts';
import { frameworkContent } from './framework-content.ts';

export function frameworksRouter(frameworks: Repositories['frameworks']): Router {
  const router = Router();
  const requireFramework: RequestHandler<{ slug: string }> = async (request, response, next) => {
    const slug = request.params.slug.toLowerCase();
    if (!SLUG_PATTERN.test(slug) || slug.length > SLUG_MAX_LENGTH) {
      response.status(400).json({ error: 'invalid_slug' });
      return;
    }
    const framework = Object.hasOwn(frameworkContent, slug) ? frameworkContent[slug] : undefined;
    if (!framework || !(await frameworks.findBySlug(framework.classificationSlug))) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    next();
  };
  router.get('/api/frameworks', async (_request, response) => {
    const published = new Set((await frameworks.list()).map(({ slug }) => slug));
    response.json(
      Object.values(frameworkContent)
        .filter(({ classificationSlug }) => published.has(classificationSlug))
        .map(({ slug, title, description }) => ({ slug, title, description })),
    );
  });
  router.get('/api/frameworks/:slug', requireFramework, (request, response) => {
    response.json(frameworkContent[request.params.slug.toLowerCase()]);
  });
  router.get('/api/frameworks/:slug/trends', requireFramework, async (request, response) => {
    const framework = frameworkContent[request.params.slug.toLowerCase()];
    const [areaCode] = pickAreaCodes(request.query.areaCode ?? ENGLAND_AREA_CODE, 1);
    if (!framework || !areaCode) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.json(await frameworks.trendSummary(framework.classificationSlug, areaCode));
  });
  return router;
}
