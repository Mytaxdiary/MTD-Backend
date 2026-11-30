-- Outreach CRM tables (same DB as mtd-api).
-- Prefer TypeORM migration: 1782300000000-AddOutreachCrmTables.ts
-- This file is readable source / manual apply fallback.
--
-- Task 15: template bodies copied from playbook/MTD_Outreach_Handbook.md (v1.2).
-- Booking link locked: https://cal.com/mtd-mytaxdiary/15min. [Trial link] still a placeholder.
-- Apply: mysql -u USER -p DB_NAME < src/database/sql/outreach_002_seed_sequences_templates.sql

-- Seed data

-- Operator placeholder (change password hash in task 7)
INSERT INTO outreach_crm_users (id, email, display_name, role, is_active, password_hash)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'joe@example.com', 'Joe', 'operator', 1, NULL),
  ('22222222-2222-2222-2222-222222222222', 'farhan@example.com', 'Farhan', 'owner', 1, NULL)
ON DUPLICATE KEY UPDATE display_name = VALUES(display_name);

INSERT INTO outreach_sequences (id, code, name, channel, audience_rule, entry_condition, exit_conditions, is_active)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'cold_e', 'Cold email E1-E4', 'email',
   'Named or generic contacts ready for cold email', 'status=ready AND pecr_lane=A',
   'reply, unsubscribe, bounce, sequence end day 12+', 1),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'trial_s', 'Trial stall S1-S3', 'email',
   'Trial signups', 'trial_signup', 'activation, reply, S3 quiet', 1),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'reply', 'Reply templates R*', 'email',
   'Inbound replies', 'manual', 'n/a', 1),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa4', 'demo', 'Demo D1-D3', 'email',
   'Booked demos', 'demo_booked', 'n/a', 1),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa5', 'linkedin', 'LinkedIn LI1-LI3', 'linkedin',
   'LinkedIn prospects', 'manual', 'n/a', 1)
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- Full handbook templates (subjects + bodies)
INSERT INTO outreach_templates (id, handbook_code, version, name, channel, subject, body, link_asset, merge_fields_json, author)
VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe1', 'E1', '1.3', 'E1 First contact', 'email',
   'what if you could see every client''s MTD position in one place?',
   '{{salutation}}

Right now, knowing who has submitted and who has not often means checking, chasing, and hoping nothing slips. Most practices we speak to feel that pressure growing as Making Tax Digital rolls on.

What if you could see every client''s MTD position in one place, without building that picture by hand each week?

That is what My Tax Diary does. It reads directly from HMRC so you can see who has submitted, what is owed, and when. Automatic chasers help so you are not sending every reminder yourself. Clients can also use a simple portal to see what they owe.

We do not make submissions to HMRC. Your existing software does that. We help you stay on top of your clients and your internal workflows.

Would that change how you monitor your book?

If you are curious, let us show you how My Tax Diary can help.

