# School Management API

A Node.js REST API for managing schools, user authentication, and asynchronous CSV imports.

**Author:** Neha Bharti

**Repository:** [nehabh7434/school-api](https://github.com/nehabh7434/school-api)

## Features

- Search schools by distance using latitude and longitude, with radius filtering and pagination.
- Create, retrieve, and update school records. Updates use version numbers to detect conflicting changes.
- Register and authenticate users with JWT access tokens and rotating refresh tokens.
- Protect school write operations with `admin` and `editor` role checks. Public registration currently accepts a requested role, so restrict registration before production use.
- Cache school details and nearby-search results in Redis.
- Import schools from CSV files using BullMQ workers and Redis.
- Validate API input and run tests with Jest and Supertest.

## Requirements

- Node.js and npm
- MySQL with spatial-function support
- Redis

## Setup

1. Clone the repository and install dependencies:

   ```sh
   git clone https://github.com/nehabh7434/school-api.git
   cd school-api
   npm install
   ```

2. Create the database and base schools table:

   ```sql
   CREATE DATABASE school_db;
   USE school_db;

   CREATE TABLE schools (
     id INT AUTO_INCREMENT PRIMARY KEY,
     name VARCHAR(255) NOT NULL,
     address VARCHAR(255) NOT NULL,
     latitude DOUBLE NOT NULL,
     longitude DOUBLE NOT NULL
   );
   ```

   Apply the migrations in order: `migrations/001_add_location_and_index.sql`, then `migrations/002_add_schools_version.sql`. These migrations add school location/indexing and versioning; the base school, user, and refresh-token tables are created separately as shown here.

3. Create the authentication tables:

   ```sql
   CREATE TABLE users (
     id INT AUTO_INCREMENT PRIMARY KEY,
     email VARCHAR(255) NOT NULL UNIQUE,
     password_hash VARCHAR(255) NOT NULL,
     role VARCHAR(20) NOT NULL DEFAULT 'viewer'
   );

   CREATE TABLE refresh_tokens (
     id INT AUTO_INCREMENT PRIMARY KEY,
     user_id INT NOT NULL,
     token_hash CHAR(64) NOT NULL,
     expires_at DATETIME NOT NULL,
     revoked TINYINT(1) NOT NULL DEFAULT 0,
     FOREIGN KEY (user_id) REFERENCES users(id)
   );
   ```

4. Create a `.env` file in the project root:

   ```ini
   PORT=3000
   DB_HOST=localhost
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_password
   DB_NAME=school_db
   REDIS_URL=redis://127.0.0.1:6379
   ACCESS_TOKEN_SECRET=replace_with_a_long_random_secret
   ```

   Optional settings include `DB_CONNECTION_LIMIT`, `ACCESS_TOKEN_EXPIRES_IN`, `REFRESH_TOKEN_EXPIRES_DAYS`, `SEARCH_CACHE_TTL`, `DETAIL_CACHE_TTL`, and `LOG_LEVEL`. `ACCESS_TOKEN_SECRET` is required; the API exits with a configuration error if it is missing. Use a unique value outside local development.

5. Start the API and, in a separate terminal, the CSV import worker:

   ```sh
   npm start
   ```

   ```sh
   node workers/importWorker.js
   ```

The API listens on `http://localhost:3000` by default. Check `GET /health` for service health.

## API

The versioned API base path is `/api/v1`. There are nine versioned routes:

| Method | Path | Description | Access |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Register a user | Public |
| `POST` | `/auth/login` | Get access and refresh tokens | Public |
| `POST` | `/auth/refresh` | Rotate a refresh token | Public |
| `POST` | `/schools` | Create a school | `admin`, `editor` |
| `GET` | `/schools` | Search nearby schools | Public |
| `GET` | `/schools/:id` | Get a school | Public |
| `PATCH` | `/schools/:id` | Update a school using its current version | `admin`, `editor` |
| `POST` | `/schools/bulk-import` | Queue a CSV import | `admin`, `editor` |
| `GET` | `/jobs/:id` | Get an import job's status | Public |

`GET /health` is an additional unversioned health-check route.

### Nearby school search

`GET /api/v1/schools?latitude=12.34&longitude=56.78&radius=5000&page=1&per_page=10`

`radius` is in meters and defaults to `5000`. `per_page` defaults to `10` and is limited to `100`. Results are ordered by distance.

### Create a school

Send a bearer access token and a JSON body:

```http
POST /api/v1/schools
Authorization: Bearer <accessToken>
Content-Type: application/json
```

```json
{
  "name": "ABC School",
  "address": "123 Main Street",
  "latitude": 12.34567,
  "longitude": 76.54321
}
```

### Update a school

`PATCH /api/v1/schools/:id` accepts one or more school fields and the current `version`. A stale version returns a conflict response.

### CSV import

Upload a `multipart/form-data` file using the field name `file` to `POST /api/v1/schools/bulk-import`. CSV columns are `name`, `address`, `latitude`, and `longitude`. The response includes a `jobId`; poll `GET /api/v1/jobs/:id` for its state and progress. The import worker must be running.

## Tests

Run the test suite with:

```sh
npm test
```

Integration tests require the configured MySQL database and Redis service.
