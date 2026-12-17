const request = require('supertest');
const bcrypt = require('bcryptjs');
const app = require('../app');

jest.mock('../repositories/userRepository');
jest.mock('../repositories/schoolRepository');

const userRepo = require('../repositories/userRepository');
const schoolRepo = require('../repositories/schoolRepository');

describe('Auth and RBAC flows', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('register -> login -> access protected route', async () => {
    // register: no existing user
    userRepo.getUserByEmail.mockResolvedValueOnce(undefined);
    userRepo.createUser.mockResolvedValueOnce(1);

    const registerRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'test@example.com', password: 'secret123', role: 'editor' })
      .expect(201);

    expect(registerRes.body).toHaveProperty('id');

    // prepare password hash for login
    const password_hash = await bcrypt.hash('secret123', 10);
    userRepo.getUserByEmail.mockResolvedValueOnce({ id: 1, email: 'test@example.com', password_hash, role: 'editor' });
    userRepo.saveRefreshToken.mockResolvedValueOnce(1);

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'test@example.com', password: 'secret123' })
      .expect(200);

    expect(loginRes.body).toHaveProperty('accessToken');
    expect(loginRes.body).toHaveProperty('refreshToken');
    const accessToken = loginRes.body.accessToken;

    // mock school insert
    schoolRepo.insertSchool.mockResolvedValueOnce(42);

    const createRes = await request(app)
      .post('/api/v1/schools')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'New School', address: '123', latitude: 1.23, longitude: 4.56 })
      .expect(201);

    expect(createRes.body).toHaveProperty('id');
  });

  test('protected route rejects without token', async () => {
    await request(app)
      .post('/api/v1/schools')
      .send({ name: 'No Auth', address: '123', latitude: 1, longitude: 2 })
      .expect(401);
  });
});
