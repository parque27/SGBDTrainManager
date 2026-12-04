# Recetario de Redis para el backend

Para cada cosa que necesita la web: qué clave de Redis la resuelve, el comando y el código Python listo
para copiar. Es el complemento de [`modelo-de-claves.md`](modelo-de-claves.md) (qué hay) con el **cómo
leerlo**.

Todo el código usa el cliente async del backend, `r = cache.get_redis()` (redis-py, `decode_responses=True`).
**Probado** con el docker-compose y el replay funcionando, desde el contenedor `backend`. Los tiempos son
medidos ahí.

| # | En la web | Endpoint sugerido | Redis | Medido |
|---|---|---|---|---|
| 1 | Mapa en vivo (y filtros en el navegador) | `GET /live/snapshot` | `JSON.GET sim:snapshot` | 2 ms, ~75 KB |
| 2 | Reloj, pausa, velocidad, ir a una hora | `GET /clock`, `POST /clock` | `JSON.GET … $.status`, `HSET sim:control` | |
| 3 | Trenes cerca de un punto / en una zona | `GET /trains/near` | `GEOSEARCH trains:geo` | |
| 4 | Los más retrasados | `GET /trains/delayed` | `ZRANGE trains:by_delay … REV` | |
| 5 | Trenes de una línea | `GET /lines/{op}/{line}/trains` | `SMEMBERS line:…:trains` | |
| 6 | Buscador y filtros (línea, operador, servicio, provincia), autocompletar estaciones, retraso por línea | `GET /trains/search`, `GET /stations/autocomplete`, `GET /stats/lines` | `FT.SEARCH`, `FT.AGGREGATE` | 2,6 ms |
| 7 | Gráficas de retraso del día | `GET /stats/lines/{op}/{line}/delay` | `TS.RANGE`, `TS.MRANGE … GROUPBY` | |
| 8 | Últimas incidencias / worker de alertas | `GET /incidents` | `XREVRANGE`, `XREADGROUP` + `XACK` | |
| 9 | Trenes distintos hoy | `GET /stats/today` | `PFCOUNT hll:trains:{día}` | |
| 10 | La web se actualiza sola | `GET /live/events` (SSE) | `SUBSCRIBE ocemt:clock` | |
| 11 | Consultas pesadas a Postgres | (todas) | caché + candado `SET NX PX` / `DELEX IFEQ` | 20 a la vez → 1 consulta |
| 12 | Límite de peticiones | middleware | `INCREX` | |
| 13 | Panel de salidas de una estación | `GET /stations/{id}/departures` | caché del horario + `HMGET live:delays` | 50 ms → 3 ms |
| 14 | El meu tren: encontrarlo | `GET /trains/find?train_number=…` | `FT.SEARCH @train_number` / `@trip_id` | 0,5 ms |
| 15 | Estela de un tren | `GET /trains/{id}/trail` | `LRANGE trail:{id}` | |
| 16 | Incidencias activas | `GET /incidents/active` | `JSON.GET sim:incidents` | |
| 17 | Gráfico de retraso medio y máximo, filtrable | `GET /stats/delay` | `TS.MRANGE … GROUPBY … REDUCE` | |
| 18 | Trenes que se acercan a una estación | `GET /stations/{id}/approaching` | `FT.AGGREGATE … APPLY geodistance` | 0,9 ms |
| 19 | Fiabilidad de un tren (% de viajes con retraso) | `GET /trains/by-number/{number}/reliability` | `public.train_reliability()` + caché | 2,4 ms → 0,05 ms |
| 20 | Capa de vías | `GET /tracks` | Postgres + caché | 150 ms → 5 ms, 2,3 MB |

Los nombres de los endpoints son una propuesta: los decide el backend.

### Las historias de usuario y sus recetas

