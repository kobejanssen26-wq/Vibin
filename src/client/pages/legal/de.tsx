import { COMPANY, CONTACT, companyKnown, companyLine } from "@shared/company";
import { Ext, H, Mail, P, Table, UL } from "./parts";

const UPDATED = "2. Januar 2027";

const Who = () =>
  companyKnown() ? (
    <P>
      VIBIN wird angeboten von {companyLine()}
      {COMPANY.phone ? ` · Tel. ${COMPANY.phone}` : ""} („VIBIN“, „wir“).
    </P>
  ) : (
    <P>VIBIN (vibin.be) wird in Belgien entwickelt („VIBIN“, „wir“). Du erreichst uns unter den unten genannten E-Mail-Adressen.</P>
  );

export function PrivacyDe() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Datenschutzerklärung und Cookies</h1>
      <P>Zuletzt aktualisiert: {UPDATED}</P>

      <H>1. Wer ist verantwortlich?</H>
      <Who />
      <P>
        Wir sind der Verantwortliche im Sinne der DSGVO. Fragen zum Datenschutz: <Mail to={CONTACT.privacy} />.
      </P>

      <H>2. Alter</H>
      <P>Du musst mindestens 13 Jahre alt sein, um VIBIN zu nutzen, mit Konto oder als Gast. Erfahren wir, dass ein jüngeres Kind VIBIN nutzt, löschen wir die Daten.</P>

      <H>3. Was wir verarbeiten, wozu und auf welcher Grundlage</H>
      <Table
        head={["Daten", "Zweck", "Grundlage (Art. 6 DSGVO)"]}
        rows={[
          ["Konto: E-Mail-Adresse; ein gehashtes Passwort, wenn du eines wählst; deine Google-Kontonummer, wenn du dich mit Google anmeldest; ein Schlüssel für Face ID oder Fingerabdruck, wenn du das einschaltest (dein Gesicht oder Finger verlässt dein Gerät nie); kurz gültige Anmeldecodes; wenn du die Zwei-Faktor-Authentifizierung einschaltest: den mit deiner Authenticator-App geteilten Schlüssel (verschlüsselt gespeichert) und Ersatzcodes (unlesbar gespeichert)", "Anmelden, Sicherheit, E-Mails zum Konto", "Vertrag (6.1.b)"],
          ["Profil: Name und, wenn du möchtest, Foto, Alter, Ort und Bio", "Dich in deinen Gruppen erkennbar machen", "Vertrag"],
          ["Gast (Einladungslink ohne Konto): Vorname, Swipes, Terminabstimmungen und, falls du sie angibst, deine E-Mail-Adresse (nur, um dir deinen Link zu senden)", "Ohne Konto in einer Gruppe mitmachen und später zurückkommen", "Vertrag"],
          ["Gruppen, Einstellungen, Swipes, Abstimmungen, Termine, Pläne, Chatnachrichten", "Den Dienst erbringen", "Vertrag"],
          ["In einer Gruppe, in der jede Person selbst wählt: dein Startort (Gemeinde oder Postleitzahl), deine Entfernung und dein Budget. Die anderen Mitglieder sehen sie und wie weit jede Aktivität für dich ist", "Nur zeigen, was für alle passt", "Vertrag"],
          ["Kostenteilung in einer Gruppe: was bezahlt wurde, von wem und für wen, und was als zurückgezahlt vermerkt wurde; wenn du eine hinzufügst, deine IBAN und den Namen auf deinem Konto (verschlüsselt gespeichert), nur sichtbar für Mitglieder, die dir Geld schulden", "Kosten teilen. VIBIN bewegt kein Geld: Zahlungen gehen von Bank zu Bank", "Vertrag"],
          ["Eine Überraschungsgruppe („Überraschung für …“): für welches Mitglied sie ist, sichtbar für die Mitglieder der Gruppe, damit diese Person sie weder sehen noch ihr beitreten kann", "Die Überraschung wahren", "Berechtigtes Interesse (6.1.f)"],
          ["Benachrichtigungen, E-Mails zu deinen Gruppen (und welche wann verschickt wurden) und die Push-Adresse deines Browsers oder Geräts", "Dich auf dem Laufenden halten: ein Match, fast ein Match, eine Frist, ein Plan, „Wie war es?“", "Vertrag; Einwilligung für Push"],
          ["„Wie war es?“ nach einem Plan: ob du dort warst, ein Daumen, einige Stichworte und, wenn du möchtest, ein Satz", "Deiner Gruppe, anderen nur als Zahl, zeigen, wie eine Aktivität war", "Vertrag und berechtigtes Interesse (6.1.b/f)"],
          ["Deals, Punkte und Pläne: Punkte, genutzte Codes, „wir waren dort“, wer bucht, fährt und mitfährt", "Prämien, Angebote und die Organisation des Ausflugs", "Vertrag (6.1.b)"],
          ["Warteliste: E-Mail, Sprache, Zeitpunkt, über welche Werbung oder welchen Link du kamst, freiwillige Antworten", "Dich über VIBIN informieren", "Einwilligung (6.1.a)"],
          ["Geschäftsanfrage: Firma, Ansprechperson, E-Mail, Website, Nachricht", "Antworten und nachfassen", "Vorvertragliche Schritte, berechtigtes Interesse (6.1.b/f)"],
          ["Kontaktformular, Supportfragen und Meldungen von Inhalten", "Deine Frage oder Meldung bearbeiten", "Vertrag, berechtigtes Interesse, rechtliche Pflicht"],
          ["Nutzung: angesehene Aktivitäten, angeklickte Links, Schritte wie einen Einladungslink öffnen, beitreten oder eine Runde abschließen (und ob über den Link, die Website oder die App), Fehlerberichte", "Verbessern und Fehler beheben", "Berechtigtes Interesse (6.1.f)"],
          ["Technisch: IP-Adresse, Browsertyp, Zeitpunkt", "Sicherheit und Schutz vor Missbrauch", "Berechtigtes Interesse"],
          ["Roboter-Prüfung bei Registrierung, Anmeldung und Kontaktformularen (Cloudflare Turnstile): IP-Adresse und Angaben zum Browser", "Roboter fernhalten", "Berechtigtes Interesse (6.1.f)"],
          ["Geschäftliche Kontaktdaten, die Anbieter auf ihrer Website veröffentlichen", "Organisationen zu ihrem Eintrag kontaktieren", "Berechtigtes Interesse"],
        ]}
      />
      <P>
        Du musst nur angeben, was nötig ist; ohne E-Mail-Adresse können wir kein Konto erstellen. Welche Karten du zuerst siehst, hängt
        zum Teil von früheren Entscheidungen ab. Wir treffen keine automatisierten Entscheidungen mit Folgen für dich. Wir verkaufen keine
        personenbezogenen Daten und verwenden keine Werbe-Tracker.
      </P>
      <P>In einer Gruppe, in der die Mitglieder die Wahl der anderen sehen können (die Organisatorin oder der Organisator entscheidet; bei neuen Gruppen ist es an), sehen die anderen in deinem Profil, ob du Ja oder Nein gesagt hast, nur bei Karten, die sie selbst geswipt haben, und nur für Entscheidungen ab dem Zeitpunkt, an dem es an war. In anderen Gruppen zeigt VIBIN nie, wer mit „Nein“ gestimmt hat. Wollen die meisten einer Gruppe ab drei Personen etwas unternehmen, sieht die Gruppe, wie viele das sind, und, wenn du selbst schon abgestimmt hast, wer Ja gesagt hat: Deine Freunde können dann ableiten, wie du gestimmt hast. Die anderen Mitglieder sehen auch, seit wann du in der Gruppe bist, wie viele Karten du geswipt hast und, wenn jede Person selbst wählt, deine Wünsche.</P>
      <P>
        E-Mails zu deinen Gruppen gehen nur an eine Adresse, die du bestätigt hast, höchstens zwei pro Tag, nicht nachts und nie mit Werbung. Jede E-Mail
        enthält einen Link zum Abbestellen, und du kannst jede Art einzeln ausschalten. Browser-Benachrichtigungen kommen nur, wenn du sie einschaltest.
      </P>

      <H>4. Wer erhält deine Daten?</H>
      <UL>
        <li>Deine Gruppenmitglieder sehen deinen Namen, dein Foto, deine Nachrichten, das gemeinsame Ergebnis, wie weit du beim Swipen bist, ob du als Gast mitmachst und den Satz, den du nach einer Aktivität schreibst. Wer die Gruppe organisiert, sieht auch, ob du über den Einladungslink, die Website oder die App mitmachst.</li>
        <li>Ab fünf Gruppen sieht jede Person, die eine Aktivität ansieht, eine Zahl wie „8 von 9 Gruppen gefiel das“, nie Namen oder Sätze.</li>
        <li>Das Unternehmen, dessen Angebot du nutzt, sieht den Namen deiner Gruppe und wie viele Personen kommen, nie eure Namen. Bei einer Prämie, die du mit Punkten holst, sieht es deinen Vornamen.</li>
        <li>Das Wetter zu eurem Plan kommt von MET Norway: Unser Server fragt nur mit dem Ort des Plans an, nie mit Angaben über dich.</li>
        <li>Cloudflare (Hosting, Datenbank, Sicherheit und die Roboter-Prüfung), Google (nur wenn du „Mit Google fortfahren“ wählst: Google teilt uns deinen Namen und deine E-Mail-Adresse mit), Resend (E-Mail), Expo (Push-Nachrichten in der mobilen App), der Benachrichtigungsdienst deines Browsers (Google, Apple, Mozilla oder Microsoft, nur wenn du Benachrichtigungen einschaltest; der Inhalt ist verschlüsselt) und, nur wenn der Hilfe-Assistent eingeschaltet ist, Anthropic (der Text deiner Supportfrage).</li>
        <li>Manche Aktivitätsfotos werden direkt von Wikimedia Commons, Unsplash oder der Website des Anbieters geladen. Diese Server sehen dann deine IP-Adresse.</li>
        <li>Klickst du zu einem Anbieter, verlässt du VIBIN und es gilt dessen Datenschutzerklärung. Wir geben ihm weder deinen Namen noch deine E-Mail-Adresse.</li>
        <li>Behörden, nur wenn das Gesetz es verlangt.</li>
      </UL>

      <H>5. Außerhalb des Europäischen Wirtschaftsraums</H>
      <P>Einige dieser Dienste sind amerikanisch. Übermittlungen stützen sich auf die Garantien der DSGVO: das EU-US Data Privacy Framework oder die Standardvertragsklauseln der Europäischen Kommission.</P>

      <H>6. Wie lange speichern wir Daten?</H>
      <UL>
        <li>Konto und Profil: bis du dein Konto löschst, dann sofort entfernt. Deine Chatnachrichten und geteilten Kosten bleiben anonym stehen, damit die Gruppe lesbar bleibt.</li>
        <li>Gäste: Name, E-Mail-Adresse und der Satz, den du nach einer Aktivität geschrieben hast, werden 30 Tage nach deinem letzten Besuch gelöscht, oder sofort, wenn du im Menü „Delete my data“ wählst. Deine Stimmen und Daumen bleiben ohne diese Angaben erhalten, damit das Gruppenergebnis stimmt.</li>
        <li>Warteliste: bis VIBIN geöffnet ist und wir dir Bescheid gegeben haben, oder bis du die Löschung verlangst. Nach dem Abmelden behalten wir nur deine Adresse mit dem Vermerk „nicht mailen“.</li>
        <li>Nutzungsstatistiken: höchstens 25 Monate. Fehlerberichte und das Protokoll verschickter E-Mails und Benachrichtigungen: höchstens 12 Monate.</li>
        <li>Die Adresse, die dein Browser für Benachrichtigungen liefert: bis du sie ausschaltest oder dein Konto löschst.</li>
        <li>Codes für Angebote und Prämien: genutzte so lange, wie die Buchführung es verlangt, höchstens 10 Jahre (ohne deinen Namen, sobald du dein Konto löschst); ungenutzte höchstens 24 Monate.</li>
        <li>Abgeschlossene Supportfragen: höchstens 24 Monate.</li>
        <li>Geschäftsanfragen und Kontaktnachrichten: so lange für die Bearbeitung nötig, höchstens 24 Monate nach dem letzten Kontakt.</li>
        <li>Kontaktdaten angeschriebener Organisationen: solange ihr Eintrag in VIBIN steht oder bis sie uns bitten aufzuhören. Nach einem Widerspruch behalten wir nur die Adresse auf einer „nicht anschreiben“-Liste.</li>
        <li>Die Liste der von dir blockierten Personen: bis du sie entsperrst oder dein Konto löschst (sie ist Teil deines Datendownloads).</li>
        <li>Sicherheitsprotokoll der Aktionen des Personals (mit IP-Adresse): höchstens 24 Monate.</li>
        <li>Anmeldecodes: 10 Minuten gültig und kurz danach gelöscht. Deine Google-Verknüpfung, Schlüssel für Face ID oder Fingerabdruck und die Zwei-Faktor-Authentifizierung: bis du sie entfernst oder dein Konto löschst.</li>
        <li>Sicherungskopien: höchstens 3 Monate. Gelöschte Daten sind dann auch dort verschwunden.</li>
      </UL>

      <H id="rechten">7. Deine Rechte</H>
      <P>
        Du kannst Auskunft, Berichtigung, Löschung und Einschränkung verlangen, deine Daten mitnehmen, der Verarbeitung aus berechtigtem Interesse
        widersprechen und deine Einwilligung jederzeit widerrufen. Unter <em>Profil &amp; Einstellungen</em> kannst du deine Daten selbst herunterladen
        und dein Konto löschen, oder schreib an <Mail to={CONTACT.privacy} />; wir antworten innerhalb eines Monats. Gäste können im Menü ihre Daten herunterladen („Download my data“) oder „Delete my data“ (meine Daten löschen) wählen.
      </P>
      <P>
        Du kannst dich bei der belgischen Datenschutzbehörde, Rue de la Presse 35, 1000 Brüssel,{" "}
        <Ext href="https://www.dataprotectionauthority.be">dataprotectionauthority.be</Ext>, oder bei der Behörde an deinem Wohnort beschweren.
      </P>

      <H id="cookies">8. Cookies und Speicher auf deinem Gerät</H>
      <P>Wir verwenden nur, was für den Betrieb der Website unbedingt erforderlich ist. Dafür ist keine Einwilligung nötig, deshalb gibt es kein Cookie-Banner. Keine Werbe- oder Analyse-Cookies von Dritten.</P>
      <Table
        head={["Name", "Zweck", "Dauer"]}
        rows={[
          ["vibin_session (Cookie)", "Angemeldet bleiben, auch als Gast", "90 Tage nach deinem letzten Besuch"],
          ["vibin_csrf (Cookie)", "Schutz vor gefälschten Anfragen", "90 Tage nach deinem letzten Besuch"],
          ["vibin_oauth (Cookie)", "Nur während der Anmeldung mit Google: verbindet die Antwort mit deinem Browser", "10 Minuten"],
          ["vibin_preview (Cookie)", "Zugang mit einem Testcode vor dem Start", "30 Tage"],
          ["vibin_admin, vibin_admin_csrf (Cookies)", "Nur für Mitarbeitende von VIBIN", "12 Stunden"],
          ["vibin_zaak (Cookie)", "Hält ein Partnerunternehmen auf seiner Unternehmensseite angemeldet", "180 Tage"],
          ["vibin_lang (lokaler Speicher)", "Die gewählte Sprache", "Bis du sie löschst"],
          ["vibin_save_asked_… (lokaler Speicher)", "Merkt sich, dass wir einen Gast schon gefragt haben, wie er zurückkommt", "Bis du sie löschst"],
          ["vibin-maint-reload (Sitzungsspeicher)", "Einmal neu laden nach Wartungsarbeiten", "Bis du den Tab schließt"],
          ["App-Cache (Service Worker)", "Schnelleres Laden und eine Offline-Ansicht", "Wird mit jeder neuen Version ersetzt"],
        ]}
      />

      <H>9. Sicherheit und Änderungen</H>
      <P>
        Der Datenverkehr ist verschlüsselt, Passwörter werden nie lesbar gespeichert, und der Zugang des Personals ist begrenzt, protokolliert und durch
        einen zweiten Anmeldeschritt geschützt. Eine Sicherheitslücke gefunden? Schreib an <Mail to={CONTACT.security} />. Wichtige Änderungen dieser
        Erklärung kündigen wir in der App oder per E-Mail an.
      </P>
    </>
  );
}