Joe',
   'none', JSON_ARRAY('salutation'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe2', 'E2', '1.3', 'E2 Demo offer', 'email',
   'Re: what if you could see every client''s MTD position in one place?',
   '{{salutation}}

Quick follow up on my note from a couple of days ago.

The fastest way to see whether My Tax Diary fits your practice is fifteen minutes on a screen share. I show you the agent dashboard with submission status, liabilities and due dates, and you tell me if it would change how you keep on top of MTD.

No preparation needed on your side.

Would a short call this week or next work for you?

Joe',
   'booking', JSON_ARRAY('salutation'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe3', 'E3', '1.3', 'E3 Second demo angle', 'email',
   'Re: what if you could see every client''s MTD position in one place?',
   '{{salutation}}

One more thought on this.

The practices getting the most from My Tax Diary are not always the biggest ones. They are the ones where a partner was still chasing statuses and reminders personally and had run out of evenings.

If that sounds familiar, a fifteen minute demo will tell you quickly whether it fits. If it does not sound familiar, ignore this and I will not take it personally.

Shall I send over a couple of times?

Joe',
   'none', JSON_ARRAY('salutation'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe4', 'E4', '1.3', 'E4 Close file', 'email',
   'closing the file',
   '{{salutation}}

I will stop here.

If keeping every client visible for MTD becomes a priority later, reply to any of these emails and I will pick it up straight away.

If you would rather not hear from us again, reply "remove" and I will take you off the list for good.

Joe',
   'none', JSON_ARRAY('salutation'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs1', 'S1', '1.3', 'S1 HMRC not connected', 'email',
   'nothing connected yet?',
   'Hi [First name],

Your My Tax Diary account is open but HMRC is not connected yet, so it has not had the chance to show you a live client picture.

Usually that is one of two things. Either agent authorisation needs a bit more time, or you would rather see it on a walkthrough before connecting a live firm.

Both are easy. I can walk you through the dashboard in fifteen minutes. No client data needed if you prefer a guided look first.

Shall I send over some times?

Joe',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs2', 'S2', '1.3', 'S2 No clients added', 'email',
   'HMRC is in, the client book is not',
   'Hi [First name],

HMRC is connected, which is the hard part done. No clients added yet though, and the first ones are always the slowest.

Fifteen minutes on a call and I will walk you through adding a client and reading submission status and liabilities with you.

Which day suits you?

Joe',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs3', 'S3', '1.3', 'S3 Close empty account', 'email',
   'shall I close the account?',
   'Hi [First name],

No pressure either way, but I do not want to leave an account sitting empty.

If the timing is wrong, say so and I will park it. If it is a question of getting set up, fifteen minutes on a call sorts it.

If I do not hear back I will assume the timing is wrong.

Joe',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr1', 'R1', '1.3', 'R1 Interested', 'email', NULL,
   'Hi [First name],

Thanks, glad it was useful.

The easiest next step is fifteen minutes on a screen share. I show you My Tax Diary on the agent dashboard and you can ask anything.

Pick any time that suits you here: https://cal.com/mtd-mytaxdiary/15min

If none of those work, tell me a time and I will fit around it.

Joe',
   'booking', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr2', 'R2', '1.3', 'R2 Send information', 'email', NULL,
   'Hi [First name],

Happy to. The honest answer is that a page of features will not tell you much, so I have kept it short.

My Tax Diary reads from HMRC so you can see who has submitted, what each client owes and when, and run automatic chasers. There is also a client portal so clients can see what they owe without chasing you for updates. We do not file to HMRC for you. Your existing software does that. We help you monitor the book.

The quickest way to judge it is to see it. Fifteen minutes, here: https://cal.com/mtd-mytaxdiary/15min

Or the free trial, seven days, no card needed: [Trial link]

Joe',
   'both', JSON_ARRAY('First name', 'Trial link'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr3', 'R3', '1.3', 'R3 No / remove', 'email', NULL,
   'Hi [First name],

Understood, and thank you for telling me. I have removed you from our list and you will not hear from us again.

Joe',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr4', 'R4', '1.3', 'R4 Already use another approach', 'email', NULL,
   'Hi [First name],

Fair enough, [Tool name] is a good approach.

One thing worth checking: does it show you a live HMRC-backed picture of who has submitted and what is owed across the book, with chasers and a client view, or does it mainly help you file and leave monitoring to checklists and manual follow-ups? Most submission tools do the filing part well and the monitoring part less so.

If yours does both, you are sorted and I will leave you be. If it does not, fifteen minutes would show you the difference: https://cal.com/mtd-mytaxdiary/15min

Joe',
   'booking', JSON_ARRAY('First name', 'Tool name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr5', 'R5', '1.3', 'R5 Price', 'email', NULL,
   'Hi [First name],

Good question. It depends on how many billable clients you have on the platform.

The base is £50 a month for up to 50 clients. Extra clients start at 90p each and step down by 10p for every further band of 50, down to a floor of 50p. All firms get the full product. Prices are in pounds sterling.

The free trial is seven days with no card needed, so you can see it on your own firm before deciding: [Trial link]

Happy to talk it through on a call if that is easier: https://cal.com/mtd-mytaxdiary/15min

Joe',
   'both', JSON_ARRAY('First name', 'Trial link'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr6', 'R6', '1.3', 'R6 Wrong person', 'email', NULL,
   'Hi [First name],

Thank you, that is helpful. I will drop [Referred name] a note.

Joe',
   'none', JSON_ARRAY('First name', 'Referred name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbr6b', 'R6b', '1.3', 'R6b Referral intro', 'email',
   'what if you could see every client''s MTD position in one place?',
   'Hi [Referred first name],

[Referrer first name] at [Company] suggested you were the right person for this.

Short version: right now, knowing who has submitted and what is owed often means checking and chasing by hand. My Tax Diary reads from HMRC so you can see every client''s MTD position in one place. We do not file for you. We help you monitor.

Fifteen minutes on a screen share is the fastest way to see if it fits: https://cal.com/mtd-mytaxdiary/15min

Joe',
   'booking',
   JSON_ARRAY('Referred first name', 'Referrer first name', 'Company'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr7', 'R7', '1.3', 'R7 Escalate', 'email', NULL,
   'Hi [First name],

Good question. I want to give you a proper answer rather than a quick one, so let me check and come back to you by [day].

Joe',
   'none', JSON_ARRAY('First name', 'day'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr8', 'R8', '1.3', 'R8 Phone call', 'email', NULL,
   'Hi [First name],

Of course. Pick a time that suits you here and it will come through as a call rather than a video: https://cal.com/mtd-mytaxdiary/15min

If you would rather just give me a time, reply with it and I will call you then.

Joe',
   'booking', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbr9', 'R9', '1.3', 'R9 Not now', 'email', NULL,
   'Hi [First name],

No problem at all. I will leave it until [Month] and drop you a line then.

If anything changes before that, reply here and I will pick it up.

Joe',
   'none', JSON_ARRAY('First name', 'Month'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbd1', 'D1', '1.3', 'D1 Demo confirm', 'email', NULL,
   'Hi [First name],

Confirmed for [day] at [time]. I will send a calendar invite with the video link.

Nothing to prepare. If you already have a My Tax Diary login, have that ready, but a guided walkthrough works fine too.

Joe',
   'none', JSON_ARRAY('First name', 'day', 'time'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbd2', 'D2', '1.3', 'D2 Missed demo', 'email', NULL,
   'Hi [First name],

We missed each other at [time] today. No problem, these things happen.

Pick another time that suits here: https://cal.com/mtd-mytaxdiary/15min

Joe',
   'booking', JSON_ARRAY('First name', 'time'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbd3', 'D3', '1.3', 'D3 After demo', 'email', NULL,
   'Hi [First name],

Thanks for your time today.

The trial is live here, seven days, no card: [Trial link]

Connect HMRC and add a client and you will see statuses on live data. If anything is unclear, reply here and I will sort it.

Joe',
   'trial', JSON_ARRAY('First name', 'Trial link'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbli1', 'LI1', '1.3', 'LI1 Connection note', 'linkedin', NULL,
   'Hi [First name], I work on MTD monitoring software for accounting practices and I am trying to understand how firms like yours keep on top of client submissions and liabilities. Not pitching, just connecting with people in the field.',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbli2', 'LI2', '1.3', 'LI2 After accept', 'linkedin', NULL,
   'Thanks for connecting, [First name]. I sent a short email about seeing every client''s MTD position in one place. If LinkedIn is easier, happy to chat here instead. No pressure either way.',
   'none', JSON_ARRAY('First name'), 'handbook'),

  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbli3', 'LI3', '1.3', 'LI3 Interested book', 'linkedin', NULL,
   'Great. The easiest next step is fifteen minutes on a screen share so you can see the agent dashboard. Pick a time here: https://cal.com/mtd-mytaxdiary/15min',
   'booking', JSON_ARRAY(), 'handbook')
ON DUPLICATE KEY UPDATE
  version = VALUES(version),
  name = VALUES(name),
  subject = VALUES(subject),
  body = VALUES(body),
  link_asset = VALUES(link_asset),
  merge_fields_json = VALUES(merge_fields_json),
  author = VALUES(author);

-- Cold sequence steps: day 0 / 2 / 7 / 12 (MTD handbook, not Dash 0/5/11)
INSERT INTO outreach_sequence_steps (
  id, sequence_id, step_number, day_offset, trigger_event, template_id, channel, requires_link, executor
) VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccc01', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 1, 0, NULL,
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe1', 'email', 0, 'instantly'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc02', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 2, 2, NULL,
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe2', 'email', 1, 'instantly'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc03', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 3, 7, NULL,
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe3', 'email', 0, 'instantly'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc04', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 4, 12, NULL,
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbe4', 'email', 0, 'instantly'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc11', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 1, NULL, 'trial_signup',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs1', 'email', 0, 'person'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc12', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 2, NULL, 'hmrc_connected',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs2', 'email', 0, 'person'),
  ('cccccccc-cccc-cccc-cccc-cccccccccc13', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 3, NULL, 's1_or_s2_no_reply',
   'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbs3', 'email', 0, 'person')
ON DUPLICATE KEY UPDATE template_id = VALUES(template_id);

INSERT INTO outreach_rule_configs (id, rule_group, rule_code, title, config_json, is_active) VALUES
  ('dddddddd-dddd-dddd-dddd-dddddddddd01', 'global_send', 'G1', 'Send window',
   JSON_OBJECT('days', JSON_ARRAY('Mon','Tue','Wed','Thu'), 'start', '08:00', 'end', '16:00', 'tz', 'Europe/London'), 1),
  ('dddddddd-dddd-dddd-dddd-dddddddddd02', 'global_send', 'G2', 'Daily volume cap',
   JSON_OBJECT('max_per_mailbox_per_day', 30), 1),
  ('dddddddd-dddd-dddd-dddd-dddddddddd03', 'global_send', 'G5', 'Cross-channel cap',
   JSON_OBJECT('max_outbound_touches', 2, 'window_days', 7), 1),
  ('dddddddd-dddd-dddd-dddd-dddddddddd04', 'response', 'SLA_interested', 'Interested reply SLA',
   JSON_OBJECT('reply_within_working_hours', 4, 'template', 'R1'), 1),
  ('dddddddd-dddd-dddd-dddd-dddddddddd05', 're_outreach', 'R1_unresponsive', 'Unresponsive park',
   JSON_OBJECT('return_after_days', 90, 'cycle_cap_12m', 3), 1),
  ('dddddddd-dddd-dddd-dddd-dddddddddd06', 'compliance', 'K3', 'Suppression check',
   JSON_OBJECT('check_on_every_release', true), 1)
ON DUPLICATE KEY UPDATE title = VALUES(title);
