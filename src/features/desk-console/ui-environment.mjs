const productionHost = 'slnjqlzzhewblvttiidk.supabase.co';

// A Preview staff page uses its browser project's RPC. Refuse the ambient
// production project even if someone enables the page flag by itself.
export function deskUiCompatible(env) {
  try {
    const primary = new URL(env.NEXT_PUBLIC_SUPABASE_URL || env.VITE_SUPABASE_URL);
    if (primary.href !== primary.origin + '/' || primary.username || primary.password) return false;
    const canonical = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/u.test(primary.origin);
    if (env.VERCEL_ENV === 'production') return canonical && primary.hostname === productionHost;
    if (new URL(env.TIPS_DESK_PREVIEW_SUPABASE_URL).href !== primary.href) return false;
    const local = !env.VERCEL_ENV && !env.VERCEL && primary.protocol === 'http:'
      && ['127.0.0.1', 'localhost'].includes(primary.hostname);
    return local || (canonical && primary.hostname !== productionHost);
  } catch {
    return false;
  }
}
