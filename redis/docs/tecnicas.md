# Técnicas y funcionalidades de Redis en OCEMT

Guía de lo que usamos de Redis, por qué, y cómo explicarlo. Todo está probado en **Redis 8.10.3**
con `bash redis/demo/tour.sh`, que ejecuta cada ejemplo con datos reales (5-nov-2026, 08:00).

## 1. Redis en un minuto

- Base de datos **clave → valor en memoria RAM**. Por eso responde en microsegundos.
- El valor no es solo texto: hay **estructuras de datos** (hash, sorted set, geo, stream…), cada una
  con sus propias operaciones. Se elige la estructura según **la pregunta que hay que responder**.
- Ejecuta los comandos **de uno en uno** (un solo hilo para los datos), así que cada comando es
  atómico: nunca se ve un comando a medias.
- Puede guardar en disco (AOF/RDB), pero en OCEMT **Postgres es la fuente de verdad**: Redis guarda
  el "ahora" y las cachés, y todo se puede reconstruir desde Postgres.
- Redis 8 trae de serie lo que antes eran módulos aparte: JSON, búsqueda (Query Engine), series
  temporales y estructuras probabilísticas.

## 2. Estructuras de datos

| Estructura | En OCEMT | Comandos clave | Por qué esta y no otra |
|---|---|---|---|
| **String** | `sim:clock`, cachés JSON, candados, rate limit | `SET … EX/NX`, `GET`, `INCREX` | Valor único; con `NX` y `EX` sirve de candado y de caché |
| **Hash** | `train:{id}`, `station:{id}`, `sim:control` | `HSET`, `HGETALL`, `HSETEX`, `HGETDEL` | Un objeto con campos: se lee entero o por campos. Compacto (`listpack`) |
| **JSON** | `sim:snapshot` | `JSON.SET`, `JSON.GET … $.ruta` | Un documento con estructura (listas, objetos, números): se escribe de una vez y se lee entero o por partes con JSONPath |
| **GEO** | `trains:geo` | `GEOADD`, `GEOSEARCH BYBOX/BYRADIUS` | Búsqueda por zona en O(log N). Por dentro es un Sorted Set con el geohash como puntuación |
| **Sorted Set** | `trains:by_delay`, paneles de estación | `ZADD`, `ZRANGE … BYSCORE`, `ZREVRANGE`, `ZCOUNT` | Siempre ordenado por puntuación: rankings y "lo próximo a partir de ahora" |
| **Set** | `line:renfe:R2S:trains` | `SADD`, `SMEMBERS`, `SUNIONCARD` | Pertenencia sin duplicados y operaciones de conjuntos |
| **List** | `trail:{train_id}` (estela) | `LPUSH`, `LTRIM`, `LRANGE` | Secuencia ordenada por llegada. Con `LPUSH` + `LTRIM 0 29` es una lista con tope: siempre las 30 últimas posiciones |
| **TimeSeries** | `ts:delay:line:…` (media), `ts:delay_max:line:…` (máximo) | `TS.CREATE … LABELS`, `TS.MADD`, `TS.RANGE … AGGREGATION`, `TS.MGET FILTER` | Muestras (tiempo, valor) con retención, agregación y filtro por etiquetas |
| **HyperLogLog** | `hll:trains:{fecha}` | `PFADD`, `PFCOUNT` | Cuenta elementos distintos con ≤ 12 KB y ~0,81 % de error |
| **Stream** | `events:trains` | `XADD … IDMPAUTO`, `XREADGROUP`, `XACK`, `XPENDING` | Log persistente con grupos de consumidores y confirmación |
| **Pub/Sub** | canal `ocemt:clock` | `PUBLISH`, `SUBSCRIBE` | Aviso instantáneo; si nadie escucha, se pierde (a diferencia de un Stream) |

## 3. Técnicas

### 3.1 La caducidad (TTL) como detector de datos viejos
Cada `train:{id}`, `live:delays` y `sim:snapshot` caduca a los 180 s. Si el replay se para, lo "en vivo"
desaparece solo del mapa, de las búsquedas y del índice. Nunca se enseña un dato viejo como si fuera actual.

