import type { CandidateEvidence } from '@seo/shared';
import { computeConsensus, type ReviewInput } from './consensus';

const strongEvidence: CandidateEvidence[] = [
  {
    id: 'ev-1',
    source: 'page_h1',
    text: 'Hộp carton đóng hàng 20x15x10',
    url: 'https://rival1.vn/hop-carton',
    domain: 'rival1.vn',
    pageId: 1,
    pageKind: 'product',
    pageIntent: 'transactional',
    serpPosition: 1,
  },
  {
    id: 'ev-2',
    source: 'page_h2',
    text: 'Hộp carton đóng hàng ship COD',
    url: 'https://rival2.vn/hop-carton-cod',
    domain: 'rival2.vn',
    pageId: 2,
    pageKind: 'category',
    pageIntent: 'commercial',
    serpPosition: 2,
  },
];

const fitReview = (provider: string): ReviewInput => ({
  provider,
  model: `${provider}/lite`,
  verdict: 'fit',
  productFit: 'high',
  businessFit: 'high',
  intent: 'transactional',
  contentType: 'product_page',
  reason: 'Khớp sản phẩm hộp carton Hupuna [ev-1].',
  evidenceIds: ['ev-1'],
});

const notFitReview = (provider: string): ReviewInput => ({
  provider,
  model: `${provider}/lite`,
  verdict: 'not_fit',
  productFit: 'none',
  businessFit: 'none',
  intent: 'informational',
  contentType: 'none',
  reason: 'Không liên quan đến bao bì.',
  evidenceIds: ['ev-1'],
});

describe('computeConsensus', () => {
  it('marks unanimous multi-AI fit with strong evidence as nen_viet without needsReview', () => {
    const c = computeConsensus({
      reviews: [
        fitReview('claude'),
        fitReview('groq'),
        fitReview('openrouter'),
      ],
      evidence: strongEvidence,
      reviewersTotal: 3,
    });
    expect(c.state).toBe('consensus');
    expect(c.label).toBe('nen_viet');
    expect(c.needsReview).toBe(false);
    expect(c.score).toBeGreaterThanOrEqual(80);
  });

  it('never marks a candidate with NO evidence as nen_viet', () => {
    const c = computeConsensus({
      reviews: [fitReview('claude'), fitReview('groq')],
      evidence: [],
      reviewersTotal: 2,
    });
    expect(c.label).not.toBe('nen_viet');
    expect(c.needsReview).toBe(true);
  });

  it('flags disagreement when reviewers conflict', () => {
    const c = computeConsensus({
      reviews: [fitReview('claude'), notFitReview('groq')],
      evidence: strongEvidence,
      reviewersTotal: 2,
    });
    expect(c.state).toBe('disagreement');
    expect(c.needsReview).toBe(true);
    expect(c.label).not.toBe('nen_viet');
  });

  it('marks single-provider result as partial (single) and needsReview', () => {
    const c = computeConsensus({
      reviews: [fitReview('claude')],
      evidence: strongEvidence,
      reviewersTotal: 3,
    });
    expect(c.state).toBe('single');
    expect(c.needsReview).toBe(true);
    expect(c.label).toBe('can_nhac');
  });

  it('returns none when zero reviewers succeeded', () => {
    const c = computeConsensus({
      reviews: [],
      evidence: strongEvidence,
      reviewersTotal: 2,
    });
    expect(c.state).toBe('none');
    expect(c.label).toBeNull();
    expect(c.score).toBeNull();
    expect(c.needsReview).toBe(true);
  });
});
