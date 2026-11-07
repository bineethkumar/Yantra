-- ============================================================================
-- 0005 · private file storage and default data for a new company
-- ============================================================================

-- One private bucket per company project. Nothing is public; files are served
-- through short-lived signed URLs created by the server after a permission check.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('company-files', 'company-files', false, 52428800,
        array['application/pdf','image/png','image/jpeg','image/webp','image/heic','text/csv',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])
on conflict (id) do nothing;

drop policy if exists files_read on storage.objects;
create policy files_read on storage.objects for select to authenticated
  using (bucket_id = 'company-files' and public.mfa_satisfied()
         and (public.has_permission('documents','view') or owner = auth.uid()));
drop policy if exists files_write on storage.objects;
create policy files_write on storage.objects for insert to authenticated
  with check (bucket_id = 'company-files' and public.mfa_satisfied());

-- Default roles from @yantra/core ROLE_TEMPLATES (kept in sync by a test).
insert into public.roles(key, name, levels, flags, require_mfa, is_system) values
 ('owner','Owner','{"bids":"admin","estimates":"admin","jobs":"admin","change_orders":"admin","submittals":"admin","billing":"admin","invoices":"admin","payments":"admin","materials":"admin","inventory":"admin","production":"admin","deliveries":"admin","daily_reports":"admin","time":"admin","time_off":"admin","chat":"admin","documents":"admin","assignments":"admin","incidents":"admin","settings":"admin","users":"admin","audit":"admin"}','{"see_costs":true,"see_all_time":true,"run_payroll":true,"manage_branding":true}',true,true),
 ('admin','Admin','{"bids":"admin","estimates":"admin","jobs":"admin","change_orders":"admin","submittals":"admin","billing":"admin","invoices":"admin","payments":"admin","materials":"admin","inventory":"admin","production":"admin","deliveries":"admin","daily_reports":"admin","time":"admin","time_off":"admin","chat":"admin","documents":"admin","assignments":"admin","incidents":"admin","settings":"admin","users":"admin","audit":"admin"}','{"see_costs":true,"see_all_time":true,"run_payroll":true,"manage_branding":true}',true,true),
 ('estimator','Estimator','{"bids":"edit","estimates":"edit","jobs":"view","change_orders":"edit","submittals":"view","chat":"edit","documents":"edit","time":"edit","time_off":"edit","assignments":"edit"}','{"see_costs":true}',true,true),
 ('project_manager','Project manager','{"bids":"view","estimates":"view","jobs":"edit","change_orders":"approve","submittals":"approve","billing":"edit","invoices":"edit","materials":"approve","production":"edit","deliveries":"edit","daily_reports":"approve","time":"view","time_off":"edit","chat":"edit","documents":"edit","assignments":"edit","incidents":"edit"}','{"see_costs":true}',true,true),
 ('office_accounting','Office accounting','{"jobs":"view","billing":"approve","invoices":"approve","payments":"approve","time":"approve","time_off":"approve","chat":"edit","documents":"edit"}','{"see_costs":true,"see_all_time":true,"run_payroll":true}',true,true),
 ('shop','Shop employee','{"jobs":"view","production":"view","materials":"edit","inventory":"edit","time":"edit","time_off":"edit","chat":"edit","daily_reports":"view"}','{}',false,true),
 ('install_crew','Install crew','{"jobs":"view","materials":"edit","deliveries":"view","daily_reports":"edit","time":"edit","time_off":"edit","chat":"edit","incidents":"edit"}','{}',false,true)
on conflict (key) do nothing;

insert into public.workflow_stages(record_type, key, label, position, color) values
 ('bids','invited','Invited',1,'#8A929E'),('bids','bidding','Bidding',2,'#2B4C7E'),('bids','submitted','Submitted',3,'#6B5B95'),('bids','awarded','Awarded',4,'#1E7A46'),('bids','lost','Lost',5,'#8A929E'),
 ('jobs','planning','Planning',1,'#8A929E'),('jobs','in_production','In production',2,'#2B4C7E'),('jobs','fabrication_done','Fabrication done',3,'#2B4C7E'),('jobs','installing','Installing',4,'#9A5B00'),('jobs','punch_list','Punch list',5,'#9A5B00'),('jobs','closed','Closed',6,'#1E7A46')
on conflict do nothing;
