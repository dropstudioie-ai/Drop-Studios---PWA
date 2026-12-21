// deno test send-notifications/render.test.ts
import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

Deno.env.set('SITE_URL', 'https://app.example.ie');
const { render } = await import('./render.ts');

Deno.test('expiry reminder names the last valid day and classes left', () => {
  const m = render({ kind: 'membership_expiring', full_name: 'Niamh Byrne', payload: { plan_name: '5-Class Multi-Style', expires_at: '2026-11-21T00:00:00Z', classes_remaining: 2 } })!;
  assertEquals(m.subject, 'Your 5-Class Multi-Style expires soon');
  assertStringIncludes(m.text, 'Hi Niamh,');
  assertStringIncludes(m.text, 'Friday, 20 November');
  assertStringIncludes(m.text, '2 classes left');
  assertStringIncludes(m.text, 'https://app.example.ie/timetable');
});

Deno.test('class cancellation explains what happens to the class or ticket', () => {
  const base = { title: 'Heels', starts_at: '2026-11-03T19:00:00Z', reason: 'Instructor ill' };
  assertStringIncludes(render({ kind: 'class_cancelled', full_name: null, payload: { ...base, class_returned: true } })!.text, 'returned to your membership');
  assertStringIncludes(render({ kind: 'class_cancelled', full_name: null, payload: { ...base, ticket_refund: true } })!.text, 'refund your ticket');
  assertEquals(render({ kind: 'nope', full_name: null, payload: {} }), null);
});

Deno.test('teacher birthday alerts: day before and 10 minutes before', () => {
  const base = { member_name: 'Aoife Byrne', title: 'Heels', starts_at: '2026-11-09T20:00:00Z', turning: 30 };
  const before = render({ kind: 'member_birthday', full_name: 'Talita Lima', payload: { ...base, phase: 'day_before' } })!;
  assertEquals(before.subject, "🎂 Aoife's birthday is at your Heels class");
  assertStringIncludes(before.text, 'Hi Talita,');
  assertStringIncludes(before.text, 'Aoife Byrne (turning 30)');
  assertStringIncludes(before.text, 'Heels class on Monday, 9 November at 20:00, and it\'s their birthday that day');
  const soon = render({ kind: 'member_birthday', full_name: 'Talita Lima', payload: { ...base, phase: 'ten_min' } })!;
  assertEquals(soon.subject, "🎂 Aoife's birthday: Heels starts in 10 minutes");
  assertStringIncludes(soon.text, 'class at 20:00');
  assertEquals(soon.url, '/teach');
});

Deno.test('admin alerts for instructor birthdays: a week before and on the day', () => {
  const base = { instructor_name: 'Vini Martins', birthday: '2026-11-16', turning: 31 };
  const week = render({ kind: 'instructor_birthday', full_name: 'Jorge dos Santos', payload: { ...base, phase: 'week_before' } })!;
  assertEquals(week.subject, "🎂 Vini Martins's birthday is in a week");
  assertStringIncludes(week.text, 'Hi Jorge,');
  assertStringIncludes(week.text, 'next Monday, 16 November (turning 31)');
  const today = render({ kind: 'instructor_birthday', full_name: 'Jorge dos Santos', payload: { ...base, phase: 'on_day' } })!;
  assertEquals(today.subject, "🎂 It's Vini Martins's birthday today");
  assertEquals(today.url, '/admin/instructors');
});

Deno.test('admin is asked to review a payment made on a replaced checkout', () => {
  const m = render({ kind: 'payment_review', full_name: 'Jorge dos Santos', payload: { member_name: 'Anna Coutinho', plan_name: '3-Class Intro', amount_cents: 3500, user_id: 'u1' } })!;
  assertEquals(m.subject, 'Payment to review: Anna Coutinho paid an old checkout');
  assertStringIncludes(m.text, '€35.00 for 3-Class Intro');
  assertEquals(m.url, '/admin/customers?user=u1');
});

