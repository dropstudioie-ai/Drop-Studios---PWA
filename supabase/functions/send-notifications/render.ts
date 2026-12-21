// Message templates for queued notifications.

export interface Claimed {
  id: number;
  user_id: string;
  kind: string;
  payload: Record<string, unknown>;
  email: string | null;
  full_name: string | null;
  direct?: boolean;
}

export interface Message {
  subject: string;
  text: string;
  url: string;
  /** Phone notification only, never emailed. */
  pushOnly?: boolean;
}

const TZ = 'Europe/Dublin';

const when = (iso: unknown) =>
  new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(String(iso)));
const day = (iso: unknown) => {
  // expires_at is the midnight that ends the last valid day.
  const d = new Date(new Date(String(iso)).getTime() - 60_000);
  return new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
};

const eur = (cents: unknown) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(Number(cents) / 100);
/** "17 November 2031" (dates far ahead need the year). */
const dateWithYear = (d: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(String(d)));
/** "Sun 7 Dec, 16:00–20:00" (Dublin time). */
const dayTime = (d: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(d)));
const slot = (a: unknown, b: unknown) => b ? `${dayTime(a)}–${new Intl.DateTimeFormat('en-IE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(b)))}` : dayTime(a);
/** DJ / party promotion lines for rental emails. */
const addons = (p: Record<string, unknown>) => `${Number(p.dj_minutes) ? `\nDJ: ${Number(p.dj_minutes) / 60} h` : ''}${Number(p.marketing_weeks) ? `\nParty promotion: ${p.marketing_weeks} week${Number(p.marketing_weeks) === 1 ? '' : 's'}` : ''}`;
const longDate = (d: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })
  .format(new Date(`${String(d)}T12:00:00Z`));


const site = () => Deno.env.get('SITE_URL') ?? '';
const monthName = (d: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, month: 'long' }).format(new Date(`${String(d)}T12:00:00Z`));
const shortDay = (d: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(`${String(d)}T12:00:00Z`));
/** Dress code: always encouraged, never required. */
export const dressLine = (dress: unknown) => dress
  ? `\n👗 What to wear: ${dress}\nThis is encouraged, never required. Come as you are: everyone is welcome at Drop.\n`
  : '';
const eventBlock = (p: Record<string, unknown>) => {
  const lines = [`✨ ${p.title}`, `📅 ${when(p.starts_at)}${p.instructor ? ` with ${p.instructor}` : ''}`];
  if (p.kind === 'workshop' && p.price_cents != null) {
    lines.push(`🎟️ ${eur(p.price_cents)}${p.member_price_cents != null ? ` (members ${eur(p.member_price_cents)})` : ''}`);
  }
  return `${lines.join('\n')}\n${p.description ? `\n${p.description}\n` : ''}${dressLine(p.dress_code)}`;
};
const classLink = (p: Record<string, unknown>) => `/timetable?class=${p.session_id}`;


/** Plain English for an error saved from a call to Wellhub ("403: {...}" or "network: ..."). */
const wellhubError = (raw: unknown): string => {
  if (!raw) return '';
  const t = String(raw);
  if (t.startsWith('network')) return 'Drop couldn’t reach Wellhub';
  const m = t.match(/^(\d{3}):\s*([\s\S]*)$/);
  if (!m) return t.slice(0, 160);
  let detail = m[2].trim();
  try { const j = JSON.parse(detail); detail = j?.errors?.[0]?.message ?? j?.message ?? j?.Message ?? j?.error ?? ''; } catch { /* plain text */ }
  const status = Number(m[1]);
  const what = status >= 500 ? 'Wellhub had a problem' : status === 401 || status === 403 ? 'Wellhub refused it' : `Wellhub error ${status}`;
  return detail ? `${what} (${String(detail).slice(0, 120)})` : what;
};
const WELLHUB_UNCOUNTED: Record<string, string> = {
  no_class: 'no class on at that time', class_full: 'the class was full', one_class_a_day: 'they already had a class that day',
};

