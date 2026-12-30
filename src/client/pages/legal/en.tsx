import { COMPANY, CONTACT, companyKnown, companyLine } from "@shared/company";
import { Ext, H, Mail, P, Table, UL } from "./parts";

const UPDATED = "30 December 2026";

const Who = () =>
  companyKnown() ? (
    <P>
      VIBIN is offered by {companyLine()}
      {COMPANY.phone ? ` · tel. ${COMPANY.phone}` : ""} (“VIBIN”, “we”).
    </P>
  ) : (
    <P>VIBIN (vibin.be) is being built in Belgium (“VIBIN”, “we”). You can reach us at the e-mail addresses below.</P>
  );

export function PrivacyEn() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Privacy and cookies</h1>
      <P>Last updated: {UPDATED}</P>

      <H>1. Who is responsible?</H>
      <Who />
      <P>
        We are the data controller under the GDPR. Privacy questions: <Mail to={CONTACT.privacy} />.
      </P>

      <H>2. Age</H>
      <P>You must be at least 13 to use VIBIN, with an account or as a guest. If we learn that a younger child is using it, we delete the data.</P>

      <H>3. What we process, why, and on which basis</H>
      <Table
        head={["Data", "Purpose", "Basis (Art. 6 GDPR)"]}
        rows={[
          ["Account: e-mail address, hashed password", "Signing in, security, account e-mails", "Contract (6.1.b)"],
          ["Profile: name and, if you wish, photo, age, location and bio", "Recognising you in your groups", "Contract"],
          ["Guest (invite link without account): first name, swipes, date votes and, if you leave one, your e-mail address (only to send you your link)", "Taking part in a group without an account and getting back in", "Contract"],
          ["Groups, settings, swipes, votes, dates, plans, chat messages", "Providing the service", "Contract"],
          ["Notifications and (mobile app) your device's push token", "Keeping you informed", "Contract; consent for push"],
          ["Waiting list: e-mail, language, time, the advertisement or link that brought you, your optional answers", "Keeping you posted about VIBIN", "Consent (6.1.a)"],
          ["Business enquiry: company, contact person, e-mail, website, message", "Answering and following up", "Pre-contract steps, legitimate interest (6.1.b/f)"],
          ["Contact form, support questions and content reports", "Handling your question or report", "Contract, legitimate interest, legal obligation"],
          ["Usage: activities you view and links you click, steps such as opening an invite link, joining or finishing a round (and whether that was via the link, the website or the app), error reports", "Improving and fixing", "Legitimate interest (6.1.f)"],
          ["Technical: IP address, browser type, time", "Security and abuse prevention", "Legitimate interest"],
          ["Business contact details providers publish on their websites", "Contacting organisations about their listing", "Legitimate interest"],
        ]}
      />
      <P>
        You only have to give what is needed; without an e-mail address and password we cannot create an account. Which cards you see first depends
        partly on earlier choices. We make no automated decisions with legal effects. We do not sell personal data and use no advertising trackers.
      </P>
      <P>Your group never sees who voted “no” on an activity; it only sees the shared result.</P>

      <H>4. Who receives your data?</H>
      <UL>
        <li>Your group members see your name, photo, messages, the shared result, how far you are with swiping and whether you are a guest. The organiser also sees whether you take part via the invite link, the website or the app.</li>
        <li>Cloudflare (hosting, database, security), Resend (e-mail), Expo (push messages in the mobile app) and, only when the support assistant is on, Anthropic (the text of your support question).</li>
        <li>Some activity photos load directly from Wikimedia Commons, Unsplash or the provider's website. Those servers then see your IP address.</li>
        <li>When you click through to a provider you leave VIBIN and their privacy policy applies. We do not give them your name or e-mail address.</li>
        <li>Authorities, only when the law requires it.</li>
      </UL>

      <H>5. Outside the European Economic Area</H>
      <P>Some of these services are American. Transfers rely on the GDPR safeguards: the EU-US Data Privacy Framework or the European Commission's standard contractual clauses.</P>

      <H>6. How long we keep data</H>
      <UL>
        <li>Account and profile: until you delete your account, then removed at once. Your chat messages remain anonymously so the group stays readable.</li>
        <li>Guests: your name and e-mail address are removed 30 days after your last visit, or at once when you choose “Delete my data” in the menu. Your votes stay without them, so the group's result stays right.</li>
        <li>Waiting list: until VIBIN is open and we have told you, or until you ask to be deleted. After unsubscribing we keep only your address marked “do not mail”.</li>
        <li>Usage statistics: at most 25 months. Error reports: at most 12 months.</li>
        <li>Closed support questions: at most 24 months.</li>
        <li>Business enquiries and contact messages: as long as needed to follow up, at most 24 months after the last contact.</li>
        <li>Contact details of organisations we wrote to: as long as their listing is in VIBIN or until they ask us to stop. After an objection we keep only the address on a “do not mail” list.</li>
        <li>Security log of what staff did (with IP address): at most 24 months.</li>
        <li>Back-ups: at most 3 months. Deleted data disappears from them by then.</li>
      </UL>

      <H id="rechten">7. Your rights</H>
      <P>
        You may access, correct, erase, restrict and port your data, object to processing based on legitimate interest, and withdraw consent at any
        time. Under <em>Profile &amp; settings</em> you can download your data and delete your account yourself, or e-mail <Mail to={CONTACT.privacy} />;
        we answer within one month. Guests can download their data or choose “Delete my data” in the menu.
      </P>
      <P>
        You can complain to the Belgian Data Protection Authority, Drukpersstraat 35, 1000 Brussels,{" "}
        <Ext href="https://www.dataprotectionauthority.be">dataprotectionauthority.be</Ext>, or the authority where you live.
      </P>

      <H id="cookies">8. Cookies and storage on your device</H>
      <P>We only use what is strictly necessary for the site to work. That needs no consent, which is why there is no cookie banner. There are no third-party advertising or analytics cookies.</P>
      <Table
        head={["Name", "Purpose", "Lifetime"]}
        rows={[
          ["vibin_session (cookie)", "Staying signed in, also as a guest", "14 days after your last visit"],
          ["vibin_csrf (cookie)", "Protection against forged requests", "14 days after your last visit"],
          ["vibin_preview (cookie)", "Access with a test code before launch", "30 days"],
          ["vibin_admin, vibin_admin_csrf (cookies)", "VIBIN staff only", "12 hours"],
          ["vibin_lang (local storage)", "The language you chose", "Until you clear it"],
          ["vibin_save_asked_… (local storage)", "Remembers that we already asked a guest how to come back", "Until you clear it"],
          ["vibin-maint-reload (session storage)", "Reloading once after maintenance", "Until you close the tab"],
          ["App cache (service worker)", "Faster loading and an offline screen", "Replaced with each new version"],
        ]}
      />

      <H>9. Security and changes</H>
      <P>
        Traffic is encrypted, passwords are never stored readably, and staff access is limited, logged and protected with a second sign-in step. Found a
        vulnerability? E-mail <Mail to={CONTACT.security} />. We announce important changes to this statement in the app or by e-mail.
      </P>
    </>
  );
}