Deno.test('monthly membership messages: failed payment, next payment, ending and reward', () => {
  const failed = render({ kind: 'subscription_payment_failed', full_name: 'Aoife Byrne', payload: { plan_name: 'Committed', price_cents: 7900 } })!;
  assertEquals(failed.subject, "We couldn't take your Committed payment");
  assertStringIncludes(failed.text, '€79.00');
  const next = render({ kind: 'subscription_renewing', full_name: 'Aoife Byrne', payload: { plan_name: 'All In', price_cents: 9900, class_count: 12, on: '2027-02-10', month: 2, of: 3 } })!;
  assertEquals(next.subject, 'Your next All In payment is on Wednesday, 10 February');
  assertStringIncludes(next.text, 'at least 72 hours before Wednesday, 10 February');
  const ending = render({ kind: 'subscription_ending', full_name: 'Aoife Byrne', payload: { plan_name: 'All In', on: '2027-02-10', reward: true } })!;
  assertStringIncludes(ending.text, '3 free classes');
  const reward = render({ kind: 'loyalty_reward', full_name: 'Aoife Byrne', payload: { classes: 3, days: 7 } })!;
  assertEquals(reward.subject, "Aoife, you've found your rhythm! 💃");
  assertStringIncludes(reward.text, "To celebrate 3 months dancing at Drop, we've added 3 free classes to your account. Book any class you like in the next 7 days. Enjoy!");
  assertEquals(reward.url, '/timetable');
});

Deno.test('test message for checking delivery', () => {
  const m = render({ kind: 'test_message', full_name: 'Jorge dos Santos', payload: {} })!;
  assertEquals(m.subject, 'Drop Studios: notifications are working ✅');
  assertStringIncludes(m.text, 'Hi Jorge,');
});

Deno.test('payment receipt: plan, month, amount, next payment, business name', () => {
  const m = render({ kind: 'payment_receipt', full_name: 'Aoife Byrne', payload: {
    receipt_no: 'AB12CD34EF', plan_name: 'Committed', amount_cents: 7900, currency: 'EUR', paid_at: '2026-11-12T10:00:00Z',
    provider: 'square', classes: 8, month: 1, of: 3, next_billing_on: '2026-12-12' } })!;
  assertEquals(m.subject, 'Your Drop Studios receipt: Committed, €79.00');
  assertStringIncludes(m.text, 'Membership: Committed (payment 1 of 3)');
  assertStringIncludes(m.text, 'Your next payment of €79.00 is on Saturday, 12 December.');
  assertStringIncludes(m.text, 'Drop Studios Limited');
  const intro = render({ kind: 'payment_receipt', full_name: 'Aoife Byrne', payload: {
    receipt_no: 'X', plan_name: '3-Class Intro Offer', amount_cents: 3500, currency: 'EUR', paid_at: '2026-11-12T10:00:00Z', provider: 'manual', classes: 3 } })!;
  assertStringIncludes(intro.text, 'Paid by: at the studio');
  assertEquals(intro.text.includes('next payment'), false);
});

Deno.test('class changed: new time and instructor', () => {
  const m = render({ kind: 'class_changed', full_name: 'Aoife Byrne', payload: {
    title: 'Heels', old_title: 'Heels', starts_at: '2026-11-12T19:00:00Z', old_starts_at: '2026-11-12T18:30:00Z',
    time_changed: true, instructor_changed: true, instructor: 'Vini Martins', old_instructor: 'Talita Lima', note: 'Sorry!' } })!;
  assertEquals(m.subject, 'Change to your class: Heels, Thursday, 12 November at 19:00');
  assertStringIncludes(m.text, 'New time: Thursday, 12 November at 19:00 (was Thursday, 12 November at 18:30)');
  assertStringIncludes(m.text, 'New instructor: Vini Martins (was Talita Lima)');
  assertStringIncludes(m.text, 'Sorry!');
});