export function render(n: Pick<Claimed, 'kind' | 'payload' | 'full_name'>): Message | null {
  const hi = n.full_name ? `Hi ${n.full_name.split(' ')[0]},` : 'Hi,';
  const p = n.payload;
  switch (n.kind) {
    case 'membership_expiring': {
      const left = Number(p.classes_remaining);
      return {
        subject: `Your ${p.plan_name} expires soon`,
        text: `${hi}\n\nYour ${p.plan_name} is valid until ${day(p.expires_at)} and you still have ${left} ${left === 1 ? 'class' : 'classes'} left. Book them before they expire:\n${Deno.env.get('SITE_URL') ?? ''}/timetable\n\nSee you on the floor!\nDrop Studios`,
        url: '/timetable',
      };
    }
    case 'class_cancelled': {
      const outcome = p.ticket_refund
        ? 'We will refund your ticket. Please allow a few days for it to appear.'
        : p.class_returned ? 'The class has been returned to your membership.' : '';
      return {
        subject: `Cancelled: ${p.title}, ${when(p.starts_at)}`,
        text: `${hi}\n\nSorry, ${p.title} on ${when(p.starts_at)} has been cancelled${p.reason ? `: ${p.reason}` : '.'}\n${outcome}\n\nBook another class: ${Deno.env.get('SITE_URL') ?? ''}/timetable\n\nDrop Studios`,
        url: '/account',
      };
    }
    case 'member_birthday': {
      const first = String(p.member_name ?? 'A member').split(' ')[0];
      const turning = Number(p.turning) > 0 ? ` (turning ${p.turning})` : '';
      const time = new Intl.DateTimeFormat('en-IE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(p.starts_at)));
      return p.phase === 'ten_min'
        ? {
          subject: `🎂 ${first}'s birthday: ${p.title} starts in 10 minutes`,
          text: `${hi}\n\n${p.member_name}${turning} has a birthday today and is in your ${p.title} class at ${time}.\n\nDrop Studios`,
          url: '/teach',
        }
        : {
          subject: `🎂 ${first}'s birthday is at your ${p.title} class`,
          text: `${hi}\n\n${p.member_name}${turning} is booked into your ${p.title} class on ${when(p.starts_at)}, and it's their birthday that day.\n\nDrop Studios`,
          url: '/teach',
        };
    }
    case 'subscription_payment_failed': {
      const price = eur(p.price_cents);
      return {
        subject: `We couldn't take your ${p.plan_name} payment`,
        text: `${hi}\n\nYour monthly ${p.plan_name} payment of ${price} didn't go through, so this month's classes haven't been added yet.\n\nSquare has emailed you a link to pay. Once it's paid, your classes appear in the app straight away. If your card has changed, please pay with the new card from that email or contact us at ${Deno.env.get('SUPPORT_EMAIL') ?? 'the studio'}.\n\nDrop Studios`,
        url: '/account',
      };
    }
    case 'subscription_renewing': {
      const date = longDate(p.on);
      return {
        subject: `Your next ${p.plan_name} payment is on ${date}`,
        text: `${hi}\n\nA quick reminder: your ${p.plan_name} membership takes its next payment of ${eur(p.price_cents)} on ${date} (payment ${p.month} of ${p.of}), and your ${p.class_count} classes for the month are added straight away.\n\nWant to stop? You can cancel with no penalty in My Membership, by email or at reception, at least 72 hours before ${date}.\n\nSee you on the floor!\nDrop Studios`,
        url: '/account',
      };
    }
    case 'subscription_ending': {
      const date = longDate(p.on);
      return {
        subject: `Your ${p.plan_name} membership ends on ${date}`,
        text: p.reward
          ? `${hi}\n\nYou've danced with us for 3 months: thank you! Your ${p.plan_name} membership ends on ${date}.\n\nSign up again and, as a thank-you, we'll add 3 free classes to use in your first 7 days.\n\nDrop Studios`
          : `${hi}\n\nYour ${p.plan_name} membership ends on ${date}. Make the most of your remaining classes before then!\n\nWant to keep dancing? You can choose a membership again at any time in the app.\n\nDrop Studios`,
        url: '/memberships',
      };
    }
    case 'loyalty_reward': {
      const first = n.full_name?.split(' ')[0] ?? '';
      return {
        subject: `${first ? `${first}, you've` : "You've"} found your rhythm! 💃`,
        text: `${first ? `${first}, you've` : "You've"} found your rhythm! 💃\n\nTo celebrate 3 months dancing at Drop, we've added 3 free classes to your account. Book any class you like in the next 7 days. Enjoy!\n\nDrop Studios`,
        url: '/timetable',
      };
    }
    case 'subscription_ended_unexpectedly': {
      return {
        subject: `Membership stopped by Square: ${p.member_name ?? 'a member'}`,
        text: `${hi}\n\n${p.member_name ?? 'A member'}'s ${p.plan_name} monthly membership was stopped by Square (status ${p.provider_status}), not by the member or the studio. This usually means their customer details or card on file need attention in the Square Dashboard.\n\nDrop Studios`,
        url: `/admin/customers?user=${p.user_id}`,
      };
    }
    case 'payment_review': {
      const amount = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(Number(p.amount_cents) / 100);
      return {
        subject: `Payment to review: ${p.member_name ?? 'a member'} paid an old checkout`,
        text: `${hi}\n\n${p.member_name ?? 'A member'} paid ${amount} for ${p.plan_name} on a checkout that had already been replaced or cancelled (for example, in an old browser tab). The payment was accepted and the membership created.\n\nPlease check their account: if they now have two of the same purchase (such as a second Intro Offer), refund one in the Square Dashboard and adjust their classes. Then mark the payment as reviewed in Admin → Customers.\n\nDrop Studios`,
        url: `/admin/customers?user=${p.user_id}`,
      };
    }
    case 'instructor_birthday': {
      // birthday is a plain date (YYYY-MM-DD); format it at noon UTC so no time zone shifts the day.
      const date = new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })
        .format(new Date(`${String(p.birthday)}T12:00:00Z`));
      const turning = Number(p.turning) > 0 ? ` (turning ${p.turning})` : '';
      return p.phase === 'on_day'
        ? {
          subject: `🎂 It's ${p.instructor_name}'s birthday today`,
          text: `${hi}\n\nIt's ${p.instructor_name}'s birthday today${turning}. Don't forget to wish them a happy birthday!\n\nDrop Studios`,
          url: '/admin/instructors',
        }
        : {
          subject: `🎂 ${p.instructor_name}'s birthday is in a week`,
          text: `${hi}\n\n${p.instructor_name}'s birthday is next ${date}${turning}. You have a week to plan something.\n\nDrop Studios`,
          url: '/admin/instructors',
        };
    }
    case 'class_changed': {
      const changes: string[] = [];
      if (p.time_changed) changes.push(`New time: ${when(p.starts_at)} (was ${when(p.old_starts_at)})`);
      if (p.instructor_changed) changes.push(`New instructor: ${p.instructor ?? 'to be confirmed'}${p.old_instructor ? ` (was ${p.old_instructor})` : ''}`);
      if (p.title !== p.old_title) changes.push(`Class: ${p.title} (was ${p.old_title})`);
      return {
        subject: `Change to your class: ${p.title}, ${when(p.starts_at)}`,
        text: `${hi}\n\nThere's a change to a class you're booked into:\n\n${changes.join('\n')}\n${p.note ? `\n${p.note}\n` : ''}\nYou're still booked in. Can't make it now? You can cancel in the app (My Membership) and, if it's in time, your class is returned.\n\nDrop Studios`,
        url: '/account',
      };
    }
    case 'payment_receipt': {
      const paid = new Intl.DateTimeFormat('en-IE', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(String(p.paid_at)));
      const lines = [
        `Receipt no.: ${p.receipt_no}`,
        `Date: ${paid}`,
        `Membership: ${p.plan_name}${p.month ? ` (payment ${p.month} of ${p.of})` : ''}`,
        `Classes: ${p.classes}`,
        `Amount paid: ${eur(p.amount_cents)}`,
        `Paid by: ${p.provider === 'manual' ? 'at the studio' : 'card (Square)'}`,
      ];
      const next = p.next_billing_on ? `\nYour next payment of ${eur(p.amount_cents)} is on ${longDate(p.next_billing_on)}.\n` : '';
      return {
        subject: `Your Drop Studios receipt: ${p.plan_name}, ${eur(p.amount_cents)}`,
        text: `${hi}\n\nThank you for your payment. Here is your receipt.\n\n${lines.join('\n')}\n${next}\nDrop Studios Limited\n13 Sackville Place, Dublin 1, D01\n${Deno.env.get('SUPPORT_EMAIL') ?? ''}`,
        url: '/account',
      };
    }
    case 'event_prompt': {
      const themes = (p.themes as { name: string; emoji?: string; on?: string | null; ideas?: string }[] | undefined) ?? [];
      const list = themes.map((t) => `${t.emoji ?? '•'} ${t.name}${t.on ? ` (${shortDay(t.on)})` : ' (all month)'}${t.ideas ? `\n   Idea: ${t.ideas}` : ''}`).join('\n');
      return {
        subject: `🗓️ ${monthName(p.month)} is coming: plan a special class or workshop`,
        text: `${hi}\n\nHere's what's coming up in ${monthName(p.month)}:\n\n${list || 'No dates in the calendar, so pick your own theme!'}\n\nWant to make one of your classes special, or run a workshop or gathering? Open the app, go to Organise an event, and tell us the theme, what members could wear, any decorations the studio should get, and snacks or other ideas.\n\nWorkshops are paid events outside the timetable: a great way to earn extra and bring your community together.\n\n${site()}/teach/events\n\nDrop Studios`,
        url: '/teach/events',
      };
    }
    case 'event_announced':
      return {
        subject: p.kind === 'workshop' ? `New workshop: ${p.title}` : `Special class: ${p.title}`,
        text: `${hi}\n\n${p.instructor ?? 'Your instructor'} is organising ${p.kind === 'workshop' ? 'a workshop' : 'a special class'} and thought you'd love it:\n\n${eventBlock(p)}\nBook your spot: ${site()}${classLink(p)}\n\nDrop Studios`,
        url: classLink(p),
      };
    case 'event_details':
      return {
        subject: `You're booked: ${p.title}, ${when(p.starts_at)}`,
        text: `${hi}\n\nYou're booked into a ${p.kind === 'workshop' ? 'workshop' : 'special themed class'}. Here's what to know:\n\n${eventBlock(p)}\nSee you there!\nDrop Studios`,
        url: classLink(p),
      };
    case 'event_reminder':
      return {
        subject: `Tomorrow: ${p.title}`,
        text: `${hi}\n\nA reminder that you're booked for tomorrow:\n\n${eventBlock(p)}\nCan't make it? Cancel in the app so someone else can take your spot.\n\nDrop Studios`,
        url: classLink(p),
      };
    case 'event_rescheduled': {
      const note = p.note ? `\n${p.note}\n` : '';
      if (p.audience === 'old_class') {
        return {
          subject: `Theme moved: ${p.title} is now on ${when(p.starts_at)}`,
          text: `${hi}\n\nThe "${p.title}" theme has moved from ${p.old_class_title ?? 'your class'} on ${when(p.old_starts_at)} to ${p.class_title} on ${when(p.starts_at)}.\n${note}\nYou're still booked into ${when(p.old_starts_at)}, which now runs as a normal class. Want the themed one? Book it here: ${site()}${classLink(p)}\n\nDrop Studios`,
          url: classLink(p),
        };
      }
      if (p.audience === 'ticket') {
        return {
          subject: `New date: ${p.title} is now on ${when(p.starts_at)}`,
          text: `${hi}\n\n${p.title} has moved from ${when(p.old_starts_at)} to ${when(p.starts_at)}. Your ticket is still valid for the new date.\n${note}\nCan't make the new date? Reply to this email or tell us at reception and we'll refund your ticket.\n\nDrop Studios`,
          url: classLink(p),
        };
      }
      return {
        subject: `New date: ${p.title}, ${when(p.starts_at)}`,
        text: `${hi}\n\n${p.title} with ${p.instructor ?? 'your instructor'} has a new date: ${when(p.starts_at)} (was ${when(p.old_starts_at)}).\n${note}\nBook your spot: ${site()}${classLink(p)}\n\nDrop Studios`,
        url: classLink(p),
      };
    }
    case 'event_staff_change': {
      const what = p.action === 'cancelled'
        ? `cancelled ${p.title}${p.reason ? ` (${p.reason})` : ''}.${p.refunds ? ` ${p.refunds} ticket${Number(p.refunds) === 1 ? '' : 's'} need a refund.` : ''}`
        : `moved ${p.title} from ${when(p.old_starts_at)} to ${when(p.starts_at)}.`;
      return {
        subject: `${p.instructor} ${p.action === 'cancelled' ? 'cancelled' : 'rescheduled'}: ${p.title}`,
        text: `${hi}\n\n${p.instructor} ${what}\n\n${site()}/admin/events\n\nDrop Studios`,
        url: '/admin/events',
      };
    }
    case 'event_cancelled':
      return {
        subject: `Theme dropped: ${p.class_title}, ${when(p.starts_at)}`,
        text: `${hi}\n\nThe "${p.title}" theme for ${p.class_title} on ${when(p.starts_at)} won't go ahead${p.reason ? `: ${p.reason}` : '.'}\nThe class itself still runs as normal and you're still booked in. No need to dress up.\n\nDrop Studios`,
        url: '/account',
      };
    case 'event_organised':
      return {
        subject: `${p.instructor} organised: ${p.title}`,
        text: `${hi}\n\n${p.instructor} turned ${p.class_title} on ${when(p.starts_at)} into a special class: ${p.title}.\n${p.dress_code ? `\nWhat to wear: ${p.dress_code}` : ''}\nDecorations for the studio to get: ${p.decorations ?? 'none'}\nSnacks and other ideas: ${p.extras ?? 'none'}\n\n${site()}/admin/events\n\nDrop Studios`,
        url: '/admin/events',
      };
    case 'event_request':
      return {
        subject: `Workshop request: ${p.title}`,
        text: `${hi}\n\n${p.instructor} would like to run a workshop: ${p.title}, ${when(p.starts_at)}.\nPrice: ${eur(p.price_cents)}${p.member_price_cents != null ? ` (members ${eur(p.member_price_cents)})` : ''}\n\nApprove or decline it in the app: ${site()}/admin/events\n\nDrop Studios`,
        url: '/admin/events',
      };
    case 'event_decided':
      return p.approved
        ? {
          subject: `Approved: ${p.title} is on the timetable 🎉`,
          text: `${hi}\n\nYour workshop ${p.title} (${when(p.starts_at)}) is approved and on the timetable. ${Number(p.announced) || 0} people who took your classes recently have been told.${p.note ? `\n\nFrom the studio: ${p.note}` : ''}\n\nShare it with your community: ${site()}/teach/events\n\nDrop Studios`,
          url: '/teach/events',
        }
        : {
          subject: `Workshop not approved: ${p.title}`,
          text: `${hi}\n\nSorry, the studio couldn't approve ${p.title} (${when(p.starts_at)}).${p.note ? `\n\n${p.note}` : ''}\n\nYou can suggest another date in the app.\n\nDrop Studios`,
          url: '/teach/events',
        };
    case 'feedback_request': {
      const why = p.reason === 'first_in_style' ? 'It was your first class in this style, so'
        : p.reason === 'event' ? 'You came to a special event, so'
        : 'You\'ve been coming regularly, so';
      return {
        subject: `⭐ How was ${p.title}?`,
        text: `${hi}\n\nThanks for dancing with us at ${p.title} (${when(p.starts_at)}${p.instructor ? ` with ${p.instructor}` : ''}).\n\n${why} we'd love to know how it went. It takes 20 seconds:\n\n${site()}/feedback/${p.feedback_id}\n\nYour instructor sees your rating and comment, but not your name.\n\nWant to come back? Book your next class here:\n${site()}/timetable\n\nDrop Studios`,
        url: `/feedback/${p.feedback_id}`,
      };
    }
    case 'instructor_birthday_member':
      return p.phase === 'on_day'
        ? {
          subject: `🎂 It's ${p.instructor_name}'s birthday today!`,
          text: `${hi}\n\nIt's ${p.instructor_name}'s birthday today, and you're booked into their class: ${p.title} at ${when(p.starts_at)}.\n\nBring the birthday energy and help us make it a special one! 🎉\n\nDrop Studios`,
          url: '/account',
        }
        : {
          subject: `🎂 ${p.instructor_name}'s birthday is coming up`,
          text: `${hi}\n\nA little secret: ${p.instructor_name}'s birthday is on ${longDate(p.birthday)}. You're booked into their class ${p.title} on ${when(p.starts_at)}, so come ready to celebrate with them! 🎉\n\nDrop Studios`,
          url: '/account',
        };
    case 'instructor_profile_request':
      return {
        subject: '✍️ Quick favour: your bio and class description for the new Drop website',
        text: `${hi}\n\nEach class now has its own page on the Drop website and app, so new people can find us on Google and know what to expect before they come.\n\nWe wrote a first draft for ${p.styles ? `your ${p.styles} class` : 'your classes'}, but nobody describes it better than you. It takes about 5 minutes:\n\n1. Your bio: who you are, your dance background and what people love about your classes.\n2. Your class: what it's like, the level, what to wear, anything to bring, and tips for someone's first time.\n\nOpen this link, check the draft and change anything you like:\n${site()}/teach/profile\n\nThank you!\nDrop Studios`,
        url: '/teach/profile',
      };
    case 'assistant_draft':
      return {
        subject: p.needs_human ? `💬 Thamires needs you: message from @${p.username}` : `💬 Thamires drafted a reply to @${p.username}`,
        text: `${hi}\n\n@${p.username} sent a message on Instagram:\n“${p.preview}”\n\n${p.needs_human ? 'Thamires thinks a person should handle this one.' : 'Thamires has a reply ready for you to approve.'}\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_tag':
      return {
        subject: `📸 @${p.username} tagged Drop in a ${p.kind === 'story' ? 'Story' : 'post'}`,
        text: `${hi}\n\n@${p.username} tagged Drop in their ${p.kind === 'story' ? 'Story' : 'post'}. Thamires has a thank-you ready to approve${p.kind === 'story' ? ', and you can reshare it from Instagram' : ''}.\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_story':
      if (p.failed) return {
        subject: `⚠️ Thamires couldn't post all of today's Stories`,
        text: `${hi}\n\nThamires tried to post today's class Stories but Instagram said: ${p.failed}\n\nYou can try again from the admin page:\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
      if (p.posted) return {
        subject: `🗓️ Today's class Stories are on Instagram (${p.classes} class${p.classes === 1 ? '' : 'es'})`,
        text: `${hi}\n\nThamires posted today's class Stories, one per class. Tip: open them in Instagram to add a Link sticker to dropstudios.ie/app.\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
      return {
        subject: `🗓️ Today's Drop Story is ready (${p.classes} class${p.classes === 1 ? '' : 'es'})`,
        text: `${hi}\n\nThamires prepared today's Story with the class times. Check it and publish it in one tap:\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_week':
      return {
        subject: `🗓️ Next week's timetable is on Instagram`,
        text: `${hi}\n\nThamires posted next week's timetable (week of ${longDate(String(p.week_start))}): ${p.classes} classes${Number(p.specials) ? `, including ${p.specials} special event${Number(p.specials) === 1 ? '' : 's'}` : ''}.\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_guidance':
      return {
        subject: `🤔 Thamires needs your guidance: “${String(p.question ?? '').slice(0, 70)}”`,
        text: `${hi}\n\n@${p.username} asked Thamires something new ${p.where === 'comment' ? 'in a comment on one of Drop’s posts' : 'on Instagram'}:\n“${p.asked}”\n\nIn short: ${p.question}\n\n${p.where === 'comment' ? 'She hasn’t replied yet.' : p.holding_sent ? 'She told them she’s checking with the team.' : 'Her “I’m checking with the team” reply is waiting for your approval.'} Tell her the answer and she’ll reply to them with it, and remember it for everyone who asks next time:\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_comment':
      return {
        subject: `💬 Thamires needs you: comment from @${p.username}`,
        text: `${hi}\n\n@${p.username} commented on one of Drop’s posts:\n“${p.preview}”\n\nThamires thinks a person should reply to this one. Her draft is on the Comments tab:\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_promo':
      return {
        subject: `📣 Thamires posted “${p.title}” on Instagram Stories`,
        text: `${hi}\n\nThamires just posted ${Array.isArray(p.items) ? (p.items as string[]).join(', then ') : 'the promo'} to Drop's Instagram Stories (post ${p.posts_done}${p.ends_on ? `, the schedule runs until ${longDate(String(p.ends_on))}` : ''}).\n\nTip: open the Stories in Instagram to add a song or a Link sticker.\n\n${site()}/admin/thamires\n\nDrop Studios`,
        url: '/admin/thamires',
      };
    case 'assistant_report': {
      const n = (v: unknown) => Number(v) || 0;
      const themes = (Array.isArray(p.themes) ? p.themes : []) as { theme: string; count: number }[];
      const qs = (Array.isArray(p.new_questions) ? p.new_questions : []) as { question: string; answered: boolean }[];
      const tips = (Array.isArray(p.suggestions) ? p.suggestions : []) as string[];
      const lines = [
        `${hi}`,
        '',
        `Here’s Thamires’ report for ${longDate(String(p.date))}.`,
        '',
        n(p.messages_in) ? `💬 ${n(p.messages_in)} message${n(p.messages_in) === 1 ? '' : 's'} from ${n(p.people)} ${n(p.people) === 1 ? 'person' : 'people'}${n(p.new_people) ? ` (${n(p.new_people)} new)` : ''}. ${n(p.replies_sent)} repl${n(p.replies_sent) === 1 ? 'y' : 'ies'} sent${n(p.auto_sent) ? `, ${n(p.auto_sent)} automatically` : ''}.` : '💬 A quiet day: no new messages.',
        p.summary ? `\n${p.summary}` : '',
        themes.length ? `\nWhat people talked about:\n${themes.map((t) => `• ${t.theme} (${t.count})`).join('\n')}` : '',
        qs.length ? `\nNew questions:\n${qs.map((q) => `• ${q.question}${q.answered ? ' ✓ answered' : ' (waiting for your guidance)'}`).join('\n')}` : '',
        n(p.open_questions) || n(p.waiting) ? `\nWaiting for you: ${[n(p.open_questions) ? `${n(p.open_questions)} question${n(p.open_questions) === 1 ? '' : 's'} to answer` : '', n(p.waiting) ? `${n(p.waiting)} repl${n(p.waiting) === 1 ? 'y' : 'ies'} to approve` : ''].filter(Boolean).join(', ')}.` : '\nNothing waiting for you. 🎉',
        n(p.tags) ? `📸 ${n(p.tags)} tag${n(p.tags) === 1 ? '' : 's'} of Drop.` : '',
        n(p.comments) ? `💭 ${n(p.comments)} comment${n(p.comments) === 1 ? '' : 's'} on Drop’s posts, ${n(p.comments_replied)} replied${n(p.comments_waiting) ? `, ${n(p.comments_waiting)} waiting for you` : ''}.` : '',
        n(p.reactions_week) ? `❤️ People reacted to ${n(p.reactions_week)} of Thamires’ messages this week.` : '',
        p.last_story && typeof p.last_story === 'object' ? (() => { const st = p.last_story as Record<string, unknown>; return `🗓️ Last Story (${longDate(String(st.date))}): ${n(st.reach)} people reached${n(st.replies) ? `, ${n(st.replies)} replies` : ''}${n(st.taps_forward) ? `, ${n(st.taps_forward)} taps forward` : ''}.`; })() : '',
        tips.length ? `\nIdeas from Thamires:\n${tips.map((t) => `• ${t}`).join('\n')}` : '',
        '',
        `${site()}/admin/thamires`,
        '',
        'Drop Studios',
      ];
      return {
        subject: `📊 Thamires’ daily report: ${n(p.messages_in) ? `${n(p.people)} conversation${n(p.people) === 1 ? '' : 's'}` : 'quiet day'}${qs.length ? `, ${qs.length} new question${qs.length === 1 ? '' : 's'}` : ''}`,
        text: lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n'),
        url: '/admin/thamires',
      };
    }
    case 'plan_invitation':
      return {
        subject: `✨ You're invited: ${p.plan_name} at Drop Studios`,
        text: `${hi}\n\nWe've unlocked a membership just for you: ${p.plan_name}.\n\n• ${p.summary}\n• ${p.price} a month, renews monthly for ${p.months} months, then you choose whether to continue\n• You can pause it, like any Drop membership\n\nIt's only visible to members we invite. Sign in and you'll find it on the memberships page:\n${site()}/memberships\n\nSee you on the dance floor!\nDrop Studios`,
        url: '/memberships',
      };
    case 'gift_card_bought': {
      const who = p.recipient_name ? ` for ${p.recipient_name}` : '';
      const delivery = p.recipient_email
        ? `We'll email it to ${p.recipient_name ?? 'your friend'} (${p.recipient_email}) on ${longDate(String(p.send_on))}.`
        : p.collect
          ? 'Your printed black-and-gold card will be ready to collect at reception (13 Sackville Place). Just show this email.'
          : 'Give the code in person: print the card from the link below, or just tell them the code.';
      const bf = p.friend_free ? `\n\nBlack Friday bonus: whoever uses this gift can bring a friend free to their first class. 👯` : '';
      return {
        subject: `🎁 Your Drop gift card${who} is ready`,
        text: `${hi}\n\nThank you! Your gift card${who} is paid and ready.\n\n${p.plan_name}\nCode: ${p.code}\nValid until ${dateWithYear(p.expires_at)}\n\n${delivery}${bf}\n\nPrintable card (black and gold):\n${site()}/gift/card/${p.gift_card_id}\n\nThey can redeem it in the app (${site()}/gift/redeem) or at reception.\n\nDrop Studios`,
        url: `/gift/card/${p.gift_card_id}`,
      };
    }
    case 'gift_card_received': {
      const name = p.recipient_name ? `Hi ${String(p.recipient_name).split(' ')[0]},` : 'Hi,';
      return {
        subject: `🎁 ${p.from_name ?? 'Someone special'} sent you a dance gift from Drop Studios`,
        text: `${name}\n\n${p.from_name ?? 'Someone special'} has given you ${p.plan_name} at Drop Studios, a dance studio in Dublin city centre (13 Sackville Place).${p.message ? `\n\nTheir message:\n“${p.message}”` : ''}\n\nYour gift card code: ${p.code}\nValid until ${dateWithYear(p.expires_at)}${p.friend_free ? '\n\nBonus: you can bring a friend free to your first class. Choose “Bring a friend” when you book it. 👯' : ''}\n\nTo use it, open ${site()}/gift/redeem?code=${encodeURIComponent(String(p.code))} , create your free account (or sign in) and your classes are ready to book. You can also show this email at reception.\n\nHeels, Hip Hop, Reggaeton, Commercial, FitDance and more, for every level. See you on the dance floor! 💃\n\nDrop Studios`,
        url: `/gift/redeem?code=${encodeURIComponent(String(p.code))}`,
      };
    }
    case 'recap_top10_email':
      return {
        subject: `👑 You're #${p.rank} in Drop's top 10 of ${p.year}!`,
        text: `${hi}\n\nYou're one of the 10 dancers who came to the most classes at Drop in ${p.year}: you're #${p.rank}! 🏆\n\nTo celebrate, we made you something special: your own Drop collectible figure. Open your year at Drop to see it, along with your classes, your favourite style and your gift: 1 free class in January, and you can bring a friend for free too.\n\n${site()}/2026\n\nYou can share it as a video to your Instagram Story. Tag @dropstudios.ie and we'll repost it!\n\nThank you for every class this year. See you on the dance floor 💛\n\nDrop Studios`,
        url: '/2026',
      };
    case 'recap_top10_seen':
      return {
        subject: `👑 ${p.name} just saw their top 10 figure (#${p.rank})`,
        text: `${hi}\n\n${p.name} (#${p.rank} in the top 10) saw their collectible figure in their Drop 2026 recap on ${when(p.at)}.\n\nSee who has opened their recap:\n${site()}/admin\n\nDrop Studios`,
        url: '/admin',
      };
    case 'recap_top10':
      return {
        subject: `👑 You're #${p.rank} in Drop's top 10 of ${p.year}!`,
        text: `${hi}\n\nYou're one of Drop's top 10 dancers of ${p.year}. Open your year to see your collectible figure and your gift 🎁`,
        url: '/2026',
        pushOnly: true,
      };
    case 'gift_card_bonus':
      return {
        subject: '🎁 Black Friday: your free Intro gift is ready to give',
        text: `${hi}\n\nThank you for buying 2 gift cards! Here's a free gift for a third person: ${p.plan_name}, 3 classes at Drop Studios.\n\nCode: ${p.code}\nValid until ${dateWithYear(p.expires_at)}\n\nSend it by email (choose the day, even Christmas morning) from your account, print the black-and-gold card, or collect a printed card at reception:\n${site()}/account#gifts\n\nDrop Studios`,
        url: '/account#gifts',
      };
    case 'ticket_choice':
      return {
        subject: `Your ${p.title} class was cancelled: choose a class credit or a refund`,
        text: `${hi}\n\nYour ${p.title} class on ${slot(p.starts_at, null)} has been cancelled${p.reason ? ` (${p.reason})` : ''}.\n\nYou paid ${eur(p.amount_cents)}. What would you prefer?\n\n• A class credit: book a class up to ${eur(p.amount_cents)} in the next ${p.credit_days} days, nothing to pay\n• A refund of ${eur(p.amount_cents)} to your card\n\nChoose in the app:\n${site()}/account#choices\n\nDrop Studios`,
        url: '/account#choices',
      };
    case 'wellhub_alert': {
      const link = `${site()}/admin/wellhub`;
      if (p.problem === 'answer_failed') {
        return {
          subject: `⚠️ Wellhub booking not answered: ${p.name ?? 'a Wellhub member'}`,
          text: `${hi}\n\n${p.name ?? 'A Wellhub member'} asked on Wellhub to book ${p.title ?? 'a class'}${p.starts_at ? ` on ${when(p.starts_at)}` : ''}, but Drop couldn’t send Wellhub the answer${p.error ? `: ${wellhubError(p.error)}` : ''}.\n\n${p.expired ? 'Wellhub has now turned the booking down by itself (it waits 15 minutes for an answer), and the spot has been given back. Their email is in Admin → Wellhub if you want to contact them.' : 'Wellhub turns a booking down by itself if it gets no answer within 15 minutes. You can resend the answer in Admin → Wellhub.'}\n\n${link}\n\nDrop Studios`,
          url: '/admin/wellhub',
        };
      }
      if (p.problem === 'sync_stopped') {
        return {
          subject: '⚠️ Your timetable isn’t reaching Wellhub',
          text: `${hi}\n\nDrop hasn’t been able to update your classes on Wellhub since ${p.last_ok_at ? when(p.last_ok_at) : 'it was set up'}${p.error ? `: ${wellhubError(p.error)}` : ''}.\n\nUntil this is fixed, new classes, changes, cancellations and spot counts don’t reach Wellhub. The usual causes are an expired Wellhub key or a problem on Wellhub’s side.\n\n${link}\n\nDrop Studios`,
          url: '/admin/wellhub',
        };
      }
      const unconfirmed = (p.unconfirmed as Record<string, unknown>[] | undefined) ?? [];
      const uncounted = (p.uncounted as Record<string, unknown>[] | undefined) ?? [];
      const lines: string[] = [];
      if (unconfirmed.length) {
        lines.push(`Visits Wellhub hasn’t confirmed, so they won’t be paid yet (${unconfirmed.length}):`);
        for (const v of unconfirmed.slice(0, 10)) lines.push(`• ${v.name ?? 'Wellhub member'}, ${v.title ?? 'class'}, ${dayTime(v.at)}${v.manual ? ' (checked in by staff only: they need to check in on the Wellhub app)' : v.error ? ` (${wellhubError(v.error)})` : ''}`);
        if (unconfirmed.length > 10) lines.push(`• and ${unconfirmed.length - 10} more`);
      }
      if (uncounted.length) {
        if (lines.length) lines.push('');
        lines.push(`Wellhub check-ins that weren’t counted (${uncounted.length}):`);
        for (const v of uncounted.slice(0, 10)) lines.push(`• ${v.name ?? 'Wellhub member'}, ${dayTime(v.at)}: ${WELLHUB_UNCOUNTED[String(v.reason)] ?? 'not matched to a class'}`);
        if (uncounted.length > 10) lines.push(`• and ${uncounted.length - 10} more`);
      }
      return {
        subject: `Wellhub: ${unconfirmed.length ? `${unconfirmed.length} visit${unconfirmed.length === 1 ? '' : 's'} not confirmed` : `${uncounted.length} check-in${uncounted.length === 1 ? '' : 's'} not counted`}`,
        text: `${hi}\n\n${lines.join('\n')}\n\nYou can ask Wellhub again, or see the details, in Admin → Wellhub:\n${link}\n\nDrop Studios`,
        url: '/admin/wellhub',
      };
    }
    case 'cancel_requested':
      return {
        subject: `🚪 ${p.member} asked to cancel their membership`,
        text: `${hi}\n\n${p.member} has asked to cancel their ${p.plan ?? 'monthly'} membership.${p.rating ? `\n\nTheir rating of Drop: ${'⭐'.repeat(Number(p.rating))} (${p.rating}/5)` : ''}${p.reason ? `\n\nTheir reason: “${p.reason}”` : ''}\n\nApprove or decline it on their page (approving stops their future payments):\n${site()}/admin/customers?user=${p.user_id}\n\nDrop Studios`,
        url: `/admin/customers?user=${p.user_id}`,
      };
    case 'cancel_decided':
      return {
        subject: p.approved ? 'Your membership cancellation is confirmed' : 'About your cancellation request',
        text: p.approved
          ? `${hi}\n\nYour cancellation is confirmed: there will be no more payments.${p.ends_on ? ` You can keep using your classes until ${dateWithYear(`${p.ends_on}T12:00:00Z`)}.` : ''}${p.note ? `\n\nA note from the studio: ${p.note}` : ''}\n\nThank you for dancing with us, and you're always welcome back 💛\n\nDrop Studios`
          : `${hi}\n\nWe've looked at your request to cancel your membership${p.note ? `: ${p.note}` : '.'}\n\nIf you have any questions, just reply to this email or talk to us at reception.\n\nDrop Studios`,
        url: '/account',
      };
    case 'old_app_move_held':
      return {
        subject: `⏸ ${p.member} signed up: their Glofox credits need your OK`,
        text: `${hi}\n\n${p.member} (${p.email}) just signed up to the new app. In Glofox they had ${p.classes ?? '?'} manually added credit${Number(p.classes) === 1 ? '' : 's'}${p.glofox_expiry ? ` (expiring ${dateWithYear(String(p.glofox_expiry))})` : ', with no expiry date'}.\n\nNothing has been added to their account yet: their move is on hold. Approve it (choose the classes and the valid-until date) or decline it on their page:\n${site()}/admin/customers?user=${p.user_id}\n\nDrop Studios`,
        url: `/admin/customers?user=${p.user_id}`,
      };
    case 'moved_welcome': {
      const until = longDate(p.valid_until);
      return {
        subject: `Welcome to the new Drop app 💛 your classes are here`,
        text: `${hi}\n\nYou're all set in the new Drop app! We've moved your ${p.old_plan ? `${p.old_plan} ` : ''}membership across:\n\n${p.classes ? `🎟️ ${p.classes} ${Number(p.classes) === 1 ? 'class' : 'classes'}, for any class` : '♾️ Unlimited classes'}, valid until ${until}.\n\nThree quick things, please (2 minutes):\n1. 📸 Add your profile photo, so we can welcome you at the door (you need it to book).\n2. 🎄 Answer our 10-second December survey.\n3. ⭐ Tell us what you think of the new app.\n\nThey'll pop up when you open the app, or go to:\n${site()}/account\n\nYou don't need to do anything in the old app: we're cancelling your plan there for you, so you won't be charged twice. When these classes run out, you choose your plan in the new app.\n\nSee you in class!\nDrop Studios`,
        url: '/account',
      };
    }
    case 'refund_decided':
      return {
        subject: p.approved ? `💶 Your refund of ${eur(p.amount_cents)} is on its way` : `About your refund request: you have a class credit`,
        text: p.approved
          ? `${hi}\n\n${p.studio_cancelled ? `Sorry again that ${p.title} on ${slot(p.starts_at, null)} was cancelled. We've now refunded ${eur(p.amount_cents)} to your card` : `Your refund request for the ${p.title} Drop In on ${slot(p.starts_at, null)} is approved. ${eur(p.amount_cents)} is being refunded to your card`}; it usually shows within 5–10 working days.${p.note ? `\n\nA note from the studio: ${p.note}` : ''}\n\nDrop Studios`
          : `${hi}\n\nWe can't refund the ${p.title} Drop In on ${slot(p.starts_at, null)}${p.note ? ` (${p.note})` : ''}, but you haven't lost it: you have a class credit for a class up to ${eur(p.amount_cents)}${p.credit_expires_at ? `, valid until ${dateWithYear(String(p.credit_expires_at))}` : ''}. Book it in the app:\n${site()}/timetable\n\nDrop Studios`,
        url: p.approved ? '/account' : '/timetable',
      };
    case 'ticket_refund_requested':
      if (p.needs_approval) return {
        subject: `💶 Refund request to approve: ${p.member}, ${eur(p.amount_cents)}`,
        text: `${hi}\n\n${p.member} cancelled their ${p.title} Drop In on ${slot(p.starts_at, null)} and asks for a refund of ${eur(p.amount_cents)} instead of a class credit.\n\nApprove (refunds their card) or decline (they get a class credit) in Admin → Overview:\n${site()}/admin\n\nDrop Studios`,
        url: '/admin',
      };
      return {
        subject: `💶 Refund requested: ${p.member}, ${eur(p.amount_cents)}`,
        text: `${hi}\n\n${p.member} chose a refund (not a class credit) for the cancelled ${p.title} class on ${slot(p.starts_at, null)}.\n\nRefund ${eur(p.amount_cents)} in Admin → Members → ${p.member} → Payments → Refund, then tap “Refunded” in Admin → Overview.\n${site()}/admin/customers?user=${p.user_id}\n\nDrop Studios`,
        url: `/admin/customers?user=${p.user_id}`,
      };
    case 'time_off_requested': {
      const range = (a: unknown, b: unknown) => a === b ? dateWithYear(`${a}T12:00:00Z`) : `${dateWithYear(`${a}T12:00:00Z`)} to ${dateWithYear(`${b}T12:00:00Z`)}`;
      return {
        subject: `🌴 Holiday request: ${p.instructor}, ${range(p.from, p.to)}`,
        text: `${hi}\n\n${p.instructor} has asked for time off: ${range(p.from, p.to)}.${p.note ? `\nTheir note: “${p.note}”` : ''}\n\n${Number(p.classes) ? `${p.classes} of their classes fall in these dates. If you approve, choose a cover instructor or cancel each class.` : 'None of their classes are on the timetable in these dates yet.'}\n\nApprove or decline in Admin → Timetable:\n${site()}/admin/timetable\n\nDrop Studios`,
        url: '/admin/timetable',
      };
    }
    case 'time_off_decided': {
      const range = p.from === p.to ? dateWithYear(`${p.from}T12:00:00Z`) : `${dateWithYear(`${p.from}T12:00:00Z`)} to ${dateWithYear(`${p.to}T12:00:00Z`)}`;
      return {
        subject: p.approved ? `✅ Your time off is approved: ${range}` : `Your time off request (${range})`,
        text: `${hi}\n\n${p.approved ? `Your time off from ${range} is approved. We'll arrange cover for your classes. Enjoy the break!` : `Sorry, we can't approve your time off from ${range}.`}${p.note ? `\n\nNote from the studio: “${p.note}”` : ''}\n\n${site()}/teach/profile\n\nDrop Studios`,
        url: '/teach/profile',
      };
    }
    case 'gift_card_redeemed':
      return {
        subject: `🎉 ${p.recipient_name ?? 'Your friend'} has started using your gift`,
        text: `${hi}\n\nGood news: ${p.recipient_name ?? 'your friend'} just redeemed the ${p.plan_name} you gave them. Thank you for bringing someone new to Drop!\n\nDrop Studios`,
        url: '/account',
      };
    // ---------- Studio rental ----------
    case 'rental_requested': {
      const why = ((p.reasons ?? []) as string[]).map((r) => ({ first_time: 'first-time renter', outside_hours: 'outside 07:00–24:00', beyond_12_weeks: 'more than 12 weeks ahead' }[r] ?? r)).join(', ');
      return {
        subject: `🏠 Studio rental request: ${p.group_name ?? p.renter}, ${slot(p.starts_at, p.ends_at)}`,
        text: `${hi}\n\n${p.renter} (${p.renter_email}${p.renter_phone ? `, ${p.renter_phone}` : ''}) wants to rent the studio:\n\n${slot(p.starts_at, p.ends_at)}${p.series ? ` and every week at the same time this month (${p.occurrences} dates)` : ''}\n${p.is_party ? 'Party (cleaning fee included)\n' : ''}${p.group_name ? `Group: ${p.group_name}\n` : ''}${p.people ? `People: ${p.people}\n` : ''}${p.purpose ? `For: ${p.purpose}\n` : ''}Total: ${eur(p.month_total_cents ?? p.total_cents)}\n\nNeeds your approval because: ${why}.\nThe time is held for them until you decide. Approve or decline:\n${site()}/admin/rentals\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    }
    case 'rental_approved': {
      const payBy = p.pay_by ? dayTime(p.pay_by) : null;
      const dates = p.series ? ` (and the other ${Number(p.occurrences) - 1} dates this month)` : '';
      return {
        subject: `Action needed: pay to secure your studio booking`,
        text: `${hi}\n\nGood news: your request to rent Drop Studios on ${slot(p.starts_at, p.ends_at)}${dates} is approved.${p.note ? `\n\nA note from the studio: ${p.note}` : ''}\n\n⚠️ Your booking is NOT confirmed yet. One more step: pay to secure it.\n\n${p.total_cents ? `Total: ${eur(p.total_cents)}\n` : ''}Pay ${payBy ? `by ${payBy}` : `within ${p.pay_within_hours} hours`} to be sure of it. After that the time is open to others (you can still pay later if nobody has booked it):\n${site()}/account#rentals\n\nTap the link, then "Pay" (card, Apple Pay or Google Pay). You’ll get a confirmation email with your invoice as soon as it’s paid.\n\nDrop Studios`,
        url: '/account#rentals',
      };
    }
    case 'rental_pay_reminder': {
      const dates = Number(p.occurrences) > 1 ? ` (and the other ${Number(p.occurrences) - 1} dates)` : '';
      return {
        subject: `⏰ Reminder: your studio booking will be released at ${new Intl.DateTimeFormat('en-IE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(p.pay_by)))}`,
        text: `${hi}\n\nYour approved booking for ${slot(p.starts_at, p.ends_at)}${dates} isn’t paid yet, so it’s not confirmed.\n\nPay by ${dayTime(p.pay_by)} to be sure of it. After that the time is open to others, and you can only pay if nobody has booked it first:\n${site()}/account#rentals\n\n${p.total_cents ? `Total: ${eur(p.total_cents)}\n\n` : ''}If you no longer need it, no need to do anything.\n\nDrop Studios`,
        url: '/account#rentals',
      };
    }
    case 'rental_declined':
      return {
        subject: `About your studio booking request`,
        text: `${hi}\n\nSorry, we can't confirm your request to rent the studio on ${slot(p.starts_at, p.ends_at)}.${p.note ? `\n\n${p.note}` : ''}\n\nYou can choose another time here:\n${site()}/rent\n\nDrop Studios`,
        url: '/rent',
      };
    case 'rental_confirmed':
      return {
        subject: `🎉 Studio booked: ${slot(p.starts_at, p.ends_at)}`,
        text: `${hi}\n\nYou're booked! Drop Studios, 13 Sackville Place, Dublin 1.\n\n${slot(p.starts_at, p.ends_at)}${Number(p.occurrences) > 1 ? ` + ${Number(p.occurrences) - 1} more date${Number(p.occurrences) > 2 ? 's' : ''}` : ''}\nPaid: ${eur(p.paid_cents)}${addons(p)}${p.access_code ? `\n\n🔑 Front door code: ${p.access_code}\nPlease keep the front door closed at all times, for everyone's safety.` : ''}${p.house_rules ? `\n\nHouse rules:\n${String(p.house_rules).split('\n').map((r) => `• ${r}`).join('\n')}` : ''}\n\nNeed another day? Moving is free 7+ days before, or costs 50% of the booking between 7 days and 24 hours before. Cancelling 30+ days before gets 50% back; under 30 days there's no refund. Manage it in the app:\n${site()}/account#rentals${p.invoice ? `\n\n🧾 Your invoice (${(p.invoice as { invoice_no?: string }).invoice_no}) is attached. Need your business name or VAT number on it? Add them under “Business details for invoices” in the app, then download it again from Payments & receipts.` : ''}\n\nDrop Studios`,
        url: '/account#rentals',
      };
    case 'rental_booked':
      return {
        subject: `🏠 Studio booked & paid: ${p.group_name ?? p.renter}, ${slot(p.starts_at, p.ends_at)}`,
        text: `${hi}\n\n${p.renter} paid ${eur(p.paid_cents)} for ${slot(p.starts_at, p.ends_at)}${Number(p.occurrences) > 1 ? ` and ${Number(p.occurrences) - 1} more dates` : ''}.${p.purpose ? `\nFor: ${p.purpose}` : ''}${Number(p.dj_minutes) ? `\n🎧 They booked a DJ for ${Number(p.dj_minutes) / 60} hour${Number(p.dj_minutes) === 60 ? '' : 's'}: please arrange it.` : ''}${Number(p.marketing_weeks) ? `\n📣 Promote their party for ${p.marketing_weeks} week${Number(p.marketing_weeks) === 1 ? '' : 's'} on Drop's social media and the reception TV.` : ''}\n\n${site()}/admin/rentals\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    case 'rental_reminder':
      return {
        subject: `⏰ Tomorrow: your studio booking at Drop`,
        text: `${hi}\n\nA reminder that you've booked Drop Studios for ${slot(p.starts_at, p.ends_at)}.\n13 Sackville Place, Dublin 1 (near O'Connell Street).${p.access_code ? `\n\n🔑 Front door code: ${p.access_code}\nPlease keep the front door closed at all times.` : ''}\n\nNo food or drinks in the dance room, and please put everything back as you found it. Enjoy!\n\nDrop Studios`,
        url: '/account#rentals',
      };
    case 'rental_owner_reminder':
      return {
        subject: `⏰ Studio rental ${p.when}: ${p.group_name ?? p.renter}, ${slot(p.starts_at, p.ends_at)}`,
        text: `${hi}\n\nReminder: ${p.group_name ?? p.renter} has the studio ${p.when}, ${slot(p.starts_at, p.ends_at)}.\nContact: ${p.renter}${p.renter_phone ? `, ${p.renter_phone}` : ''}${p.renter_email ? `, ${p.renter_email}` : ''}${p.is_party ? '\nIt’s a party (cleaning fee paid).' : ''}${p.people ? `\nPeople: ${p.people}` : ''}\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    case 'rental_next_month_due':
      return {
        subject: `📅 Keep your weekly studio slot: pay for next month`,
        text: `${hi}\n\nYour ${p.count} studio dates next month (from ${slot(p.first_at, null)}) are kept for you until ${dayTime(p.deadline)}. Pay ${eur(p.total_cents)} before then to keep them; after that they become available to others.\n\n${site()}/account#rentals\n\nDrop Studios`,
        url: '/account#rentals',
      };
    case 'rental_released':
      return {
        subject: `Your weekly studio slot was released`,
        text: `${hi}\n\nNext month's payment for your weekly studio slot wasn't received, so those dates (from ${slot(p.first_at, null)}) are now free for others to book. If you'd still like them, book again here (if they're still free):\n${site()}/rent\n\nDrop Studios`,
        url: '/rent',
      };
    case 'rental_cancelled':
      return p.owner ? {
        subject: `Studio rental cancelled: ${p.group_name ?? p.renter}, ${slot(p.starts_at, p.ends_at)}`,
        text: `${hi}\n\n${p.renter} cancelled their studio booking for ${slot(p.starts_at, p.ends_at)}.${p.reason ? `\n\nTheir reason: "${p.reason}"\n` : ''} ${Number(p.refund_cents) ? `Refund due: ${eur(p.refund_cents)}. It isn't sent until you press Refund now in Admin → Overview → Rental refunds:\n${site()}/admin#rental-refunds\n` : 'No refund (too close to the date under the cancellation policy, or not paid).'} The time is free again.\n\nDrop Studios`,
        url: '/admin/rentals',
      } : {
        subject: `Your studio booking is cancelled`,
        text: `${hi}\n\nYour studio booking for ${slot(p.starts_at, p.ends_at)} is cancelled. ${Number(p.refund_cents) ? `You'll get a refund of ${eur(p.refund_cents)} to your card. We'll email you when it's sent; it usually shows within 5–10 working days after that.` : 'As it was too close to the date under our cancellation policy (or not paid), there is no refund.'}\n\nDrop Studios`,
        url: '/account#rentals',
      };
    case 'rental_rescheduled':
      return {
        subject: p.owner ? `Studio rental moved: ${p.group_name ?? p.renter}` : `Your studio booking was moved`,
        text: `${hi}\n\n${p.owner ? `${p.renter} moved their booking` : 'Your studio booking has moved'}: from ${slot(p.starts_at, p.ends_at)} to ${slot(p.new_starts_at, p.new_ends_at)}.\n\nDrop Studios`,
        url: p.owner ? '/admin/rentals' : '/account#rentals',
      };
    case 'rental_blocks_confirm': {
      const slots = (Array.isArray(p.slots) ? p.slots : []) as { title: string; day: string; from: string; to: string }[];
      const month = new Intl.DateTimeFormat('en-IE', { timeZone: TZ, month: 'long' }).format(new Date(String(p.first_at)));
      const by = new Intl.DateTimeFormat('en-IE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(String(p.confirm_by)));
      const list = slots.map((x) => `• ${x.title}: ${x.day}s ${x.from}–${x.to}`).join('\n');
      return {
        subject: p.late ? `⚠️ Still waiting: are the ${month} regular hires staying?` : `📅 Please confirm: do these regular hires stay in ${month}?`,
        text: `${hi}\n\n${p.late ? `These ${month} times were due to be confirmed by ${by}. They're still closed for studio rental until you decide` : `Please confirm by ${by} whether these times stay closed for studio rental in ${month}`}:\n\n${list}\n\nKeep them or free them (all at once or one by one) in Admin → Studio rental → Regular hires:\n${site()}/admin/rentals\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    }
    case 'rental_problem':
      return {
        subject: `⚠️ Studio rental payment needs a look`,
        text: p.class_skipped
          ? `${hi}\n\nThe weekly class "${p.class_skipped}" on ${slot(p.starts_at, null)} wasn't added to the timetable because the studio is rented then (${p.renter}). If the class should go ahead, move the rental or add the class yourself in the admin timetable.\n\n${site()}/admin/rentals\n\nDrop Studios`
          : `${hi}\n\n${p.renter} paid for ${p.lost} studio date(s) after their hold ran out, and someone else had already booked that time. Please check and refund or move them:\n${site()}/admin/rentals\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    case 'rental_report': {
      const label = p.kind === 'daily' ? 'Daily' : p.kind === 'weekly' ? 'Weekly' : 'Monthly';
      const span = p.kind === 'daily' ? 'Tomorrow' : p.kind === 'weekly' ? 'This week' : 'This month';
      const past = p.kind === 'daily' ? 'Today' : p.kind === 'weekly' ? 'Last week' : 'Last month';
      const up = (Array.isArray(p.upcoming) ? p.upcoming : []) as { starts_at: string; ends_at: string; who: string; party: boolean; status: string }[];
      return {
        subject: `🏠 ${label} studio rental report: ${up.filter((u) => u.status === 'confirmed').length} booked ${span.toLowerCase()}`,
        text: `${hi}\n\nThamires' ${label.toLowerCase()} studio rental report.\n\n${past}: ${Number(p.past_hours).toFixed(1)} hours rented, ${eur(p.past_revenue_cents)} received, ${p.new_requests} new booking${Number(p.new_requests) === 1 ? '' : 's'}.\n\n${span}: ${up.length ? up.map((u) => `• ${slot(u.starts_at, u.ends_at)}: ${u.who}${u.party ? ' (party)' : ''}${u.status !== 'confirmed' ? ` [${u.status.replace('_', ' ')}]` : ''}`).join('\n') : 'no bookings yet.'}\n${Number(p.pending_approval) ? `\n⏳ ${p.pending_approval} request${Number(p.pending_approval) === 1 ? '' : 's'} waiting for your approval.` : ''}${Number(p.unpaid_next_month) ? `\n📅 ${p.unpaid_next_month} weekly renter${Number(p.unpaid_next_month) === 1 ? ' hasn’t' : 's haven’t'} paid next month yet.` : ''}\n\n${site()}/admin/rentals\n\nDrop Studios`,
        url: '/admin/rentals',
      };
    }
    case 'membership_cancelled': {
      const n = Number(p.bookings_cancelled) || 0;
      return {
        subject: `Your ${p.plan_name} has been cancelled`,
        text: `${hi}\n\nAs agreed, your ${p.plan_name} has been cancelled${p.reason ? ` (${p.reason})` : ''}.${n ? `\nYour ${n} upcoming booking${n === 1 ? ' has' : 's have'} been cancelled too.` : ''}\n\nIf this doesn't look right, just reply to this email or talk to us at reception.\n\nDrop Studios`,
        url: '/account',
      };
    }
    case 'attendance_reminder':
      return {
        subject: `${p.stage === '15' ? '⏰ Reminder: ' : ''}Mark today’s ${p.title} attendance`,
        text: `${hi}\n\n${p.unmarked} ${Number(p.unmarked) === 1 ? 'person is' : 'people are'} still unmarked for today’s ${p.title}. It takes 10 seconds: open the class list and tap Here or No-show.\n\n${site()}/\n\nThanks!\nDrop Studios`,
        url: '/',
      };
    case 'pack_ending': {
      const left = Number(p.classes_remaining);
      return {
        subject: left === 0 ? `You’ve used your ${p.plan_name}: keep the rhythm going 💃` : `Your ${p.plan_name} ends on ${day(p.expires_at)}`,
        text: `${hi}\n\n${left === 0 ? `You’ve danced all the classes on your ${p.plan_name}. We loved having you!` : `Your ${p.plan_name} ends on ${day(p.expires_at)}${left ? ` and you still have ${left} ${left === 1 ? 'class' : 'classes'} to use, so book them in time` : ''}.`}\n\nWant to keep dancing? A monthly plan keeps your spot in class every week, from 4 classes a month:\n${site()}/memberships\n\nAny questions, just reply or ask us at reception.\n\nSee you on the floor!\nDrop Studios`,
        url: '/memberships',
      };
    }
    case 'intro_finished':
    case 'intro_upgrade_followup': {
      const plans = (Array.isArray(p.plans) ? p.plans : []) as { code: string; name: string; price_cents: number; classes: number; highlight: string | null }[];
      const list = plans.map((x) => `• ${x.name}: ${x.classes} classes a month, ${eur(x.price_cents)}/month${x.highlight === 'recommended' ? ' (most popular)' : ''}\n  ${site()}/checkout/${x.code}`).join('\n');
      return n.kind === 'intro_finished'
        ? {
          subject: 'You did it! 🎉 Your intro classes are done',
          text: `${hi}\n\nThat was your last class on the ${p.plan_name}. We loved having you on the floor!\n\nKeep the rhythm going with a monthly plan. One tap and you’re in:\n\n${list}\n\nMulti-Style and Committed book any class style (Single Style is one style), and you can pause your plan when you travel.\n\nSee you next week?\nDrop Studios\n\nDon’t want these emails? Turn off email updates in My Membership.`,
          url: '/memberships',
        }
        : {
          subject: 'Keep your spot in class 💃',
          text: `${hi}\n\nYesterday was your last intro class. The best way to keep improving is to keep coming every week, and a monthly plan makes it easy (and cheaper than paying per class):\n\n${list}\n\nQuestions about which plan fits you? Just reply, or ask us at reception.\n\nDrop Studios\n\nDon’t want these emails? Turn off email updates in My Membership.`,
          url: '/memberships',
        };
    }
    case 'winback':
      return {
        subject: 'We miss you at Drop 💛',
        text: `${hi}\n\nIt’s been a little while since your last class and we miss seeing you on the dance floor!\n\nHere’s what’s on this week, in case something catches your eye:\n${site()}/timetable\n\nIf anything’s stopping you from coming (times, styles, anything at all), just reply and tell us. We read every message.\n\nDrop Studios\n\nDon’t want these emails? Turn off email updates in My Membership.`,
        url: '/timetable',
      };
    case 'studio_message':
      // A personal message from the studio to one person (written by an admin).
      return { subject: String(p.subject), text: `${hi}\n\n${p.body}\n\n${p.signoff ?? 'Drop Studios'}`, url: String(p.url ?? '/') };
    case 'rental_opening': {
      // Owner reminder: open the studio for a rental outside class times.
      const t = (iso: unknown) => new Intl.DateTimeFormat('en-IE', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(String(iso)));
      const dayKey = (iso: unknown) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(String(iso)));
      const slot = `${t(p.starts_at)}–${t(p.ends_at)}`;
      const who = String(p.who ?? 'A rental');
      const lines = [
        `${p.source === 'hire' ? 'Regular hire' : 'Rental'}: ${who}`,
        `When: ${when(p.starts_at)}–${t(p.ends_at)}`,
        p.renter && p.renter !== who ? `Booked by: ${p.renter}` : '',
        p.phone ? `Phone: ${p.phone}` : '',
        p.purpose ? `For: ${p.purpose}` : '',
        p.people ? `People: ${p.people}` : '',
      ].filter(Boolean).join('\n');
      return p.phase === 'two_hours'
        ? {
          subject: `🔑 Open the studio at ${t(p.starts_at)}: ${who} (${slot})`,
          text: `${hi}\n\nThe studio needs opening in about 2 hours. No class is on before this booking.\n\n${lines}\n\nDrop Studios`,
          url: '/admin/rentals',
        }
        : {
          subject: `🔑 ${dayKey(p.starts_at) === dayKey(new Date().toISOString()) ? 'Today' : 'Tomorrow'}: open the studio for ${who} at ${t(p.starts_at)}`,
          text: `${hi}\n\nReminder: there's a booking outside class times, so someone needs to open the studio.\n\n${lines}\n\nYou'll get another reminder 2 hours before.\n\nDrop Studios`,
          url: '/admin/rentals',
        };
    }
    case 'test_message':
      return {
        subject: 'Drop Studios: notifications are working ✅',
        text: `${hi}\n\nThis is a test message from the Drop Studios app. If you can read it, email (and, if enabled, phone) notifications are set up correctly.\n\nDrop Studios`,
        url: '/account',
      };
    default:
      return null;
  }
}
