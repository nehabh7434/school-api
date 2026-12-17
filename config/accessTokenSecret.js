function getAccessTokenSecret() {
  const secret = process.env.ACCESS_TOKEN_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('Missing required environment variable: ACCESS_TOKEN_SECRET');
  }
  return secret;
}

module.exports = getAccessTokenSecret;
