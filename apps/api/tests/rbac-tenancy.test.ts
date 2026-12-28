import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import {
  TEST_AUTH_CONFIG,
  clearTestCollections,
  connectTestDatabase,
  disconnectTestDatabase,
} from './helpers/test-db.js';

const ORIGIN = 'http://localhost:5173';

async function registerUser(app: ReturnType<typeof createApp>, name: string, email: string) {
  const res = await request(app).post('/api/v1/auth/register').send({
    name,
    email,
    password: 'SecureTestPassword123!',
  });
  expect(res.status).toBe(201);
  return {
    id: res.body.data.user.id as string,
    email,
    token: res.body.data.accessToken as string,
  };
}

describe('Organization authorization and tenant isolation', () => {
  const app = createApp({
    nodeEnv: 'test',
    corsOrigins: [ORIGIN],
    authConfig: TEST_AUTH_CONFIG,
  });

  beforeAll(async () => {
    await connectTestDatabase('rbac');
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  beforeEach(async () => {
    await clearTestCollections();
  });

  it('prevents cross-organization access and enforces OWNER/ADMIN/MEMBER/VIEWER permissions', async () => {
    const owner = await registerUser(app, 'Owner User', 'owner@example.com');
    const admin = await registerUser(app, 'Admin User', 'admin@example.com');
    const viewer = await registerUser(app, 'Viewer User', 'viewer@example.com');
    const outsider = await registerUser(app, 'Outsider User', 'outsider@example.com');

    const createOrgA = await request(app)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Acme Cloud', description: 'Primary tenant' });
    expect(createOrgA.status).toBe(201);
    const orgAId = createOrgA.body.data.organization.id as string;

    const createOrgB = await request(app)
      .post('/api/v1/organizations')
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ name: 'Other Corp' });
    expect(createOrgB.status).toBe(201);
    const orgBId = createOrgB.body.data.organization.id as string;

    // Outsider cannot read, update, list members, or inspect audit logs of Org A.
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}`)
          .set('Authorization', `Bearer ${outsider.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}/members`)
          .set('Authorization', `Bearer ${outsider.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}/audit-logs`)
          .set('Authorization', `Bearer ${outsider.token}`)
      ).status,
    ).toBe(403);

    // Owner adds admin and viewer to Org A.
    const addAdmin = await request(app)
      .post(`/api/v1/organizations/${orgAId}/members`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: admin.email, role: 'ADMIN' });
    expect(addAdmin.status).toBe(201);

    const addViewer = await request(app)
      .post(`/api/v1/organizations/${orgAId}/members`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: viewer.email, role: 'VIEWER' });
    expect(addViewer.status).toBe(201);

    // Viewer can read org & members, but cannot update org, invite, or read audit logs.
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/organizations/${orgAId}`)
          .set('Authorization', `Bearer ${viewer.token}`)
          .send({ name: 'Hacked' })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}/audit-logs`)
          .set('Authorization', `Bearer ${viewer.token}`)
      ).status,
    ).toBe(403);

    // Admin can update org and read audit logs, but CANNOT delete org or demote OWNER.
    expect(
      (
        await request(app)
          .patch(`/api/v1/organizations/${orgAId}`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ description: 'Updated by admin' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/organizations/${orgAId}/audit-logs`)
          .set('Authorization', `Bearer ${admin.token}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .delete(`/api/v1/organizations/${orgAId}`)
          .set('Authorization', `Bearer ${admin.token}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/v1/organizations/${orgAId}/members/${owner.id}`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ role: 'VIEWER' })
      ).status,
    ).toBe(403);

    // Owner cannot demote or remove themselves when they are the last OWNER.
    expect(
      (
        await request(app)
          .patch(`/api/v1/organizations/${orgAId}/members/${owner.id}`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send({ role: 'ADMIN' })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(app)
          .delete(`/api/v1/organizations/${orgAId}/members/${owner.id}`)
          .set('Authorization', `Bearer ${owner.token}`)
      ).status,
    ).toBe(409);

    // User belonging to multiple orgs sees both when added to Org B.
    await request(app)
      .post(`/api/v1/organizations/${orgBId}/members`)
      .set('Authorization', `Bearer ${outsider.token}`)
      .send({ email: viewer.email, role: 'MEMBER' });

    const viewerOrgs = await request(app)
      .get('/api/v1/organizations')
      .set('Authorization', `Bearer ${viewer.token}`);
    expect(viewerOrgs.status).toBe(200);
    expect(viewerOrgs.body.data.organizations).toHaveLength(2);

    // Owner can deactivate Org A.
    const deleteOrg = await request(app)
      .delete(`/api/v1/organizations/${orgAId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(deleteOrg.status).toBe(200);
  });
});
