import { COMPANY, CONTACT, companyKnown, companyLine } from "@shared/company";
import { Ext, H, Mail, P, Table, UL } from "./parts";

const UPDATED = "2 janvier 2027";

const Who = () =>
  companyKnown() ? (
    <P>
      VIBIN est proposé par {companyLine()}
      {COMPANY.phone ? ` · tél. ${COMPANY.phone}` : ""} (« VIBIN », « nous »).
    </P>
  ) : (
    <P>VIBIN (vibin.be) est développé en Belgique (« VIBIN », « nous »). Vous pouvez nous joindre aux adresses e-mail ci-dessous.</P>
  );

export function PrivacyFr() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Déclaration de confidentialité et cookies</h1>
      <P>Dernière mise à jour : {UPDATED}</P>

      <H>1. Qui est responsable ?</H>
      <Who />
      <P>
        Nous sommes le responsable du traitement au sens du RGPD. Questions sur la vie privée : <Mail to={CONTACT.privacy} />.
      </P>

      <H>2. Âge</H>
      <P>Il faut avoir au moins 13 ans pour utiliser VIBIN, avec un compte ou comme invité. Si nous apprenons qu'un enfant plus jeune l'utilise, nous supprimons les données.</P>

      <H>3. Ce que nous traitons, pourquoi et sur quelle base</H>
      <Table
        head={["Données", "Finalité", "Base (art. 6 RGPD)"]}
        rows={[
          ["Compte : adresse e-mail ; un mot de passe haché si vous en choisissez un ; le numéro de votre compte Google si vous vous connectez avec Google ; une clé Face ID ou empreinte digitale si vous l’activez (votre visage ou votre doigt ne quitte jamais votre appareil) ; des codes de connexion de courte durée ; si vous activez la vérification en deux étapes : la clé partagée avec votre application d’authentification (conservée chiffrée) et des codes de secours (conservés sous une forme illisible)", "Connexion, sécurité, e-mails liés au compte", "Contrat (6.1.b)"],
          ["Profil : nom et, si vous le souhaitez, photo, âge, lieu et bio", "Vous reconnaître dans vos groupes", "Contrat"],
          ["Invité (lien d'invitation sans compte) : prénom, swipes, votes pour les dates et, si vous la donnez, votre adresse e-mail (uniquement pour vous envoyer votre lien)", "Participer à un groupe sans compte et y revenir", "Contrat"],
          ["Groupes, réglages, swipes, votes, dates, plans, messages du chat", "Fournir le service", "Contrat"],
          ["Dans un groupe où chacun choisit pour soi : votre point de départ (commune ou code postal), votre distance et votre budget. Les autres membres les voient, ainsi que la distance de chaque activité pour vous", "Ne montrer que ce qui convient à tous", "Contrat"],
          ["Partage des frais dans un groupe : ce qui a été payé, par qui et pour qui, et ce qui a été noté comme remboursé ; si vous l'ajoutez, votre IBAN et le nom sur votre compte (conservés chiffrés), visibles uniquement par les membres qui vous doivent de l'argent", "Partager les frais. VIBIN ne déplace pas d'argent : les paiements vont de banque à banque", "Contrat"],
          ["Un groupe surprise (« Surprise pour … ») : pour quel membre il est, visible par les membres du groupe, afin que cette personne ne puisse ni le voir ni le rejoindre", "Préserver la surprise", "Intérêt légitime (6.1.f)"],
          ["Notifications, e-mails sur vos groupes (et lesquels ont été envoyés quand) et l'adresse push de votre navigateur ou appareil", "Vous tenir informé : un match, presque un match, une échéance, un plan, « Alors, c'était comment ? »", "Contrat ; consentement pour le push"],
          ["« Alors, c'était comment ? » après un plan : si vous y êtes allé, un pouce, quelques étiquettes et, si vous voulez, une phrase", "Montrer à votre groupe, et aux autres uniquement sous forme de chiffres, comment était une activité", "Contrat et intérêt légitime (6.1.b/f)"],
          ["Deals, points et plans : points, codes utilisés, « nous y sommes allés », qui réserve, conduit et se fait conduire", "Récompenses, offres et organisation de la sortie", "Contrat (6.1.b)"],
          ["Liste d'attente : e-mail, langue, moment, la publicité ou le lien qui vous a amené, vos réponses facultatives", "Vous tenir au courant de VIBIN", "Consentement (6.1.a)"],
          ["Demande professionnelle : entreprise, personne de contact, e-mail, site web, message", "Répondre et assurer le suivi", "Mesures précontractuelles, intérêt légitime (6.1.b/f)"],
          ["Formulaire de contact, questions d'assistance et signalements de contenu", "Traiter votre question ou signalement", "Contrat, intérêt légitime, obligation légale"],
          ["Utilisation : activités consultées, liens cliqués, étapes comme ouvrir un lien d'invitation, rejoindre ou terminer un tour (et si c'était via le lien, le site ou l'application), rapports d'erreur", "Améliorer et corriger", "Intérêt légitime (6.1.f)"],
          ["Données techniques : adresse IP, type de navigateur, moment", "Sécurité et prévention des abus", "Intérêt légitime"],
          ["Vérification anti-robot à l’inscription, à la connexion et sur les formulaires de contact (Cloudflare Turnstile) : adresse IP et informations du navigateur", "Bloquer les robots", "Intérêt légitime (6.1.f)"],
          ["Coordonnées professionnelles que les prestataires publient sur leur site", "Contacter les organisations au sujet de leur fiche", "Intérêt légitime"],
        ]}
      />
      <P>
        Vous ne devez fournir que le nécessaire ; sans adresse e-mail, nous ne pouvons pas créer de compte. Les cartes que vous voyez
        en premier dépendent en partie de vos choix précédents. Nous ne prenons aucune décision automatisée ayant des effets pour vous. Nous ne vendons
        pas de données personnelles et n'utilisons aucun traceur publicitaire.
      </P>
      <P>Dans un groupe où les membres peuvent voir les choix des autres (l’organisateur décide ; les nouveaux groupes l’ont activé), les autres voient sur votre profil si vous avez dit oui ou non, seulement sur les cartes qu’ils ont eux-mêmes balayées et uniquement pour les choix faits depuis l’activation. Dans les autres groupes, VIBIN ne montre jamais qui a voté « non ». Quand la plupart d'un groupe de trois ou plus veulent une activité, le groupe voit combien et, une fois que vous avez voté vous-même, qui a dit oui : vos amis peuvent alors déduire votre vote. Les autres membres voient aussi depuis quand vous êtes dans le groupe, combien de cartes vous avez balayées et, si chacun choisit pour soi, vos souhaits.</P>
      <P>
        Les e-mails sur vos groupes ne vont qu'à une adresse que vous avez confirmée, au maximum deux par jour, pas la nuit et jamais avec de la
        publicité. Chaque e-mail contient un lien pour les arrêter, et vous pouvez désactiver chaque type. Les notifications du navigateur n'arrivent que
        si vous les activez.
      </P>

      <H>4. Qui reçoit vos données ?</H>
      <UL>
        <li>Les membres de votre groupe voient votre nom, votre photo, vos messages, le résultat commun, où vous en êtes dans les swipes, si vous participez comme invité et la phrase que vous écrivez après une activité. L'organisateur voit aussi si vous participez via le lien d'invitation, le site ou l'application.</li>
        <li>À partir de cinq groupes, toute personne qui consulte une activité voit un chiffre comme « 8 groupes sur 9 ont aimé », jamais de noms ni de phrases.</li>
        <li>L'entreprise dont vous utilisez l'offre voit le nom de votre groupe et le nombre de personnes, jamais vos noms. Pour une récompense prise avec vos points, elle voit votre prénom.</li>
        <li>La météo de votre plan vient de MET Norway : notre serveur la demande uniquement pour le lieu du plan, jamais rien à votre sujet.</li>
        <li>Cloudflare (hébergement, base de données, sécurité et la vérification anti-robot), Google (seulement si vous choisissez « Continuer avec Google » : Google nous communique votre nom et votre adresse e-mail), Resend (e-mail), Expo (notifications push dans l'application mobile), le service de notification de votre navigateur (Google, Apple, Mozilla ou Microsoft, seulement si vous activez les notifications ; le contenu est chiffré) et, seulement lorsque l'assistant d'aide est activé, Anthropic (le texte de votre question).</li>
        <li>Certaines photos d'activités se chargent directement depuis Wikimedia Commons, Unsplash ou le site du prestataire. Ces serveurs voient alors votre adresse IP.</li>
        <li>Lorsque vous cliquez vers un prestataire, vous quittez VIBIN et sa politique de confidentialité s'applique. Nous ne lui transmettons ni votre nom ni votre adresse e-mail.</li>
        <li>Les autorités, uniquement lorsque la loi l'exige.</li>
      </UL>

      <H>5. Hors de l'Espace économique européen</H>
      <P>Certains de ces services sont américains. Les transferts reposent sur les garanties du RGPD : le cadre de protection des données UE-États-Unis ou les clauses contractuelles types de la Commission européenne.</P>

      <H>6. Combien de temps conservons-nous les données ?</H>
      <UL>
        <li>Compte et profil : jusqu'à la suppression de votre compte, puis supprimés immédiatement. Vos messages et les frais partagés restent de façon anonyme pour que le groupe reste lisible.</li>
        <li>Invités : votre nom, votre adresse e-mail et la phrase que vous avez écrite après une activité sont effacés 30 jours après votre dernière visite, ou immédiatement si vous choisissez « Delete my data » dans le menu. Vos votes et vos pouces restent sans ces données pour que le résultat du groupe reste correct.</li>
        <li>Liste d'attente : jusqu'à l'ouverture de VIBIN et notre annonce, ou jusqu'à votre demande de suppression. Après désinscription, nous ne gardons que votre adresse avec la mention « ne pas envoyer d'e-mail ».</li>
        <li>Statistiques d'utilisation : 25 mois au maximum. Rapports d'erreur et journal des e-mails et notifications envoyés : 12 mois au maximum.</li>
        <li>L'adresse que votre navigateur fournit pour les notifications : jusqu'à ce que vous les désactiviez ou supprimiez votre compte.</li>
        <li>Codes d'offres et de récompenses : ceux utilisés aussi longtemps que la comptabilité l'exige, 10 ans au maximum (sans votre nom dès que vous supprimez votre compte) ; les autres 24 mois au maximum.</li>
        <li>Questions d'assistance clôturées : 24 mois au maximum.</li>
        <li>Demandes professionnelles et messages de contact : le temps du suivi, au maximum 24 mois après le dernier contact.</li>
        <li>Coordonnées des organisations contactées : tant que leur fiche figure dans VIBIN ou jusqu'à ce qu'elles demandent d'arrêter. Après opposition, nous ne gardons que l'adresse sur une liste « ne pas contacter ».</li>
        <li>Journal de sécurité des actions du personnel (avec adresse IP) : 24 mois au maximum.</li>
        <li>Codes de connexion : valables 10 minutes, supprimés peu après. Votre lien avec Google, vos clés Face ID ou empreinte et la vérification en deux étapes : jusqu’à ce que vous les retiriez ou supprimiez votre compte.</li>
        <li>La liste des personnes que vous avez bloquées : jusqu'à ce que vous les débloquiez ou supprimiez votre compte (elle fait partie du téléchargement de vos données).</li>
        <li>Sauvegardes : 3 mois au maximum. Les données supprimées en disparaissent à ce terme.</li>
      </UL>

      <H id="rechten">7. Vos droits</H>
      <P>
        Vous pouvez accéder à vos données, les rectifier, les effacer, en limiter le traitement et les emporter, vous opposer au traitement fondé sur
        l'intérêt légitime et retirer votre consentement à tout moment. Sous <em>Profil et paramètres</em>, vous pouvez télécharger vos données et
        supprimer votre compte vous-même, ou écrivez à <Mail to={CONTACT.privacy} /> ; nous répondons dans un délai d'un mois. Les invités peuvent télécharger leurs données (« Download my data ») ou choisir « Delete my data » (supprimer mes données) dans le menu.
      </P>
      <P>
        Vous pouvez introduire une plainte auprès de l'Autorité de protection des données, rue de la Presse 35, 1000 Bruxelles,{" "}
        <Ext href="https://www.autoriteprotectiondonnees.be">autoriteprotectiondonnees.be</Ext>, ou de l'autorité de votre lieu de résidence.
      </P>

      <H id="cookies">8. Cookies et stockage sur votre appareil</H>
      <P>Nous utilisons uniquement ce qui est strictement nécessaire au fonctionnement du site. Cela ne demande pas de consentement, c'est pourquoi il n'y a pas de bandeau cookies. Aucun cookie publicitaire ou d'analyse de tiers.</P>
      <Table
        head={["Nom", "Finalité", "Durée"]}
        rows={[
          ["vibin_session (cookie)", "Rester connecté, aussi comme invité", "90 jours après votre dernière visite"],
          ["vibin_csrf (cookie)", "Protection contre les requêtes falsifiées", "90 jours après votre dernière visite"],
          ["vibin_oauth (cookie)", "Seulement pendant la connexion avec Google : relie la réponse à votre navigateur", "10 minutes"],
          ["vibin_preview (cookie)", "Accès avec un code test avant le lancement", "30 jours"],
          ["vibin_admin, vibin_admin_csrf (cookies)", "Réservés au personnel de VIBIN", "12 heures"],
          ["vibin_zaak (cookie)", "Garde une entreprise partenaire connectée sur sa page entreprise", "180 jours"],
          ["vibin_lang (stockage local)", "La langue choisie", "Jusqu'à ce que vous l'effaciez"],
          ["vibin_save_asked_… (stockage local)", "Retient que nous avons déjà demandé à un invité comment revenir", "Jusqu'à ce que vous l'effaciez"],
          ["vibin-maint-reload (stockage de session)", "Recharger une fois après une maintenance", "Jusqu'à la fermeture de l'onglet"],
          ["Cache de l'application (service worker)", "Chargement plus rapide et écran hors ligne", "Remplacé à chaque nouvelle version"],
        ]}
      />

      <H>9. Sécurité et modifications</H>
      <P>
        Les échanges sont chiffrés, les mots de passe ne sont jamais conservés en clair et l'accès du personnel est limité, journalisé et protégé par
        une seconde étape de connexion. Vous avez trouvé une faille ? Écrivez à <Mail to={CONTACT.security} />. Nous annonçons les modifications
        importantes de cette déclaration dans l'application ou par e-mail.
      </P>
    </>
  );
}