Deno.test('event details always say the dress code is optional', () => {
  const payload = { title: 'All Black FitDance', kind: 'special_class', instructor: 'Jorginho', starts_at: '2026-11-27T18:30:00Z', dress_code: 'All black', session_id: 's1', description: 'Our darkest class yet.' };
  for (const kind of ['event_announced', 'event_details', 'event_reminder']) {
    const m = render({ kind, full_name: 'Aoife Byrne', payload })!;
    assertStringIncludes(m.text, 'What to wear: All black');
    assertStringIncludes(m.text, 'encouraged, never required');
    assertEquals(m.url, '/timetable?class=s1');
  }
  const ws = render({ kind: 'event_announced', full_name: null, payload: { ...payload, kind: 'workshop', price_cents: 2500, member_price_cents: 2000, dress_code: null } })!;
  assertStringIncludes(ws.text, '€25.00 (members €20.00)');
  assertEquals(ws.text.includes('What to wear'), false);
});

Deno.test('the monthly prompt lists next month\'s dates', () => {
  const m = render({ kind: 'event_prompt', full_name: 'Talita Lima', payload: { month: '2027-03-01', themes: [
    { name: "St Patrick's Day", emoji: '☘️', on: '2027-03-17', ideas: 'Wear green' }, { name: 'Pride Month', emoji: '🏳️‍🌈', on: null }] } })!;
  assertStringIncludes(m.subject, 'March is coming');
  assertStringIncludes(m.text, "☘️ St Patrick's Day (Wed, 17 Mar)");
  assertStringIncludes(m.text, 'Pride Month (all month)');
  assertEquals(m.url, '/teach/events');
});

Deno.test('moved events tell each group what it means for them', () => {
  const payload = { title: 'Christmas Heels', instructor: 'Talita', starts_at: '2026-12-20T15:00:00Z', old_starts_at: '2026-12-19T15:00:00Z', session_id: 's9', old_class_title: 'Heels' };
  assertStringIncludes(render({ kind: 'event_rescheduled', full_name: null, payload: { ...payload, audience: 'ticket' } })!.text, 'refund your ticket');
  assertStringIncludes(render({ kind: 'event_rescheduled', full_name: null, payload: { ...payload, audience: 'old_class' } })!.text, 'now runs as a normal class');
  assertStringIncludes(render({ kind: 'event_rescheduled', full_name: null, payload: { ...payload, audience: 'told' } })!.subject, 'New date');
  assertStringIncludes(render({ kind: 'event_staff_change', full_name: null, payload: { ...payload, action: 'cancelled', reason: 'Injured', refunds: 3 } })!.text, '3 tickets need a refund');
});

Deno.test('membership cancelled by the studio', () => {
  const m = render({ kind: 'membership_cancelled', full_name: 'Aoife Byrne', payload: { plan_name: '3-Class Intro', reason: 'Moving abroad', bookings_cancelled: 2 } })!;
  assertEquals(m.subject, 'Your 3-Class Intro has been cancelled');
  assertStringIncludes(m.text, '2 upcoming bookings have been cancelled');
});

Deno.test('feedback request links to the feedback page', () => {
  const m = render({ kind: 'feedback_request', full_name: 'Aoife Byrne', payload: { feedback_id: 'f1', title: 'Heels', starts_at: '2026-11-20T19:00:00Z', instructor: 'Talita', reason: 'first_in_style' } })!;
  assertEquals(m.url, '/feedback/f1');
  assertStringIncludes(m.subject, 'How was Heels');
  assertStringIncludes(m.text, 'first class in this style');
  assertStringIncludes(m.text, 'not your name');
});

Deno.test('members get the instructor birthday a week before and on the day', () => {
  const base = { instructor_name: 'Talita', title: 'Heels', starts_at: '2026-11-20T19:00:00Z' };
  const week = render({ kind: 'instructor_birthday_member', full_name: 'Aoife', payload: { ...base, phase: 'week_before', birthday: '2026-11-21' } })!;
  assertStringIncludes(week.subject, 'coming up');
  assertStringIncludes(week.text, '21 November');
  const today = render({ kind: 'instructor_birthday_member', full_name: 'Aoife', payload: { ...base, phase: 'on_day', birthday: '2026-11-20' } })!;
  assertStringIncludes(today.subject, "birthday today");
});

