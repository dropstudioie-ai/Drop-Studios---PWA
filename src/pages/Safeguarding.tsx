import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { STUDIO } from '../config/studio';
import { formatKey } from '../domain/time';

/** Date of the current Child Safeguarding Statement. Review it at least every 24 months. */
export const SAFEGUARDING_UPDATED = '2026-12-08';
export const SAFEGUARDING_REVIEW_BY = '2028-12-31';

const DLP = { name: 'Jorge dos Santos', phone: STUDIO.phone, phoneHref: STUDIO.phoneHref };
const DEPUTY = { name: 'Ana Souto', phone: '083 207 6911', phoneHref: 'tel:+353832076911' };

const RISKS: { risk: string; how: ReactNode }[] = [
  { risk: 'Teens attend classes alongside adults they do not know',
    how: 'Teachers can see on the class list which attendees are under 18, with their age and guardian. Adults are told in our Terms that teens may be in class. Any adult whose behaviour towards a teen is inappropriate is removed and their membership reviewed.' },
  { risk: 'A staff member or volunteer is unsuitable to work with children',
    how: 'Everyone who teaches or supervises teens is Garda vetted before they start, gives two references and reads this statement.' },
  { risk: 'Harm in changing rooms or toilets',
    how: 'Adults are asked not to change in front of teens where possible. No staff member enters a changing area while a teen is using it, except in an emergency. Phones and cameras are not used in changing areas.' },
  { risk: 'Photos or videos of teens are taken or shared',
    how: 'Drop never photographs or films teens, and the Drop app blocks a profile photo for a teen. Teachers filming a class make sure no teen is in shot. Members are asked not to film teens.' },
  { risk: 'Inappropriate online contact',
    how: 'Staff contact a teen only through their parent or guardian, never by private message on Instagram, WhatsApp or any other channel. Drop sends no emails or marketing to teens, and teens are not given access to our AI assistant.' },
  { risk: 'A staff member is alone with a teen',
    how: 'No one-to-one sessions with a teen unless a parent or another adult is present, or the door is open and the studio is in view. Private lessons for teens need a parent’s written agreement.' },
  { risk: 'Physical contact when correcting technique',
    how: 'Teachers correct teens by demonstration and words first. Touch only when needed, on hands, arms or shoulders, after asking the teen first, and always in the open. A teen can say no without explaining.' },
  { risk: 'A teen is not collected, or leaves with the wrong person',
    how: 'Parents name who collects their teen when they add them in the app. A teen under 16 is not left alone after class; staff wait with them in a public area and call the parent. A teen leaving with someone other than the named person needs the parent’s confirmation.' },
  { risk: 'Medical emergency or injury',
    how: 'Parents record medical needs and an emergency contact in the app, and teachers see them on the class list. A first-aid kit is kept at reception. Injuries are recorded in the incident book and the parent is told the same day.' },
  { risk: 'Bullying, by other teens or by adults',
    how: 'Our rules of behaviour apply to everyone in the studio. Teens are told they can speak to any teacher or the Designated Liaison Person. Reports are recorded and followed up with the parents involved.' },
  { risk: 'Outside hirers run their own sessions for children',
    how: 'Hirers running any session for under-18s must confirm in writing that they have their own Child Safeguarding Statement and that their staff are Garda vetted, and give us a copy.' },
  { risk: 'Teens’ personal data is misused',
    how: 'Only the parent and Drop admins can see a teen’s details. Teachers see only what they need for the class (age, guardian, medical notes, emergency contact). Data is deleted when the parent removes the teen.' },
  { risk: 'Events, parties and showcases',
    how: 'Teens attend Drop events only with a parent’s permission. No alcohol is given to anyone under 18. Late-night events are adults only.' },
  { risk: 'Staff do not know how to spot or report a concern',
    how: 'Everyone working with teens completes Tusla’s free Introduction to Children First e-learning and reads this statement before their first class.' },
];

const date = (k: string) => formatKey(k, { day: 'numeric', month: 'long', year: 'numeric' });

