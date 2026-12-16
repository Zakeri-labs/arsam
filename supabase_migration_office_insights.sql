BEGIN;
CREATE TABLE IF NOT EXISTS public.office_usage (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 stage text NOT NULL CHECK(stage IN ('voice','document','analysis')),
 model text NOT NULL, input_tokens integer, cached_tokens integer, output_tokens integer,
 seconds numeric, usd numeric(16,9)
);
CREATE INDEX IF NOT EXISTS office_usage_time ON public.office_usage(created_at);
CREATE TABLE IF NOT EXISTS public.office_vapid(
 id integer PRIMARY KEY CHECK(id=1), public_key text NOT NULL, private_key text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.office_devices(
 endpoint text PRIMARY KEY, owner_email text NOT NULL, keys jsonb NOT NULL,
 last_day date, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.office_calls(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text NOT NULL, chat_key text NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, actor text NOT NULL,
 external_id text UNIQUE
);
CREATE TABLE IF NOT EXISTS public.office_call_config(
 id integer PRIMARY KEY CHECK(id=1), token_hash text NOT NULL, enabled_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_call_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_call_config FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.office_call_config TO service_role;
CREATE INDEX IF NOT EXISTS office_calls_recent ON public.office_calls(occurred_at);
ALTER TABLE public.office_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_vapid ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.office_calls ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.office_usage,public.office_vapid,public.office_devices,public.office_calls FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.office_usage,public.office_vapid TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.office_devices,public.office_calls TO service_role;
CREATE OR REPLACE FUNCTION public.office_usage_report() RETURNS TABLE(
 stage text,model text,calls bigint,seconds numeric,tokens bigint,usd numeric,unpriced bigint
) LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT stage,model,count(*),coalesce(sum(seconds),0),coalesce(sum(input_tokens+output_tokens),0),
 coalesce(sum(usd),0),count(*) filter(where usd is null)
 FROM office_usage WHERE created_at>=now()-interval '30 days' GROUP BY stage,model ORDER BY stage,model
$$;
REVOKE ALL ON FUNCTION public.office_usage_report() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.office_usage_report() TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
