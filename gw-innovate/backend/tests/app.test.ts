import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../src/app.js';

describe('GW INNOVATE institutional API', () => {
  it('rejects unauthenticated API access', async () => {
    const response = await request(app).get('/api/systems');
    expect(response.status).toBe(401);
  });
  it('enforces server-side permissions for projects', async () => {
    const response = await request(app).post('/api/projects').set('x-gw-user', 'student-1').send({ name: 'Unauthorized project' });
    expect(response.status).toBe(403);
  });
  it('supports an idea submission and audit event', async () => {
    const response = await request(app).post('/api/ideas').set('x-gw-user', 'student-1').send({ title: 'Solar Lab', description: 'A student-led renewable energy laboratory proposal.' });
    expect(response.status).toBe(201);
    const audit = await request(app).get('/api/audit').set('x-gw-user', 'leader-1');
    expect(audit.body.audits.some((entry: { entity: string }) => entry.entity === 'idea')).toBe(true);
  });
  it('exposes exactly the 15 official systems', async () => {
    const response = await request(app).get('/api/systems').set('x-gw-user', 'leader-1');
    expect(response.body.systems).toHaveLength(15);
  });
});
