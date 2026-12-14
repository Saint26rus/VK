-- Empty private bucket for approved IPA files only. No object metadata is inserted manually.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('tapli-ipa-private','tapli-ipa-private',false,50000000,
  array['application/octet-stream','application/zip','application/x-itunes-ipa'])
on conflict (id) do nothing;
-- Restrictive guard survives any later broad permissive client policy.
create policy tapli_private_objects_server_only on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'tapli-ipa-private')
  with check (bucket_id <> 'tapli-ipa-private');
create policy tapli_private_bucket_server_only on storage.buckets
  as restrictive for all to anon, authenticated
  using (id <> 'tapli-ipa-private')
  with check (id <> 'tapli-ipa-private');