export function TermsFr() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Conditions d'utilisation</h1>
      <P>Dernière mise à jour : {UPDATED}</P>

      <H>1. Qui sommes-nous ?</H>
      <Who />
      <P>
        Point de contact pour les utilisateurs et les autorités (également au sens du règlement sur les services numériques), en néerlandais ou en
        anglais : <Mail to={CONTACT.general} />.
      </P>

      <H>2. Le service</H>
      <P>
        VIBIN aide un groupe à choisir quoi faire ensemble. Les informations sur les activités (adresse, prix, horaires) viennent de prestataires et de
        sources publiques et sont indicatives : aucune garantie, pas de disponibilité en direct. Vérifiez toujours auprès du prestataire avant de vous
        déplacer ou de réserver. VIBIN ne gère ni réservations ni paiements ; vos achats auprès d'un prestataire sont soumis à ses conditions. VIBIN
        est gratuit. Si un service payant était ajouté un jour, vous verriez d'abord le prix et les conditions et devriez les accepter expressément.
      </P>
      <P>
        L'ordre des cartes dépend des réglages du groupe (distance, budget, catégorie, âge, par exemple), des choix précédents et du hasard. Les
        prestataires ne peuvent pas payer pour être mieux placés. Si cela changeait un jour, ce serait clairement signalé comme publicité.
      </P>
      <P>
        Après une activité planifiée, les membres peuvent répondre à « Alors, c'était comment ? ». À partir de cinq groupes, nous indiquons combien l'ont
        aimée (un groupe l'a aimée quand plus de membres ont levé le pouce que baissé). Seuls les groupes qui l'ont planifiée dans VIBIN et disent y être
        allés comptent ; nous ne le vérifions pas davantage. Les prestataires ne peuvent pas payer pour modifier ou retirer ces avis. Nous ne masquons que
        les phrases qui enfreignent nos règles, ce qui ne change pas les chiffres.
      </P>
      <P>
        <strong>Offres et points.</strong> Une offre ou une récompense vient de l'entreprise elle-même, à ses propres conditions, et peut s'arrêter ou
        changer. L'entreprise peut payer VIBIN quand son offre est utilisée ; cela ne change jamais les activités que vous voyez ni leur ordre. Un code
        fonctionne une fois, pour le groupe ou la personne pour qui il a été créé. Les points n'ont aucune valeur monétaire, ne peuvent être ni versés ni
        transmis, et peuvent être retirés s'ils ont été obtenus par abus. Les récompenses sont disponibles dans la limite des stocks. Les offres et
        récompenses ne concernent jamais l'alcool, le tabac ou les jeux d'argent.
      </P>

      <P>
        <strong>Partage des frais.</strong> VIBIN tient seulement la liste de qui a payé quoi. L’argent va directement de la banque d’un membre à celle d’un
        autre : VIBIN n’est pas un service de paiement, ne détient aucun argent et n’est pas partie à ces paiements. Vérifiez le nom, l’IBAN et le montant dans votre appli bancaire avant de confirmer.
      </P>

      <H>3. Votre compte</H>
      <P>
        Vous devez avoir au moins 13 ans. Donnez des informations exactes et gardez votre mot de passe secret. Vous pouvez supprimer votre compte à tout
        moment sous <em>Profil et paramètres</em>.
      </P>
      <P>
        Vous pouvez aussi rejoindre un groupe via un lien d'invitation avec seulement votre prénom, sans compte. Ces conditions s'appliquent alors
        aussi. Gardez votre lien personnel pour vous : celui qui l'a peut voter à votre place.
      </P>

      <H id="regels">4. Règles de conduite</H>
      <P>Sont interdits : le harcèlement, les menaces, la haine ou la discrimination, les contenus sexuels (surtout impliquant des mineurs), les contenus illégaux, le spam, l'usurpation d'identité, l'atteinte aux droits d'autrui, l'attaque ou l'extraction automatisée du service.</P>

      <H id="melden">5. Signalement et modération</H>
      <P>
        Vous pouvez signaler des activités, des groupes, des personnes, des messages et des phrases écrites après une activité avec le bouton de signalement dans l'application. Sans compte, ou
        pour le droit d'auteur et d'autres droits, écrivez à <Mail to={CONTACT.general} /> avec l'adresse de la page, ce qui ne va pas et pourquoi,
        ainsi que votre nom et e-mail (non requis pour des abus sexuels sur des enfants). Une personne examine chaque signalement et décide dès que
        raisonnablement possible. Vous recevez un accusé de réception et notre décision.
      </P>
      <P>
        Vous pouvez aussi bloquer une personne, depuis le chat du groupe ou la liste des membres : vous ne voyez alors plus ce qu'elle écrit dans vos groupes et vous ne recevez plus de notifications à son sujet.
        Elle n'en est pas informée et reste dans le groupe. Vous pouvez annuler sous <em>Profil et paramètres</em>.
      </P>
      <P>
        En cas de non-respect des règles, nous pouvons masquer ou retirer un contenu, suspendre ou supprimer un compte. Nous disons ce que nous avons
        fait et pourquoi. Si vous n'êtes pas d'accord, écrivez à <Mail to={CONTACT.general} /> dans les six mois et quelqu'un réexaminera. Vous pouvez
        aussi saisir les tribunaux.
      </P>

      <H>6. Votre contenu et celui des autres</H>
      <P>Ce que vous publiez reste à vous. Vous nous accordez seulement l'autorisation nécessaire pour l'afficher à votre groupe et faire fonctionner le service, et vous confirmez avoir le droit de le publier. Les noms, logos, textes et photos des prestataires leur appartiennent.</P>
      <P>
        Certaines données d'activités proviennent des <Ext href="https://www.openstreetmap.org/copyright">© contributeurs d'OpenStreetMap</Ext> (ODbL).
        Les textes de Wikipédia sont sous licence CC BY-SA 4.0 et les photos de Wikimedia Commons sous la licence indiquée près de la photo. La partie de
        notre base d'activités issue d'OpenStreetMap est disponible sous licence ODbL : demandez-la à <Mail to={CONTACT.general} />.
      </P>
      <P>
        Votre organisation figure dans VIBIN et vous voulez une correction, retirer une photo ou ne plus être mentionné ? Écrivez à{" "}
        <Mail to={CONTACT.business} /> ; nous l'adaptons.
      </P>

      <H>7. Responsabilité</H>
      <P>
        Nous gérons VIBIN avec soin mais ne pouvons garantir qu'il fonctionne toujours ni que toutes les données sont exactes. Dans la mesure permise par
        la loi, nous ne sommes pas responsables des plans qui échouent, des données erronées sur les activités, ni des actes des prestataires et des
        autres utilisateurs. Cela ne limite jamais la responsabilité en cas de faute intentionnelle, de faute lourde, de décès ou de dommage corporel, ni
        vos droits impératifs de consommateur.
      </P>

      <H>8. Modifications et fin</H>
      <P>Nous annonçons les changements importants au moins 30 jours à l'avance, dans l'application ou par e-mail. Si vous n'êtes pas d'accord, vous pouvez supprimer votre compte. Nous pouvons arrêter le service et l'annoncerons dans un délai raisonnable.</P>

      <H>9. Droit et litiges</H>
      <P>
        Le droit belge s'applique, sans limiter la protection dont vous bénéficiez dans votre pays de résidence. Une plainte ? Écrivez-nous d'abord. À
        défaut d'accord, les consommateurs peuvent s'adresser gratuitement au{" "}
        <Ext href="https://mediationconsommateur.be">Service de Médiation pour le Consommateur</Ext>, North Gate II, boulevard du Roi Albert II 8 bte 1,
        1000 Bruxelles, ou au tribunal compétent.
      </P>
    </>
  );
}

