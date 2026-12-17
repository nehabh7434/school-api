const request = require('supertest');

describe('Cache behavior for school details and search', () => {
  let cache;
  let schoolRepo;
  let app;

  beforeEach(() => {
    jest.resetModules();
    // provide mock implementations
    jest.doMock('../lib/cache', () => ({
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    }));
    jest.doMock('../repositories/schoolRepository', () => ({
      getSchoolById: jest.fn(),
      insertSchool: jest.fn(),
    }));
    cache = require('../lib/cache');
    schoolRepo = require('../repositories/schoolRepository');
    app = require('../app');
  });

  test('cache miss for school detail leads to repo fetch and cache set', async () => {
    cache.get.mockResolvedValueOnce(null);
    const school = { id: 5, name: 'C', address: 'addr', latitude: 1, longitude: 2 };
    schoolRepo.getSchoolById.mockResolvedValueOnce(school);

    const res = await request(app).get('/api/v1/schools/5').expect(200);
    expect(res.body).toMatchObject(school);
    expect(cache.get).toHaveBeenCalledWith('school:5');
    expect(cache.set).toHaveBeenCalledWith('school:5', school, expect.any(Number));
  });

  test('cache hit for school detail avoids repo call', async () => {
    const school = { id: 6, name: 'D' };
    cache.get.mockResolvedValueOnce(school);
    const res = await request(app).get('/api/v1/schools/6').expect(200);
    expect(res.body).toMatchObject(school);
    expect(cache.get).toHaveBeenCalledWith('school:6');
    expect(schoolRepo.getSchoolById).not.toHaveBeenCalled();
  });

  test('creating school invalidates nearby cache and deletes school detail key', async () => {
    // for create, authentication is required; bypass by mocking auth middleware
    jest.resetModules();
    jest.doMock('../middlewares/auth', () => ({
      authenticate: (req, res, next) => next(),
      authorize: () => (req, res, next) => next(),
    }));
    // re-mock cache and repo for this fresh module context
    jest.doMock('../lib/cache', () => ({
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      delByPattern: jest.fn(),
    }));
    jest.doMock('../repositories/schoolRepository', () => ({
      getSchoolById: jest.fn(),
      insertSchool: jest.fn(),
    }));
    const cache2 = require('../lib/cache');
    const schoolRepo2 = require('../repositories/schoolRepository');
    const app2 = require('../app');

    // mock repo insert and cache methods
    schoolRepo2.insertSchool.mockResolvedValueOnce(99);
    cache2.delByPattern.mockResolvedValueOnce(10);
    cache2.del.mockResolvedValueOnce(1);

    const res = await request(app2)
      .post('/api/v1/schools')
      .send({ name: 'New', address: 'A', latitude: 1, longitude: 2 })
      .expect(201);

    expect(res.body).toHaveProperty('id');
    expect(cache2.delByPattern).toHaveBeenCalledWith('nearby:*');
    expect(cache2.del).toHaveBeenCalledWith('school:99');
  });
});
