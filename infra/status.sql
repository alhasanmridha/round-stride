-- Run as a restricted observer. Output contains aggregates only.
SET TIME ZONE 'UTC';
SELECT state, count(*) AS interviews, sum(reserved) AS outstanding_usd,
       sum(greatest(0,attempts - 1)) AS extra_voice_attempts
FROM interviews GROUP BY state ORDER BY state;
SELECT count(*) AS pending_reports,
       max(now() - ended_at) AS oldest_report_wait,
       count(*) FILTER (WHERE lease_until < now()) AS expired_leases
FROM interviews WHERE state='scoring';
SELECT model, count(*) AS usage_events, sum(cost) AS month_usd,
       count(*) FILTER (WHERE units->>'estimated' = 'true') AS estimated_events
FROM provider_usage WHERE charged_at>=date_trunc('month',now()) GROUP BY model;
SELECT status, count(*) AS runs FROM runs
WHERE created_at>=now()-interval '24 hours' GROUP BY status;