export function TermsEn() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Terms of Service</h1>
      <P>Last updated: {UPDATED}</P>

      <H>1. Who we are</H>
      <Who />
      <P>
        Point of contact for users and authorities (also under the Digital Services Act), in Dutch or English: <Mail to={CONTACT.general} />.
      </P>

      <H>2. The service</H>
      <P>
        VIBIN helps a group choose what to do together. Activity details (address, price, opening hours) come from providers and public sources and are
        for information only: no guarantee and no live availability. Always check with the provider before you go or book. VIBIN takes no bookings or
        payments; what you buy from a provider is subject to their terms. VIBIN is free. Should a paid service ever be added, you will see the price and
        terms first and have to agree explicitly.
      </P>
      <P>
        The order of cards depends on the group's settings (such as distance, budget, category and age), earlier choices and chance. Providers cannot
        pay for a higher place. If that ever changes, it will be clearly marked as advertising.
      </P>

      <H>3. Your account</H>
      <P>
        You must be at least 13. Give accurate details and keep your password secret. You can delete your account at any time under{" "}
        <em>Profile &amp; settings</em>.
      </P>
      <P>
        You can also join a group through an invite link with only your first name, without an account. These terms apply then too. Keep your
        personal link to yourself: whoever has it can vote as you.
      </P>

      <H id="regels">4. Rules of conduct</H>
      <P>Not allowed: bullying, threats, hate or discrimination, sexual content (above all involving minors), illegal content, spam, impersonation, infringing others' rights, attacking or scraping the service.</P>

      <H id="melden">5. Reporting and moderation</H>
      <P>
        You can report activities, groups, people and chat messages with the report button in the app. Without an account, or for copyright and other
        rights, e-mail <Mail to={CONTACT.general} /> with the page address, what is wrong and why, and your name and e-mail (not needed for child sexual
        abuse). A person looks at every report and decides as soon as reasonably possible. You get a confirmation and our decision.
      </P>
      <P>
        If rules are broken we may hide or remove content, or suspend or delete an account. We say what we did and why. If you disagree, e-mail{" "}
        <Mail to={CONTACT.general} /> within six months and someone will look again. You can also go to court.
      </P>

      <H>6. Your content and other people's</H>
      <P>What you post stays yours. You give us only the permission needed to show it to your group and run the service, and you confirm you may post it. Providers' names, logos, texts and photos belong to them.</P>
      <P>
        Some activity data comes from <Ext href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</Ext> (ODbL). Texts from
        Wikipedia are CC BY-SA 4.0 and photos from Wikimedia Commons carry the licence shown with the photo. The part of our activity database that is
        based on OpenStreetMap is available under the Open Database Licence: ask for it at <Mail to={CONTACT.general} />.
      </P>
      <P>
        Is your organisation listed and do you want something corrected, a photo removed or not to be listed? E-mail <Mail to={CONTACT.business} /> and
        we will change it.
      </P>

      <H>7. Liability</H>
      <P>
        We run VIBIN with care but cannot promise it always works or that all data is right. To the extent the law allows, we are not liable for plans
        that fall through, wrong activity data, or what providers and other users do. This never limits liability for intent, gross negligence, death or
        personal injury, nor your mandatory consumer rights.
      </P>

      <H>8. Changes and ending</H>
      <P>We announce important changes at least 30 days ahead, in the app or by e-mail. If you do not agree you can delete your account. We may stop the service and will say so reasonably in advance.</P>

      <H>9. Law and disputes</H>
      <P>
        Belgian law applies, without limiting the protection you have where you live. A complaint? E-mail us first. If we cannot settle it, consumers can
        go free of charge to the Belgian <Ext href="https://consumerombudsman.be">Consumer Ombudsman Service</Ext>, North Gate II, Boulevard du Roi
        Albert II 8 bte 1, 1000 Brussels, or to the competent court.
      </P>
    </>
  );
}
