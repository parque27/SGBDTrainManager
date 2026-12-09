# OCEMT

[![CI](https://github.com/parque27/SGBDTrainManager/actions/workflows/ci.yml/badge.svg)](https://github.com/parque27/SGBDTrainManager/actions/workflows/ci.yml)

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

## CI

GitHub Actions ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs on every pull request and every push to `main`.
All three jobs must pass before a pull request can be merged.

| Job | What it checks |
|---|---|
| `lint` | Ruff on the Python code, the compose file is valid, the files in `data/` match `data/manifest.csv` |
| `unit` | Backend unit tests that need no database (`tests/test_cache.py`, `tests/test_helpers.py`) |
| `integration` | Starts the whole stack, waits for the data to load, checks that the replay publishes to Redis, runs every backend test inside the container (no skipped tests allowed), checks the API from outside (health, cache `HIT`, `scripts/smoke.py`) and prints the logs if anything fails |

Run the same checks locally before opening a pull request:

```bash
ruff check backend redis/replay redis/demo
docker compose down -v
docker compose up -d --build --wait --wait-timeout 600
docker compose exec backend pytest -rs
```

`down -v` deletes the database volume, so the data is loaded again (a few minutes).
If a live test fails locally, the replay may be at night, when no Rodalies trains run: `docker compose restart replay`.