Deno.test('instructors are asked to write their bio and class details', () => {
  const m = render({ kind: 'instructor_profile_request', full_name: 'Talita Lima', payload: { styles: 'Heels' } })!;
  assertEquals(m.url, '/teach/profile');
  assertStringIncludes(m.text, 'Hi Talita,');
  assertStringIncludes(m.text, 'your Heels class');
  assertStringIncludes(m.text, 'what to wear');
});

Deno.test('Thamires alerts point admins to her page', () => {
  const d = render({ kind: 'assistant_draft', full_name: 'Jorge', payload: { username: 'dancer1', preview: 'Is there heels today?', needs_human: true } })!;
  assertStringIncludes(d.subject, 'needs you');
  assertEquals(d.url, '/admin/thamires');
  assertStringIncludes(render({ kind: 'assistant_tag', full_name: null, payload: { username: 'x', kind: 'story' } })!.text, 'reshare');
  assertStringIncludes(render({ kind: 'assistant_story', full_name: null, payload: { classes: 3 } })!.subject, '3 classes');
});

Deno.test('Thamires asks the owner about new questions and sends a daily report', () => {
  const g = render({ kind: 'assistant_guidance', full_name: 'Jorge', payload: { username: 'joao', question: 'Can I bring my dog to class?', asked: 'posso levar meu cachorro?', holding_sent: true } })!;
  assertStringIncludes(g.subject, 'needs your guidance');
  assertStringIncludes(g.text, 'checking with the team');
  assertStringIncludes(g.text, 'remember it');
  assertEquals(g.url, '/admin/thamires');
  const r = render({ kind: 'assistant_report', full_name: 'Jorge', payload: { date: '2026-11-14', messages_in: 12, people: 5, new_people: 2, replies_sent: 9, auto_sent: 6, waiting: 1, open_questions: 1, tags: 2,
    summary: 'Mostly heels questions.', themes: [{ theme: 'Heels beginners', count: 4 }], new_questions: [{ question: 'Can I bring my dog?', answered: false }], suggestions: ['Add parking info'] } })!;
  assertStringIncludes(r.subject, '5 conversations, 1 new question');
  assertStringIncludes(r.text, 'Heels beginners (4)');
  assertStringIncludes(r.text, 'Can I bring my dog? (waiting for your guidance)');
  assertStringIncludes(r.text, 'Add parking info');
  assertStringIncludes(render({ kind: 'assistant_report', full_name: null, payload: { date: '2026-11-14' } })!.text, 'quiet day');
});

Deno.test('Thamires: comment alerts and comments/reactions/Story numbers in the report', () => {
  assertStringIncludes(render({ kind: 'assistant_comment', full_name: null, payload: { username: 'ana', preview: 'Bad experience' } })!.subject, 'comment from @ana');
  assertStringIncludes(render({ kind: 'assistant_guidance', full_name: null, payload: { username: 'ana', question: 'Q', asked: 'q', where: 'comment' } })!.text, 'in a comment');
  const r = render({ kind: 'assistant_report', full_name: null, payload: { date: '2026-11-15', comments: 4, comments_replied: 3, comments_waiting: 1, reactions_week: 7, last_story: { date: '2026-11-14', reach: 210, replies: 2 } } })!;
  assertStringIncludes(r.text, '4 comments on Drop’s posts, 3 replied, 1 waiting for you');
  assertStringIncludes(r.text, 'reacted to 7');
  assertStringIncludes(r.text, '210 people reached, 2 replies');
});

Deno.test('private plan invitation', () => {
  const m = render({ kind: 'plan_invitation', full_name: 'Rachel Hersee', payload: { plan_name: 'UNLIMITED', summary: 'Unlimited classes, every style', price: '€150', months: 3 } })!;
  assertStringIncludes(m.subject, "You're invited: UNLIMITED");
  assertStringIncludes(m.text, '€150 a month, renews monthly for 3 months');
  assertStringIncludes(m.text, '/memberships');
  assertEquals(m.url, '/memberships');
});

