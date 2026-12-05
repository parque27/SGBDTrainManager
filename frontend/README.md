# OCEMT · Monitoratge ferroviari de Catalunya

El dashboard mostra els serveis de RENFE i FGC durant el replay compartit dels cinc dies enregistrats del 2 al 6 de novembre de 2026. El mapa combina les posicions del minut, les vies, les estacions i les esteles. Les fitxes i els panells permeten contrastar l'activitat actual amb els horaris, les incidències i els retards històrics. La interfície presenta les hores en Europe/Madrid.

## Desenvolupament

Cal un navegador amb WebGL, accés a OpenFreeMap per a la cartografia base i el backend operatiu. Entorn verificat amb Node.js 26.13.1, npm 12.2.3, React i React DOM 19.3.1, TypeScript 6.0.3, Vite 8.4.1, Rolldown 1.3.4, Tailwind CSS 4.3.5, MapLibre GL 6.21.0, Recharts 3.11.3 i Lucide React 1.87.0. El lockfile fixa la instal·lació. El backend comprovat utilitza PostgreSQL 18.7, PostGIS 3.7.0 i Redis 8.10.3.

Des de l'arrel del repositori, amb l'API disponible a `http://127.0.0.1:8080` i Swagger a `/docs`:

```sh
cd frontend
npm ci
npm run dev
```

Obriu `http://localhost:5173`. La configuració de desenvolupament funciona sense fitxer d'entorn. Per a una configuració local explícita es pot prendre `.env.example` com a referència i utilitzar `.env.development.local`.

```sh
npm run lint
npm test
npm run build
npm run preview
```

El build comprova els tipus i escriu a `dist/`. Preview permet revisar els fitxers estàtics. Per exercitar el proxy de producció, utilitzeu Docker. Per provar preview contra una API d'un altre origen, compileu amb la base absoluta i feu servir un origen admès per CORS.

| Configuració | Base de REST i EventSource |
|---|---|
| Vite en desenvolupament | `http://127.0.0.1:8080` |
| Build de producció per defecte | `/api` del mateix origen |
| Build alternatiu | `VITE_API_BASE_URL=https://domini.example/api npm run build` |
| Docker Compose | Argument de build `VITE_API_BASE_URL`, per defecte `/api` |
| Port publicat per Compose | `FRONTEND_PORT`, per defecte 8100 |

Vite incorpora les variables durant la compilació. Un canvi de base requereix reconstruir el frontend. Un `.env` de Vite amb una base absoluta també s'aplica al build local. Docker exclou els fitxers d'entorn del context. La base és pública i s'interpreta al navegador, on loopback correspon a l'equip de l'usuari. Les credencials i el token d'administració pertanyen exclusivament al servidor.

## Docker per a la demostració local

Amb Docker Compose i el projecte `ocemt` ja en marxa, executeu des de **l'arrel**:

```sh
docker compose -f docker-compose.yml -f frontend/compose.yml config --quiet
docker compose -f docker-compose.yml -f frontend/compose.yml up -d --build --no-deps frontend
docker compose -f docker-compose.yml -f frontend/compose.yml ps frontend
curl -fsS http://localhost:8100/api/health
curl -NsS --max-time 10 http://localhost:8100/api/live/events
```

Obriu `http://localhost:8100`. La darrera comanda acaba per timeout després de mostrar els missatges. Els paths de tots dos fitxers Compose es resolen respecte del primer. El context `./frontend` conté els manifests, el codi i els recursos públics. El servei comparteix la xarxa per defecte amb `backend:8000`. La dependència saludable és per a l'arrencada conjunta. `--no-deps` permet construir i engegar només el frontend sobre un backend existent. `unless-stopped` recupera el servei després de reiniciar Docker i respecta una aturada manual.

La primera etapa copia els manifests, fa `npm ci` i executa TypeScript i Vite. La imatge final Nginx 1.28.2 Alpine rep els fitxers de `dist/` i la configuració HTTP. El healthcheck consulta l'HTML del frontend. La salut de PostgreSQL i Redis es consulta a través de FastAPI.

### Contracte del proxy

