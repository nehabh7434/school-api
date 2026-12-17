const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../app');

jest.mock('../repositories/userRepository');
jest.mock('../repositories/schoolRepository');

const userRepo = require('../repositories/userRepository');
const schoolRepo = require('../repositories/schoolRepository');

describe('Auth and RBAC flows', () => {
  const originalAccessTokenSecret = process.env.ACCESS_TOKEN_SECRET;

  beforeAll(() => {
    process.env.ACCESS_TOKEN_SECRET = 'test-only-access-token-secret';
  });

  afterAll(() => {
    if (originalAccessTokenSecret === undefined) {
      delete process.env.ACCESS_TOKEN_SECRET;
    } else {
      process.env.ACCESS_TOKEN_SECRET = originalAccessTokenSecret;
    }
  });

  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('registration ignores an admin role and creates a viewer', async () => {
    userRepo.getUserByEmail.mockResolvedValueOnce(undefined);
    userRepo.createUser.mockResolvedValueOnce(2);

    const response = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'admin-request@example.com',
        password: 'test-password',
        role: 'admin',
      })
      .expect(201);

    expect(response.body.id).toBe(2);
    expect(userRepo.createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'admin-request@example.com',
        role: 'viewer',
      })
    );
  });

  test('register -> login -> viewer cannot access role-protected route', async () => {
    // register: no existing user
    userRepo.getUserByEmail.mockResolvedValueOnce(undefined);
    userRepo.createUser.mockResolvedValueOnce(1);

    const registerRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'test@example.com', password: 'secret123' })
      .expect(201);

    expect(registerRes.body).toHaveProperty('id');

    // prepare password hash for login
    const password_hash = await bcrypt.hash('secret123', 10);
    userRepo.getUserByEmail.mockResolvedValueOnce({ id: 1, email: 'test@example.com', password_hash, role: 'viewer' });
    userRepo.saveRefreshToken.mockResolvedValueOnce(1);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'test@example.com', password: 'secret123' })
      .expect(200);

    expect(loginRes.body).toHaveProperty('accessToken');
    expect(loginRes.body).toHaveProperty('refreshToken');
    const accessToken = loginRes.body.accessToken;

    await request(app)
      .post('/api/v1/schools')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'New School', address: '123', latitude: 1.23, longitude: 4.56 })
      .expect(403);

    expect(schoolRepo.insertSchool).not.toHaveBeenCalled();
  });

  test('protected route rejects without token', async () => {
    await request(app)
      .post('/api/v1/schools')
      .send({ name: 'No Auth', address: '123', latitude: 1, longitude: 2 })
      .expect(401);
  });
});
