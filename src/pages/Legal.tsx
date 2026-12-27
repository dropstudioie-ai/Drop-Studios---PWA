import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import type { AppSettings } from '../api/types';
import { useAsync } from '../lib/useAsync';
import { cutoffLabel, DEFAULT_POLICY } from '../domain/booking';
import { durationLabel } from '../domain/plans';
import { formatKey } from '../domain/time';
import { DATA_PROCESSORS, POLICIES_UPDATED, STUDIO } from '../config/studio';

// Rules shown on these pages come from the live studio settings, so the text
// always matches what the booking system enforces.
type Rules = Pick<AppSettings,
  'booking_window_days' | 'cancellation_cutoff_minutes' | 'late_cancel_restores_class' | 'no_show_restores_class' |
  'activation_policy' | 'max_pause_days_per_year' | 'min_pause_days'>;

export const DEFAULT_RULES: Rules = {
  ...DEFAULT_POLICY,
  no_show_restores_class: false,
  activation_policy: 'on_purchase',
  max_pause_days_per_year: 90,
  min_pause_days: 7,
};

const who = STUDIO.legalName ? `${STUDIO.legalName}, trading as ${STUDIO.name}` : STUDIO.name;

function LegalShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-black sm:text-4xl">{title}</h1>
      <p className="mt-2 text-sm text-muted">Last updated {formatKey(POLICIES_UPDATED, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <div className="mt-8 space-y-8 text-ink-soft [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-ink [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1 [&_p]:leading-relaxed [&_ul]:space-y-1.5">
        {children}
      </div>
      <p className="mt-10 border-t border-line pt-6 text-sm text-muted">
        Questions? Contact us at <a className="font-semibold text-brand-700" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a>
        {STUDIO.phone && <> or <a className="font-semibold text-brand-700" href={STUDIO.phoneHref}>{STUDIO.phone}</a></>}.
        {' '}See also our <Link className="font-semibold text-brand-700" to={title.startsWith('Terms') ? '/privacy' : '/terms'}>{title.startsWith('Terms') ? 'Privacy Policy' : 'Terms & Conditions'}</Link>.
      </p>
    </article>
  );
}

function useRules(): Rules {
  const s = useAsync(() => api.settings(), []);
  return s.data ?? DEFAULT_RULES;
}

