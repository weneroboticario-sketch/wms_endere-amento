-- Applied and verified in Supabase production on 2026-12-04.
-- Prevent unauthenticated execution of privileged role/warehouse helpers.
-- Preserve authenticated access and public wms_resolve_login_email login contract.
REVOKE EXECUTE ON FUNCTION public.wms_perfil() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.wms_estoque() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.wms_perfil() TO authenticated;
GRANT EXECUTE ON FUNCTION public.wms_estoque() TO authenticated;