Deno.test('gift card emails: buyer, friend (with message and redeem link) and redeemed', () => {
  const b = render({ kind: 'gift_card_bought', full_name: 'Jorge', payload: { gift_card_id: 'g1', code: 'DROP-AB12-CD34', plan_name: 'Committed · 1 month (gift)', recipient_name: 'Ana', recipient_email: 'ana@example.com', send_on: '2026-12-24', expires_at: '2031-11-17T10:00:00Z' } })!;
  assertStringIncludes(b.subject, 'gift card for Ana');
  assertStringIncludes(b.text, 'DROP-AB12-CD34');
  assertStringIncludes(b.text, 'on Thursday, 24 December');
  assertStringIncludes(b.text, '/gift/card/g1');
  const f = render({ kind: 'gift_card_received', full_name: 'Jorge', payload: { code: 'DROP-AB12-CD34', plan_name: 'Committed · 1 month (gift)', from_name: 'Jorge Luiz', message: 'Happy birthday!', recipient_name: 'Ana Silva', expires_at: '2031-11-17T10:00:00Z' } })!;
  assertStringIncludes(f.subject, 'Jorge Luiz sent you a dance gift');
  assertStringIncludes(f.text, 'Hi Ana,');
  assertStringIncludes(f.text, '“Happy birthday!”');
  assertStringIncludes(f.text, '/gift/redeem?code=DROP-AB12-CD34');
  assertStringIncludes(render({ kind: 'gift_card_redeemed', full_name: null, payload: { plan_name: 'Intro', recipient_name: 'Ana' } })!.subject, 'Ana has started using your gift');
});

Deno.test('promo posted email', () => {
  const m = render({ kind: 'assistant_promo', full_name: 'Jorge', payload: { title: 'App + gift cards', items: ['App promo', 'Gift card ad'], posts_done: 3, ends_on: '2026-12-31' } })!;
  assertStringIncludes(m.text, 'App promo, then Gift card ad');
  assertStringIncludes(m.text, 'post 3');
});

Deno.test('auto-posted Stories and weekly timetable emails', () => {
  assertStringIncludes(render({ kind: 'assistant_story', full_name: null, payload: { classes: 2, posted: true } })!.subject, 'are on Instagram (2 classes)');
  assertStringIncludes(render({ kind: 'assistant_story', full_name: null, payload: { classes: 2, failed: 'timeout' } })!.text, 'timeout');
  const w = render({ kind: 'assistant_week', full_name: null, payload: { week_start: '2026-11-23', classes: 11, specials: 1 } })!;
  assertStringIncludes(w.text, '11 classes, including 1 special event');
});

Deno.test('studio rental emails', () => {
  const base = { starts_at: '2026-12-06T16:00:00Z', ends_at: '2026-12-06T20:00:00Z', renter: 'Ana Silva', renter_email: 'ana@example.com', renter_phone: '0871234567', group_name: 'Zouk team', total_cents: 18000 };
  const req = render({ kind: 'rental_requested', full_name: 'Jorge', payload: { ...base, series: true, occurrences: 4, month_total_cents: 72000, reasons: ['first_time'] } })!;
  assertStringIncludes(req.subject, 'Zouk team, Sun, 6 Dec, 16:00–20:00');
  assertStringIncludes(req.text, 'first-time renter');
  assertStringIncludes(req.text, '€720.00');
  assertStringIncludes(render({ kind: 'rental_owner_reminder', full_name: null, payload: { ...base, when: 'in 2 hours' } })!.subject, 'in 2 hours');
  assertStringIncludes(render({ kind: 'rental_cancelled', full_name: null, payload: { ...base, refund_cents: 18000 } })!.text, 'refund of €180.00');
  const rep = render({ kind: 'rental_report', full_name: null, payload: { kind: 'weekly', upcoming: [{ ...base, who: 'Zouk team', party: false, status: 'confirmed' }], past_hours: 6, past_revenue_cents: 27000, new_requests: 2, pending_approval: 1, unpaid_next_month: 0 } })!;
  assertStringIncludes(rep.subject, 'Weekly studio rental report: 1 booked');
  assertStringIncludes(rep.text, '6.0 hours rented, €270.00 received');
});

