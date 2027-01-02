import { COMPANY, CONTACT, companyKnown, companyLine } from "@shared/company";
import { Ext, H, Mail, P, Table, UL } from "./parts";

const UPDATED = "2 januari 2027";

const Who = () =>
  companyKnown() ? (
    <P>
      VIBIN wordt aangeboden door {companyLine()}
      {COMPANY.phone ? ` · tel. ${COMPANY.phone}` : ""} (“VIBIN”, “wij”).
    </P>
  ) : (
    <P>VIBIN (vibin.be) wordt ontwikkeld in België (“VIBIN”, “wij”). Je bereikt ons via onderstaande e-mailadressen.</P>
  );

export function PrivacyNl() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Privacyverklaring en cookies</h1>
      <P>Laatst bijgewerkt: {UPDATED}</P>

      <H>1. Wie is verantwoordelijk?</H>
      <Who />
      <P>
        Wij zijn de verwerkingsverantwoordelijke volgens de AVG (GDPR). Vragen over privacy: <Mail to={CONTACT.privacy} />.
      </P>

      <H>2. Leeftijd</H>
      <P>Je moet minstens 13 jaar zijn om VIBIN te gebruiken, met een account of als gast. Merken we dat een jonger kind VIBIN gebruikt, dan verwijderen we de gegevens.</P>

      <H>3. Wat we verwerken, waarom en op welke grond</H>
      <Table
        head={["Gegevens", "Waarvoor", "Grond (art. 6 AVG)"]}
        rows={[
          ["Account: e-mailadres; een versleuteld wachtwoord (hash) als je er een kiest; je Google-accountnummer als je met Google inlogt; een Face ID- of vingerafdruksleutel als je die aanzet (je gezicht of vinger verlaat je toestel nooit); inlogcodes die kort geldig zijn; als je tweestapsverificatie aanzet: de sleutel die je met je authenticator-app deelt (versleuteld bewaard) en reservecodes (onleesbaar bewaard)", "Inloggen en beveiligen, mails over je account", "Overeenkomst (6.1.b)"],
          ["Profiel: naam en, als je wilt, foto, leeftijd, plaats en bio", "Je herkenbaar maken in je groepen", "Overeenkomst"],
          ["Gast (uitnodigingslink zonder account): voornaam, swipes, stemmen op datums en, als je dat opgeeft, je e-mailadres (alleen om je je link te sturen)", "Meedoen in een groep zonder account en later terugkomen", "Overeenkomst"],
          ["Groepen, instellingen, swipes, stemmen, datums, plannen, chatberichten", "De dienst leveren", "Overeenkomst"],
          ["In een groep waar iedereen zelf kiest: je vertrekplek (gemeente of postcode), je afstand en budget. De andere leden zien die, en hoe ver elke activiteit voor jou is", "Alleen tonen wat voor iedereen kan", "Overeenkomst"],
          ["Kosten delen in een groep: wat er betaald is, door wie en voor wie, en wat als terugbetaald is aangeduid; als je er een invult, je IBAN en de naam op je rekening (versleuteld bewaard), alleen zichtbaar voor leden die jou geld schuldig zijn", "Kosten verdelen. VIBIN verplaatst geen geld: betalingen gaan van bank tot bank", "Overeenkomst"],
          ["Een verrassingsgroep (“Verrassing voor …”): voor welk lid ze is, zichtbaar voor de leden van de groep, zodat die persoon ze niet kan zien of erbij kan", "De verrassing bewaren", "Gerechtvaardigd belang (6.1.f)"],
          ["Meldingen, mails over je groepen (en welke wanneer verstuurd zijn) en het pushadres van je browser of toestel", "Je op de hoogte houden: een match, bijna een match, een deadline, een plan, “Hoe was het?”", "Overeenkomst; toestemming voor pushberichten"],
          ["“Hoe was het?” na een plan: of je geweest bent, een duim, enkele labels en, als je wilt, één zin", "Je groep, en anderen enkel als telling, tonen hoe een activiteit was", "Overeenkomst en gerechtvaardigd belang (6.1.b/f)"],
          ["Deals, punten en plannen: punten, codes die je nam, “we zijn geweest”, wie reserveert, rijdt en meerijdt", "Beloningen, deals en de uitstap regelen", "Overeenkomst (6.1.b)"],
          ["Wachtlijst: e-mailadres, taal, tijdstip, via welke advertentie of link je kwam, en je optionele antwoorden", "Je op de hoogte houden van VIBIN", "Toestemming (6.1.a)"],
          ["Zakelijke aanvraag: bedrijf, contactpersoon, e-mail, website, bericht", "Antwoorden en opvolgen", "Stappen vóór een overeenkomst, gerechtvaardigd belang (6.1.b/f)"],
          ["Contactformulier, supportvragen en meldingen van inhoud", "Je vraag of melding behandelen", "Overeenkomst, gerechtvaardigd belang, wettelijke plicht"],
          ["Gebruik: welke activiteiten je bekijkt en op welke links je klikt, stappen zoals een uitnodigingslink openen, meedoen of een ronde afwerken (en of dat via de link, de website of de app was), foutmeldingen", "Verbeteren en fouten oplossen", "Gerechtvaardigd belang (6.1.f)"],
          ["Technisch: IP-adres, type browser, tijdstip", "Beveiliging en misbruik tegengaan", "Gerechtvaardigd belang"],
          ["Robotcontrole bij aanmelden, inloggen en contactformulieren (Cloudflare Turnstile): IP-adres en gegevens van je browser", "Robots buiten houden", "Gerechtvaardigd belang (6.1.f)"],
          ["Zakelijke contactgegevens van aanbieders die openbaar op hun website staan", "Organisaties contacteren over hun vermelding", "Gerechtvaardigd belang"],
        ]}
      />
      <P>
        Je hoeft niets te geven dat niet nodig is; zonder e-mailadres kunnen we geen account maken. Welke kaarten je eerst ziet, hangt
        deels af van je eerdere keuzes. We nemen geen automatische beslissingen met gevolgen voor jou. We verkopen geen persoonsgegevens en gebruiken
        geen advertentietrackers.
      </P>
      <P>In een groep waar leden elkaars keuzes kunnen zien (de organisator beslist; bij nieuwe groepen staat het aan) zien de anderen op je profiel of je ja of nee zei, alleen bij kaarten die ze zelf ook swipeten en alleen voor keuzes vanaf het moment dat het aanstond. In andere groepen toont VIBIN nooit wie “nee” stemde. Wil het grootste deel van een groep van drie of meer iets doen, dan ziet de groep hoeveel dat er zijn en, als je er zelf al op stemde, wie ja zei: je vrienden kunnen dan afleiden wat jij stemde. De andere leden zien ook sinds wanneer je in de groep zit, hoeveel kaarten je swipete en, als iedereen zelf kiest, je wensen.</P>
      <P>
        Mails over je groepen gaan alleen naar een adres dat je bevestigde, ten hoogste twee per dag, niet 's nachts en nooit met reclame. In elke mail
        staat een link om ze te stoppen, en je kan elke soort apart uitzetten. Browsermeldingen krijg je alleen als je ze zelf aanzet.
      </P>

      <H>4. Wie krijgt je gegevens?</H>
      <UL>
        <li>Je groepsleden zien je naam, foto, berichten, het gezamenlijke resultaat, hoe ver je bent met swipen, of je als gast meedoet en de zin die je na een activiteit schrijft. De organisator ziet ook of je via de uitnodigingslink, de website of de app meedoet.</li>
        <li>Vanaf vijf groepen ziet wie een activiteit bekijkt een telling zoals “8 van 9 groepen vonden dit leuk”, nooit namen of zinnen.</li>
        <li>Het bedrijf waarvan je een deal gebruikt, ziet de naam van je groep en hoeveel personen er komen, nooit jullie namen. Bij een beloning die je met je punten neemt, ziet het je voornaam.</li>
        <li>Het weer bij je plan komt van MET Norway: onze server vraagt het alleen voor de plaats van het plan, nooit iets over jou.</li>
        <li>Cloudflare (hosting, database, beveiliging en de robotcontrole), Google (alleen als je “Doorgaan met Google” kiest: Google vertelt ons je naam en e-mailadres), Resend (e-mail), Expo (pushberichten in de mobiele app), de meldingsdienst van je browser (Google, Apple, Mozilla of Microsoft, alleen als je meldingen aanzet; de inhoud is versleuteld) en, alleen als de supportassistent aan staat, Anthropic (de tekst van je supportvraag).</li>
        <li>Foto's van activiteiten worden deels rechtstreeks geladen van Wikimedia Commons, Unsplash of de website van de aanbieder. Die servers zien dan je IP-adres.</li>
        <li>Klik je op een link naar een aanbieder, dan verlaat je VIBIN en geldt hun privacybeleid. Wij geven hen je naam of e-mailadres niet door.</li>
        <li>Overheden, alleen wanneer de wet dat verplicht.</li>
      </UL>

      <H>5. Buiten de Europese Economische Ruimte</H>
      <P>
        Enkele van deze diensten zijn Amerikaans. Doorgifte gebeurt met de waarborgen van de AVG: het EU-US Data Privacy Framework of de
        standaardcontractbepalingen van de Europese Commissie.
      </P>

      <H>6. Hoe lang bewaren we ze?</H>
      <UL>
        <li>Account en profiel: tot je je account verwijdert, dan meteen weg. Je chatberichten en gedeelde kosten blijven anoniem staan zodat de groep leesbaar blijft.</li>
        <li>Gasten: je naam, e-mailadres en de zin die je na een activiteit schreef worden 30 dagen na je laatste bezoek gewist, of meteen als je in het menu op “Verwijder mijn gegevens” klikt. Je stemmen en duimen blijven zonder die gegevens staan, zodat het resultaat van de groep klopt.</li>
        <li>Wachtlijst: tot VIBIN open is en we je dat lieten weten, of tot je vraagt om verwijderd te worden. Na uitschrijven bewaren we enkel je adres met de vermelding “niet mailen”.</li>
        <li>Gebruiksstatistieken: ten hoogste 25 maanden. Foutmeldingen en het logboek van verstuurde mails en meldingen: ten hoogste 12 maanden.</li>
        <li>Het adres dat je browser voor meldingen geeft: tot je de meldingen uitzet of je account verwijdert.</li>
        <li>Codes voor deals en beloningen: gebruikte zolang de boekhoudregels het vragen, ten hoogste 10 jaar (zonder je naam zodra je je account verwijdert); ongebruikte ten hoogste 24 maanden.</li>
        <li>Afgesloten supportvragen: ten hoogste 24 maanden.</li>
        <li>Zakelijke aanvragen en contactberichten: zolang nodig voor de opvolging, ten hoogste 24 maanden na het laatste contact.</li>
        <li>Contactgegevens van organisaties die we aanschreven: zolang hun vermelding in VIBIN staat of tot ze vragen te stoppen. Na bezwaar bewaren we enkel het adres op een “niet mailen”-lijst.</li>
        <li>De lijst van mensen die je blokkeerde: tot je ze deblokkeert of je account verwijdert (ze zit in je gegevensdownload).</li>
        <li>Veiligheidslogboek van wat medewerkers deden (met IP-adres): ten hoogste 24 maanden.</li>
        <li>Inlogcodes: 10 minuten geldig en kort daarna verwijderd. Je Google-koppeling, Face ID- of vingerafdruksleutels en tweestapsverificatie: tot je ze verwijdert of je account wist.</li>
        <li>Reservekopieën: ten hoogste 3 maanden. Verwijderde gegevens verdwijnen daar tegen dan ook uit.</li>
      </UL>

      <H id="rechten">7. Jouw rechten</H>
      <P>
        Je mag je gegevens inzien, verbeteren, laten wissen, de verwerking beperken, ze meenemen, bezwaar maken tegen verwerking op basis van
        gerechtvaardigd belang en je toestemming op elk moment intrekken. In de app kan je onder <em>Profiel &amp; instellingen</em> zelf je gegevens
        downloaden en je account verwijderen. Of mail <Mail to={CONTACT.privacy} />; we antwoorden binnen een maand. Gasten kunnen in het menu hun gegevens downloaden of op “Verwijder mijn gegevens” klikken.
      </P>
      <P>
        Niet tevreden? Je kan klacht indienen bij de Gegevensbeschermingsautoriteit, Drukpersstraat 35, 1000 Brussel,{" "}
        <Ext href="https://www.gegevensbeschermingsautoriteit.be">gegevensbeschermingsautoriteit.be</Ext>.
      </P>

      <H id="cookies">8. Cookies en opslag op je toestel</H>
      <P>
        We gebruiken alleen wat strikt nodig is om de site te laten werken. Daarvoor is geen toestemming nodig, daarom zie je geen cookiebanner. Er
        zijn geen advertentie- of analysecookies van derden.
      </P>
      <Table
        head={["Naam", "Waarvoor", "Hoe lang"]}
        rows={[
          ["vibin_session (cookie)", "Ingelogd blijven, ook als gast", "90 dagen na je laatste bezoek"],
          ["vibin_csrf (cookie)", "Bescherming tegen vervalste verzoeken", "90 dagen na je laatste bezoek"],
          ["vibin_oauth (cookie)", "Alleen terwijl je met Google inlogt: koppelt het antwoord aan je browser", "10 minuten"],
          ["vibin_preview (cookie)", "Toegang met een testcode vóór de lancering", "30 dagen"],
          ["vibin_admin, vibin_admin_csrf (cookies)", "Alleen voor medewerkers van VIBIN", "12 uur"],
          ["vibin_zaak (cookie)", "Houdt een partnerbedrijf aangemeld op de bedrijfspagina", "180 dagen"],
          ["vibin_lang (lokale opslag)", "De taal die je koos", "Tot je ze wist"],
          ["vibin_save_asked_… (lokale opslag)", "Onthoudt dat we een gast al vroegen hoe die terugkomt", "Tot je ze wist"],
          ["vibin-maint-reload (sessieopslag)", "Eén keer herladen na onderhoud", "Tot je het tabblad sluit"],
          ["Cache van de app (service worker)", "Sneller laden en offline een scherm tonen", "Wordt vervangen bij een nieuwe versie"],
        ]}
      />

      <H>9. Beveiliging en wijzigingen</H>
      <P>
        Verkeer verloopt versleuteld, wachtwoorden worden niet leesbaar bewaard en toegang voor medewerkers is beperkt, gelogd en beschermd met een
        tweede inlogstap. Vond je een kwetsbaarheid? Mail <Mail to={CONTACT.security} />. Bij belangrijke wijzigingen van deze verklaring laten we dat
        in de app of per mail weten.
      </P>
    </>
  );
}

