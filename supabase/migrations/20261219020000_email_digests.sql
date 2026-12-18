-- "Email me digests": finished digest runs are emailed to the person's address when this is on.
alter table profiles add column email_digests boolean not null default false;
grant update (email_digests) on profiles to authenticated;