export function TermsContent({ rules }: { rules: Rules }) {
  const cutoff = cutoffLabel(rules.cancellation_cutoff_minutes);
  const months = Math.round(rules.max_pause_days_per_year / 30);
  return (
    <>
      <section>
        <h2>1. About these terms</h2>
        <p>
          These terms apply when you create an account, buy a membership or ticket, or book a class with {who},
          {' '}{STUDIO.address}. By using the app you agree to them. Nothing in these terms affects your statutory rights as a consumer.
        </p>
      </section>

      <section>
        <h2>2. Your account</h2>
        <ul>
          <li>You must be at least 16 to create an account. Younger dancers must be registered by a parent or guardian, who accepts these terms on their behalf.</li>
          <li>Your account is personal. Keep your password private and don’t share your account or memberships.</li>
          <li>Please keep your details accurate so we can reach you about your classes.</li>
          <li>You need to add a clear photo of yourself to your profile before booking, so our staff can recognise you at the door.</li>
          <li>Teens aged 12 to 17 are added by a parent or legal guardian under “Your teens” on the parent’s account. The parent accepts these terms for them, books and cancels their classes, keeps their medical and contact details up to date, and arranges how they get to and from the studio. Teens don’t have their own login.</li>
          <li>Drop never photographs or films under-18s and never sends them emails or offers. Their teacher sees their age, medical notes and the parent’s contact details so they can look after them in class. How we keep teens safe is set out in our <Link className="font-semibold text-brand-700" to="/safeguarding">Child Safeguarding Statement</Link>.</li>
          <li>A pass given to a teen is only used for that teen’s classes. A parent can also book a teen’s class with the parent’s own pass.</li>
        </ul>
      </section>

      <section>
        <h2>3. Memberships</h2>
        <p>We offer a one-off <strong>Intro Offer</strong> and <strong>monthly memberships</strong>. Prices are in euro and are shown, with all the conditions below, before you pay.</p>
        <h3>Intro Offer (one-off)</h3>
        <ul>
          <li>The Intro Offer is for first-time customers only. It is paid once and never renews automatically.</li>
          <li>
            {rules.activation_policy === 'on_purchase'
              ? 'It is activated when your payment is confirmed'
              : 'It is activated when you make your first booking with it'}
            {' '}and is valid for the period shown, ending at the end of its last day (Irish time). Classes not used by then are lost.
          </li>
        </ul>
        <h3>Monthly memberships</h3>
        <ul>
          <li><strong>Length and billing.</strong> A monthly membership lasts 3 months. You pay once a month, on the same day of the month as your first payment (or the last day of a shorter month), to the card you pay with: 3 payments in total. The card is stored securely by Square for these payments. After the third month the membership ends; it does not renew automatically.</li>
          <li><strong>Classes.</strong> Each paid month gives you the number of classes shown on your plan. They are added when that month’s payment goes through.</li>
          <li><strong>Unused classes.</strong> On Single Style, Multi-Style and Committed, classes you don’t use expire at the end of each billing month and don’t carry over. On All In, unused classes roll over to the following month until the end of your 3 months; anything left then expires.</li>
          <li><strong>Cancelling.</strong> You can cancel at any time with no penalty: in My Membership, by emailing {STUDIO.email}, at reception, or through your bank. If you cancel at least 72 hours before your next payment, no further payments are taken. If you cancel later, that payment is still taken and your membership ends after that month. You keep your classes until the end of the month you’ve paid for.</li>
          <li><strong>Pausing.</strong> If you pause your membership, your next payment date (and the end of your membership) moves back by the number of paused days.</li>
          <li><strong>Upgrading.</strong> Once you’ve used your classes for the month, you can upgrade to a plan with more classes. Your current membership stops (no further payments for it) and the new one starts straight away with its own 3 months.</li>
          <li><strong>Failed payments.</strong> If a monthly payment fails, no classes are added for that month until it is paid. Square emails you a link to pay.</li>
          <li><strong>Loyalty reward.</strong> If you complete all 3 months and then sign up for a monthly membership again, we add 3 free classes that you can use for any class within 7 days.</li>
          <li><strong>Price changes.</strong> The monthly price is fixed for your membership. Price changes apply to new memberships only.</li>
        </ul>
        <h3>All memberships</h3>
        <ul>
          <li>Unused classes have no cash value and are not refunded, except as described in section 8.</li>
          <li>The <strong>Single Style</strong> membership can only be used for the dance style you choose at purchase. This can’t be changed later. Multi-style memberships can be used for any eligible style.</li>
          <li>Some classes, such as workshops and special events, are not included in memberships. The app tells you before you book.</li>
        </ul>
      </section>

      <section>
        <h2>4. Booking and cancelling classes</h2>
        <ul>
          <li>You can book classes up to {durationLabel(rules.booking_window_days)} in advance. Each booking uses one class from your membership.</li>
          <li>If you cancel at least <strong>{cutoff} before</strong> the class starts, the class is returned to your membership.</li>
          <li>
            {rules.late_cancel_restores_class
              ? `If you cancel later than ${cutoff} before the class, the class is still returned.`
              : `If you cancel later than ${cutoff} before the class, the class is used and not returned.`}
            {' '}
            {rules.no_show_restores_class
              ? 'If you don’t attend without cancelling, the class is returned.'
              : 'If you don’t attend without cancelling, the class is used and not returned.'}
          </li>
          <li>Classes have a limited number of spots. A booking is only confirmed once the app shows it as booked.</li>
          <li>If we cancel a class, any class used for it is returned to your membership and we’ll let you know.</li>
        </ul>
      </section>

      <section>
        <h2>5. Pausing your membership</h2>
        <ul>
          <li>Pausing a monthly membership also moves your next payment date back by the paused days.</li>
          <li>You can pause an active membership for up to {months} months ({rules.max_pause_days_per_year} days) per calendar year. Each pause must be at least {rules.min_pause_days} days.</li>
          <li>Your expiry date moves back by the number of paused days.</li>
          <li>You can’t book classes while paused. After a pause ends (including if you end it early), you can start a new pause 10 days later.</li>
          <li>You can’t book classes during a pause, and a pause can’t include dates you’ve already booked.</li>
          <li>You can end a pause early. Your expiry date is then recalculated.</li>
        </ul>
      </section>

      <section>
        <h2>6. Drop In classes and event tickets</h2>
        <ul>
          <li>A <strong>Drop In</strong> is a one-off payment for a single class, at the price shown for that class. You don’t need a membership.</li>
          <li>Workshop and event <strong>tickets</strong> are a one-off payment for a specific event.</li>
          <li>Your spot is held for about 30 minutes while you pay and is released if payment isn’t completed.</li>
          <li>Event and workshop tickets can be cancelled in the app up to 7 days before the event, and we refund you. Within 7 days of the event, tickets are non-refundable.</li>
          <li>Drop Ins can be cancelled in the app up to 1 hour before the class, for a class credit or a refund request.</li>
          <li>If we cancel or reschedule a class or event, we refund you.</li>
        </ul>
      </section>

      <section>
        <h2>7. Payments</h2>
        <p>
          Online payments are processed securely by Square. We never see or store your full card details.
          The final amount is shown before you pay. Payments made in the studio are recorded in your account in the same way.
        </p>
      </section>

      <section>
        <h2>8. Your right to cancel a purchase</h2>
        <ul>
          <li>You can cancel a membership bought online within <strong>14 days</strong> of buying it by emailing {STUDIO.email}. For a monthly membership, the 14 days start from your first payment.</li>
          <li>By buying, you ask us to make your membership available straight away. If you have already used classes when you cancel, we deduct their value (the price divided by the number of classes, for each class used) and refund the rest.</li>
          <li>Refunds are made to your original payment method within 14 days of your request.</li>
          <li>This right does not apply to Drop Ins or tickets, which are for a class or event on a specific date.</li>
        </ul>
      </section>

      <section>
        <h2>9. Health and safety</h2>
        <ul>
          <li>Dance and fitness classes are physically demanding. Take part at a level that is right for you and stop if you feel pain, dizziness or discomfort.</li>
          <li>Tell your instructor before class about any injury, medical condition or pregnancy. If in doubt, ask your doctor before starting.</li>
          <li>Follow your instructor’s directions and wear suitable clothing and footwear.</li>
          <li>Please look after your belongings. We can’t be responsible for items left in the studio, except where the loss is caused by our negligence.</li>
        </ul>
      </section>

      <section>
        <h2>10. Studio conduct</h2>
        <p>
          Please treat instructors and other dancers with respect. We may refuse entry to, or cancel the account of, anyone whose behaviour
          is abusive or unsafe. If we do, we refund any unused classes.
        </p>
      </section>

      <section>
        <h2>11. Changes to the timetable</h2>
        <p>
          We may change class times, instructors or the timetable. If a class you booked is cancelled, the class is returned to your membership
          (or your ticket refunded) and we’ll let you know.
        </p>
      </section>

      <section>
        <h2>12. Our responsibility to you</h2>
        <p>
          We provide our classes with reasonable care and skill. Nothing in these terms limits our liability for death or personal injury caused
          by our negligence, for fraud, or for anything else that cannot be limited by law. Otherwise we are not responsible for losses that
          were not foreseeable, and our liability for any purchase is limited to the amount you paid for it.
        </p>
      </section>

      <section>
        <h2>13. Changes to these terms</h2>
        <p>
          We may update these terms. The version in force when you bought a membership or ticket applies to that purchase. We’ll tell you about
          significant changes through the app or by email.
        </p>
      </section>

      <section>
        <h2>14. Law</h2>
        <p>
          These terms are governed by Irish law. Disputes may be brought in the Irish courts, or in the courts of the country where you live if
          you are a consumer living elsewhere in the EU.
        </p>
      </section>
    </>
  );
}