Deno.test('the owner is asked to confirm next month’s regular hires', () => {
  const m = render({ kind: 'rental_blocks_confirm', full_name: 'Jorge', payload: { confirm_by: '2026-11-30', first_at: '2026-12-04T17:30:00Z', late: false, slots: [{ title: 'Kar ballet', day: 'Friday', from: '17:30', to: '19:30' }] } })!;
  assertStringIncludes(m.subject, 'regular hires stay in December');
  assertStringIncludes(m.text, 'by Monday, 30 November');
  assertStringIncludes(m.text, '• Kar ballet: Fridays 17:30–19:30');
  assertStringIncludes(render({ kind: 'rental_blocks_confirm', full_name: null, payload: { confirm_by: '2026-11-30', first_at: '2026-12-04T17:30:00Z', late: true, slots: [] } })!.subject, 'Still waiting');
});

Deno.test('rental confirmation carries the door code and house rules; owner hears about the DJ', () => {
  const base = { starts_at: '2026-12-06T16:00:00Z', ends_at: '2026-12-06T20:00:00Z', renter: 'Ana', paid_cents: 38500, occurrences: 1, dj_minutes: 120, marketing_weeks: 2 };
  const c = render({ kind: 'rental_confirmed', full_name: 'Ana', payload: { ...base, access_code: 'X123', house_rules: 'No food in the room.\nKeep the door closed.' } })!;
  assertStringIncludes(c.text, 'Front door code: X123');
  assertStringIncludes(c.text, '• No food in the room.');
  assertStringIncludes(c.text, 'DJ: 2 h');
  assertStringIncludes(render({ kind: 'rental_booked', full_name: null, payload: base })!.text, 'DJ for 2 hours');
  assertStringIncludes(render({ kind: 'rental_problem', full_name: null, payload: { class_skipped: 'Heels', starts_at: '2026-12-06T19:00:00Z', renter: 'Zouk team' } })!.text, 'wasn\'t added to the timetable');
});

Deno.test('Black Friday gift emails: bring a friend, collect at reception, free Intro gift', () => {
  const bought = render({ kind: 'gift_card_bought', full_name: 'Jorge', payload: { gift_card_id: 'g1', code: 'DROP-AB12-CD34', plan_name: 'Multi-Style · 1 month (gift)', expires_at: '2031-11-27T10:00:00Z', collect: true, friend_free: true } })!;
  assertStringIncludes(bought.text, 'ready to collect at reception');
  assertStringIncludes(bought.text, 'bring a friend free');
  const got = render({ kind: 'gift_card_received', full_name: null, payload: { code: 'DROP-AB12-CD34', plan_name: 'Multi-Style', expires_at: '2031-11-27T10:00:00Z', friend_free: true } })!;
  assertStringIncludes(got.text, 'bring a friend free to your first class');
  const bonus = render({ kind: 'gift_card_bonus', full_name: 'Jorge', payload: { gift_card_id: 'g2', code: 'DROP-ZZ12-YY34', plan_name: '3-Class Intro Offer (free gift)', expires_at: '2031-11-27T10:00:00Z' } })!;
  assertStringIncludes(bonus.subject, 'free Intro gift');
  assertStringIncludes(bonus.text, 'DROP-ZZ12-YY34');
});

Deno.test('cancelled paid class: member chooses a credit or a refund; the owner hears about refunds', () => {
  const m = render({ kind: 'ticket_choice', full_name: 'Magdalena', payload: { choice_id: 'c1', title: 'Hip Hop', starts_at: '2026-11-18T19:30:00Z', amount_cents: 1500, credit_days: 30, reason: 'Instructor ill' } })!;
  assertStringIncludes(m.subject, 'class credit or a refund');
  assertStringIncludes(m.text, 'next 30 days');
  assertStringIncludes(m.text, 'refund of €15.00');
  const o = render({ kind: 'ticket_refund_requested', full_name: 'Jorge', payload: { member: 'Magdalena', user_id: 'u1', title: 'Hip Hop', starts_at: '2026-11-18T19:30:00Z', amount_cents: 1500 } })!;
  assertStringIncludes(o.subject, 'Magdalena');
});

