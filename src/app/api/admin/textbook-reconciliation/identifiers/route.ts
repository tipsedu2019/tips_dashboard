import { createClient } from "@supabase/supabase-js";
import { createIdentifierLookup } from "@/features/textbook-reconciliation/lookup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(request: Request) {
  let db: ReturnType<typeof createClient> | undefined;
  const client = () => {
    if (!db) throw new Error("not authenticated");
    return db;
  };
  return createIdentifierLookup({
    async authorize(bearer) {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.VITE_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
      if (!url || !key) throw new Error("not configured");
      db = createClient(url, key, {
        auth: {persistSession:false, autoRefreshToken:false, detectSessionInUrl:false},
        global: {headers:{Authorization:`Bearer ${bearer}`}, fetch:(input, init) => fetch(input, {
          ...init, cache:"no-store",
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(4500), ...(init?.signal ? [init.signal] : [])]),
        })},
      });
      const auth = await db.auth.getUser(bearer);
      if (auth.error || !auth.data.user) return "unauthorized";
      const role = await db.rpc("current_dashboard_role");
      if (role.error) throw new Error("role unavailable");
      return role.data === "admin" ? "admin" : "forbidden";
    },
    async load(ids) {
      const {data,error} = await client().from("students").select("id,uid").in("id", ids).limit(ids.length);
      if (error || !data) throw new Error("students unavailable");
      return data;
    },
    async findNumberOwners(numbers) {
      // The normalized values use a restricted character set before reaching this filter.
      // Index-ready exact equality only. A truncated result never represents a unique owner.
      const cap = 2 * numbers.length;
      const {data,error} = await client().from("students").select("id,uid").in("uid",numbers).limit(cap+1);
      if (error || !data || data.length > cap) throw new Error("student number match unavailable");
      return data;
    },
  })(request);
}