export function TermsNl() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Gebruiksvoorwaarden</h1>
      <P>Laatst bijgewerkt: {UPDATED}</P>

      <H>1. Wie zijn wij?</H>
      <Who />
      <P>
        Contactpunt voor gebruikers en overheden (ook volgens de Digital Services Act), in het Nederlands of Engels: <Mail to={CONTACT.general} />.
      </P>

      <H>2. De dienst</H>
      <P>
        VIBIN helpt een groep kiezen wat ze samen gaat doen. Gegevens over activiteiten (adres, prijs, openingsuren) komen van aanbieders en openbare
        bronnen en zijn ter informatie: geen garantie, geen live beschikbaarheid. Controleer altijd bij de aanbieder voor je gaat of boekt. VIBIN
        verwerkt geen boekingen of betalingen; wat je bij een aanbieder koopt, valt onder diens voorwaarden. VIBIN is gratis. Komt er ooit een betaalde
        dienst, dan zie je de prijs en voorwaarden vooraf en ga je er uitdrukkelijk mee akkoord.
      </P>
      <P>
        De volgorde van de kaarten hangt af van de instellingen van de groep (zoals afstand, budget, categorie en leeftijd), van eerdere keuzes en van
        toeval. Aanbieders kunnen niet betalen voor een hogere plaats. Doen we dat ooit toch, dan wordt het duidelijk als advertentie gemarkeerd.
      </P>
      <P>
        Na een geplande activiteit kunnen leden “Hoe was het?” beantwoorden. Vanaf vijf groepen tonen we hoeveel er het leuk vonden (een groep vond het
        leuk als meer leden een duim omhoog dan omlaag gaven). Alleen groepen die het in VIBIN planden en zeggen dat ze geweest zijn, tellen mee; verder
        controleren we dat niet. Aanbieders kunnen niet betalen om dit te veranderen of te verwijderen. We verbergen alleen zinnen die tegen onze regels
        ingaan, en dat verandert de tellingen niet.
      </P>
      <P>
        <strong>Deals en punten.</strong> Een deal of beloning komt van het bedrijf zelf, onder zijn eigen voorwaarden, en kan stoppen of veranderen.
        Het bedrijf kan VIBIN betalen als zijn deal gebruikt wordt; dat verandert nooit welke activiteiten je ziet of in welke volgorde. Een code werkt
        één keer, voor de groep of persoon waarvoor ze gemaakt is. Punten hebben geen geldwaarde, kunnen niet uitbetaald of doorgegeven worden en
        kunnen worden verwijderd als ze door misbruik zijn verkregen. Beloningen zijn er zolang de voorraad strekt. Deals en beloningen gaan nooit over
        alcohol, tabak of gokken.
      </P>

      <P>
        <strong>Kosten delen.</strong> VIBIN houdt alleen de lijst bij van wie wat betaalde. Het geld gaat rechtstreeks van de bank van het ene lid naar die van
        het andere: VIBIN is geen betaaldienst, houdt geen geld bij en is geen partij bij die betalingen. Controleer naam, IBAN en bedrag in je bankapp voor je bevestigt.
      </P>

      <H>3. Je account</H>
      <P>
        Je moet minstens 13 jaar zijn. Geef juiste gegevens op en hou je wachtwoord geheim. Je kan je account op elk moment verwijderen onder{" "}
        <em>Profiel &amp; instellingen</em>.
      </P>
      <P>
        Je kan ook via een uitnodigingslink meedoen met alleen je voornaam, zonder account. Deze voorwaarden gelden dan ook. Hou je persoonlijke link
        voor jezelf: wie hem heeft, kan in jouw naam stemmen.
      </P>

      <H id="regels">4. Gedragsregels</H>
      <P>Niet toegelaten: pesten, bedreigen, haat of discriminatie, seksuele inhoud (zeker met minderjarigen), illegale inhoud, spam, je voordoen als iemand anders, andermans rechten schenden, de dienst aanvallen of geautomatiseerd leegtrekken.</P>

      <H id="melden">5. Melden en modereren</H>
      <P>
        Activiteiten, groepen, personen, chatberichten en zinnen die na een activiteit zijn geschreven, kan je melden met de meldknop in de app. Zonder account, of bij inbreuk op auteursrecht of
        andere rechten, mail je <Mail to={CONTACT.general} /> met het adres van de pagina, wat er mis is en waarom, en je naam en e-mailadres (niet
        nodig bij seksueel misbruik van kinderen). Een mens bekijkt elke melding en beslist zo snel als redelijk kan. Je krijgt een ontvangstbevestiging en onze beslissing.
      </P>
      <P>
        Je kan ook iemand blokkeren, in de groepschat of de ledenlijst: je ziet dan niet meer wat die persoon in je groepen schrijft en krijgt geen meldingen meer over die persoon. De persoon
        hoort dat niet en blijft in de groep. Je kan het ongedaan maken bij <em>Profiel &amp; instellingen</em>.
      </P>
      <P>
        Bij overtredingen kunnen we inhoud verbergen of verwijderen, een account schorsen of verwijderen. We zeggen wat we deden en waarom. Ben je het
        niet eens, mail dan binnen zes maanden <Mail to={CONTACT.general} />; iemand bekijkt het opnieuw. Je kan ook naar de rechter.
      </P>

      <H>6. Jouw inhoud en die van anderen</H>
      <P>
        Wat je plaatst blijft van jou. Je geeft ons enkel de toestemming die nodig is om het aan je groep te tonen en de dienst te laten werken. Je
        staat ervoor in dat je het mag plaatsen. Namen, logo's, teksten en foto's van aanbieders blijven van hun eigenaars.
      </P>
      <P>
        Een deel van de activiteitengegevens komt van{" "}
        <Ext href="https://www.openstreetmap.org/copyright">© OpenStreetMap-bijdragers</Ext> (ODbL). Teksten van Wikipedia staan onder CC BY-SA 4.0 en
        foto's van Wikimedia Commons onder de licentie die bij de foto staat. Het deel van onze activiteitendatabank dat op OpenStreetMap steunt, is
        beschikbaar onder de Open Database License: vraag het via <Mail to={CONTACT.general} />.
      </P>
      <P>
        Sta je als organisatie in VIBIN en wil je iets verbeteren, een foto laten weghalen of niet vermeld worden? Mail{" "}
        <Mail to={CONTACT.business} />; we passen het aan.
      </P>

      <H>7. Aansprakelijkheid</H>
      <P>
        We leveren VIBIN met zorg, maar kunnen niet garanderen dat het altijd werkt of dat alle gegevens kloppen. Voor zover de wet het toelaat zijn
        we niet aansprakelijk voor mislukte plannen, foute activiteitsgegevens of het handelen van aanbieders en andere gebruikers. Dit beperkt nooit
        onze aansprakelijkheid voor opzet, zware fout, overlijden of lichamelijk letsel, en niet je dwingende rechten als consument.
      </P>

      <H>8. Wijzigingen en einde</H>
      <P>
        Belangrijke wijzigingen kondigen we minstens 30 dagen vooraf aan in de app of per mail. Ga je niet akkoord, dan kan je je account
        verwijderen. Wij mogen de dienst stopzetten en zeggen dat dan redelijk op voorhand.
      </P>

      <H>9. Recht en geschillen</H>
      <P>
        Belgisch recht is van toepassing, zonder de bescherming te beperken die je krijgt in het land waar je woont. Klacht? Mail ons eerst. Kom je er
        niet uit, dan kan je als consument gratis terecht bij de{" "}
        <Ext href="https://consumentenombudsdienst.be">Consumentenombudsdienst</Ext>, North Gate II, Koning Albert II-laan 8 bus 1, 1000 Brussel, of
        bij de bevoegde rechtbank.
      </P>
    </>
  );
}