const ACCESS_UPDATED = "2 janvier 2027";

export function AccessFr() {
  return (
    <>
      <h1 className="text-2xl font-extrabold">Accessibilité</h1>
      <P>Dernière mise à jour : {ACCESS_UPDATED}</P>

      <H>Notre objectif</H>
      <P>
        VIBIN doit fonctionner pour tout le monde : les personnes qui utilisent un lecteur d'écran, seulement un clavier, la commande vocale ou un agrandissement, les personnes malvoyantes ou
        daltoniennes, et celles qui trouvent les petits boutons difficiles. Nous visons les Règles pour l'accessibilité des contenus Web (WCAG) 2.2, niveau AA, sur le site et dans l'application (qui
        affiche le même site).
      </P>

      <H>Ce que nous faisons</H>
      <UL>
        <li>
          Chaque écran est contrôlé avec un outil automatique d'accessibilité (axe) en anglais, néerlandais et français, sur un téléphone, une tablette et un ordinateur portable. Lors du dernier contrôle,
          le 1er janvier 2027, il n'a trouvé aucun problème sur les écrans principaux : inscription et connexion, vos groupes, la configuration d'un groupe, le swipe, le choix d'une date, le plan, votre
          profil et les pages d'aide.
        </li>
        <li>Vous pouvez swiper avec le doigt ou avec les boutons (Passer, Oui, J'adore). Tout se fait aussi au clavier.</li>
        <li>Les pages ont un titre, des intertitres et une zone principale ; les boutons, liens et champs ont un nom ; les couleurs respectent les règles de contraste ; le texte peut être agrandi ; la langue de chaque page est indiquée.</li>
        <li>Les photos ont le nom du lieu comme alternative textuelle.</li>
      </UL>

      <H>Ce qui n'est pas encore parfait</H>
      <UL>
        <li>Un outil automatique ne trouve qu'une partie des problèmes. Nous n'avons pas encore fait tester VIBIN par des personnes en situation de handicap, ni avec chaque lecteur d'écran.</li>
        <li>Les descriptions des activités sont pour l'instant en anglais.</li>
        <li>Les photos n'ont que le nom du lieu comme alternative textuelle, pas une description de l'image. Elles viennent du site du lieu lui-même.</li>
        <li>Les pages de réservation des lieux sont sur d'autres sites ; nous ne les contrôlons pas.</li>
      </UL>

      <H>Quelque chose ne fonctionne pas pour vous ?</H>
      <P>
        Écrivez à <Mail to={CONTACT.general} /> en indiquant la page, ce que vous vouliez faire et ce que vous utilisez (appareil, navigateur, technologie d'assistance). Une personne lit chaque message et
        nous essayons de répondre dans les deux semaines. Si quelque chose est difficile à utiliser, dites-le-nous : nous préférons le corriger plutôt que l'ignorer.
      </P>
    </>
  );
}