Ojo con el **tiempo simulado**: el TTL cuenta segundos reales y la simulación va 30 veces más rápida.
180 s reales son 90 minutos simulados, así que un tren que termina su viaje seguiría en el índice hora y
media. Por eso el replay borra él mismo (`UNLINK`) los trenes del minuto anterior que ya no salen, y el
TTL queda como red de seguridad.
- `EXPIRE`/`TTL` a nivel de clave.
- **TTL por campo** (Redis 7.4+, `HSETEX … EX 180 FIELDS …` y `HTTL`): `live:delays` es un único hash
  donde el retraso de cada viaje caduca por separado.

### 3.2 Pipelining
El replay escribe ~200 trenes por minuto. Mandar los comandos uno a uno supondría ~1.000 viajes de red;
en un **pipeline** se envían todos juntos y se leen todas las respuestas al final: un solo viaje.
En Python: `pipe = r.pipeline(transaction=False)` … `pipe.execute()`. Así se cargan las estaciones al
arrancar; el minuto va con `transaction=True`, que es pipeline y `MULTI/EXEC` a la vez (3.3).

### 3.3 Atomicidad: MULTI/EXEC y cambio de minuto
- `MULTI … EXEC` ejecuta un bloque sin que se cuele ningún otro cliente en medio.
- **Un solo comando ya es atómico**, porque Redis ejecuta los comandos de uno en uno. `JSON.SET sim:snapshot`
  sustituye la foto entera de golpe: quien la lea ve la vieja o la nueva, nunca la mitad. Por eso no hace
  falta el patrón "puntero" (`current` → `snapshot:{id}`), que se usa cuando la escritura se reparte entre
  varias claves sin transacción. Aquí además la foto va dentro del mismo `MULTI` que los `train:*`, así que
  todo es siempre del mismo minuto.
- **Cambio de minuto**: el replay escribe el minuto entero en un solo `MULTI/EXEC`
  (`r.pipeline(transaction=True)` en `write_minute`). Dentro, las vistas del minuto (`trains:geo`,
  `trains:by_delay` y los `line:*:trains`) se borran con `DEL` y se vuelven a llenar con `GEOADD`, `ZADD` y
  `SADD`. Como Redis ejecuta la transacción entera sin nada en medio, quien lea ve el minuto anterior entero
  o el nuevo entero: nunca una mezcla ni una clave vacía. Son unos 1.200 comandos y ~25 ms.
- **Doble búfer con `RENAME`** (alternativa, no se usa): construir el minuto nuevo en `trains:geo:next`
  fuera de la transacción y sustituirlo con `RENAME trains:geo:next trains:geo`, que es un solo comando y
  por tanto atómico. Convendría con muchos más trenes, para no bloquear Redis mientras se ejecuta una
  transacción larga; con ~200 trenes no hace falta. `redis/demo/tour.sh` (sección 5) lo enseña.
- Siguiente nivel (pendiente): una **Redis Function** en Lua que actualice un tren solo si su `time` es
  más nuevo que el guardado. Es una lógica que depende de leer antes de escribir, y eso MULTI no lo puede hacer.

### 3.4 Caché de Postgres (cache-aside)
1. `GET cache:v1:…`. Si está, se devuelve.
2. Si no: `SET lock:… <token> NX PX 5000`. Solo el que consigue el candado consulta Postgres; los demás
   esperan un momento y vuelven a mirar la caché. Así se evita la **estampida** (100 peticiones
   simultáneas = 100 consultas iguales). Probado: 20 a la vez → 1 consulta.
   El candado se suelta con `DELEX lock:… IFEQ <token>` (Redis 8.4): solo lo borra si sigue siendo suyo,
   por si la consulta tardó más de 5 s y el candado ya es de otro. Antes hacía falta un script de Lua.
3. `SET cache:v1:… <json> EX 3600`.
- La versión en la clave (`v1`) permite cambiar el formato sin tener que borrar nada a mano.
- Con muchas claves que caducan a la vez conviene sumar al TTL unos segundos aleatorios (*jitter*).

### 3.5 Consultar Redis como una base de datos (Query Engine)
`FT.CREATE idx:trains ON HASH PREFIX 1 train: …` crea un índice secundario sobre los hashes, que se
mantiene solo con cada `HSET` o caducidad. Permite:
- Filtros: `@line:{R2S} @delay_s:[900 +inf]`.
- Geográficas: `@location:[lon lat 10 km]`.
- Agregaciones tipo `GROUP BY`: `FT.AGGREGATE … GROUPBY 1 @line REDUCE AVG 1 @delay_s`. Ojo: si un grupo
  no tiene ningún valor, `AVG` da `nan` y `SORTBY` deja de ordenar bien. Se filtra antes con
  `@delay_s:[-inf +inf]` (solo documentos que tienen el campo).