Deno.test('instructor holiday emails', () => {
  const r = render({ kind: 'time_off_requested', full_name: 'Jorge', payload: { instructor: 'Ana Souto', from: '2026-12-22', to: '2026-12-29', note: 'Going home', classes: 2 } })!;
  assertStringIncludes(r.subject, 'Ana Souto');
  assertStringIncludes(r.text, '2 of their classes');
  const d = render({ kind: 'time_off_decided', full_name: 'Ana', payload: { approved: true, from: '2026-12-22', to: '2026-12-22', note: null } })!;
  assertStringIncludes(d.subject, 'approved');
});

Deno.test('a personal message from the studio', () => {
  const m = render({ kind: 'studio_message', full_name: 'Alex Oliveira', payload: { subject: 'Your holiday dates', body: 'When are you off?', url: '/teach/profile' } })!;
  assertStringIncludes(m.text, 'Hi Alex,');
  assertStringIncludes(m.text, 'When are you off?');
});

Deno.test('attendance reminder to the instructor', () => {
  const r = render({ kind: 'attendance_reminder', full_name: 'Ana Souto', payload: { title: 'Hip Hop', unmarked: 3, stage: '15' } })!;
  assertStringIncludes(r.subject, 'Mark today’s Hip Hop attendance');
  assertStringIncludes(r.text, '3 people are still unmarked');
});

Deno.test('pack ending and win-back emails', () => {
  const used = render({ kind: 'pack_ending', full_name: 'Ana', payload: { plan_name: '3-Class Intro Offer', expires_at: '2026-12-01T10:00:00Z', classes_remaining: 0 } })!;
  assertStringIncludes(used.subject, 'keep the rhythm going');
  const soon = render({ kind: 'pack_ending', full_name: 'Ana', payload: { plan_name: '3-Class Intro Offer', expires_at: '2026-12-01T10:00:00Z', classes_remaining: 2 } })!;
  assertStringIncludes(soon.text, '2 classes to use');
  assertStringIncludes(render({ kind: 'winback', full_name: 'Ana', payload: {} })!.subject, 'We miss you');
});

Deno.test('rental approved email says one more step is needed; reminder says when it is released', () => {
  const base = { starts_at: '2026-12-12T15:30:00Z', ends_at: '2026-12-12T19:00:00Z', total_cents: 11750, pay_within_hours: 5, pay_by: '2026-12-01T18:00:00Z', occurrences: 1 };
  const a = render({ kind: 'rental_approved', payload: base, full_name: 'Liz Test' })!;
  assertStringIncludes(a.subject, 'pay to secure');
  assertStringIncludes(a.text, 'NOT confirmed yet');
  assertStringIncludes(a.text, '€117.50');
  assertStringIncludes(a.text, 'by Tue, 1 Dec, 18:00');
  const r = render({ kind: 'rental_pay_reminder', payload: base, full_name: 'Liz Test' })!;
  assertStringIncludes(r.subject, 'released at 18:00');
  assertStringIncludes(r.text, 'Pay by Tue, 1 Dec, 18:00');
});

Deno.test('intro finished: one-tap monthly plan links, then a follow-up the next day', () => {
  const plans = [{ code: 'multi-5', name: 'Multi-Style', price_cents: 5500, classes: 5, highlight: null }, { code: 'multi-8', name: 'Committed', price_cents: 7900, classes: 8, highlight: 'recommended' }];
  const a = render({ kind: 'intro_finished', payload: { plan_name: '3-Class Intro Offer', plans }, full_name: 'Ana Test' })!;
  assertStringIncludes(a.subject, 'intro classes are done');
  assertStringIncludes(a.text, '/checkout/multi-8');
  assertStringIncludes(a.text, '€79.00/month (most popular)');
  const b = render({ kind: 'intro_upgrade_followup', payload: { plan_name: '3-Class Intro Offer', plans }, full_name: 'Ana Test' })!;
  assertStringIncludes(b.text, 'Yesterday was your last intro class');
  assertStringIncludes(b.text, '/checkout/multi-5');
});

