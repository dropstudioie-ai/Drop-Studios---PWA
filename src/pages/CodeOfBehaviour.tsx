import { Link } from 'react-router-dom';
import { STUDIO } from '../config/studio';
import { formatKey } from '../domain/time';

/** Date of the current Code of Behaviour. Reviewed together with the Child Safeguarding Statement. */
export const CODE_UPDATED = '2026-12-11';

const DLP = { name: 'Jorge dos Santos', phone: STUDIO.phone, phoneHref: STUDIO.phoneHref };

export function CodeOfBehaviour() {
  return (
    <article className="container-page max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-black sm:text-4xl">Code of Behaviour</h1>
      <p className="mt-2 text-sm text-muted">Last updated {formatKey(CODE_UPDATED, { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <div className="mt-8 space-y-8 text-ink-soft [&_h2]:mb-3 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:text-ink [&_h3]:mb-2 [&_h3]:mt-5 [&_h3]:font-bold [&_h3]:text-ink [&_li]:ml-5 [&_li]:pl-1 [&_ol>li]:list-decimal [&_ol]:space-y-1.5 [&_p]:leading-relaxed [&_ul>li]:list-disc [&_ul]:space-y-1.5">
        <p className="text-lg text-ink">
          Everyone at Drop treats each other with respect, and every teen aged 12–17 is kept safe. This code applies to all members,
          teachers, staff, volunteers, parents and studio hirers, and it goes with our{' '}
          <Link className="font-semibold text-brand-700" to="/safeguarding">Child Safeguarding Statement</Link>.
        </p>

        <section>
          <h2>Everyone at Drop</h2>
          <p>These rules apply to every member, teacher, staff member, volunteer and visitor in the studio.</p>
          <ul className="mt-3">
            <li>Treat everyone with respect, whatever their age, gender, ability, race, religion, sexuality or background.</li>
            <li>No bullying, harassment, shouting at or humiliating anyone, in person or online.</li>
            <li>No sexual comments, jokes or touching. Keep physical contact in partner work to what the dance needs, and stop if someone says no.</li>
            <li>Don’t film or photograph anyone under 18. When you film yourself or a class, make sure no teen is in shot. Only film other adults with their agreement.</li>
            <li>Don’t film or take photos in changing rooms or toilets, ever.</li>
            <li>When teens are in the studio, change in a cubicle or a separate area where possible.</li>
            <li>No drugs or vaping in the studio, and no alcohol in the dance room. Alcohol is only served at the bar in reception, to over-18s. Nobody attends class under the influence.</li>
            <li>Don’t swear at people, and keep language suitable when teens are in class.</li>
            <li>
              If you are worried about a teen, or about how someone is behaving towards one, tell the teacher or {DLP.name} (Designated
              Liaison Person, <a className="font-semibold text-brand-700" href={DLP.phoneHref}>{DLP.phone}</a>) the same day.
            </li>
          </ul>
        </section>

        <section>
          <h2>Teachers, staff and volunteers</h2>
          <p>Adults working at Drop are role models and are trusted by parents. Teachers check the class list before each class to see whether any teens are booked in.</p>
          <h3>Always</h3>
          <ul>
            <li>Be Garda vetted, and complete Tusla’s Introduction to Children First e-learning, before teaching a class with teens in it.</li>
            <li>Read the teen’s details on the class list: age, medical notes, emergency contact and who collects them.</li>
            <li>Correct technique by showing it and explaining it first. If touch is needed, ask the teen first, keep it to hands, arms or shoulders, and do it in the open.</li>
            <li>Stay in view of others when you are with a teen. If a teen needs to talk privately, use the studio with the door open or a public area.</li>
            <li>Treat all teens fairly, without favourites.</li>
            <li>Wait with a teen under 16 after class until they are collected, in a public area, and call the parent if they are late.</li>
            <li>Record any accident or injury in the incident book and tell the parent the same day.</li>
            <li>Pass on any concern about a teen’s safety to the Designated Liaison Person the same day, and write down what you saw or heard.</li>
          </ul>
          <h3>Never</h3>
          <ul>
            <li>Message a teen privately on Instagram, WhatsApp, TikTok or any other channel, or follow or friend them from a personal account. All contact goes through the parent.</li>
            <li>Photograph or film a teen, or post anything that shows one.</li>
            <li>Give a teen a lift, meet them outside Drop, or give them personal gifts.</li>
            <li>Run a one-to-one session with a teen without a parent present or the parent’s written agreement.</li>
            <li>Enter a changing area while a teen is using it, except in an emergency.</li>
            <li>Make sexual comments or jokes, or comments about a teen’s body or weight.</li>
            <li>Use or allow physical punishment, or exercise as punishment.</li>
            <li>Give a teen alcohol, cigarettes, vapes or drugs, or attend class under the influence.</li>
            <li>Promise a teen to keep a secret about their safety. Explain you may need to tell someone who can help.</li>
            <li>Use the Drop app or teen details for anything other than running the class.</li>
          </ul>
        </section>

        <section>
          <h2>Teens</h2>
          <ul>
            <li>Arrive on time, tell the teacher you are there, and stay in the studio until your class ends.</li>
            <li>Respect the teacher, other dancers and the studio.</li>
            <li>No bullying, in class or online, and no filming other people in class.</li>
            <li>Tell the teacher before class about any injury or if you feel unwell.</li>
            <li>Wait inside the studio after class until the person collecting you arrives, unless your parent has said you can leave on your own.</li>
            <li>You can say no to being touched when a teacher corrects your technique, without giving a reason.</li>
            <li>
              If anything makes you feel uncomfortable or unsafe, tell any teacher, Jorge or your parent. You won’t be in trouble for telling.
              You can also call Childline free on <a className="font-semibold text-brand-700" href="tel:1800666666">1800 66 66 66</a>.
            </li>
          </ul>
        </section>

        <section>
          <h2>Parents and guardians</h2>
          <ul>
            <li>Add your teen in the Drop app with correct medical notes, an emergency contact and who collects them, and keep these up to date.</li>
            <li>Make sure your teen is collected on time, or tell us in the app that they can leave on their own.</li>
            <li>Tell the teacher or the studio if someone else is collecting your teen.</li>
            <li>Don’t film or photograph other people’s children in the studio.</li>
            <li>
              Contact teachers through the studio (<a className="font-semibold text-brand-700" href={STUDIO.phoneHref}>{STUDIO.phone}</a> or{' '}
              <a className="font-semibold text-brand-700" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a>), not by private message.
            </li>
            <li>Raise any concern with the teacher or Jorge, and treat staff and other families with respect.</li>
          </ul>
        </section>

        <section>
          <h2>Studio hirers</h2>
          <p>Anyone who rents the studio to run a session for under-18s must, before their first booking:</p>
          <ol className="mt-3">
            <li>Give Drop a copy of their own Child Safeguarding Statement.</li>
            <li>Confirm in writing that everyone working with the children is Garda vetted.</li>
            <li>Name their own Designated Liaison Person and give a phone number.</li>
            <li>Follow this code while they are in the studio, including no filming in changing areas.</li>
          </ol>
          <p className="mt-3">Drop can refuse or cancel a booking if these are not in place.</p>
        </section>

        <section>
          <h2>Breaking the code</h2>
          <p>What happens depends on how serious it is. Anything that may be harm to a child goes straight to step 4.</p>
          <ol className="mt-3">
            <li><strong className="text-ink">A word on the day.</strong> The teacher or a staff member explains what was wrong and asks the person to stop.</li>
            <li><strong className="text-ink">Written warning.</strong> Jorge or Ana writes to the person (or to the parent, for a teen) and records it.</li>
            <li><strong className="text-ink">Suspension.</strong> The person can’t book classes, teach or hire the studio for a set time. Unused classes on a pass are paused, not lost.</li>
            <li>
              <strong className="text-ink">Removal and reporting.</strong> Membership, teaching or hiring ends. If a child may have been harmed, the Designated
              Liaison Person reports it to Tusla, and to the Gardaí on 112 or 999 if a child is in danger, following the Child Safeguarding Statement.
            </li>
          </ol>
          <p className="mt-3">
            For staff and volunteers, breaking the “Never” list is treated as serious misconduct. A person can appeal a decision at steps 2–4 by
            writing to <a className="font-semibold text-brand-700" href={`mailto:${STUDIO.email}`}>{STUDIO.email}</a> within 14 days; someone not
            involved in the first decision reviews it.
          </p>
        </section>
      </div>
      <p className="mt-10 border-t border-line pt-6 text-sm text-muted">
        See also our <Link className="font-semibold text-brand-700" to="/safeguarding">Child Safeguarding Statement</Link>,{' '}
        <Link className="font-semibold text-brand-700" to="/terms">Terms & Conditions</Link> and{' '}
        <Link className="font-semibold text-brand-700" to="/privacy">Privacy Policy</Link>.
      </p>
    </article>
  );
}
