update public.app_secrets
   set hash = extensions.crypt('NEW-CODE', extensions.gen_salt('bf')), updated_at = now()
 where key = 'delete_code';