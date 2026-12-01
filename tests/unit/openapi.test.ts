import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';

describe('OpenAPI', () => {
  it('documents registered REST routes', async () => {
    const app = await buildApp();
    await app.ready();
    const paths = Object.keys(app.swagger().paths ?? {});
    expect(paths).toContain('/events');
    expect(paths).toContain('/events/{id}/subtree');
    expect(paths).toContain('/events/{eventId}/layout');
    await app.close();
  });
});