export function PrivacyContent() {
  return (
    <>
      <section>
        <h2>1. Who we are</h2>
        <p>
          {who}, {STUDIO.address}, is the controller of the personal data described here. Contact us about your data at{' '}
          <a className="font-semibold text-brand-700" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a>.
        </p>
      </section>

      <section>
        <h2>2. What we collect</h2>
        <ul>
          <li><strong>Account details:</strong> your name, email address and, if you give it, your mobile number. Your password is stored by our login provider in a protected (hashed) form; we can’t see it.</li>
          <li><strong>Date of birth:</strong> so your teacher can wish you a happy birthday, and to confirm you’re old enough to have an account. Studio staff see it; your teacher sees only that it’s your birthday (and your age that day).</li>
          <li><strong>Profile photo:</strong> the photo you add to your account, so staff can recognise you at check-in. Only you and studio staff can see it, and replacing it deletes the old one.</li>
          <li><strong>Membership and booking records:</strong> what you bought, classes remaining, activation and expiry dates, pauses, bookings, cancellations and attendance.</li>
          <li><strong>Payment records:</strong> amount, date, status and the payment reference. Card details are handled by Square and never reach us.</li>
          <li><strong>Preferences:</strong> whether you want news by email and, if you turn them on, the technical address your device uses for app notifications.</li>
          <li><strong>Staff records:</strong> notes of changes our staff make to your account (for example classes granted or a pause added), kept for accountability.</li>
        </ul>
      </section>

      <section>
        <h2>3. Why we use it</h2>
        <ul>
          <li><strong>To run your account, memberships and bookings</strong>, and to tell you about changes to your classes: necessary for our contract with you.</li>
          <li><strong>To check you in with your profile photo</strong>: our legitimate interest in making sure bookings are used by the person who made them.</li>
          <li><strong>To let teachers see who is booked into their class</strong> (name, photo, whether it’s your first class, birthdays): our legitimate interest in running safe, welcoming classes. Teachers only see the lists for the classes they teach.</li>
          <li><strong>To process payments and keep accounting records</strong>: contract and legal obligation (tax law).</li>
          <li><strong>To keep the service secure, prevent misuse and understand how classes are used</strong> (for example attendance totals): our legitimate interests in running the studio.</li>
          <li><strong>To send you reminders and updates</strong> about your classes, bookings and membership, by email and (if you allow them on your device) phone notifications. These are on by default; you can turn either off at any time in My Membership.</li>
          <li><strong>To send you news and offers</strong>: only with your consent, which you can withdraw at any time in My Membership.</li>
          <li><strong>To send app notifications</strong>: only if you turn them on, and you can turn them off in your device settings.</li>
        </ul>
      </section>

      <section>
        <h2>4. Who we share it with</h2>
        <p>We don’t sell your data or use it for advertising. We use these service providers, who process it on our instructions:</p>
        <ul>
          {DATA_PROCESSORS.map((p) => (
            <li key={p.name}><strong>{p.name}</strong>: {p.purpose} ({p.location})</li>
          ))}
        </ul>
        <p className="mt-3">
          Square also uses payment data for its own fraud-prevention and legal obligations. We may share data with authorities where the law requires it.
        </p>
        <p className="mt-3">
          If you book through Wellhub, we exchange booking and attendance details with Wellhub (see section 10).
        </p>
      </section>

      <section>
        <h2>5. Transfers outside the EU</h2>
        <p>
          Where a provider processes data outside the European Economic Area, the transfer is protected by the EU–US Data Privacy Framework or
          the European Commission’s Standard Contractual Clauses.
        </p>
      </section>

      <section>
        <h2>6. How long we keep it</h2>
        <ul>
          <li>Account, date of birth, profile photo, membership and booking data: while your account is open. If you ask us to delete your account, we delete or anonymise it within 30 days.</li>
          <li>Payment and accounting records: 6 years, as required by Irish tax law.</li>
          <li>Email preferences: until you change them or close your account.</li>
          <li>Wellhub bookings and visits: see section 10.</li>
        </ul>
      </section>

      <section>
        <h2>7. Cookies and storage on your device</h2>
        <p>
          We don’t use advertising or analytics cookies, and the app doesn’t load anything from third-party trackers. The app stores only what it
          needs to work: your login session, an offline copy of the app and timetable so it opens without a connection, and whether you dismissed
          the “install the app” message. Because this storage is strictly necessary, it doesn’t require consent.
        </p>
      </section>

      <section>
        <h2>8. Your rights</h2>
        <p>
          You can ask us for a copy of your data, to correct it, to delete it, to restrict or object to how we use it, or to receive it in a
          portable format. Email {STUDIO.email}; we’ll reply within one month. You can update your name, phone and email preferences yourself in My Membership.
        </p>
        <p className="mt-3">
          If you’re unhappy with how we handle your data, you can complain to the Data Protection Commission at{' '}
          <a className="font-semibold text-brand-700" href="https://www.dataprotection.ie" target="_blank" rel="noreferrer">dataprotection.ie</a>.
        </p>
      </section>

      <section>
        <h2>9. Children</h2>
        <p>Accounts are for people aged 16 and over. Younger dancers must be registered by a parent or guardian.</p>
        <p>For teens (12 to 17) added by a parent we keep their name, date of birth, any medical notes, emergency contact and who collects them. Only the parent, studio staff and the teacher of their class can see these details. We never take photos of under-18s, never send them marketing, and never use their details for our AI assistant or AI images.</p>
      </section>

      <section>
        <h2>10. If you come to Drop through Wellhub</h2>
        <p>
          Wellhub (formerly Gympass) is an employee wellbeing platform. If you book or check in at Drop with Wellhub, Wellhub is a separate
          company that decides how it uses your data under its own privacy notice. This section covers what Drop does with the details it
          receives.
        </p>
        <ul>
          <li><strong>What Wellhub sends us:</strong> your name, email address and Wellhub ID, the Drop classes you book or cancel, and your
            check-ins at the studio. Wellhub also sends where your phone was when you checked in, and sometimes your phone number; we don’t keep either.</li>
          <li><strong>What we send Wellhub:</strong> our class times and free spaces, whether your booking is accepted, and confirmation of your
            visit, which is how Wellhub pays the studio.</li>
          <li><strong>Why:</strong> to give you the class you booked, let your teacher see your name on the class list, check you in, and be
            paid for your visit (our legitimate interest in running the studio and keeping accounting records).</li>
          <li><strong>If you also have a Drop account</strong>, we match it by email address to see how many Wellhub visitors go on to join
            Drop (our legitimate interest in understanding our business). You can object to this at any time by emailing us.</li>
          <li>We don’t send Wellhub members marketing and don’t add them to our mailing list.</li>
          <li><strong>How long we keep it:</strong> Wellhub’s messages to us for 90 days; your name and email for 12 months after your class;
            your Wellhub ID and the record of your bookings and visits for 6 years, as accounting records for Wellhub’s payments to the studio.</li>
        </ul>
      </section>

      <section>
        <h2>11. Security</h2>
        <p>
          Data is sent over encrypted connections and stored with access controls, so each customer can see only their own records and only
          authorised staff can see customer accounts.
        </p>
      </section>

      <section>
        <h2>12. Changes</h2>
        <p>We’ll update this page if how we use your data changes, and tell you about significant changes through the app or by email.</p>
      </section>
    </>
  );
}

export function Terms() {
  const rules = useRules();
  return <LegalShell title="Terms & Conditions"><TermsContent rules={rules} /></LegalShell>;
}

export function Privacy() {
  return <LegalShell title="Privacy Policy"><PrivacyContent /></LegalShell>;
}
