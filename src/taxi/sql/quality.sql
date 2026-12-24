-- Data-quality profile of one raw monthly file.
SELECT
    count(*)                                                                       AS n_rows,
    count(*) FILTER (WHERE tpep_pickup_datetime IS NULL OR tpep_dropoff_datetime IS NULL
                        OR PULocationID IS NULL OR DOLocationID IS NULL
                        OR trip_distance IS NULL OR fare_amount IS NULL OR total_amount IS NULL)
                                                                                   AS null_critical,
    count(*) FILTER (WHERE PULocationID NOT BETWEEN 1 AND 265
                        OR DOLocationID NOT BETWEEN 1 AND 265)                     AS unknown_zone_id,
    count(*) FILTER (WHERE date_trunc('month', tpep_pickup_datetime)
                        <> make_timestamp({year}, {month}, 1, 0, 0, 0))            AS outside_month,
    count(*) FILTER (WHERE PULocationID > 263)                                     AS pickup_unmapped,
    count(*) FILTER (WHERE fare_amount < 0)                                        AS negative_fare,
    count(*) FILTER (WHERE fare_amount < 0 AND payment_type = 0)                   AS negative_fare_flex,
    count(*) FILTER (WHERE trip_distance <= 0)                                     AS zero_distance,
    count(*) FILTER (WHERE tpep_dropoff_datetime <= tpep_pickup_datetime)          AS zero_duration,
    count(*) FILTER (WHERE passenger_count IS NULL)                                AS null_passenger_count,
    -- What the original notebooks' cleaning rules removed.
    count(*) FILTER (WHERE NOT (fare_amount > 0 AND total_amount > 0 AND trip_distance > 0
                        AND tpep_dropoff_datetime > tpep_pickup_datetime
                        AND coalesce(passenger_count, 1) BETWEEN 1 AND 6))         AS dropped_by_old_rules
FROM read_parquet('{source}')