- Prefijos para autocompletar: `@name:Barc*`.
- Cálculos dentro de la consulta: `FT.AGGREGATE idx:trains "@next_station:{renfe\:71801}" … APPLY
  "geodistance(@location, lon, lat)" AS distance_m SORTBY 2 @distance_m ASC` ordena los trenes que se
  acercan a una estación por su distancia, sin sacarlos de Redis.

Sin esto habría que mantener a mano un Set por cada filtro.

Limitación: los índices solo funcionan en la **base de datos 0** (`FT.CREATE` en otra responde
`Cannot create index on db != 0`). Tampoco importa mucho: en Redis Cluster solo existe la 0, y lo
recomendado es separar con prefijos de clave, no con números de base de datos.

### 3.6 Series temporales con retención
- `RETENTION 604800000`: Redis borra solo las muestras de más de 7 días.
- `TS.RANGE … AGGREGATION max 1800000` reduce la resolución al vuelo (máximo por media hora).
- `TS.CREATERULE` (pendiente de probar) mantiene automáticamente una serie agregada, por ejemplo la
  media cada 5 minutos, para que las gráficas largas lean pocos puntos.
- Las **etiquetas** (`LABELS metric avg_delay operator renfe line R2S service rodalies`) permiten pedir
  muchas series a la vez y juntarlas: `TS.MRANGE … FILTER metric=max_delay service=rodalies GROUPBY metric
  REDUCE max` da una sola curva con el retraso máximo de todos los rodalies. Es como un `GROUP BY` de SQL,
  pero sobre series temporales.
- Las etiquetas solo se ponen al crear la serie. Para añadir una nueva (como `service`) a las que ya
  existen, el replay hace `TS.ALTER … LABELS …` al arrancar.

### 3.7 Mensajería: Pub/Sub frente a Streams
| | Pub/Sub | Streams |
|---|---|---|
| Si nadie escucha | El mensaje se pierde | Se queda guardado |
| Varios workers | Todos reciben todo | Un grupo de consumidores se lo reparte |
| Confirmación | No | `XACK`; lo no confirmado queda en `XPENDING` |
| En OCEMT | "Hay minuto nuevo" (`ocemt:clock`) | Incidencias (`events:trains`) |

- `MAXLEN ~ 10000` limita el stream; con `~` Redis recorta cuando le es eficiente.
- `IDMPAUTO` (Redis 8.6): si el replay reenvía el mismo evento, no se duplica (en la demo, el segundo
  `XADD` idéntico devuelve el mismo id).

### 3.8 Limitar peticiones con INCREX (Redis 8.8)
`INCREX ratelimit:api:{ip} BYINT 1 UBOUND 5 EX 60 ENX` incrementa, comprueba el límite y pone la
caducidad en un solo comando atómico. Responde `[valor, 1]` si se acepta y `[valor, 0]` si se pasa.

### 3.9 Enterarse de lo que caduca (keyspace notifications)
`notify-keyspace-events Ex` (en `redis.conf`) publica un evento cuando caduca una clave. Suscribiéndose a
`__keyevent@0__:expired` se sabe en el momento que un tren ha dejado de emitir. Redis 8.8 añade
notificaciones por campo de hash.

### 3.10 Controlar la simulación: estado deseado en un Hash
El backend no le "manda órdenes" al replay: escribe **lo que quiere** en `sim:control`
(`status paused`, `speed 60`) y el replay lo lee cada medio segundo y se adapta.
- Si el replay está reiniciándose cuando el backend escribe, no se pierde nada: el Hash sigue ahí. Con
  Pub/Sub, si nadie escucha en ese momento, el mensaje se pierde (3.7).
- `seek` (saltar a una hora) es una orden de una sola vez. El replay la lee y la borra en un solo comando con
  `HGETDEL sim:control FIELDS 1 seek` (Redis 8.0). Leer y luego borrar con dos comandos podría perder un
  segundo `seek` que llegara justo en medio.

### 3.11 Qué pasa si algo se cae
| Se cae | Replay | Backend |
|---|---|---|
| Redis | No se para: el reloj sigue en su memoria y reintenta cada minuto. Al volver recarga estaciones e índices y escribe el minuto en el que va | Lo "en vivo" responde 503; las cachés tiran de Postgres (cache-aside) |
| Postgres | Se reconecta y repite la consulta del mismo minuto | Lo "en vivo" sigue saliendo de Redis; las consultas a Postgres responden 503 |
| El replay | Docker lo reinicia (`restart: unless-stopped`). Si no vuelve, a los 180 s caduca lo "en vivo" | No hay `sim:snapshot`: 503 en lo "en vivo" |