- `/api/` i la barra final de `proxy_pass http://backend:8000/` fan que `/api/trains/search?q=R1` arribi com a `/trains/search?q=R1`. Nginx admet GET i HEAD i bloqueja el POST del rellotge. L'autenticació de FastAPI continua aplicant-se a la seva entrada pròpia.
- El fallback SPA s'aplica a les rutes de la interfície. Un asset versionat absent retorna 404. L'HTML es revalida i els assets amb hash es poden conservar un any. Nginx negocia gzip per al contingut estàtic.
- El proxy retorna el codi i el cos originals de l'API i transmet `Retry-After` i `X-Cache`. Per `/api/` utilitza HTTP/1.1, elimina la capçalera hop-by-hop Connection i desactiva la cache, el buffering i la compressió. El timeout d'una hora mesura inactivitat **entre lectures**. El replay a ×30 publica habitualment cada dos segons i també publica mentre està pausat.
- FastAPI compta peticions per `request.client.host` amb `INCREX`. SSE i health estan exempts. Nginx sobreescriu la cadena d'IP remesa pel client. Amb la confiança habitual d'Uvicorn limitada a loopback, diversos navegadors poden compartir la quota de la IP del proxy. Cal acordar amb desplegament la quota de la defensa o una configuració de proxies de confiança restringida a l'entrada real i verificar quina IP veu Uvicorn. El límit per defecte és 600 peticions per minut.
- El port nou escolta només a 127.0.0.1. El Compose principal inspeccionat publica PostgreSQL en totes les interfícies. Coordineu-ne la vinculació local proposada a la branca de CI abans d'exposar l'equip en una xarxa pública. Un desplegament públic requereix decidir TLS i domini, tallafoc, accessos al backend, proxies de confiança i quota. Després de recrear el contenidor del backend amb una IP nova, torneu a iniciar Nginx perquè resolgui de nou el nom.

## Arquitectura i consistència del mapa

`src/App.tsx` coordina seleccions, filtres, capes, pestanyes i panells. `src/components/` agrupa mapa, cerca, filtres, fitxes, incidències, gràfics i layout. Els hooks de `src/hooks/` gestionen el cicle de vida dels recursos, cancel·lació i reintents. `src/api/` tradueix operacions a REST/SSE, `src/types/` descriu els contractes i `src/utils/` conté les transformacions i regles de presentació. `src/config/` fixa l'estil i els límits inicials del mapa. Les proves de Node són a `tests/` i els recursos públics a `public/`.

```mermaid
flowchart LR
  R[Replay i Redis] --> F[FastAPI]
  P[PostgreSQL i PostGIS] --> F
  F -->|GET clock i un SSE live/events| H[useLiveSimulation]
  F -->|REST live/positions| H
  H -->|minut i snapshot_id coherents| A[App i filtres]
  A -->|presentació GeoJSON| M[TrainMap i worker MapLibre]
  M -->|font processada i render| A
  F -->|REST sota demanda| D[Hooks de fitxes i panells]
  D --> C[Components React]
```

El rellotge SSE anuncia el minut i la versió. Les posicions vénen per REST. El hook descarta respostes obsoletes i reté una resposta avançada fins que el rellotge en confirma el context. Durant un canvi ordinari de minut, la posició confirmada del nou minut queda pendent. Conservar temporalment la darrera presentació vàlida evita buidar el mapa entre dues respostes. La interfície identifica el minut representat i espera la confirmació abans de mostrar el recompte del nou minut. Un salt, rebobinat o reconnexió invalida la continuïtat.

El mapa filtra la col·lecció, actualitza la font GeoJSON amb `setData` i espera la finalització del worker, l'esdeveniment de contingut i un render amb la font carregada abans d'avisar `App`. Emmascara marcadors quan el canvi de context ho exigeix. L'estela, les estacions i les vies tenen fonts pròpies. El canvi de tema actualitza la pintura i els canvis de mida redimensionen la instància existent.

### Consultes i semàntica

Totes les operacions del navegador passen per FastAPI. Les rutes de la taula són les que rep el backend després de retirar el prefix de producció.

