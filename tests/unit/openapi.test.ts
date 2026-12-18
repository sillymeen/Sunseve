import { describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';

describe('OpenAPI', () => {
  it('documents registered REST routes', async () => {
    const app = await buildApp();
    await app.ready();
    const paths = Object.keys(app.swagger().paths ?? {});
    expect(paths).toContain('/version');
    expect(paths).toContain('/events');
    expect(paths).toContain('/events/{id}/subtree');
    expect(paths).toContain('/events/{eventId}/layout');
    await app.close();
  });

  it('answers GET /version without a database or login', async () => {
    const app = await buildApp();
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/version' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.name).toBe('sunseve-api');
    expect(typeof body.version).toBe('string');
    expect(body).toHaveProperty('commit');
    expect(typeof body.nodeVersion).toBe('string');
    await app.close();
  });
});