## 4. Configuración (`redis.conf`)

| Opción | Valor | Por qué |
|---|---|---|
| `maxmemory` | `256mb` | Que Redis nunca se coma la RAM |
| `maxmemory-policy` | `volatile-lru` | Si se llena, solo expulsa claves con TTL (estado y cachés), nunca series ni índices. Alternativas: `allkeys-lru` (todo es caché) o `volatile-lrm` (Redis 8.6, por última *modificación*) |
| `appendonly` / `appendfsync` | `yes` / `everysec` | Tras reiniciar no hay que esperar al replay; se pierde como mucho 1 s |
| `slowlog-log-slower-than` | `1000` µs | Registra lo que tarde más de 1 ms |
| `notify-keyspace-events` | `Ex` | Eventos de caducidad (3.9) |
| `key-memory-histograms` | `yes` | Histogramas de tamaño por tipo (Redis 8.6) |

## 5. Memoria y rendimiento

- Los hashes pequeños se guardan como **listpack** (`OBJECT ENCODING`): un tren ocupa ~300 bytes.
- **Compact hashes** (Redis 8.10): los hashes con los mismos campos comparten los nombres de campo.
  Todos los `train:*` tienen el mismo esquema, así que pueden ahorrar memoria. Se cargan con `HIMPORT`
  (pendiente de probar).
- **`SCAN`, nunca `KEYS`**: `KEYS` recorre todo de golpe y bloquea Redis.
- **`UNLINK` en vez de `DEL`** para claves grandes: libera la memoria en segundo plano.
- GEO y Sorted Set son O(log N): buscar entre 200 o entre 200.000 trenes cuesta casi lo mismo.

## 6. Seguridad: usuarios ACL (probado)

Ahora mismo cualquiera que llegue al puerto puede hacer `FLUSHALL`. Además, si `redis-cli` no consigue
autenticarse, sigue como usuario `default`, que tiene todos los permisos. La propuesta es un usuario por
servicio con lo mínimo:

```
ACL SETUSER replay on >*** resetkeys ~sim:* ~train:* ~trains:* ~line:* ~live:* ~ts:* ~hll:* ~events:*
    ~station:* ~stations:* resetchannels &ocemt:* -@all +@read +@write +@transaction +@pubsub +@timeseries
    +@hyperloglog +@stream +@search +@json +@connection -@dangerous

ACL SETUSER backend on >*** resetkeys %R~* ~cache:* ~lock:* ~ratelimit:* ~sim:control
    resetchannels &ocemt:* -@all +@read +@write +@pubsub +@search +@timeseries +@json +@connection -@dangerous
```

Comprobado con el replay funcionando con su usuario: `backend` lee la foto y los trenes, busca con
`FT.SEARCH`, escribe cachés y `sim:control` (y el replay se pone en pausa), pero recibe `NOPERM` al
escribir en `train:*` o `sim:clock` y al pedir `FLUSHALL`. `replay` escribe trenes pero no cachés.
`%R~*` significa "puede leer cualquier clave". El replay necesita `station:*` y `+@search` porque al
arrancar carga las estaciones y crea los índices.
Pendiente: guardarlos en un `users.acl` y desactivar `default`.

## 7. Observar y enseñarlo

