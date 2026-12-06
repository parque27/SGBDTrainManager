# OCEMT
OCEMT is a train manager web application to monitor train data.

[Wiki](https://github.com/parque27/SGBDTrainManager/wiki)

## Run it

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps
```

Starts PostgreSQL + PostGIS (loads the data on first start), Redis, Redis Insight, the replay service, the backend API and the frontend.

### Services

| Service | URL |
|---|---|
| Frontend | http://localhost:8100 |
| Backend API (Swagger) | http://localhost:8080/docs |
| Redis Insight | http://localhost:5540 |

### Documentation

- [Frontend](frontend/README.md): development, architecture and deployment.
- [Backend](backend/README.md): API, endpoints and tests.
- [Testing](backend/docs/testing.md): validation instructions and recorded results.

The clock controls of the API need `ADMIN_TOKEN` in `.env`.
