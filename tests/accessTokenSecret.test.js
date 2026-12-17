const getAccessTokenSecret = require('../config/accessTokenSecret');

describe('access token secret configuration', () => {
  const originalSecret = process.env.ACCESS_TOKEN_SECRET;

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.ACCESS_TOKEN_SECRET;
    } else {
      process.env.ACCESS_TOKEN_SECRET = originalSecret;
    }
  });

  test('throws a clear error when ACCESS_TOKEN_SECRET is missing', () => {
    delete process.env.ACCESS_TOKEN_SECRET;
    expect(() => getAccessTokenSecret()).toThrow(
      'Missing required environment variable: ACCESS_TOKEN_SECRET'
    );
  });

  test('returns the configured access token secret', () => {
    process.env.ACCESS_TOKEN_SECRET = 'test-only-secret';
    expect(getAccessTokenSecret()).toBe('test-only-secret');
  });
});
