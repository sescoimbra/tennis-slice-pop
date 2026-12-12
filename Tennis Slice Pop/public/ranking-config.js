// Public browser credentials only. No service-role key or Google client secret.
window.TennisSlicePopFriendsConfig = Object.freeze({
  FRIENDS_ENABLED: true,
  pendingInviteMs: 7 * 24 * 60 * 60 * 1000,
});
window.TennisSlicePopAuthConfig = Object.freeze({
  url: 'https://pmeqgwowhgdeumedfgpj.supabase.co',
  publishableKey: 'sb_publishable_uroIPp1r0DxYoTwLJLF_Dg_CQOKQkBy',
  rankingEnabled: true,
});
window.TennisSlicePopRankingAdapter = window.TennisSlicePopAuth.createAdapter(
  window.TennisSlicePopSupabase.createClient,
  window.TennisSlicePopAuthConfig,
);