| Funcionalitat | GET | Origen i interpretació al backend |
|---|---|---|
| Rellotge i posicions | `/clock`, `/live/events`, `/live/positions` | Snapshot RedisJSON i canal Pub/Sub `ocemt:clock`. Filtres de servei, província i línies aplicats al GeoJSON al client. |
| El meu tren i fitxa | `/trains/search`, `/trains/{id}`, `/trains/{id}/trail` | Redis Search sobre `idx:trains`, hash del tren i Redis List de les últimes posicions. |
| Fiabilitat històrica | `/trains/by-number/{n}/reliability` | Funció de PostgreSQL i cache Redis. Freqüència històrica de viatges amb retard superior a 5 minuts, amb data de referència anterior al dia simulat. |
| Xarxa | `/routes`, `/stations`, `/stations/autocomplete`, `/tracks?bbox=…` | PostgreSQL, consultes espacials PostGIS per a les geometries, cache Redis. |
| Estació | `/stations/{id}/departures`, `/trains/search?next_station=…` | Horaris PostgreSQL amb cache i retards live de Redis. Redis Search identifica els trens en aproximació. |
| Incidències i deteccions | `/incidents/active`, `/incidents/detected` | RedisJSON i Redis Stream `events:trains`. El replay detecta l'entrada a retard ≥ 900 s, llindar inclusiu. La detecció conserva el moment de l'esdeveniment. |
| Viatge històric | `/trips/{id}`, `/trips/{id}/delays` | PostgreSQL i cache Redis. El registre complet pot incloure observacions posteriors al minut simulat. |
| Evolució global i per línia | `/stats/delay`, `/stats/lines/{operator}/{line}/delay` | Redis TimeSeries, RANGE o MRANGE amb agregació. La mitjana global pot ser una mitjana de mitjanes de línies. El client conserva buits i valors negatius. |
| Resum diari | `/stats/today` | RedisJSON, Sorted Set amb ZCOUNT des de 900 i HyperLogLog amb PFCOUNT per dia de Madrid. Els trens diferents són una estimació dependent de la part de dia reproduïda. Un retard absent deixa desconeguda la puntualitat. |
| Classificació | `/stats/lines` | Redis Search amb FT.AGGREGATE sobre retards numèrics. El recompte de cada línia correspon als trens amb dades de retard. |
| Diagnòstic i crèdits | `/health`, `/meta` | Estat de les dues bases i metadades de la finestra enregistrada. |

Els adaptadors codifiquen els segments i els paràmetres de consulta. `getJson` comparteix base amb EventSource i aplica timeout REST de 10 s, cancel·lació i tractament de l'estat HTTP. Els hooks diferencien errors de xarxa, 404, 422, 429 i 503. Interpreten `Retry-After` quan és accessible. En desenvolupament CORS exposa `X-Cache` i el client disposa d'una espera per defecte per al 429. En perdre el flux, el hook tanca l'intent anterior i reconnecta amb espera creixent.

Els recursos es demanen segons la selecció i el minut. El resum, la classificació i les sèries tenen consultes separades. La fiabilitat i els retards d'un viatge es consulten en desplegar-los. Les vies depenen de la capa i la finestra geogràfica. Canviar la visibilitat d'una sèrie del gràfic és una operació local. Només els components de dibuix importen Recharts sota demanda, amb React.lazy i Suspense. Els controls, dades, filtres i temps de reintent pertanyen als components i hooks que els precedeixen.

## Presentació, dades i límits

El tema clar, fosc o de sistema es desa localment quan el navegador ho permet. A menys de 48 rem el dashboard prioritza mapa i fitxa, amb calaix de filtres. Entre 48 i 80 rem adapta els panells a tauleta. Les seccions plegables, les pestanyes amb tecles de fletxa i el retorn de focus en restaurar un panell faciliten l'ús amb teclat. Les proves cobreixen recorreguts concrets. Queda pendent una auditoria WCAG 2.2 AA completa.

Els resultats depenen del minut reproduït i de la cobertura històrica. El mapa requereix WebGL i xarxa per a l'estil, tiles, sprites i glyphs d'OpenFreeMap. Els crèdits ferroviaris de RENFE i FGC són CC BY 4.0. Les dades d'OpenStreetMap són ODbL 1.0. La interfície conserva les atribucions del mapa i les que retorna `/meta`. [RENFE](https://data.renfe.com) · [FGC](https://dadesobertes.fgc.cat) · [OpenStreetMap](https://www.openstreetmap.org/copyright) · [OpenFreeMap](https://openfreemap.org/)

Les mesures abans/després, la matriu dels casos d'ús, les captures i els fragments proposats per als responsables d'integració es troben a [l'informe de l'entrega](docs/FE-13.4.md). El [text del PR](docs/PULL_REQUEST.md) queda preparat per a la revisió del grup.
