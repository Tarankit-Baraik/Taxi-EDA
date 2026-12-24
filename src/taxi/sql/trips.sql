-- One row per raw record: trip ratios plus the first physical rule it breaks (0 = none).
-- Rule codes match taxi.anomaly.REASONS.
WITH raw AS (
    SELECT
        file_row_number::INTEGER                                            AS row_id,
        VendorID::TINYINT                                                   AS vendor,
        payment_type::TINYINT                                               AS payment_type,
        PULocationID::SMALLINT                                              AS pu,
        DOLocationID::SMALLINT                                              AS dz,
        tpep_pickup_datetime                                                AS pickup,
        tpep_dropoff_datetime                                               AS dropoff,
        date_diff('hour', TIMESTAMP '2025-01-01', date_trunc('hour', tpep_pickup_datetime))::INTEGER
                                                                            AS hour_idx,
        trip_distance                                                       AS miles,
        epoch(tpep_dropoff_datetime - tpep_pickup_datetime) / 60            AS minutes,
        fare_amount                                                         AS fare
    FROM read_parquet('{source}', file_row_number = true)
    WHERE tpep_pickup_datetime >= TIMESTAMP '2025-01-01'
      AND tpep_pickup_datetime <  TIMESTAMP '2026-01-01'
),
refunds AS (
    -- A refund repeats the original trip with a negative fare.
    SELECT n.row_id
    FROM (SELECT * FROM raw WHERE fare < 0) n
    SEMI JOIN (SELECT * FROM raw WHERE fare >= 0) p
      ON  n.vendor = p.vendor AND n.pickup = p.pickup AND n.dropoff = p.dropoff
      AND n.pu = p.pu AND n.dz = p.dz
)
SELECT
    raw.row_id, payment_type, pu, dz, hour_idx,
    miles::FLOAT AS miles, minutes::FLOAT AS minutes, fare::FLOAT AS fare,
    (CASE
        WHEN refunds.row_id IS NOT NULL                THEN 1  -- refund_twin
        WHEN miles <= 0 AND minutes < 1                THEN 2  -- no_movement
        WHEN minutes <= 0                              THEN 3  -- missing_duration
        WHEN miles <= 0                                THEN 4  -- missing_distance
        WHEN miles > {max_miles}                       THEN 5  -- gps_jump
        WHEN miles / (minutes / 60) > {max_mph}        THEN 6  -- impossible_speed
        WHEN minutes > {max_minutes}                   THEN 7  -- meter_left_on
        WHEN fare < 0                                  THEN 8  -- negative_fare
        WHEN fare = 0 OR fare > {max_fare}             THEN 9  -- extreme_fare
        ELSE 0
    END)::TINYINT AS rule
FROM raw
LEFT JOIN refunds USING (row_id)