const ACCESS_UPDATED = "2 januari 2027";

export function AccessNl() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Toegankelijkheid</h1>
      <P>Laatst bijgewerkt: {ACCESS_UPDATED}</P>

      <H>Ons doel</H>
      <P>
        VIBIN moet voor iedereen werken: mensen met een schermlezer, alleen een toetsenbord, spraakbesturing of vergroting, mensen die slecht zien of kleurenblind zijn, en mensen die kleine knoppen
        moeilijk vinden. We mikken op de Web Content Accessibility Guidelines (WCAG) 2.2, niveau AA, op de website en in de app (de app toont dezelfde website).
      </P>

      <H>Wat we doen</H>
      <UL>
        <li>
          Elk scherm wordt gecontroleerd met een automatische toegankelijkheidsscanner (axe) in het Engels, Nederlands en Frans, op een telefoon, een tablet en een laptop. Bij de laatste controle, op
          1 januari 2027, vond die geen problemen op de belangrijkste schermen: aanmelden en inloggen, je groepen, een groep instellen, swipen, een datum kiezen, het plan, je profiel en de helppagina's.
        </li>
        <li>Je kan swipen met je vinger of met de knoppen (Overslaan, Ja, Vind ik geweldig). Alles kan met een toetsenbord.</li>
        <li>Pagina's hebben een titel, koppen en een hoofdgedeelte; knoppen, links en velden hebben een naam; kleuren halen de contrastregels; tekst kan groter; de taal van elke pagina is ingesteld.</li>
        <li>Foto's hebben de naam van de plek als tekstalternatief.</li>
      </UL>

      <H>Wat nog niet perfect is</H>
      <UL>
        <li>Een automatische scanner vindt maar een deel van de problemen. We hebben VIBIN nog niet laten testen door mensen met een beperking, of met elke schermlezer.</li>
        <li>De beschrijvingen van de activiteiten zijn voorlopig in het Engels.</li>
        <li>Foto's hebben alleen de naam van de plek als tekstalternatief, geen beschrijving van de afbeelding. Ze komen van de website van de plek zelf.</li>
        <li>De boekingspagina's van de plekken staan op andere websites; daar hebben we geen controle over.</li>
      </UL>

      <H>Werkt iets niet voor jou?</H>
      <P>
        Mail <Mail to={CONTACT.general} /> met de pagina, wat je wilde doen en wat je gebruikt (toestel, browser, hulpmiddel). Een mens leest elk bericht en we proberen binnen twee weken te
        antwoorden. Is iets moeilijk te gebruiken, zeg het ons: we lossen het liever op dan het niet te weten.
      </P>
    </>
  );
}