export function TermsDe() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Nutzungsbedingungen</h1>
      <P>Zuletzt aktualisiert: {UPDATED}</P>

      <H>1. Wer wir sind</H>
      <Who />
      <P>
        Kontaktstelle für Nutzer und Behörden (auch im Sinne des Gesetzes über digitale Dienste), auf Niederländisch oder Englisch:{" "}
        <Mail to={CONTACT.general} />.
      </P>

      <H>2. Der Dienst</H>
      <P>
        VIBIN hilft einer Gruppe zu wählen, was sie gemeinsam unternimmt. Angaben zu Aktivitäten (Adresse, Preis, Öffnungszeiten) stammen von Anbietern
        und öffentlichen Quellen und dienen nur zur Information: ohne Gewähr und ohne Live-Verfügbarkeit. Prüfe immer beim Anbieter, bevor du hingehst
        oder buchst. VIBIN nimmt keine Buchungen oder Zahlungen entgegen; was du bei einem Anbieter kaufst, unterliegt dessen Bedingungen. VIBIN ist
        kostenlos. Sollte es je einen kostenpflichtigen Dienst geben, siehst du vorher Preis und Bedingungen und musst ausdrücklich zustimmen.
      </P>
      <P>
        Die Reihenfolge der Karten hängt von den Einstellungen der Gruppe ab (etwa Entfernung, Budget, Kategorie, Alter), von früheren Entscheidungen und
        vom Zufall. Anbieter können nicht für einen besseren Platz bezahlen. Sollte sich das je ändern, wird es deutlich als Werbung gekennzeichnet.
      </P>
      <P>
        Nach einer geplanten Aktivität können Mitglieder „Wie war es?“ beantworten. Ab fünf Gruppen zeigen wir, wie vielen es gefallen hat (einer Gruppe
        gefiel es, wenn mehr Mitglieder den Daumen hoch als runter gaben). Es zählen nur Gruppen, die es in VIBIN geplant haben und sagen, dass sie dort
        waren; mehr prüfen wir nicht. Anbieter können nicht dafür bezahlen, das zu ändern oder zu entfernen. Wir verbergen nur Sätze, die gegen unsere
        Regeln verstoßen; an den Zahlen ändert das nichts.
      </P>
      <P>
        <strong>Angebote und Punkte.</strong> Ein Angebot oder eine Prämie kommt vom Unternehmen selbst, zu dessen Bedingungen, und kann enden oder sich
        ändern. Das Unternehmen kann VIBIN bezahlen, wenn sein Angebot genutzt wird; das ändert nie, welche Aktivitäten du siehst oder in welcher
        Reihenfolge. Ein Code funktioniert einmal, für die Gruppe oder Person, für die er erstellt wurde. Punkte haben keinen Geldwert, können nicht
        ausgezahlt oder weitergegeben werden und können entfernt werden, wenn sie durch Missbrauch erlangt wurden. Prämien gibt es, solange der Vorrat
        reicht. Angebote und Prämien betreffen nie Alkohol, Tabak oder Glücksspiel.
      </P>

      <P>
        <strong>Kosten teilen.</strong> VIBIN führt nur die Liste, wer was bezahlt hat. Das Geld geht direkt von der Bank eines Mitglieds zur Bank eines anderen:
        VIBIN ist kein Zahlungsdienst, verwahrt kein Geld und ist an diesen Zahlungen nicht beteiligt. Prüfe Name, IBAN und Betrag in deiner Banking-App, bevor du bestätigst.
      </P>

      <H>3. Dein Konto</H>
      <P>
        Du musst mindestens 13 Jahre alt sein. Mache richtige Angaben und halte dein Passwort geheim. Du kannst dein Konto jederzeit unter{" "}
        <em>Profil &amp; Einstellungen</em> löschen.
      </P>
      <P>
        Du kannst auch über einen Einladungslink nur mit deinem Vornamen ohne Konto mitmachen. Diese Bedingungen gelten dann auch. Behalte deinen
        persönlichen Link für dich: Wer ihn hat, kann in deinem Namen abstimmen.
      </P>

      <H id="regels">4. Verhaltensregeln</H>
      <P>Nicht erlaubt: Mobbing, Drohungen, Hass oder Diskriminierung, sexuelle Inhalte (erst recht mit Minderjährigen), illegale Inhalte, Spam, Identitätsdiebstahl, Verletzung fremder Rechte, Angriffe auf den Dienst oder automatisiertes Auslesen.</P>

      <H id="melden">5. Melden und Moderation</H>
      <P>
        Aktivitäten, Gruppen, Personen, Chatnachrichten und nach einer Aktivität geschriebene Sätze kannst du mit der Meldeschaltfläche in der App melden. Ohne Konto oder bei Urheber- und anderen
        Rechten schreib an <Mail to={CONTACT.general} /> mit der Adresse der Seite, was falsch ist und warum, sowie deinem Namen und deiner E-Mail (nicht
        nötig bei sexuellem Kindesmissbrauch). Ein Mensch prüft jede Meldung und entscheidet so bald wie vernünftigerweise möglich. Du erhältst eine
        Eingangsbestätigung und unsere Entscheidung.
      </P>
      <P>
        Du kannst außerdem eine Person blockieren, im Gruppenchat oder in der Mitgliederliste: Du siehst dann nicht mehr, was sie in deinen Gruppen schreibt, und bekommst keine Benachrichtigungen mehr über sie. Die Person
        erfährt das nicht und bleibt in der Gruppe. Du kannst es unter <em>Profil &amp; Einstellungen</em> rückgängig machen.
      </P>
      <P>
        Bei Verstößen können wir Inhalte ausblenden oder entfernen und Konten sperren oder löschen. Wir sagen, was wir getan haben und warum. Bist du
        nicht einverstanden, schreib innerhalb von sechs Monaten an <Mail to={CONTACT.general} />; jemand prüft es erneut. Du kannst auch vor Gericht
        gehen.
      </P>

      <H>6. Deine Inhalte und die anderer</H>
      <P>Was du veröffentlichst, bleibt deins. Du gibst uns nur die Erlaubnis, die nötig ist, um es deiner Gruppe zu zeigen und den Dienst zu betreiben, und bestätigst, dass du es veröffentlichen darfst. Namen, Logos, Texte und Fotos der Anbieter gehören ihnen.</P>
      <P>
        Ein Teil der Aktivitätsdaten stammt von <Ext href="https://www.openstreetmap.org/copyright">© OpenStreetMap-Mitwirkenden</Ext> (ODbL). Texte aus
        Wikipedia stehen unter CC BY-SA 4.0, Fotos von Wikimedia Commons unter der beim Foto angegebenen Lizenz. Der auf OpenStreetMap beruhende Teil
        unserer Aktivitätsdatenbank ist unter der Open Database License erhältlich: frag unter <Mail to={CONTACT.general} />.
      </P>
      <P>
        Ist deine Organisation in VIBIN aufgeführt und möchtest du etwas korrigieren, ein Foto entfernen oder nicht gelistet werden? Schreib an{" "}
        <Mail to={CONTACT.business} />; wir passen es an.
      </P>

      <H>7. Haftung</H>
      <P>
        Wir betreiben VIBIN sorgfältig, können aber nicht versprechen, dass es immer funktioniert oder alle Daten stimmen. Soweit gesetzlich zulässig,
        haften wir nicht für geplatzte Pläne, falsche Aktivitätsdaten oder das Verhalten von Anbietern und anderen Nutzern. Die Haftung bei Vorsatz,
        grober Fahrlässigkeit, Tod oder Körperverletzung und deine zwingenden Verbraucherrechte werden nie eingeschränkt.
      </P>

      <H>8. Änderungen und Ende</H>
      <P>Wichtige Änderungen kündigen wir mindestens 30 Tage vorher in der App oder per E-Mail an. Bist du nicht einverstanden, kannst du dein Konto löschen. Wir dürfen den Dienst einstellen und sagen das angemessen früh.</P>

      <H>9. Recht und Streitfälle</H>
      <P>
        Es gilt belgisches Recht, ohne den Schutz deines Wohnsitzlandes einzuschränken. Eine Beschwerde? Schreib uns zuerst. Finden wir keine Lösung,
        können sich Verbraucher kostenlos an den belgischen <Ext href="https://consumerombudsman.be">Ombudsdienst für Verbraucher</Ext>, North Gate II,
        Boulevard du Roi Albert II 8 Bk. 1, 1000 Brüssel, oder an das zuständige Gericht wenden.
      </P>
    </>
  );
}

