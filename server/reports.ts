// Tabular reports, shared by CSV exports and the Google Sheets sync. Never includes entry tokens, backup codes or receipts.
import { q, PAYMENT_STATUS_LABEL } from './core';
import { stayRows } from './stays';
import { busRows } from './buses';

type Rows = (string | number | null)[][];
const d = (v: string | Date | null) => (v ? new Date(v).toISOString().replace('T', ' ').slice(0, 16) : '');

async function memberRows(isDemo: boolean) {
  return q(
    `select r.ref, r.team_name, r.status, r.payment_status, r.created_at, r.submitted_at, r.fee_expected,
            m.position, m.name, m.email, m.phone, m.college, m.branch, m.roll_no, m.year,
            p.utr, p.verified_amount, p.claimed_amount, p.decided_at, p.decided_by,
            ps.status as pass_status, ci.created_at as checked_in_at, ci.gate
       from hk_registrations r
       join hk_members m on m.registration_id = r.id
       left join lateral (select * from hk_payments x where x.registration_id = r.id and x.status <> 'superseded'
                           order by (x.status = 'approved') desc, x.created_at desc limit 1) p on true
       left join hk_passes ps on ps.member_id = m.id
       left join hk_checkins ci on ci.pass_id = ps.id and ci.reversed_at is null
      where r.is_demo = $1 and r.status <> 'draft'
      order by r.submitted_at nulls last, r.ref, m.position`,
    [isDemo],
  );
}

export async function buildReports(isDemo: boolean): Promise<Record<string, Rows>> {
  const members = await memberRows(isDemo);
  const all: Rows = [[
    'Registration ID', 'Participant', 'Role', 'Email', 'Phone', 'College', 'Branch', 'Roll number', 'Year', 'Team', 'Registered',
    'Registration status', 'Amount (Rs.)', 'Transaction ID', 'Payment status', 'Approved on', 'Approved by',
    'Entry pass', 'Attendance', 'Checked in at',
  ]];
  for (const m of members) {
    all.push([
      m.ref, m.name, m.position === 0 ? 'Leader' : 'Member', m.email, m.phone, m.college, m.branch, m.roll_no, m.year, m.team_name || '',
      d(m.submitted_at || m.created_at), m.status, m.verified_amount ?? m.fee_expected ?? '', m.utr || '',
      PAYMENT_STATUS_LABEL[m.payment_status] || m.payment_status, d(m.decided_at), m.payment_status === 'approved' ? m.decided_by || '' : '',
      m.pass_status || 'none', m.checked_in_at ? 'Checked in' : 'Not arrived', d(m.checked_in_at),
    ]);
  }

  const payments = await q(
    `select r.ref, r.team_name, l.name as leader, l.email, p.utr, p.expected_amount, p.claimed_amount, p.verified_amount,
            p.paid_on, p.created_at, p.status, p.decided_at, p.decided_by, p.reason, array_to_string(p.flags, ' ') as flags
       from hk_payments p join hk_registrations r on r.id = p.registration_id
       left join hk_members l on l.registration_id = r.id and l.position = 0
      where r.is_demo = $1 and p.status <> 'superseded' order by p.created_at`,
    [isDemo],
  );
  const payHeader = ['Registration ID', 'Team', 'Leader', 'Email', 'Transaction ID', 'Expected (Rs.)', 'Claimed (Rs.)', 'Verified (Rs.)', 'Paid on', 'Submitted', 'Status', 'Decided on', 'Decided by', 'Reason', 'Flags'];
  const payRow = (p: any) => [p.ref, p.team_name || '', p.leader || '', p.email || '', p.utr, p.expected_amount, p.claimed_amount, p.verified_amount ?? '', p.paid_on ? String(p.paid_on).slice(0, 10) : '', d(p.created_at), p.status, d(p.decided_at), p.decided_by || '', p.reason || '', p.flags || ''];
  const payTab = (pred: (p: any) => boolean): Rows => [payHeader, ...payments.filter(pred).map(payRow)];

  const teams = await q(
    `select r.ref, r.team_name, r.status, r.payment_status, r.fee_expected, count(m.*) as size,
            string_agg(m.name, ', ' order by m.position) as members, max(case when m.position = 0 then m.email end) as leader_email,
            max(case when m.position = 0 then m.college end) as college
       from hk_registrations r join hk_members m on m.registration_id = r.id
      where r.is_demo = $1 and r.status <> 'draft' group by r.id order by r.submitted_at`,
    [isDemo],
  );

  const revenue = await q(
    `select count(*) filter (where r.payment_status = 'approved') as approved_teams,
            coalesce(sum(p.verified_amount) filter (where p.status = 'approved'), 0) as verified,
            coalesce(sum(r.fee_expected) filter (where r.status in ('submitted','confirmed')), 0) as expected,
            count(*) filter (where p.status = 'refunded') as refunds
       from hk_registrations r left join hk_payments p on p.registration_id = r.id and p.status in ('approved','refunded')
      where r.is_demo = $1`,
    [isDemo],
  );
  const rv = revenue[0] || {};

  return {
    'All Registrations': all,
    'Approved Payments': payTab((p) => p.status === 'approved'),
    'Pending Payments': payTab((p) => ['pending', 'under_review', 'resubmit'].includes(p.status)),
    'Rejected Payments': payTab((p) => p.status === 'rejected'),
    Teams: [['Registration ID', 'Team', 'Size', 'Members', 'Leader email', 'College', 'Status', 'Payment', 'Fee (Rs.)'],
      ...teams.map((t) => [t.ref, t.team_name || '', Number(t.size), t.members, t.leader_email, t.college, t.status, PAYMENT_STATUS_LABEL[t.payment_status], t.fee_expected ?? ''])],
    'Entry Passes': [['Registration ID', 'Participant', 'Email', 'Team', 'Pass status', 'Checked in'],
      ...members.filter((m) => m.pass_status).map((m) => [m.ref, m.name, m.email, m.team_name || '', m.pass_status, m.checked_in_at ? 'Yes' : 'No'])],
    Attendance: [['Registration ID', 'Participant', 'Team', 'College', 'Status', 'Checked in at', 'Gate'],
      ...members.filter((m) => m.pass_status === 'active').map((m) => [m.ref, m.name, m.team_name || '', m.college, m.checked_in_at ? 'Checked in' : 'Not arrived', d(m.checked_in_at), m.gate || ''])],
    Accommodation: await stayRows(isDemo),
    Buses: await busRows(isDemo),
    'Revenue Summary': [['Metric', 'Value'], ['Approved registrations', Number(rv.approved_teams || 0)], ['Verified revenue (Rs.)', Number(rv.verified || 0)],
      ['Expected revenue (Rs.)', Number(rv.expected || 0)], ['Refunded payments', Number(rv.refunds || 0)], ['Generated at (UTC)', d(new Date())]],
  };
}

export const toCsv = (rows: Rows) =>
  '﻿' + rows.map((r) => r.map((v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',')).join('\r\n');