- **Redis Insight** (http://localhost:5540):
  - *Browser*: claves en carpetas, tipo, TTL bajando.
  - *Workbench*: lanzar comandos con resultados formateados.
  - *Profiler*: ver en directo los comandos que llegan (ideal con el replay en marcha).
  - *Slow Log*, *Analysis Tools* (memoria por tipo y por prefijo), *Pub/Sub*.
- Comandos: `INFO memory|stats|keyspace`, `SLOWLOG GET`, `LATENCY DOCTOR`, `MEMORY USAGE`, `HOTKEYS`
  (Redis 8.6, claves más usadas).
- Medir latencia:
  ```
  docker compose exec redis redis-cli --latency-history -i 5
  ```

## 8. Medido: Redis frente a Postgres

La misma pregunta a las dos bases de datos, sobre el mismo minuto (5-nov a las 07:46 hora de Barcelona,
06:46Z; 215 trenes), con [`demo/benchmark.py`](../demo/benchmark.py):

```bash
docker compose up -d --build replay   # la foto del minuto necesita train_number (PR #10)
docker compose run --rm --no-deps -v "$PWD/redis/demo:/demo:ro" replay python /demo/benchmark.py
```

Si el replay o el volumen de Postgres son anteriores a los PR #10 u #8, o si el minuto simulado no tiene
trenes de Renfe (de madrugada), el script se para con un mensaje que dice qué hacer.

Latencia con 1 cliente (mediana de 300 repeticiones) y peticiones por segundo con 20 clientes a la vez:

| Pregunta | Redis | PostgreSQL | Redis pet/s | Postgres pet/s |
|---|---|---|---|---|
| Mapa entero del minuto (≈200 trenes con línea, número, destino, estaciones, provincia) | `JSON.GET sim:snapshot`: **0,16 ms** | 5 joins + cruce de provincia: **19,4 ms** | **7.568** | **122** |
| Trenes a menos de 3 km de Plaça Catalunya | `GEOSEARCH`: 0,13 ms | `ST_DWithin`: 0,42 ms | 6.205 | 2.832 |
| Los 10 trenes más retrasados | `ZRANGE … REV`: 0,08 ms | `ORDER BY … LIMIT 10`: 0,11 ms | 12.580 | 9.194 |
| Buscar un tren por su número | `FT.SEARCH`: 0,12 ms | join con `trips`: 0,10 ms | 9.986 | 8.030 |
| Retraso medio de cada línea | `FT.AGGREGATE`: 0,42 ms | `GROUP BY`: 0,20 ms | 3.684 | 6.639 |
| Fiabilidad de un tren (4 días) | caché `GET`: **0,05 ms** | `train_reliability()`: **2,4 ms** | **15.516** | **1.588** |

Qué dice:
- **Redis gana de verdad donde guarda el resultado ya hecho**: la foto del minuto (los joins los hace el
  replay una vez por minuto, no cada usuario) y las cachés. Ahí es 45–120 veces más rápido y aguanta
  10–60 veces más peticiones.
- **Con una consulta pequeña y con índice, Postgres es igual de rápido** (top 10, buscar por número), e
  incluso más en una agregación pequeña. Redis no es "más rápido en todo": es rápido porque tiene el
  "ahora" preparado en RAM.
- Memoria: Redis guarda solo el "ahora" (5,6 MB en RAM, ~1.000 claves); Postgres, los 5 días (1 GB en
  disco, 978.960 posiciones). Guardarlo todo en RAM sería caro: por eso cada una hace lo suyo.

Condiciones: un MacBook con Apple M3, todo en Docker. La imagen de PostGIS no existe para ARM y Postgres
se ejecuta emulado (x86_64), así que sus tiempos son algo peores que en un servidor nativo. El cliente es
Python (como el backend), así que en Redis buena parte del tiempo es del propio cliente.

## 9. Versiones: por qué Redis 8.10 y no 7

| Funcionalidad | Desde |
|---|---|
| TTL por campo de hash (`HEXPIRE`, `HTTL`) | 7.4 |
| `HSETEX`, `HGETDEL`; JSON, Query Engine, TimeSeries y Bloom incluidos de serie | 8.0 |
| `DELEX … IFEQ` (borrar solo si el valor coincide) | 8.4 |
| `XADD … IDMP/IDMPAUTO`, `HOTKEYS`, políticas `*-lrm` | 8.6 |
| `INCREX`, notificaciones por campo de hash | 8.8 |
| `SUNIONCARD`/`SDIFFCARD`, compact hashes + `HIMPORT`, `TS.NRANGE`/`TS.READ` | 8.10 |

El docker-compose común empezó con `redis:7-alpine`, donde **no funcionaría casi nada de esta guía**.
Por eso usa `redis:8.10.3` y monta `redis/redis.conf`. La versión está fijada: subirla es una decisión
del equipo, no algo que pase solo.

## Fuentes

- [Redis 8.10 – What's new](https://redis.io/docs/latest/develop/whats-new/8-10/)
- [Redis 8.8 – What's new](https://redis.io/docs/latest/develop/whats-new/8-8/)
- [Redis 8.6 – What's new](https://redis.io/docs/latest/develop/whats-new/8-6/)
- [Redis 8.4 – What's new](https://redis.io/docs/latest/develop/whats-new/8-4/)
- [Eviction policies](https://redis.io/docs/latest/develop/reference/eviction)