| Historia | Recetas |
|---|---|
| El meu tren | 13 (salidas de la estación) → 14 (encontrar el tren) → 15 (estela) + 10 (seguirlo en vivo) |
| Fiabilitat | 19 |
| Filtre per servei | 1 (campo `service` de la foto, en el navegador) o 6 (`@service`) |
| Filtre per província | 1 (campo `province`) o 6 (`@province`). Con `public.provinces` (PR #8) casi todos los trenes la tienen: 222 de 223 a las 08:13 del 5-nov; sin ella, solo los que están en una estación con provincia |
| Selecció de rutes | 1 (campo `line` de la foto) o 5/6 (`@line:{R1\|R2}`) |
| Fitxa i estela | `HGETALL train:{id}` (receta 5, `with_details`) + 15 |
| Incidències actives | 16 (oficiales) + 8 (las de retraso que detecta el replay) |
| Gràfic de retards | 17 |
| Vies i estacions | 20 (vías) + 18 (trenes que se acercan) + 13 (salidas) |

## Reglas generales

- **Lo "en vivo" solo está en Redis.** Si no existe `sim:snapshot`, el replay no está funcionando: 503. Si
  Redis no responde (`RedisError`), también 503, como ya se hace con Postgres (`PoolTimeout`).
- **"Ahora" es `sim:clock`** (tiempo simulado), nunca `datetime.now()`. Todas las horas van en UTC
  (`2026-11-05T07:00:00Z`); el frontend las pasa a hora de Barcelona.
- **Varias claves del mismo minuto**: léelas en una transacción, `r.pipeline(transaction=True)`. Si se
  leen por separado, el replay puede cambiar de minuto entre una lectura y otra.
- **Detalles de varios trenes**: `HGETALL` de todos en un pipeline (un solo viaje de red). Si uno vuelve
  vacío, ese tren acaba de desaparecer: se salta.
- En los `train:*` todo es texto (`"1500"`); en la foto los números ya son números.
- Las líneas pueden tener espacios y puntos (`AVANT EXP`, `REG.EXP.`): en el buscador hay que escaparlas
  (`tag()` más abajo) y en las URL codificarlas (`AVANT%20EXP`).
- Nunca `KEYS`: si hace falta recorrer claves, `SCAN`.

### Utilidades (las usan las recetas)

```python
import asyncio, json, re, secrets
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi.encoders import jsonable_encoder
from redis.asyncio import Redis
from redis.commands.search import reducers
from redis.commands.search.aggregation import AggregateRequest, Desc
from redis.commands.search.query import Query
from redis.exceptions import RedisError, ResponseError

MADRID = ZoneInfo("Europe/Madrid")


def as_dt(value) -> datetime:
    """Fecha de Redis/Postgres a datetime (acepta datetime, '…Z' y '… 07:00:00+00:00')."""
    if isinstance(value, datetime):
        return value
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def tag(value: str) -> str:
    """Escapa un valor para un campo TAG del buscador ('AVANT EXP' -> 'AVANT\\ EXP')."""
    return re.sub(r"([^\w])", r"\\\1", value)


async def sim_now(r: Redis) -> datetime | None:
    clock = await r.get("sim:clock")
    return as_dt(clock) if clock else None


async def with_details(r: Redis, train_ids: list[str]) -> list[dict]:
    """HGETALL de varios trenes en un solo viaje (pipeline). Vacío = el tren acaba de desaparecer."""
    async with r.pipeline(transaction=False) as pipe:
        for train in train_ids:
            pipe.hgetall(f"train:{train}")
        rows = await pipe.execute()
    return [{"train_id": t, **h} for t, h in zip(train_ids, rows) if h]
```

---

## 1. Mapa en vivo

```
JSON.GET sim:snapshot
```

```python
@router.get("/live/snapshot")
async def live_snapshot():
    snapshot = await cache.get_redis().json().get("sim:snapshot")
    if snapshot is None:
        raise HTTPException(503, "El replay no está funcionando (no hay sim:snapshot)")
    return snapshot
```

Medido: ~2 ms. Cada tren trae `line`, `operator`, `service` y `province`, así que los filtros de servicio,
provincia o línea se pueden hacer en el navegador con la foto, sin pedir nada más.

Ojo con redis-py: en cuanto se usa `r.json()` una vez, el cliente convierte **todas** las respuestas de
`JSON.GET` en objetos Python, también las de `r.execute_command("JSON.GET", …)`. No intentes devolver el
texto "tal cual": usa siempre `r.json().get()`.

Formato: [`modelo-de-claves.md`](modelo-de-claves.md#simsnapshot-la-foto-del-minuto). Para no pedirla si
no ha cambiado, el frontend puede comparar `snapshot_id`, o escuchar el aviso de la receta 10.

## 2. Reloj y control de la simulación

```
JSON.GET sim:snapshot $.simulated_at $.status $.speed $.range     # solo esos campos, no el mapa
HSET sim:control status paused | speed 60 | seek 2026-11-05T07:00:00Z
DEL sim:control                                                    # volver a lo del .env
```

```python
async def clock(r: Redis) -> dict | None:
    res = await r.json().get("sim:snapshot", "$.simulated_at", "$.status", "$.speed", "$.range")
    if not res:
        return None
    return {path[2:]: values[0] for path, values in res.items()}


async def set_control(r: Redis, status: str | None = None, speed: float | None = None,
                      seek: datetime | None = None) -> None:
    fields = {}
    if status is not None:
        fields["status"] = status
    if speed is not None:
        fields["speed"] = speed
    if seek is not None:
        fields["seek"] = iso(seek)
    if fields:
        await r.hset("sim:control", mapping=fields)


class ControlIn(BaseModel):
    status: Literal["playing", "paused"] | None = None
    speed: float | None = Field(None, ge=1, le=600)  # 30 = un minuto cada 2 s
    seek: datetime | None = None                     # con zona: "2026-11-05T07:00:00Z"


@router.post("/clock", status_code=202)
async def control_clock(body: ControlIn):
    await set_control(cache.get_redis(), body.status, body.speed, body.seek)
```

- **202 (aceptado), no el estado nuevo**: el replay mira `sim:control` cada medio segundo, así que si se
  lee la foto justo después del `HSET` aún dice lo de antes. En ≤ 0,5 s llega el aviso de la receta 10
  con el `status` y la `speed` nuevos.
- El reloj es compartido: si alguien pausa, se pausa para todos (hay un solo replay).
- `seek` estando en pausa: salta a ese minuto y **sigue en pausa** (como un vídeo).
- `range` de la foto da los límites para un selector de hora.

## 3. Trenes cerca de un punto o dentro de una zona

```
GEOSEARCH trains:geo FROMLONLAT 2.17 41.387 BYRADIUS 5 km ASC COUNT 10 WITHDIST
GEOSEARCH trains:geo FROMLONLAT 2.17 41.39 BYBOX 10 6 km
```

```python
async def trains_near(r: Redis, lon: float, lat: float, km: float = 5, limit: int = 10) -> list[dict]:
    near = await r.geosearch("trains:geo", longitude=lon, latitude=lat, radius=km, unit="km",
                             sort="ASC", count=limit, withdist=True)
    trains = await with_details(r, [train for train, _ in near])
    dist = dict(near)
    return [{**t, "distance_km": dist[t["train_id"]]} for t in trains]


async def trains_in_box(r: Redis, lon: float, lat: float, width_km: float, height_km: float) -> list[str]:
    return await r.geosearch("trains:geo", longitude=lon, latitude=lat,
                             width=width_km, height=height_km, unit="km")
```

Probado: a 5 km de plaça Catalunya, el más cercano a 100 m; en una caja de 10×6 km, 50 trenes.
Para pintar el mapa entero es más simple la foto (receta 1). `GEOSEARCH` sirve para "cerca de mí" o para
filtrar en el servidor.

## 4. Los más retrasados

```
MULTI
GET sim:clock
ZRANGE trains:by_delay 0 9 REV WITHSCORES
ZCOUNT trains:by_delay 900 +inf          # cuántos van con más de 15 min
EXEC
```

```python
async def most_delayed(r: Redis, limit: int = 10) -> dict:
    async with r.pipeline(transaction=True) as pipe:  # MULTI: reloj y ranking del mismo minuto
        pipe.get("sim:clock")
        pipe.zrange("trains:by_delay", 0, limit - 1, desc=True, withscores=True)
        pipe.zcount("trains:by_delay", 900, "+inf")
        now, top, over_15_min = await pipe.execute()
    return {"simulated_at": now, "over_15_min": over_15_min,
            "trains": await with_details(r, [train for train, _ in top])}
```

## 5. Trenes de una línea

```
SMEMBERS line:renfe:R2S:trains
```

```python
async def line_trains(r: Redis, operator: str, line: str) -> list[dict]:
    return await with_details(r, sorted(await r.smembers(f"line:{operator}:{line}:trains")))
```

La lista de líneas (para un desplegable) sale de Postgres (`public.routes`), cacheada: ya está en `GET /routes`.

## 6. Buscador (Query Engine)

Los `train:*` y `station:*` están indexados (`idx:trains`, `idx:stations`): se puede filtrar y agregar sin
mantener un Set por cada filtro. `idx:trains` tiene exactamente los trenes del minuto actual (comprobado:
229 en el índice, 229 en la foto).

Campos del índice: `line`, `operator`, `service`, `movement`, `province`, `trip_id`, `train_number`,
`station`, `next_station` (TAG); `delay_s` (NUMERIC); `location` (GEO); `next_station_name`, `headsign`
(TEXT). Esquema completo en [`modelo-de-claves.md`](modelo-de-claves.md#índices-de-búsqueda).

```
FT.SEARCH idx:trains "@service:{rodalies} @delay_s:[600 +inf]"          # rodalies con más de 10 min
FT.SEARCH idx:trains "@province:{GIRONA}"
FT.SEARCH idx:trains "@headsign:girona*"                                  # por destino
FT.SEARCH idx:trains "@line:{R2S} @delay_s:[300 +inf]" SORTBY delay_s DESC LIMIT 0 20
FT.SEARCH idx:trains "@operator:{fgc} @location:[2.17 41.387 3 km]"
FT.SEARCH idx:stations "barc* sants*" RETURN 2 name operator LIMIT 0 10
FT.AGGREGATE idx:trains "@delay_s:[-inf +inf]" GROUPBY 2 @operator @line
    REDUCE COUNT 0 AS trains REDUCE AVG 1 @delay_s AS avg_delay_s REDUCE MAX 1 @delay_s AS max_delay_s
    SORTBY 2 @avg_delay_s DESC
```

```python
async def search_trains(r: Redis, line: str | None = None, operator: str | None = None,
                        service: str | None = None, province: str | None = None,
                        min_delay_s: int | None = None, near: tuple[float, float, float] | None = None,
                        limit: int = 20) -> dict:
    filters = []
    for field, value in (("line", line), ("operator", operator), ("service", service), ("province", province)):
        if value:
            filters.append(f"@{field}:{{{tag(value)}}}")
    if min_delay_s is not None:
        filters.append(f"@delay_s:[{int(min_delay_s)} +inf]")
    if near:
        lon, lat, km = near
        filters.append(f"@location:[{lon} {lat} {km} km]")
    query = Query(" ".join(filters) or "*").sort_by("delay_s", asc=False).paging(0, limit)
    res = await r.ft("idx:trains").search(query)
    return {"total": res.total,
            "trains": [{"train_id": d.id.removeprefix("train:"),
                        **{k: v for k, v in vars(d).items() if k not in ("id", "payload")}} for d in res.docs]}


async def stations_autocomplete(r: Redis, text: str, limit: int = 10) -> list[dict]:
    words = re.findall(r"\w{2,}", text)  # el buscador pide al menos 2 letras por prefijo
    if not words:
        return []
    query = Query(" ".join(f"{w}*" for w in words)).return_fields("name", "operator").paging(0, limit)
    res = await r.ft("idx:stations").search(query)
    return [{"station_id": d.id.removeprefix("station:"), "name": d.name, "operator": d.operator} for d in res.docs]


async def delay_by_line(r: Redis) -> list[dict]:
    # Solo trenes con delay_s: una línea sin ningún dato daría media "nan" y rompería el orden
    req = (AggregateRequest("@delay_s:[-inf +inf]")
           .group_by(["@operator", "@line"],
                     reducers.count().alias("trains"),
                     reducers.avg("@delay_s").alias("avg_delay_s"),
                     reducers.max("@delay_s").alias("max_delay_s"))
           .sort_by(Desc("@avg_delay_s")))
    res = await r.ft("idx:trains").aggregate(req)
    return [dict(zip(row[::2], row[1::2])) for row in res.rows]
```

Probado:
- Autocompletar: "barc sants" → Barcelona-Sants; "Adri" y "Adrià" → Sant Adrià de Besòs; "pl cat" → las
  dos plaça Catalunya (Renfe y FGC).
- `REG.EXP.` (con puntos) encuentra los mismos 6 trenes que su Set.

## 7. Gráficas de retraso del día (TimeSeries)

```
TS.RANGE ts:delay:line:renfe:R2S <inicio del día> <ahora> AGGREGATION avg 900000
TS.MRANGE <inicio del día> <ahora> AGGREGATION avg 1800000 FILTER metric=avg_delay GROUPBY operator REDUCE avg
```

```python
async def line_delay_today(r: Redis, operator: str, line: str, bucket_min: int = 15) -> list[dict]:
    now = await sim_now(r)
    start = datetime.combine(now.astimezone(MADRID).date(), time.min, MADRID)
    try:
        points = await r.ts().range(f"ts:delay:line:{operator}:{line}",
                                    int(start.timestamp() * 1000), int(now.timestamp() * 1000),
                                    aggregation_type="avg", bucket_size_msec=bucket_min * 60_000)
    except ResponseError:  # la línea aún no ha salido en esta ejecución del replay
        return []
    return [{"time": iso(datetime.fromtimestamp(ms / 1000, timezone.utc)), "avg_delay_s": round(v)}
            for ms, v in points]


async def operator_delay_today(r: Redis, bucket_min: int = 30) -> dict:
    now = await sim_now(r)
    start = datetime.combine(now.astimezone(MADRID).date(), time.min, MADRID)
    res = await r.ts().mrange(int(start.timestamp() * 1000), int(now.timestamp() * 1000),
                              filters=["metric=avg_delay"], aggregation_type="avg",
                              bucket_size_msec=bucket_min * 60_000, groupby="operator", reduce="avg")
    out = {}
    for item in res:
        for name, (_labels, points) in item.items():  # name = "operator=renfe"
            out[name] = [{"time": iso(datetime.fromtimestamp(ms / 1000, timezone.utc)), "avg_delay_s": round(v)}
                         for ms, v in points]
    return out
```

- Siempre **hasta `sim:clock`**, no hasta `+`: tras un salto atrás o desde la segunda vuelta del replay, las
  series tienen puntos "del futuro" (los de la vuelta anterior, con los mismos valores).
- Las series solo tienen lo que el replay ya ha reproducido (7 días de retención). Para el histórico
  completo de días pasados, Postgres.

## 8. Incidencias (Stream)

```
XREVRANGE events:trains + - COUNT 500
```

```python
async def latest_incidents(r: Redis, limit: int = 20) -> list[dict]:
    now = await r.get("sim:clock")
    entries = await r.xrevrange("events:trains", count=500)
    # Solo las de hoy hasta ahora: tras un salto atrás, el stream tiene incidencias "del futuro"
    today = [{"id": entry_id, **f} for entry_id, f in entries if f["time"][:10] == now[:10] and f["time"] <= now]
    return today[:limit]
```

**Worker de alertas** (opcional): un grupo de consumidores reparte las incidencias entre workers. Cada una
la procesa uno solo y se confirma con `XACK`; si un worker cae, lo no confirmado queda en `XPENDING`.

```python
async def alerts_worker(r: Redis, group: str = "alerts", consumer: str = "worker-1", rounds: int = 1,
                        start_id: str = "$") -> int:
    """start_id al crear el grupo: "$" = solo las nuevas, "0" = desde la primera que haya."""
    try:
        await r.xgroup_create("events:trains", group, id=start_id, mkstream=True)
    except ResponseError as exc:
        if "BUSYGROUP" not in str(exc):
            raise
    handled = 0
    for _ in range(rounds):
        res = await r.xreadgroup(group, consumer, {"events:trains": ">"}, count=10, block=1000)
        for _stream, messages in res or []:
            for entry_id, fields in messages:
                handled += 1  # aquí: avisar, guardar en Postgres, …
                await r.xack("events:trains", group, entry_id)
    return handled
```

Probado: 30 incidencias procesadas y confirmadas, 0 pendientes.

## 9. Trenes distintos hoy (HyperLogLog)

```
PFCOUNT hll:trains:2026-11-05
```

```python
async def distinct_trains_today(r: Redis) -> int:
    now = await sim_now(r)
    return await r.pfcount(f"hll:trains:{now.astimezone(MADRID).date().isoformat()}")
```

El día es el de Barcelona. Ocupa ≤ 12 KB por día, con ~0,8 % de error.

Es "trenes vistos **hasta ahora**": el replay pone a cero el contador de ese día y de los siguientes al
arrancar, al volver al principio y en un salto atrás (en la vuelta anterior ya tenía el día entero). Tras
arrancar o saltar atrás a media jornada, cuenta desde ese minuto. Ver «La segunda vuelta» en
[`modelo-de-claves.md`](modelo-de-claves.md).

## 10. La web se actualiza sola (Pub/Sub → SSE)

Cada vez que el replay reescribe la foto, publica en `ocemt:clock` un JSON pequeño:
`{"simulated_at": "…", "status": "playing", "speed": 30, "snapshot_id": …}`. Llega en cada minuto nuevo, al
momento cuando cambia la pausa o la velocidad, y cada 30 s en pausa. El backend lo reenvía tal cual al
navegador con *Server-Sent Events*.

```python
async def clock_events(r: Redis, is_disconnected):
    pubsub = r.pubsub()
    await pubsub.subscribe("ocemt:clock")
    try:
        while not await is_disconnected():
            # get_message con timeout: no choca con el socket_timeout=2 del cliente si nadie publica
            msg = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1.0)
            if msg:
                yield f"data: {msg['data']}\n\n"
    finally:
        await pubsub.unsubscribe("ocemt:clock")
        await pubsub.aclose()


@router.get("/live/events")
async def live_events(request: Request):
    return StreamingResponse(clock_events(cache.get_redis(), request.is_disconnected),
                             media_type="text/event-stream")
```

```js
// Frontend
let lastMinute = null;
new EventSource("http://localhost:8080/live/events").onmessage = (event) => {
  const msg = JSON.parse(event.data);           // {simulated_at, status, speed, snapshot_id}
  updateClock(msg);                             // reloj y botones de pausa/velocidad
  if (msg.simulated_at !== lastMinute) {        // en pausa llega cada 30 s con el mismo minuto
    lastMinute = msg.simulated_at;
    refreshMap();                               // GET /live/snapshot
  }
};
```

Ojo: con `async for … in pubsub.listen()`, el `socket_timeout=2` del cliente da error cuando pasan 2 s sin
mensajes (en pausa, por ejemplo). Con `get_message(timeout=…)` no pasa: probado con 4 s de pausa.

## 11. Caché de Postgres con candado anti-estampida

Propuesta para sustituir `get_or_set` en `app/cache.py`. Hace dos cosas más que la actual:
- **Candado**: si llegan 20 peticiones a la vez y la caché está vacía, solo una consulta Postgres; las
  demás esperan y leen la caché.
- **`jsonable_encoder`**: fechas y decimales salen igual en un MISS que en un HIT.

```python
async def get_or_set(key: str, loader, ttl: int | None = None):
    redis = get_redis()
    lock, token = f"lock:{key}", secrets.token_hex(8)
    try:
        for _ in range(50):  # como mucho ~5 s esperando a que otro rellene la caché
            cached = await redis.get(key)
            if cached is not None:
                return json.loads(cached), "cache"
            if await redis.set(lock, token, nx=True, px=5000):
                try:
                    value = jsonable_encoder(await loader())
                    await redis.set(key, json.dumps(value), ex=ttl or _default_ttl)
                    return value, "database"
                finally:
                    # DELEX … IFEQ (Redis 8.4): borra el candado solo si sigue siendo nuestro
                    await redis.execute_command("DELEX", lock, "IFEQ", token)
            await asyncio.sleep(0.1)
    except RedisError as exc:
        log.warning("Redis failed for %s, falling back to PostgreSQL: %s", key, exc)
    return jsonable_encoder(await loader()), "database"
```

- El candado caduca solo a los 5 s (`PX 5000`) por si el proceso muere con él puesto.
- El token y `DELEX … IFEQ` evitan borrar el candado de otro si la consulta tarda más de 5 s. Antes de
  Redis 8.4 esto pedía un script de Lua.

Probado: 20 peticiones a la vez → 1 consulta a Postgres y 19 desde la caché, todas con el mismo
resultado, y el candado borrado al final. (Los tests de `test_cache.py` usan un `FakeRedis` que habría que
ampliar con `set(nx, px)` y `execute_command`.)

## 12. Límite de peticiones por IP

```
INCREX ratelimit:api:{ip} BYINT 1 UBOUND 120 EX 60 ENX     ->  [cuenta, 1] aceptada | [cuenta, 0] rechazada
```

Un solo comando atómico (Redis 8.8): incrementa, comprueba el límite y pone la caducidad la primera vez.

```python
async def allow_request(r: Redis, client_ip: str, per_minute: int = 120) -> bool:
    try:
        _count, accepted = await r.execute_command("INCREX", f"ratelimit:api:{client_ip}", "BYINT", 1,
                                                   "UBOUND", per_minute, "EX", 60, "ENX")
    except RedisError:
        return True  # sin Redis no se limita
    return bool(accepted)


@app.middleware("http")
async def rate_limit(request: Request, call_next):
    if not await allow_request(cache.get_redis(), request.client.host):
        return JSONResponse({"detail": "Too many requests"}, status_code=429, headers={"Retry-After": "60"})
    return await call_next(request)
```

Probado con límite 3: `[True, True, True, False, False]`.

## 13. Panel de salidas de una estación (Postgres + Redis)

Junta lo mejor de cada base de datos:
- **El horario** (`stop_times`) no cambia: se pide a Postgres una vez por estación y día y se cachea 1 h.
- **El retraso** sí cambia cada minuto: se pide a Redis en el momento, todos los viajes en un solo `HMGET`.

```python
DEPARTURES_SQL = """
    SELECT st.trip_id, st.departure_time, t.headsign, r.short_name AS line, r.color, r.operator
    FROM public.stop_times st
    JOIN public.trips t ON t.trip_id = st.trip_id
    JOIN public.routes r ON r.route_id = t.route_id
    WHERE st.station_id = %(station)s
      AND st.departure_time >= %(start)s AND st.departure_time < %(end)s
    ORDER BY st.departure_time"""


async def departures(r: Redis, station_id: str, limit: int = 10) -> dict:
    now = await sim_now(r)
    day = now.astimezone(MADRID).date()
    start = datetime.combine(day, time.min, MADRID)

    schedule, source = await cache.get_or_set(
        f"cache:v1:departures:{station_id}:{day}",
        lambda: db.fetch_all(DEPARTURES_SQL, {"station": station_id, "start": start, "end": start + timedelta(days=1)}),
        ttl=3600)

    # Desde hace 1 h (un tren con retraso aún puede no haber salido) hasta dentro de 3 h
    upcoming = [s for s in schedule
                if now - timedelta(hours=1) <= as_dt(s["departure_time"]) <= now + timedelta(hours=3)]
    delays = await r.hmget("live:delays", [s["trip_id"] for s in upcoming]) if upcoming else []
    board = []
    for s, delay in zip(upcoming, delays):
        planned = as_dt(s["departure_time"])
        estimated = planned + timedelta(seconds=int(delay or 0))
        if estimated >= now:
            board.append({**s, "departure_time": iso(planned), "delay_s": int(delay) if delay else None,
                          "estimated": iso(estimated)})
    board.sort(key=lambda d: d["estimated"])
    return {"simulated_at": iso(now), "departures": board[:limit]}
```

- Probado en Barcelona-Sants (~1.000 salidas al día): 50 ms la primera vez (Postgres) y 3 ms después
  (caché). Sale, por ejemplo, un R16 previsto a las 07:12 con 20 min de retraso, estimado a las 07:32
  (horas en UTC).
- `delay_s: null` = ese viaje no tiene dato en vivo ahora (aún no ha empezado o ya ha terminado).
- Por eso no hay una clave `station:{id}:departures`: un Sorted Set con las salidas estimadas habría que
  rehacerlo cada minuto. Así, lo que no cambia se cachea y lo que cambia se lee en el momento.

---

## 14. El meu tren: encontrar el tren

El usuario conoce el **número de tren** (el que sale en los paneles de la estación) o lo elige en el
panel de salidas (receta 13), que da el `trip_id`. Con cualquiera de los dos, el buscador da el tren.

```
FT.SEARCH idx:trains "@train_number:{00438}" LIMIT 0 1
FT.SEARCH idx:trains "@trip_id:{renfe\:5108J25500R2S\@2026\-11\-05}" LIMIT 0 1
```

```python
def doc_to_dict(doc) -> dict:
    return {"train_id": doc.id.removeprefix("train:"),
            **{k: v for k, v in vars(doc).items() if k not in ("id", "payload")}}


async def find_train(r: Redis, train_number: str | None = None, trip_id: str | None = None) -> dict | None:
    query = f"@train_number:{{{tag(train_number)}}}" if train_number else f"@trip_id:{{{tag(trip_id)}}}"
    res = await r.ft("idx:trains").search(Query(query).paging(0, 1))
    return doc_to_dict(res.docs[0]) if res.docs else None
```

- `None` = ese tren no circula en este minuto (aún no ha salido o ya ha llegado).
- Para seguirlo: con el aviso de la receta 10, en cada minuto nuevo, `HGETALL train:{train_id}` y su
  estela (receta 15). Los trenes de FGC no tienen número: con ellos, por `trip_id`.
- Probado: 0,5 ms.

## 15. Estela de un tren

```
LRANGE trail:renfe:00438 0 -1          # hasta 30 posiciones, la más nueva primero
```

```python
async def train_trail(r: Redis, train_id: str) -> list[dict]:
    """Últimas posiciones (hasta 30 minutos simulados), de la más antigua a la más nueva."""
    points = await r.lrange(f"trail:{train_id}", 0, -1)
    return [{"lon": float(lon), "lat": float(lat), "time": t}
            for lon, lat, t in (p.split(",") for p in reversed(points))]
```

Lista vacía = el tren acaba de aparecer, o la simulación acaba de saltar (las estelas empiezan de cero
para no unir puntos de horas distintas).

## 16. Incidencias activas

```
JSON.GET sim:incidents                                           # todas las activas en el minuto
JSON.GET sim:incidents '$.incidents[?(@.type=="cancellation")]'  # solo un tipo
```

```python
async def active_incidents(r: Redis, type_: str | None = None) -> list[dict]:
    """type_: "cancellation", "alert" o "unexpected_stop"; None = todas."""
    path = f'$.incidents[?(@.type=="{type_}")]' if type_ else "$.incidents[*]"
    return await r.json().get("sim:incidents", path) or []
```

- Formato: [`modelo-de-claves.md`](modelo-de-claves.md#simincidents-incidencias-activas). Es del mismo
  minuto que la foto.
- Probado: a las 09:13 del 5-nov hay 22 activas (10 avisos y 12 cancelaciones).
- Para el interruptor de la web: con las incidencias apagadas, simplemente no se pide.
- Las de retraso que detecta el replay (más de 15 min) están en el stream de la receta 8.

## 17. Gráfico de retraso medio y máximo, filtrable

Cada línea tiene dos series: la media (`metric=avg_delay`) y el máximo (`metric=max_delay`). Las dos
llevan las etiquetas `operator`, `line` y `service`. `TS.MRANGE` las junta en una sola curva con
`GROUPBY` + `REDUCE`, filtrando por las etiquetas que se quieran.

```
TS.MRANGE <inicio del día> <ahora> AGGREGATION avg 900000 FILTER metric=avg_delay service=rodalies GROUPBY metric REDUCE avg
TS.MRANGE <inicio del día> <ahora> AGGREGATION max 900000 FILTER metric=max_delay service=rodalies GROUPBY metric REDUCE max
```

```python
async def delay_chart(r: Redis, service: str | None = None, operator: str | None = None,
                      line: str | None = None, bucket_min: int = 15) -> dict:
    now = await sim_now(r)
    start = datetime.combine(now.astimezone(MADRID).date(), time.min, MADRID)
    labels = [f"{k}={v}" for k, v in (("service", service), ("operator", operator), ("line", line)) if v]
    out = {}
    for metric, reduce in (("avg_delay", "avg"), ("max_delay", "max")):
        res = await r.ts().mrange(int(start.timestamp() * 1000), int(now.timestamp() * 1000),
                                  filters=[f"metric={metric}", *labels],
                                  aggregation_type=reduce, bucket_size_msec=bucket_min * 60_000,
                                  groupby="metric", reduce=reduce)
        points = next(iter(res[0].values()))[1] if res else []
        out[metric] = [{"time": iso(datetime.fromtimestamp(ms / 1000, timezone.utc)), "delay_s": round(v)}
                       for ms, v in points]
    return out
```

- Devuelve `{"avg_delay": [...], "max_delay": [...]}`, un punto cada 15 min, desde la medianoche
  (de Barcelona) hasta `sim:clock`.
- La "media" de varias líneas es la media de sus medias (no pesa por número de trenes). Para el máximo
  da igual: es el máximo de los máximos.
- Probado con todo, con `service=rodalies` y con una línea con espacio (`line=AVANT EXP`).

## 18. Trenes que se acercan a una estación

Los trenes cuya **próxima estación** es esa, ordenados por distancia. La distancia la calcula Redis
dentro de la agregación (`APPLY geodistance`).

```
FT.AGGREGATE idx:trains "@next_station:{renfe\:71801}"
    LOAD 5 @__key @line @headsign @delay_s @location
    APPLY "geodistance(@location, 2.141017, 41.379863)" AS distance_m
    SORTBY 2 @distance_m ASC LIMIT 0 10
```

```python
async def approaching(r: Redis, station_id: str, limit: int = 10) -> list[dict]:
    location = await r.hget(f"station:{station_id}", "location")
    if location is None:
        return []
    lon, lat = location.split(",")
    req = (AggregateRequest(f"@next_station:{{{tag(station_id)}}}")
           .load("@__key", "@line", "@headsign", "@delay_s", "@location")
           .apply(distance_m=f"geodistance(@location, {lon}, {lat})")
           .sort_by(Asc("@distance_m"))
           .limit(0, limit))
    res = await r.ft("idx:trains").aggregate(req)
    rows = [dict(zip(row[::2], row[1::2])) for row in res.rows]
    return [{"train_id": row.pop("__key").removeprefix("train:"), **row} for row in rows]
```

(`from redis.commands.search.aggregation import AggregateRequest, Asc`.) Probado en Barcelona-Sants:
0,9 ms. Junto con el panel de salidas (receta 13) da la ficha completa de la estación.

## 19. Fiabilidad: % de viajes con retraso (Postgres + caché)

Es una pregunta sobre el **pasado**, así que la responde Postgres con la función de Joan,
`public.train_reliability(número, días, fecha_ref)` (PR #8; la fecha, PR #12). Redis la guarda en caché
(receta 11): los datos grabados no cambian.

```python
RELIABILITY_SQL = "SELECT * FROM public.train_reliability(%(train_number)s, %(days)s, %(ref)s)"


async def reliability(r: Redis, train_number: str, days: int = 4) -> dict:
    # Los días anteriores al simulado: el de hoy todavía no ha pasado
    ref = (await sim_now(r)).astimezone(MADRID).date() - timedelta(days=1)
    row, source = await cache.get_or_set(
        f"cache:v1:reliability:{train_number}:{days}:{ref}",
        lambda: db.fetch_one(RELIABILITY_SQL, {"train_number": train_number, "days": days, "ref": ref}),
        ttl=3600)
    return row  # train_number, dies_analitzats, viatges, viatges_amb_retard, percentatge_retard, percentatge_puntualitat
```

- "Con retraso" = el último retraso que se informó del viaje (≈ a la llegada) pasa de 5 min.
- `days` va de 1 a 4. Con `ref` cuenta los días que acaban en `ref`; sin ella (`NULL`), los últimos días
  de los datos (hasta el 6-nov). Como la clave lleva `ref`, la caché cambia sola cuando cambia el día simulado.
- Solo RENFE: los viajes de FGC no tienen número de tren.
- Número que no existe: `viatges = 0` y los porcentajes a `null` (no "0 % puntual").
- Los primeros días simulados tienen menos historia. El 2-nov (`ref` = 1-nov, antes de los datos) sale lo
  mismo que con un número que no existe: `viatges = 0` y porcentajes `null`; el frontend debe mostrar
  «sense dades». El 3-nov solo cuenta el 2-nov, aunque `dies_analitzats` diga 4.
- Los porcentajes salen como `Decimal`: `get_or_set` los pasa a número con `jsonable_encoder` (PR #9), así
  que la primera respuesta y las de la caché son iguales.
- Probado con la función del PR #12 dentro de una transacción deshecha: tren 03062 el 5-nov
  (`ref` = 4-nov), 9 viajes, 6 con retraso (66,67 %); sin `ref`, 12 y 9. En el benchmark (`demo/benchmark.py`),
  2,4 ms en Postgres frente a 0,05 ms desde la caché.

## 20. Capa de vías (Postgres + caché)

Las vías (`public.tracks`, 9.774 tramos de OpenStreetMap) no cambian: Postgres monta el GeoJSON una vez,
simplificado, y Redis lo guarda 24 h. Se guarda y se devuelve como texto, sin volver a parsearlo.

```python
TRACKS_SQL = """
    SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(json_build_object(
        'type', 'Feature',
        'geometry', ST_AsGeoJSON(ST_Simplify(geom, %(tolerance)s), 5)::json,
        'properties', json_build_object('way_id', way_id, 'name', name, 'usage', usage,
                                        'maxspeed_kmh', maxspeed_kmh)
    )), '[]'::json))::text AS geojson
    FROM public.tracks"""


@router.get("/tracks")
async def tracks(tolerance: float = 0.0002):
    r, key = cache.get_redis(), f"cache:v1:tracks:{tolerance}"
    geojson = await r.get(key)
    if geojson is None:
        geojson = (await db.fetch_one(TRACKS_SQL, {"tolerance": tolerance}))["geojson"]
        await r.set(key, geojson, ex=24 * 3600)
    return Response(geojson, media_type="application/geo+json")
```

Probado: 2,3 MB; 150 ms la primera vez (Postgres) y 5 ms desde la caché. (Aquí sí se puede devolver el
texto tal cual: es un `GET` normal, no `JSON.GET`.)