export function Safeguarding() {
  return (
    <article className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-black sm:text-4xl">Child Safeguarding Statement</h1>
      <p className="mt-2 text-sm text-muted">Last updated {date(SAFEGUARDING_UPDATED)} · next review by {date(SAFEGUARDING_REVIEW_BY)}</p>
      <div className="mt-8 space-y-8 text-ink-soft [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-ink [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:font-bold [&_h3]:text-ink [&_ol>li]:ml-5 [&_ol>li]:list-decimal [&_ol>li]:pl-1 [&_ol]:space-y-1.5 [&_p]:leading-relaxed">
        <p className="text-lg text-ink">
          {STUDIO.name} keeps every child safe from harm while they dance with us. This statement covers teens aged 12–17
          who attend our classes at {STUDIO.address}, and it meets the requirements of the Children First Act 2015.
        </p>

        <section>
          <h2>Our service</h2>
          <p>
            {STUDIO.legalName}, trading as {STUDIO.name}, runs dance classes, workshops and events for adults and for teens aged 12–17.
            A parent or guardian adds their teen to their own Drop account and books classes for them; teens have no login of their own.
            Teens currently join the same classes as adults. Drop teachers (paid and volunteer), front-desk staff and outside hirers who rent the studio may work with teens.
          </p>
          <h3>Our principles</h3>
          <ol>
            <li>The safety and welfare of every child comes first, ahead of any other interest.</li>
            <li>Every child has the right to be protected from harm, whatever their age, gender, ability, race, religion or background.</li>
            <li>Everyone at Drop has a responsibility to report a concern. Nobody keeps a worry about a child to themselves.</li>
            <li>We work in partnership with parents and guardians, and we listen to teens.</li>
            <li>We follow Children First: National Guidance for the Protection and Welfare of Children (2017) and the Children First Act 2015.</li>
            <li>We share information about a child only with people who need it to keep that child safe, in line with GDPR.</li>
          </ol>
        </section>

        <section>
          <h2>Risk assessment</h2>
          <p>We looked at what could harm a teen while they are with Drop. Each risk below has the steps we take to manage it.</p>
          <div className="mt-4 space-y-3">
            {RISKS.map((r, i) => (
              <div key={r.risk} className="rounded-xl border border-line p-4">
                <p className="font-bold text-ink">{i + 1}. {r.risk}</p>
                <p className="mt-1 text-sm">{r.how}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2>Procedures</h2>
          <h3>1. Allegations or suspicions of abuse against staff or volunteers</h3>
          <ol>
            <li>Any concern about a Drop teacher, staff member, volunteer or hirer goes straight to the Designated Liaison Person (DLP). If the concern is about the DLP, it goes to the deputy DLP.</li>
            <li>The first priority is the child’s safety. The person concerned is kept away from children while the concern is looked into.</li>
            <li>The DLP reports to Tusla without delay where there are reasonable grounds for concern, and to the Gardaí if a child is in immediate danger or a crime may have happened.</li>
            <li>As employer, Drop deals separately with the staff member, fairly and in line with their contract, without getting in the way of a Tusla or Garda investigation.</li>
            <li>The staff member is told an allegation has been made, unless Tusla or the Gardaí advise against it.</li>
          </ol>
          <h3>2. Safe recruitment and selection</h3>
          <ol>
            <li>Every teacher, staff member and volunteer who works with teens is Garda vetted through the National Vetting Bureau, under the National Vetting Bureau (Children and Vulnerable Persons) Acts 2012–2016, before they start.</li>
            <li>Vetting is renewed every three years.</li>
            <li>Each person gives two references, and we check gaps in their work history.</li>
            <li>Each person reads and signs this statement before their first class with teens.</li>
            <li>Outside hirers who run sessions for children follow the rule in risk 11 above.</li>
          </ol>
          <h3>3. Safeguarding training and information</h3>
          <ol>
            <li>Everyone who works with teens completes Tusla’s Introduction to Children First e-learning before they start, and keeps the certificate on file with Drop.</li>
            <li>The DLP and deputy complete Tusla’s training for Designated Liaison Persons.</li>
            <li>This statement is discussed with staff at the start of each term, and when it changes.</li>
          </ol>
          <h3>4. Reporting a concern to Tusla</h3>
          <ol>
            <li>If anyone at Drop is worried that a child is being harmed, or has been harmed, they tell the DLP the same day. A child who tells you something is listened to calmly, not questioned in detail, and told you will need to tell someone who can help.</li>
            <li>The DLP decides whether there are reasonable grounds for concern, and if so reports it to Tusla.</li>
            <li>If a child is in immediate danger, call the Gardaí on 112 or 999 first.</li>
            <li>Any person can report a concern to Tusla directly, even if the DLP decides not to.</li>
            <li>The DLP records every concern, what was decided and why, and keeps the record securely.</li>
          </ol>
          <h3>5. List of mandated persons</h3>
          <p>
            Under the Children First Act 2015, some professionals (for example registered teachers, nurses, social workers and Gardaí) are
            mandated persons and must report harm above a set threshold to Tusla. Drop keeps a list of any mandated persons working with us.
          </p>
          <h3>6. Appointing a relevant person</h3>
          <p>The relevant person is the first point of contact for this statement and for Tusla. Drop’s relevant person is {DLP.name}.</p>
        </section>

        <section>
          <h2>Contacts</h2>
          <div className="overflow-hidden rounded-xl border border-line text-sm">
            {[
              ['Designated Liaison Person', DLP.name, <a key="p" className="font-semibold text-brand-700" href={DLP.phoneHref}>{DLP.phone}</a>],
              ['Deputy DLP', DEPUTY.name, <a key="p" className="font-semibold text-brand-700" href={DEPUTY.phoneHref}>{DEPUTY.phone}</a>],
              ['Relevant person', DLP.name, <a key="p" className="font-semibold text-brand-700" href={DLP.phoneHref}>{DLP.phone}</a>],
              ['Tusla', 'Report a concern', <a key="p" className="font-semibold text-brand-700" href="https://www.tusla.ie" target="_blank" rel="noreferrer">tusla.ie</a>],
              ['Gardaí, emergency', '', <a key="p" className="font-semibold text-brand-700" href="tel:112">112 or 999</a>],
              ['Childline (for teens)', '', <a key="p" className="font-semibold text-brand-700" href="tel:1800666666">1800 66 66 66</a>],
            ].map(([role, name, phone]) => (
              <div key={role as string} className="grid grid-cols-[1fr_auto] gap-x-3 border-b border-line p-3 last:border-0 sm:grid-cols-3">
                <span className="font-semibold text-ink">{role}</span>
                <span className="order-3 col-span-2 text-muted sm:order-none sm:col-span-1 sm:text-ink-soft">{name}</span>
                <span className="text-right sm:text-left">{phone}</span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h2>Putting it into practice</h2>
          <p>
            A copy of this statement is displayed at reception, given to every teacher, staff member and volunteer, and shown to parents
            when they add a teen to their Drop account. Tusla can have a copy on request. We review it at least every two years, and sooner
            if our service or the law changes, or after any incident.
          </p>
          <p className="mt-3">
            Everyone at Drop also follows our <Link className="font-semibold text-brand-700" to="/code-of-behaviour">Code of Behaviour</Link>,
            which sets out how members, teachers, teens, parents and studio hirers behave in the studio.
          </p>
        </section>
      </div>
      <p className="mt-10 border-t border-line pt-6 text-sm text-muted">
        See also our <Link className="font-semibold text-brand-700" to="/code-of-behaviour">Code of Behaviour</Link>,{' '}
        <Link className="font-semibold text-brand-700" to="/terms">Terms & Conditions</Link> and{' '}
        <Link className="font-semibold text-brand-700" to="/privacy">Privacy Policy</Link>.
      </p>
    </article>
  );
}
