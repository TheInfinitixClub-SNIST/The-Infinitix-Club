-- Optional college roll number per member. Additive only; existing rows get ''.
alter table hk_members add column if not exists roll_no text not null default '';
