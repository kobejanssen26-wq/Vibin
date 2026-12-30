import { Link } from "react-router-dom";
import { IconArrowLeft } from "../components/icons";
import { useLang } from "../lib/i18n";

/** Date these documents were last revised. Bump when the text below changes. */
const LAST_UPDATED = "2026-12-30";
/** The privacy statement changed on its own (the waiting list and business enquiries were added). */
const PRIVACY_UPDATED = "2026-12-30";

export function Legal({ tab }: { tab: "privacy" | "terms" }) {
  const { t, lang } = useLang();
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link
        to="/"
        className="-ml-2 mb-6 inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-navy-500 hover:text-navy"
      >
        <IconArrowLeft size={16} /> {t("contact.back")}
      </Link>

      <div className="mb-8 inline-flex gap-1 rounded-2xl border border-paper-line bg-paper-soft p-1 text-sm font-semibold">
        <Link
          to="/privacy"
          className={`rounded-xl px-4 py-2 transition-colors ${
            tab === "privacy"
              ? "bg-paper-card text-navy shadow-sm"
              : "text-navy-400 hover:text-navy"
          }`}
        >
          {t("footer.privacy")}
        </Link>
        <Link
          to="/terms"
          className={`rounded-xl px-4 py-2 transition-colors ${
            tab === "terms"
              ? "bg-paper-card text-navy shadow-sm"
              : "text-navy-400 hover:text-navy"
          }`}
        >
          {t("footer.terms")}
        </Link>
      </div>

      {lang !== "en" && (
        <p className="mb-4 rounded-xl bg-paper-soft px-4 py-3 text-sm text-navy-500">
          {t("legal.englishOnly")}
        </p>
      )}

      <article className="card p-6 sm:p-8">
        {tab === "privacy" ? <Privacy /> : <Terms />}
      </article>
    </div>
  );
}

const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-3 text-sm leading-relaxed text-navy-500">{children}</p>
);
const H = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mt-7 text-base font-bold first:mt-0">{children}</h2>
);