const ACCESS_UPDATED = "2. Januar 2027";

export function AccessDe() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Barrierefreiheit</h1>
      <P>Zuletzt aktualisiert: {ACCESS_UPDATED}</P>

      <H>Unser Ziel</H>
      <P>
        VIBIN soll für alle funktionieren: für Menschen mit Screenreader, nur mit Tastatur, Sprachsteuerung oder Vergrößerung, für Menschen mit Sehschwäche oder Farbenblindheit und für alle, denen kleine
        Schaltflächen schwerfallen. Wir streben die Web Content Accessibility Guidelines (WCAG) 2.2, Stufe AA, an, auf der Website und in der App (die App zeigt dieselbe Website).
      </P>

      <H>Was wir tun</H>
      <UL>
        <li>
          Jeder Bildschirm wird mit einem automatischen Barrierefreiheits-Scanner (axe) auf Englisch, Niederländisch und Französisch geprüft, auf Smartphone, Tablet und Laptop. Bei der letzten Prüfung am
          1. Januar 2027 fand er auf den wichtigsten Bildschirmen keine Probleme: Registrieren und Anmelden, deine Gruppen, eine Gruppe einrichten, Swipen, ein Datum wählen, der Plan, dein Profil und die Hilfeseiten.
        </li>
        <li>Du kannst mit dem Finger oder mit den Schaltflächen swipen. Alles geht auch mit der Tastatur.</li>
        <li>Seiten haben einen Titel, Überschriften und einen Hauptbereich; Schaltflächen, Links und Felder haben Namen; die Farben erfüllen die Kontrastregeln; Text lässt sich vergrößern; die Sprache jeder Seite ist angegeben.</li>
        <li>Fotos haben den Namen des Ortes als Textalternative.</li>
      </UL>

      <H>Was noch nicht perfekt ist</H>
      <UL>
        <li>Ein automatischer Scanner findet nur einen Teil der Probleme. Wir haben VIBIN noch nicht von Menschen mit Behinderungen oder mit jedem Screenreader testen lassen.</li>
        <li>Die Beschreibungen der Aktivitäten sind vorerst auf Englisch.</li>
        <li>Fotos haben nur den Namen des Ortes als Textalternative, keine Bildbeschreibung. Sie stammen von der Website des Ortes selbst.</li>
        <li>Die Buchungsseiten der Orte liegen auf anderen Websites; darauf haben wir keinen Einfluss.</li>
      </UL>

      <H>Etwas funktioniert bei dir nicht?</H>
      <P>
        Schreib an <Mail to={CONTACT.general} /> mit der Seite, was du tun wolltest und was du benutzt (Gerät, Browser, Hilfsmittel). Ein Mensch liest jede Nachricht und wir versuchen, innerhalb von zwei Wochen zu
        antworten. Wenn etwas schwer zu bedienen ist, sag es uns: Wir beheben es lieber, als es nicht zu wissen.
      </P>
    </>
  );
}
