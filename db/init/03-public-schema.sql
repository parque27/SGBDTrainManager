
-- 1. ESTACIONS (Stations)
CREATE TABLE IF NOT EXISTS public.stations (
    station_id VARCHAR(50) PRIMARY KEY,
    operator VARCHAR(20),
    code VARCHAR(20),
    name VARCHAR(100),
    municipality VARCHAR(100),
    province VARCHAR(100),
    interchange_id VARCHAR(50),
    source VARCHAR(50),
    geom GEOMETRY(Point, 4326)
);

TRUNCATE TABLE public.stations CASCADE;
INSERT INTO public.stations (station_id, operator, code, name, municipality, province, interchange_id, source, geom)
SELECT station_id, operator, code, name, municipality, province, interchange_id, source,
       ST_SetSRID(ST_MakePoint(lon, lat), 4326) AS geom
FROM import.stations
ON CONFLICT (station_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_stations_geom ON public.stations USING GIST (geom);


-- 2. LÍNIES (Routes)
CREATE TABLE IF NOT EXISTS public.routes (
    route_id VARCHAR(50) PRIMARY KEY,
    operator VARCHAR(20),
    service VARCHAR(30),
    short_name VARCHAR(50),
    long_name VARCHAR(255),
    color VARCHAR(10)
);

TRUNCATE TABLE public.routes CASCADE;
INSERT INTO public.routes (route_id, operator, service, short_name, long_name, color)
SELECT route_id, operator, service, short_name, long_name, color
FROM import.routes
ON CONFLICT (route_id) DO NOTHING;


-- 3. TRAÇATS (Shapes)
CREATE TABLE IF NOT EXISTS public.shapes (
    shape_id VARCHAR(50) PRIMARY KEY,
    operator VARCHAR(20),
    geom GEOMETRY(Geometry, 4326)
);

TRUNCATE TABLE public.shapes CASCADE;
INSERT INTO public.shapes (shape_id, operator, geom)
SELECT shape_id, operator, ST_GeomFromText(geometry_wkt, 4326) AS geom
FROM import.shapes
WHERE geometry_wkt IS NOT NULL AND geometry_wkt <> ''
ON CONFLICT (shape_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_shapes_geom ON public.shapes USING GIST (geom);


-- 4. VIATGES PROGRAMATS (Trips)
CREATE TABLE IF NOT EXISTS public.trips (
    trip_id VARCHAR(100) PRIMARY KEY,
    operator VARCHAR(20),
    route_id VARCHAR(50) REFERENCES public.routes(route_id),
    service_date DATE,
    train_number VARCHAR(50),
    headsign VARCHAR(150),
    direction_id INTEGER,
    shape_id VARCHAR(50) REFERENCES public.shapes(shape_id),
    timetable_snapshot DATE,
    source_trip_id VARCHAR(100),
    feed VARCHAR(30)
);

TRUNCATE TABLE public.trips CASCADE;
INSERT INTO public.trips (
    trip_id, operator, route_id, service_date, train_number, 
    headsign, direction_id, shape_id, timetable_snapshot, source_trip_id, feed
)
SELECT 
    trip_id, operator, route_id, service_date, train_number, 
    headsign, direction_id, 
    CASE WHEN shape_id <> '' AND EXISTS (SELECT 1 FROM public.shapes s WHERE s.shape_id = import.trips.shape_id) 
         THEN shape_id ELSE NULL END,
    timetable_snapshot, source_trip_id, feed
FROM import.trips
ON CONFLICT (trip_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_trips_route ON public.trips(route_id);
CREATE INDEX IF NOT EXISTS idx_trips_date ON public.trips(service_date);


-- 5. POSICIONS EN TEMPS REAL / HISTÒRIC (Positions - 1 Milió de registres)
CREATE TABLE IF NOT EXISTS public.positions (
    time TIMESTAMPTZ NOT NULL,
    train_id VARCHAR(100) NOT NULL,
    operator VARCHAR(20),
    vehicle_id VARCHAR(50),
    trip_id VARCHAR(100),
    other_trip_ids TEXT,
    route_id VARCHAR(50),
    geom GEOMETRY(Point, 4326),
    movement VARCHAR(30),
    station_id VARCHAR(50),
    next_station_id VARCHAR(50),
    delay_s INTEGER,
    speed_kmh DOUBLE PRECISION,
    position_fixed BOOLEAN,
    carried_forward BOOLEAN,
    feed VARCHAR(30),
    raw_trip_id VARCHAR(100),
    PRIMARY KEY (time, train_id)
);

TRUNCATE TABLE public.positions;
INSERT INTO public.positions (
    time, train_id, operator, vehicle_id, trip_id, other_trip_ids, route_id, 
    geom, movement, station_id, next_station_id, delay_s, speed_kmh, 
    position_fixed, carried_forward, feed, raw_trip_id
)
SELECT 
    time, train_id, operator, vehicle_id, 
    NULLIF(trip_id, ''), other_trip_ids, NULLIF(route_id, ''),
    CASE WHEN lat IS NOT NULL AND lon IS NOT NULL 
         THEN ST_SetSRID(ST_MakePoint(lon, lat), 4326) 
         ELSE NULL END AS geom,
    movement, NULLIF(station_id, ''), NULLIF(next_station_id, ''), 
    delay_s, speed_kmh, position_fixed, carried_forward, feed, raw_trip_id
FROM import.positions
ON CONFLICT (time, train_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_positions_geom ON public.positions USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_positions_time ON public.positions (time);
CREATE INDEX IF NOT EXISTS idx_positions_trip ON public.positions (trip_id);
CREATE INDEX IF NOT EXISTS idx_positions_route ON public.positions (route_id);


-- 6. RETARDS DELS VIATGES (Trip Delays)
CREATE TABLE IF NOT EXISTS public.trip_delays (
    time TIMESTAMPTZ NOT NULL,
    trip_id VARCHAR(100) NOT NULL,
    delay_s INTEGER,
    source VARCHAR(30),
    on_time BOOLEAN,
    PRIMARY KEY (time, trip_id, source)
);

TRUNCATE TABLE public.trip_delays;
INSERT INTO public.trip_delays (time, trip_id, delay_s, source, on_time)
SELECT time, trip_id, delay_s, source, on_time
FROM import.trip_delays
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_trip_delays_time ON public.trip_delays (time);
CREATE INDEX IF NOT EXISTS idx_trip_delays_trip ON public.trip_delays (trip_id);


-- 7. VIES D'OPENSTREETMAP (Tracks)
CREATE TABLE IF NOT EXISTS public.tracks (
    way_id VARCHAR(50) PRIMARY KEY,
    railway TEXT,
    name TEXT,
    infrastructure_operator TEXT,
    gauge TEXT,
    electrified TEXT,
    voltage TEXT,
    maxspeed_kmh INTEGER,
    usage TEXT,
    geom GEOMETRY(LineString, 4326)
);

TRUNCATE TABLE public.tracks;
INSERT INTO public.tracks (
    way_id, railway, name, infrastructure_operator, gauge, 
    electrified, voltage, maxspeed_kmh, usage, geom
)
SELECT 
    way_id, railway, name, infrastructure_operator, gauge, 
    electrified, voltage, maxspeed_kmh, usage,
    ST_GeomFromText(geometry_wkt, 4326) AS geom
FROM import.tracks
WHERE geometry_wkt IS NOT NULL AND geometry_wkt <> ''
ON CONFLICT (way_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_tracks_geom ON public.tracks USING GIST (geom);


-- 8. INCIDÈNCIES (Incidents)
CREATE TABLE IF NOT EXISTS public.incidents (
    incident_id VARCHAR(100) PRIMARY KEY,
    type TEXT,
    start TIMESTAMPTZ,
    "end" TIMESTAMPTZ,
    operator TEXT,
    route_id TEXT,
    trip_id TEXT,
    train_id TEXT,
    station_id TEXT,
    geom GEOMETRY(Point, 4326),
    details TEXT,
    related_alert_id TEXT,
    evidence TEXT
);

TRUNCATE TABLE public.incidents;
INSERT INTO public.incidents (
    incident_id, type, start, "end", operator, route_id, 
    trip_id, train_id, station_id, geom, details, related_alert_id, evidence
)
SELECT 
    incident_id, type, start, "end", operator, route_id, 
    NULLIF(trip_id, ''), NULLIF(train_id, ''), NULLIF(station_id, ''),
    CASE WHEN lat IS NOT NULL AND lon IS NOT NULL 
         THEN ST_SetSRID(ST_MakePoint(lon, lat), 4326) 
         ELSE NULL END AS geom,
    details, related_alert_id, evidence
FROM import.incidents
ON CONFLICT (incident_id) DO NOTHING;


-- 9. PARADES PER VIATGE (Stop Times)
CREATE TABLE IF NOT EXISTS public.stop_times (
    trip_id VARCHAR(100) NOT NULL,
    stop_sequence INTEGER NOT NULL,
    station_id VARCHAR(50),
    arrival_time TIMESTAMPTZ,
    departure_time TIMESTAMPTZ,
    inside_boundary BOOLEAN,
    PRIMARY KEY (trip_id, stop_sequence)
);

TRUNCATE TABLE public.stop_times;
INSERT INTO public.stop_times (
    trip_id, stop_sequence, station_id, arrival_time, departure_time, inside_boundary
)
SELECT
    trip_id,
    stop_sequence,
    NULLIF(station_id, ''),
    arrival_time,
    departure_time,
    inside_boundary
FROM import.stop_times
ON CONFLICT (trip_id, stop_sequence) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_stop_times_trip ON public.stop_times (trip_id);

-- 10. ÍNDEX PER AL PANELL DE SORTIDES D'ESTACIONS
CREATE INDEX IF NOT EXISTS idx_stop_times_station_departure ON public.stop_times (station_id, departure_time);

-- 11. ÍNDEX I FUNCIÓ DE FIABILITAT PER NÚMERO DE TREN (últims X dies, màx 4; només aplica a RENFE, ja que FGC no informa train_number)
CREATE INDEX IF NOT EXISTS idx_trips_train_number ON public.trips (train_number, service_date);

DROP FUNCTION IF EXISTS public.train_reliability(VARCHAR, INTEGER);
DROP FUNCTION IF EXISTS public.train_reliability(VARCHAR, INTEGER, DATE);

CREATE FUNCTION public.train_reliability(
    p_train_number VARCHAR,
    p_dies INTEGER DEFAULT 4,
    p_data_ref DATE DEFAULT NULL
)
RETURNS TABLE (
    train_number VARCHAR,
    dies_analitzats INTEGER,
    viatges BIGINT,
    viatges_amb_retard BIGINT,
    percentatge_retard NUMERIC(5,2),
    percentatge_puntualitat NUMERIC(5,2)
)
LANGUAGE sql
STABLE
AS $$
    WITH params AS (
        SELECT LEAST(GREATEST(COALESCE(p_dies, 4), 1), 4) AS dies,
               COALESCE(p_data_ref, (SELECT MAX(service_date) FROM public.trips)) AS ref_date
    ),
    ultim_retard AS (
        -- Últim retard reportat de cada viatge (≈ retard a l'arribada)
        SELECT DISTINCT ON (td.trip_id) td.trip_id, td.delay_s
        FROM params p
        JOIN public.trips t
          ON t.train_number = p_train_number
         AND t.service_date <= p.ref_date
         AND t.service_date > p.ref_date - p.dies
        JOIN public.trip_delays td ON td.trip_id = t.trip_id
        WHERE td.delay_s IS NOT NULL
        ORDER BY td.trip_id, td.time DESC
    )
    SELECT
        p_train_number,
        p.dies,
        COUNT(u.trip_id),
        COUNT(u.trip_id) FILTER (WHERE u.delay_s > 300),
        ROUND(100.0 * COUNT(u.trip_id) FILTER (WHERE u.delay_s > 300)  / NULLIF(COUNT(u.trip_id), 0), 2),
        ROUND(100.0 * COUNT(u.trip_id) FILTER (WHERE u.delay_s <= 300) / NULLIF(COUNT(u.trip_id), 0), 2)
    FROM params p
    LEFT JOIN ultim_retard u ON TRUE
    GROUP BY p.dies;
$$;

-- 12. AVISOS I DESTINATARIS (Alerts & Alert Targets)
CREATE TABLE IF NOT EXISTS public.alerts (
    alert_id TEXT PRIMARY KEY,
    operator TEXT,
    first_seen TIMESTAMPTZ,
    last_seen TIMESTAMPTZ,
    active_start TIMESTAMPTZ,
    active_end TIMESTAMPTZ,
    header TEXT,
    description TEXT,
    language TEXT,
    live BOOLEAN
);

TRUNCATE TABLE public.alerts CASCADE;
INSERT INTO public.alerts (
    alert_id, operator, first_seen, last_seen, active_start, active_end,
    header, description, language, live
)
SELECT
    alert_id,
    NULLIF(operator, ''),
    first_seen,
    last_seen,
    active_start,
    active_end,
    NULLIF(header, ''),
    NULLIF(description, ''),
    NULLIF(language, ''),
    live
FROM import.alerts
WHERE alert_id IS NOT NULL AND alert_id <> ''
ON CONFLICT (alert_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_alerts_active_window ON public.alerts (active_start, active_end);
CREATE INDEX IF NOT EXISTS idx_alerts_operator ON public.alerts (operator);

CREATE TABLE IF NOT EXISTS public.alert_targets (
    target_id BIGSERIAL PRIMARY KEY,
    alert_id TEXT NOT NULL REFERENCES public.alerts(alert_id) ON DELETE CASCADE,
    route_id TEXT NOT NULL DEFAULT '',
    station_id TEXT NOT NULL DEFAULT '',
    trip_id TEXT NOT NULL DEFAULT ''
);

TRUNCATE TABLE public.alert_targets;
INSERT INTO public.alert_targets (alert_id, route_id, station_id, trip_id)
SELECT DISTINCT
    t.alert_id,
    COALESCE(NULLIF(t.route_id, ''), ''),
    COALESCE(NULLIF(t.station_id, ''), ''),
    COALESCE(NULLIF(t.trip_id, ''), '')
FROM import.alert_targets t
JOIN public.alerts a ON a.alert_id = t.alert_id
WHERE t.alert_id IS NOT NULL AND t.alert_id <> '';

CREATE UNIQUE INDEX IF NOT EXISTS uq_alert_targets_natural
    ON public.alert_targets (alert_id, route_id, station_id, trip_id);
CREATE INDEX IF NOT EXISTS idx_alert_targets_alert ON public.alert_targets (alert_id);
CREATE INDEX IF NOT EXISTS idx_alert_targets_route ON public.alert_targets (route_id) WHERE route_id <> '';
CREATE INDEX IF NOT EXISTS idx_alert_targets_station ON public.alert_targets (station_id) WHERE station_id <> '';
CREATE INDEX IF NOT EXISTS idx_alert_targets_trip ON public.alert_targets (trip_id) WHERE trip_id <> '';


-- 13. ARRIBADES OBSERVADES PER PARADA (Stop Arrivals)
CREATE TABLE IF NOT EXISTS public.stop_arrivals (
    trip_id TEXT NOT NULL,
    stop_sequence INTEGER NOT NULL,
    station_id TEXT,
    scheduled_arrival TIMESTAMPTZ,
    observed_arrival TIMESTAMPTZ,
    delay_s INTEGER,
    skipped BOOLEAN,
    PRIMARY KEY (trip_id, stop_sequence)
);

TRUNCATE TABLE public.stop_arrivals;
INSERT INTO public.stop_arrivals (
    trip_id, stop_sequence, station_id, scheduled_arrival, observed_arrival, delay_s, skipped
)
SELECT
    trip_id,
    stop_sequence,
    NULLIF(station_id, ''),
    scheduled_arrival,
    observed_arrival,
    delay_s,
    skipped
FROM import.stop_arrivals
WHERE trip_id IS NOT NULL AND trip_id <> '' AND stop_sequence IS NOT NULL
ON CONFLICT (trip_id, stop_sequence) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_stop_arrivals_station ON public.stop_arrivals (station_id);


-- 14. AJUST D'ÍNDEXS A PUBLIC.POSITIONS
-- idx_positions_time és redundant amb PRIMARY KEY (time, train_id)
DROP INDEX IF EXISTS public.idx_positions_time;

-- Afavorix /history/trains/{train_id}/path?from=&to=
CREATE INDEX IF NOT EXISTS idx_positions_train_time ON public.positions (train_id, "time");