Deno.test('rental_opening: day before and two hours before', () => {
  const payload = { source: 'rental', who: 'Reggaeton workshop', renter: 'Luis Olaya', phone: '0871234567', purpose: 'Class', people: 20,
    starts_at: '2026-12-26T18:00:00Z', ends_at: '2026-12-26T19:30:00Z' };
  const before = render({ kind: 'rental_opening', full_name: 'Drop Admin', payload: { ...payload, phase: 'day_before' } })!;
  assertStringIncludes(before.subject, 'open the studio for Reggaeton workshop at 18:00');
  assertStringIncludes(before.text, 'Booked by: Luis Olaya');
  assertStringIncludes(before.text, 'Phone: 0871234567');
  const soon = render({ kind: 'rental_opening', full_name: 'Drop Admin', payload: { ...payload, phase: 'two_hours' } })!;
  assertEquals(soon.subject, '🔑 Open the studio at 18:00: Reggaeton workshop (18:00–19:30)');
  assertEquals(soon.url, '/admin/rentals');
});

Deno.test('Wellhub alerts: unanswered booking, timetable not updating, daily summary', () => {
  const a = render({ kind: 'wellhub_alert', full_name: 'Jorge dos Santos', payload: { problem: 'answer_failed', name: 'Mike Hightower', title: 'Heels',
    starts_at: '2026-12-14T20:00:00Z', expired: true, error: '503: down' } })!;
  assertStringIncludes(a.subject, 'Mike Hightower');
  assertStringIncludes(a.text, 'Heels on Monday, 14 December at 20:00');
  assertStringIncludes(a.text, 'Wellhub had a problem (down)');
  assertStringIncludes(a.text, 'spot has been given back');
  assertEquals(a.url, '/admin/wellhub');

  const s = render({ kind: 'wellhub_alert', full_name: null, payload: { problem: 'sync_stopped', last_ok_at: '2026-12-08T10:00:00Z',
    error: '403: {"Message":"User is not authorized"}' } })!;
  assertStringIncludes(s.subject, 'isn’t reaching Wellhub');
  assertStringIncludes(s.text, 'Wellhub refused it (User is not authorized)');

  const d = render({ kind: 'wellhub_alert', full_name: null, payload: { problem: 'daily',
    unconfirmed: [{ name: 'John Baker', title: 'FitDance', at: '2026-12-08T18:30:00Z', manual: true }],
    uncounted: [{ name: 'Lucy Walsh', at: '2026-12-08T03:30:00Z', reason: 'no_class' }] } })!;
  assertEquals(d.subject, 'Wellhub: 1 visit not confirmed');
  assertStringIncludes(d.text, 'John Baker, FitDance');
  assertStringIncludes(d.text, 'need to check in on the Wellhub app');
  assertStringIncludes(d.text, 'Lucy Walsh');
  assertStringIncludes(d.text, 'no class on at that time');
});

Deno.test('recap top 10 is a push-only nudge to their year', () => {
  const m = render({ kind: 'recap_top10', full_name: 'Anna Carolina', payload: { rank: 3, year: 2026 } })!;
  assertEquals(m.pushOnly, true);
  assertEquals(m.url, '/2026');
  assertStringIncludes(m.subject, '#3');
  assertStringIncludes(m.text.split('\n\n')[1]!, 'collectible figure');
});

Deno.test('owner hears when a top-10 member sees their figure', () => {
  const m = render({ kind: 'recap_top10_seen', full_name: 'Drop Owner', payload: { name: 'Anna Carolina Coutinho', rank: 3, at: '2026-12-21T22:37:40Z' } })!;
  assertStringIncludes(m.subject, 'Anna Carolina Coutinho');
  assertStringIncludes(m.text, '21 December');
  assertEquals(m.pushOnly, undefined);
});

Deno.test('top 10 email links to their recap', () => {
  const m = render({ kind: 'recap_top10_email', full_name: 'Pilar Fernández', payload: { rank: 9, year: 2026 } })!;
  assertStringIncludes(m.subject, '#9');
  assertStringIncludes(m.text, 'Hi Pilar,');
  assertStringIncludes(m.text, 'https://app.example.ie/2026');
  assertEquals(m.pushOnly, undefined);
});
