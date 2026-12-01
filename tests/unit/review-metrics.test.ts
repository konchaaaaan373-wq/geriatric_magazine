import { describe, expect, it } from 'vitest';
import { submissionItems } from '../../pipeline/review/metrics.ts';

const form = (pairs: [string, string][]) => new URLSearchParams(pairs);

describe('submissionItems (O02: per-submission timing)', () => {
  it('counts the items chosen in one batch submission, and 1 for the "only this item" button', () => {
    expect(submissionItems('concept_check_batch', form([['item', 'a'], ['item', 'b'], ['item', 'c']]))).toBe(3);
    expect(submissionItems('concept_check_batch', form([['only', 'a'], ['item', 'a'], ['item', 'b']]))).toBe(1);
    expect(submissionItems('verify_many', form([['item', 'field:x:h'], ['item', 'outcome:1:h']]))).toBe(2);
    expect(submissionItems('cards_approve', form([['card', 'A:1'], ['card', 'B:2']]))).toBe(2);
    expect(submissionItems('article_edit', form([]))).toBe(1);
    expect(submissionItems('concept_check_batch', form([]))).toBe(1);
  });
  it('does not time machine work or unknown op names', () => {
    expect(submissionItems('publish_snapshot', form([]))).toBeNull();
    expect(submissionItems('cards_sync', form([]))).toBeNull();
    expect(submissionItems('sync_auto', form([]))).toBeNull();
    expect(submissionItems('Bad-Op', form([]))).toBeNull();
    expect(submissionItems('', form([]))).toBeNull();
  });
});
