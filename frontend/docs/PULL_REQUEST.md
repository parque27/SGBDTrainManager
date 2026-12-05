# Frontend OCEMT · Dashboard ferroviari, integració amb FastAPI i desplegament de producció

## Resum

La branca feature/frontend implementa el dashboard en català per explorar la simulació ferroviària de Catalunya. Integra els nou casos d'ús originals i permet passar del mapa a una estació, un tren, una incidència o el registre històric d'un viatge.

| Cas | Funcionalitat |
|---|---|
| CU01 | El meu tren, cerca i localització |
| CU02 | Fiabilitat històrica per número de tren |
| CU03 | Filtre per servei |
| CU04 | Filtre per província |
| CU05 | Selecció de múltiples línies |
| CU06 | Fitxa, seguiment i estela del tren |
| CU07 | Incidències actives |
| CU08 | Evolució del retard mitjà i màxim |
| CU09 | Vies, estacions, sortides i aproximacions |

Les fitxes de viatge permeten consultar parades i observacions històriques. El panell d'incidències distingeix l'activitat oficial i els retards detectats. Les estadístiques inclouen sèries seleccionables, resum diari, estimació HyperLogLog i classificació de línies.

## Arquitectura i presentació

React i TypeScript coordinen el dashboard amb hooks de dades, adaptadors REST i un únic flux SSE del rellotge. FastAPI accedeix a les estructures de Redis i a les consultes PostgreSQL/PostGIS. El mapa conserva l'última presentació vàlida durant la transició ordinària de minut i confirma la nova font GeoJSON després que MapLibre l'hagi processada i renderitzada.

El disseny ofereix tema clar, fosc o de sistema, colors de línia, calaix mòbil i panells plegables o maximitzables. Les pestanyes i els panells gestionen el focus i el teclat. Les consultes segueixen la selecció activa i els reintents respecten l'estat HTTP.

## Rendiment i execució

Els components que dibuixen els gràfics carreguen Recharts sota demanda i comparteixen el codi comú. MapLibre i el seu worker estan disponibles a l'arrencada. A Firefox amb cache desactivada, el JavaScript inicial gzip ha passat de 677.421 a 556.325 bytes, inclòs el worker.

- Desenvolupament des de frontend amb `npm ci` i `npm run dev`. Obrir `http://localhost:5173` amb API a `127.0.0.1:8080`.
- Producció local, amb la pila operativa, des de l'arrel amb `docker compose -f docker-compose.yml -f frontend/compose.yml up -d --build --no-deps frontend`. Obrir `http://localhost:8100`.
- Nginx serveix els assets versionats, transmet els errors HTTP i exposa l'API de lectura sota /api. SSE es transmet progressivament.

## Validació i límits

Han passat 67 proves de frontend, lint, build, comprovació del diff i validació de Compose. El backend ha passat 154 proves i 37 smoke. La imatge de 97,0 MB s'ha provat amb Firefox i dades reals, incloent-hi navegació responsive, mapes, consultes i els dos gràfics. El pas del 429 i Retry-After s'ha verificat amb upstream controlat. L'avís de mida del motor cartogràfic es conserva. La cartografia base depèn de xarxa i WebGL. La cobertura d'accessibilitat és funcional i la validació pública de TLS, càrrega i múltiples clients continua pendent.

## Coordinació abans de la integració

L'entrega conserva els fitxers compartits. El responsable de desplegament pot adoptar el servei del complement i el responsable de CI pot incorporar el job de frontend. Cal coordinar la vinculació de PostgreSQL, la quota compartida del proxy i la finalització del job integration de la branca CI. Les referències inspeccionades de main i CI no mostren solapament amb els paths d'aquesta branca.

Les ordres, mesures, captures, matriu de traçabilitat i fragments d'integració són a `frontend/README.md` i a `frontend/docs/FE-13.4.md`.