function Privacy() {
  return (
    <article>
      <h1 className="text-2xl font-extrabold">Privacy Policy</h1>
      <P>Last updated: {PRIVACY_UPDATED}</P>
      <H>What we collect</H>
      <P>
        Account data: your email address and a hashed password. Profile data you
        choose to add: display name, photo, and optionally age, location label
        and a short bio. Usage data needed to run the product: the groups you
        belong to, your swipes and votes, and messages you send in a group.
      </P>
      <H>What we do not collect</H>
      <P>
        We do not track your precise location continuously. Location is only a
        text label or coordinates you enter for a group. We do not sell personal
        data and we do not use third-party advertising trackers.
      </P>
      <H>Voting without an account (guests)</H>
      <P>
        If you join a group through an invite link without an account, we store
        the first name you type, your swipes and date votes, and a session cookie
        so this browser recognises you. Your personal link is stored only as an
        unreadable code. If you leave an e-mail address, we use it to send you
        your link and, once you have confirmed it, messages about your group.
        A guest who is not seen for 30 days loses the name and address; the votes
        stay, without them. You can also delete your data yourself from the menu.
      </P>
      <H>Messages</H>
      <P>
        VIBIN can tell you about your own groups by e-mail and, if you switch it
        on, by notifications in your browser: a match, an almost-match, a
        deadline, a plan, and one question after the activity. E-mail only goes
        to an address you confirmed, at most twice a day and not at night, never
        with advertising. Every mail has a link to stop them. We keep which
        messages were sent and when. For browser notifications we store the
        address your browser gives us for them.
      </P>
      <H>Deals, points, who does what and the weather</H>
      <P>
        If your group uses a deal, the company sees the group name and how many
        people come, never your names. For a reward you choose with your points
        it sees your first name. We keep your points, the codes you took and
        whether you said you went. Your group sees who books and who drives. The
        weather is the forecast for the place of your plan: our server asks MET
        Norway with that location only, never anything about you.
      </P>
      <H>&ldquo;How was it?&rdquo;</H>
      <P>
        After a planned activity we may ask whether you went and what you
        thought: a thumb, a few labels and, if you like, one sentence that your
        group can read. We publish only counts such as &ldquo;8 of 9 groups liked
        this&rdquo;, from five groups on, never names or sentences. Only groups
        that made a plan for an activity can judge it.
      </P>
      <H>How people use VIBIN</H>
      <P>
        To improve VIBIN we record what happens in the product: that an invite
        link was opened, that someone joined, the number of swipes, when a round
        was finished, whether someone made an account, and whether this was done
        through an invite link, the website or the app. The organiser of a group
        sees for each member the name, how far they are and which of those three
        they use. We do not record IP addresses, device fingerprints or precise
        location for this.
      </P>
      <H>Waiting list and business enquiries</H>
      <P>
        If you put your email address on the waiting list on our home page, we
        store it with the time, the advertisement or link that brought you (its
        campaign tags and the name of the website you came from) and the
        version of the notice you saw. We use it only to keep you informed about
        VIBIN, for example when it opens, on the basis of your consent
        (Art. 6(1)(a)). We send you one welcome email to confirm the sign-up.
        We set no cookies for this and we do not store your IP address. You can
        withdraw at any time: every email from us has a link that removes your
        address from the list (we then keep only that address, marked &ldquo;do
        not mail&rdquo;, so that nobody can add it again), or email
        privacy@vibin.be and we delete it completely.
      </P>
      <P>
        If a company contacts us through the form for businesses, we store what
        it filled in (company, contact person, email, website and message) to
        answer it and follow it up (steps before a contract and our legitimate
        interest, Art. 6(1)(b) and (f)). Only the owner of VIBIN can see these
        details.
      </P>
      <H>How votes are used</H>
      <P>
        Your individual activity votes are used only to compute the group
        result. VIBIN never shows who voted “no”. When most of a group of three
        or more want an activity, the group sees how many and, once you have
        voted on it yourself, who said yes: friends can then work out your vote.
      </P>
      <H>Legal basis (GDPR)</H>
      <P>
        We process your data to perform the service you asked for (Art. 6(1)(b))
        and, for security and abuse prevention, on the basis of our legitimate
        interest (Art. 6(1)(f)).
      </P>
      <H>Your rights</H>
      <P>
        You can export all your data as JSON and permanently delete your account
        from Profile &amp; settings. Deletion removes your profile, memberships,
        votes and tokens. You may also contact us to exercise any GDPR right.
      </P>
      <H>Retention</H>
      <P>
        Data is kept while your account is active. When you delete your account,
        personal data is removed immediately; group content you created may be
        retained in anonymised form so other members’ plans stay intact.
        Waiting-list addresses are kept until VIBIN has opened and we have told
        you, or until you ask us to delete them.
      </P>
      <H>Contact</H>
      <P>privacy@vibin.be</P>
    </article>
  );
}

function Terms() {
  return (
    <article>
      <h1 className="text-2xl font-extrabold">Terms of Service</h1>
      <P>Last updated: {LAST_UPDATED}</P>
      <H>The service</H>
      <P>
        VIBIN helps groups decide what to do together. Activity information in
        VIBIN is provided for planning only and is not a live availability or
        pricing guarantee. Always confirm with the provider before booking.
      </P>
      <H>Your account</H>
      <P>
        You are responsible for keeping your login secure and for activity in
        your groups. Don’t use VIBIN to harass others, post illegal content, or
        abuse the platform.
      </P>
      <H>Content</H>
      <P>
        You keep ownership of messages and content you post. You grant VIBIN the
        licence needed to display it to your group members.
      </P>
      <H>Bookings and payments</H>
      <P>
        VIBIN does not process payments or bookings. Any purchase happens on the
        provider’s own website under their terms.
      </P>
      <H>Deals and points</H>
      <P>
        A deal or reward is offered by the company itself, on its own
        conditions, and can end or change. A code works once, for the group or
        person it was made for. Points have no money value, cannot be paid out
        or passed on, and can be removed when they were obtained by abuse.
        Rewards are available while they last.
      </P>
      <H>Liability</H>
      <P>
        VIBIN is provided “as is” during this early phase. To the extent
        permitted by law, we are not liable for plans that fall through,
        inaccurate activity data, or third-party providers.
      </P>
      <H>Changes</H>
      <P>
        We may update these terms as the product develops. Material changes will
        be announced in the app.
      </P>
      <H>Contact</H>
      <P>contact@vibin.be</P>
    </article>
  );
}
