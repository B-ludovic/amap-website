import Link from 'next/link';
import '../../../styles/admin/aide-da.css';

export const metadata = {
  title: 'Aide',
  robots: { index: false, follow: false }
};

const FAMILIES = [
  {
    id: 'semaine',
    title: 'La semaine de distribution',
    lead: 'Les écrans qu’on ouvre le plus souvent, du panier de la semaine à la remise des paniers.',
    screens: [
      {
        title: 'Tableau de bord',
        path: '/admin',
        purpose: 'La page d’accueil de l’administration : l’état de l’AMAP en un coup d’œil.',
        abilities: [
          'Voir le nombre de comptes, tous rôles confondus, sous « Adhérents » ; de contrats légumes depuis le début, dont les actifs ; de fermes partenaires ; de contrats qui finissent dans les trente jours.',
          'Voir les demandes d’abonnements et les candidatures de fermes qui attendent une réponse. Les demandes des autres contrats, les demandes d’accès producteur et les propositions de permanence se comptent aux pastilles du menu.',
          'Suivre la liste « à faire cette semaine » : chaque ligne mène droit à l’écran concerné.',
          'Préparer la prochaine distribution : la date, le nombre de paniers, les bénévoles inscrits.',
          'Savoir où en sont les règlements des contrats légumes : ce qui est reçu, ce qui reste à recevoir, les contrats sans aucun règlement. Ceux des autres contrats se suivent dans Trésorerie.'
        ]
      },
      {
        title: 'Panier hebdomadaire',
        path: '/admin/panier-hebdomadaire',
        purpose: 'Ce que les adhérents trouveront dans leur panier cette semaine.',
        abilities: [
          'Composer le panier de la semaine sur l’étal : un clic par produit des fermes présentes ce mercredi, rangés en « De saison », « Saisons voisines » et « Le reste ». Une croix marque ce qui est déjà dans le panier, et le survol dit ce que fera le clic.',
          'Écrire à la main un produit qui n’est pas à l’étal, qui prend une majuscule tout seul, et retirer d’un clic ce qui n’y est plus : ferme absente, produit arrêté ou retiré.',
          'Décider, produit par produit, s’il va dans le petit panier, dans le grand, ou dans les deux.',
          'Écrire « le mot de la semaine », le petit message qui accompagne le panier.',
          'Publier le panier depuis son étal, en choisissant de prévenir ou non les abonnés par courriel : chacun reçoit la liste de sa formule.',
          'Dupliquer un panier vers un autre mercredi : ses produits, leurs formules et son mot de la semaine sont recopiés en brouillon.',
          'Créer à la main le panier d’un mercredi qui n’en a pas encore, ou supprimer un panier avec ses produits et son mot de la semaine.',
          'Retrouver les paniers des semaines passées, en ne gardant que les publiés ou les brouillons.'
        ],
        hint: 'Chaque jeudi, le site prépare un brouillon vide pour le mercredi suivant. Les adhérents ne voient le panier qu’une fois publié. Un panier publié reste modifiable : vos changements se voient tout de suite sur le site, sans nouveau courriel. Supprimé, le panier du mercredi qui vient est remplacé par un brouillon vide dans l’heure.'
      },
      {
        title: 'Distribution',
        path: '/admin/distribution',
        purpose: 'La feuille d’appel du jour de distribution.',
        abilities: [
          'Cocher chaque panier remis : c’est enregistré aussitôt, il n’y a rien à valider ensuite.',
          'Retrouver quelqu’un en tapant son nom, son numéro de contrat, son email ou son téléphone.',
          'Laisser une note sur un panier (« mis de côté », « repris jeudi »).',
          'Exporter la liste dans un fichier tableur, à imprimer avant d’ouvrir la distribution.'
        ],
        hint: 'La feuille ne porte que les contrats légumes : les autres contrats se préparent depuis le récapitulatif de leur saison, dans Contrats. L’écran s’ouvre sur le panier de la prochaine distribution, même s’il n’est pas encore publié : une ligne le signale. L’administration accepte 200 requêtes par quart d’heure, tous écrans confondus, et chaque coche en compte une : au-delà, le message « Trop de requêtes admin » s’affiche et la coche se défait. Il suffit d’attendre la fin du quart d’heure.'
      },
      {
        title: 'Permanences',
        path: '/admin/permanences',
        purpose: 'Les créneaux de bénévoles qui tiennent chaque distribution.',
        abilities: [
          'Créer un créneau : date, horaires, nombre de bénévoles attendus, consignes.',
          'Dupliquer un créneau vers une autre date, une date à la fois : horaires, effectif et consignes sont recopiés, pas l’équipe.',
          'Accepter ou refuser les propositions des adhérents, sans avoir à motiver un refus. Un créneau complet ne laisse plus accepter ; un refus empêche la personne de se proposer à nouveau pour cette date.',
          'Inscrire ou retirer un bénévole à la main, quand quelqu’un s’annonce de vive voix. La personne placée, retirée ou dont le créneau change est prévenue par email.',
          'Donner des consignes à l’équipe : elles partent dans l’email de confirmation et dans le rappel. Une consigne modifiée après le rappel n’est pas renvoyée.',
          'Laisser le site rappeler sa permanence à chaque bénévole confirmé : un email part trois jours avant, à partir de 9 h, sauf si sa confirmation vient de partir. Une permanence déplacée à un autre jour donne lieu à un nouveau rappel.',
          'Repérer les distributions qui cherchent encore du monde.',
          'Une fois la date passée, marquer un bénévole absent, ou de nouveau présent après une erreur.',
          'Supprimer un créneau : les bénévoles inscrits reçoivent un email d’annulation.'
        ],
        hint: 'Les adhérents se proposent depuis leur espace ; chaque proposition part par email à la boîte de l’AMAP et attend votre réponse, et l’adhérent reçoit un email dans les deux cas.'
      }
    ]
  },
  {
    id: 'adherents',
    title: 'Les adhérents et leurs contrats',
    lead: 'De la demande reçue sur le site jusqu’au règlement : chèque remis à la ferme ou virement reçu.',
    screens: [
      {
        title: 'Utilisateurs',
        path: '/admin/utilisateurs',
        purpose: 'Tous les comptes créés sur le site : adhérents, bénévoles, producteurs, administrateurs.',
        abilities: [
          'Rechercher quelqu’un par nom, email ou téléphone.',
          'Changer le rôle d’un compte : adhérent, bénévole ou administrateur. Le rôle producteur ne s’attribue pas ici : il vient d’une demande d’accès accordée, et se retire depuis Accès espace producteur.',
          'Renvoyer l’email de confirmation à qui n’a jamais validé son adresse.',
          'Supprimer un compte : ses permanences à venir sont libérées et les autres administrateurs prévenus par email. Un compte producteur perd son accès avec. La personne reçoit un email qui lui dit que l’équipe a fermé son compte, et jusqu’à quand ses données sont gardées. Un compte qui porte un contrat en cours ne se supprime pas : résiliez d’abord son abonnement dans Abonnements, ou annulez son contrat dans Contrats, puis supprimez le compte.'
        ],
        hint: 'Changer un rôle ou supprimer un compte demande votre mot de passe. Le rôle administrateur donne accès à toute cette administration : à confier avec parcimonie. La relance de l’email de confirmation reste un dépannage : l’adhérent peut la demander lui-même depuis la page de connexion, voir « Quand quelqu’un n’arrive pas à se connecter » en bas de cette page.'
      },
      {
        title: 'Demandes d’abonnements',
        path: '/admin/demandes-abonnements',
        purpose: 'Les inscriptions envoyées depuis le site, en attente d’une réponse.',
        abilities: [
          'Lire la demande : formule choisie, période du contrat et nombre de distributions, taille du panier, tarif, message, coordonnées.',
          'Repérer au badge « Solidaire » l’adhérent dont le dernier contrat était au tarif solidaire : sa demande de renouvellement arrive au tarif normal.',
          'Écrire une remarque interne : absente des emails et de l’export, mais communicable au demandeur s’il exerce son droit d’accès.',
          'Mettre une demande en liste d’attente : le demandeur en est prévenu par email.',
          'Accepter en choisissant le tarif du contrat, normal ou solidaire : le contrat est créé pour la période de la demande, en attente de règlement, et l’adhérent reçoit son email de confirmation.',
          'Une fois la demande acceptée, télécharger le contrat rempli, à faire signer.',
          'Refuser une demande : le demandeur reçoit un email, et la décision reste tracée.'
        ],
        hint: 'Chaque nouvelle demande allume la pastille du menu et part par email à la boîte de l’AMAP. La période d’un contrat est fixée le jour où la demande est envoyée, et son prix est celui des tarifs en vigueur à son premier jour, lus ce même jour d’envoi : des prix programmés ensuite ne changent plus une demande déjà envoyée. L’abonnement annuel suit l’année civile : envoyé en décembre, il couvre toute l’année suivante, du 1er janvier au 31 décembre ; envoyé de janvier à novembre, il court du premier mercredi qui suit l’envoi jusqu’au 31 décembre, au prorata des distributions restantes, fermetures déjà déclarées déduites. La Découverte ne se demande que du 1er au 30 septembre, pour une distribution d’octobre à décembre. Le 1er décembre, chaque adhérent dont le contrat finit le 31 décembre reçoit un email qui lui propose de continuer l’année suivante, sauf s’il a déjà renouvelé. Accepter est refusé quand l’adhérent a déjà un contrat sur la même période, ou quand la période de la demande est terminée : il faut alors une nouvelle demande. Le tarif solidaire ne se demande pas en ligne : ses bénéficiaires sont adressés par le Secours Catholique, et il s’attribue ici, en acceptant la demande.'
      },
      {
        title: 'Abonnements',
        path: '/admin/abonnements',
        purpose: 'Tous les contrats, en cours ou terminés.',
        abilities: [
          'Rechercher un adhérent, filtrer par état (actif, en attente, expiré, résilié) et par formule, puis exporter la liste affichée en CSV.',
          'Ouvrir une fiche : retraits déjà faits, retraits restants, point de retrait.',
          'Repérer au badge « Solidaire » les contrats au tarif solidaire.',
          'Enregistrer le règlement, en une, deux ou quatre fois : les chèques reçus, ou l’échéancier des virements — le contrat devient alors actif.',
          'Pour des virements, donner à l’adhérent le libellé, le numéro du contrat ; l’IBAN de la ferme se remet en dehors du site.',
          'Pointer un virement « reçu » d’un clic, quand la ferme signale son arrivée.',
          'Remettre à la ferme, d’un bouton, les chèques en main d’un contrat : ils passent « remis à la ferme », la ferme les encaisse chacun dans son mois.',
          'Corriger un règlement : une saisie erronée, un chèque rejeté ou un virement manquant que la ferme signale (le contrat redevient dû d’autant), un chèque rendu ou un virement annulé.',
          'Générer le contrat au format PDF, ou exporter la fiche en CSV.',
          'Résilier un contrat : l’adhérent ne reçoit plus de panier et en est prévenu par email ; ses règlements restent tels quels, à corriger si besoin.'
        ]
      },
      {
        title: 'Contrats',
        path: '/admin/contrats',
        purpose: 'Les contrats en plus des légumes, chacun avec sa ferme : l’épicerie, les œufs et ceux que vous créez. Pour chacun, les demandes des adhérents, ses saisons, les contrats signés, leurs règlements et ce que la ferme livre à chaque date.',
        abilities: [
          'Créer un contrat : son nom, le type de produits qu’imprime le contrat, le préfixe de ses numéros et sa ferme. Sa page dans l’espace adhérent se tire du nom, affichée sous le champ. Il naît éteint : les adhérents ne le voient pas encore.',
          'Le montrer aux adhérents, ou l’éteindre : il quitte alors leur espace, sans rien effacer. Un contrat dont une saison est ouverte ne s’éteint pas : fermez-la d’abord.',
          'Le modifier. Les commandes figent certains champs, grisés avec leur raison : la ferme dès la première commande, le type de produits et le préfixe dès le premier contrat numéroté. Sa page garde le lien tiré du premier nom, même si le nom change ensuite.',
          'Supprimer un contrat qui n’a encore aucune saison.',
          'Créer une saison, qui naît en brouillon : le bénéficiaire des règlements et leur nombre maximum, 1 ou 2, puis ses dates de livraison et ses produits, rangés par famille, avec leur prix. La saison prend la ferme du contrat, qui doit en avoir une.',
          'Déplacer une date de livraison, modifier un produit, le monter ou le descendre dans sa famille ; retirer une date ou un produit tant qu’aucune commande ne porte dessus.',
          'Ouvrir une saison aux commandes, une seule à la fois par contrat, puis la fermer ou la rouvrir.',
          'Voir, pour chaque contrat, les demandes des adhérents : leur nombre en cours, les coordonnées de chaque personne et la date de sa demande. La pastille du menu « Contrats » compte celles qui attendent.',
          'Traiter une demande : la mettre à l’étude, l’accepter ou la refuser, et écrire une note interne.',
          'Repérer au badge « Solidaire » l’adhérent dont le contrat légumes est au tarif solidaire.',
          'Lire les contrats d’une saison, validés à la signature de l’adhérent.',
          'Pointer chaque règlement dans la fiche de la commande : un chèque passe d’un clic d’attendu à en main, puis à remis à la ferme ; un virement, d’attendu à reçu. Tout autre changement passe par « Corriger » et demande votre mot de passe.',
          'Voir d’un badge si un contrat validé est payé ou en attente de paiement.',
          'Télécharger depuis sa fiche le contrat PDF d’un contrat validé.',
          'Renvoyer un contrat en correction, avec votre mot de passe, tant que la saison est ouverte, qu’aucune de ses livraisons n’est passée et qu’aucun de ses règlements n’est pointé.',
          'Annuler un contrat validé ou en correction, avec votre mot de passe.',
          'Lire dans le récapitulatif ce que la ferme livre à chaque date, et le télécharger en CSV pour elle.'
        ],
        hint: 'Une saison s’ouvre avec au moins une date et un produit. Pour remplir un contrat, l’adhérent en fait d’abord la demande depuis son espace, que la saison soit ouverte ou non : chaque demande allume la pastille du menu et part par email à la boîte de l’AMAP. Vous la mettez à l’étude, l’acceptez ou la refusez ; l’adhérent reçoit un email à chaque changement, sans motif pour un refus, et une décision ne se change plus. Tant que vous n’avez pas décidé, l’adhérent peut retirer sa demande : la ligne disparaît alors de cet écran ; un compte supprimé en disparaît aussi. Refusée, il peut en faire une nouvelle. L’accord vaut pour une seule saison : celle qui est ouverte quand vous acceptez, sinon la prochaine à ouvrir ; dans ce cas, l’adhérent reçoit un email quand vous l’ouvrez, avec sa prochaine livraison et le lien vers son formulaire. Il tombe à sa fermeture (« Accord échu ») ; pour la saison suivante, l’adhérent refait une demande. L’adhérent dont la demande est acceptée remplit alors son contrat depuis son espace : une quantité par produit et par livraison, pour les seules livraisons à venir, jusqu’à la veille de chacune. Chaque contrat montré a sa page dans l’espace adhérent, au lien tiré de son nom à la création : son formulaire quand une saison est ouverte et sa demande acceptée, son contrat PDF une fois signé. Un contrat garde le prix du jour de sa signature : un nouveau prix vaut pour les contrats signés ensuite. L’adhérent y règle par chèque, en 1 ou 2 fois ; le virement lui est annoncé « bientôt disponible ». Avant de signer, il relit son contrat rempli, coche « J’ai lu le contrat et je l’accepte » et s’engage d’un bouton. La signature valide le contrat, sans geste de votre part : il prend son numéro, le préfixe du contrat suivi de l’année de la première livraison de la saison (EPI-2027-001 pour l’épicerie) ; l’adhérent en reçoit le récapitulatif par email, la boîte de l’AMAP un avis, et la fiche en garde la date et l’heure. La signature crée ses règlements, attendus : le 1er à sa première livraison, le 2e un mois plus tard, le même jour du mois (le dernier jour quand ce mois est plus court). En 2 fois, le 1er est arrondi à l’euro et le 2e prend le reste. Trente jours avant chaque livraison commandée, l’adhérent reçoit un avis qui la détaille, avec le règlement qui l’accompagne ; un autre avis précède de trente jours son 2e règlement, quand il s’agit d’un chèque déjà remis ou d’un virement encore attendu. Ce que l’email de la signature vient d’annoncer n’a pas d’avis à part. Déplacer une date commandée prévient aussitôt par email chaque adhérent dont le contrat est validé ou en correction : l’ancienne et la nouvelle date, ce qui y est commandé et le règlement qui l’accompagne. L’avis des trente jours suit la nouvelle date ; quand elle tombe dans moins de trente jours, l’email du déplacement en tient lieu. Si la date déplacée porte le 1er règlement d’un contrat en 2 fois, le 2e la suit, un mois après la nouvelle date, tant qu’il est attendu ou que son chèque est encore en main ; un chèque remis à la ferme ou un virement reçu garde sa date. L’adhérent suit ses règlements, leur état et leur date, depuis son espace. Un contrat est payé quand chacun de ses règlements est en main ou remis à la ferme (chèque), ou reçu (virement) ; un seul attendu, rejeté, manquant, rendu ou annulé le laisse en attente de paiement. L’adhérent le lit sur sa carte et sur la page du contrat, vous dans la liste et dans la fiche. Son contrat PDF se télécharge dès la signature, depuis sa fiche comme depuis l’espace de l’adhérent : le texte du contrat de la ferme, rempli avec les seuls produits commandés, leurs quantités par livraison et leur prix du jour de la signature, daté du jour de la signature. Il imprime la ferme du contrat telle que sa fiche la décrit : rue et ville, exploitant·e, SIRET, et la mention bio qui suit sa certification. Tant que la saison est ouverte, qu’aucune livraison n’est passée et qu’aucun règlement n’est pointé, vous pouvez renvoyer un contrat en correction : l’adhérent est prévenu par email et retrouve son formulaire rempli, pour modifier ses quantités ou son règlement, puis le signe à nouveau, sous le même numéro et aux prix du jour. Ses règlements attendus sont supprimés et renaissent à la nouvelle signature ; d’ici là, le contrat n’est plus validé. Annuler un contrat, validé ou en correction, ne se défait pas : ses règlements attendus passent « Annulé », ceux en main, remis ou reçus restent tels quels et se règlent à la main depuis « Corriger ». L’adhérent est prévenu par email, sans motif ; son accord pour la saison tombe et il peut faire une nouvelle demande. Les chèques en main d’un contrat annulé ne partent pas avec la remise groupée, et son PDF ne se télécharge plus. Le récapitulatif ne compte que les contrats validés, chacun à son prix : ni ceux en correction, ni ceux annulés. Une personne accompagnée par le Secours Catholique ne s’inscrit pas en ligne : son espace adhérent lui propose d’écrire à l’équipe, sans nommer le partenaire. Le site la reconnaît à un seul signe, un contrat légumes au tarif solidaire en cours ou à venir, et le badge « Solidaire » suit la même règle. Une fois reconnue, elle ne voit plus aucun bouton, même pour une demande faite avant : elle ne peut pas la retirer elle-même, l’équipe peut la refuser. Deux cas lui échappent : une personne dont la demande de contrat légumes n’est pas encore acceptée (en janvier par exemple, entre la fin de son contrat solidaire et l’acceptation de son renouvellement), et une personne accompagnée qui n’a pas de contrat légumes. Pour elles, l’espace adhérent montre à tous une phrase qui renvoie les personnes accompagnées vers l’équipe.'
      },
      {
        title: 'Trésorerie',
        path: '/admin/tresorerie',
        purpose: 'Tous les chèques et virements de l’association, légumes et autres contrats, rangés par mois d’encaissement.',
        abilities: [
          'Voir d’un coup d’œil les chèques attendus, en main et remis à la ferme, les virements attendus et reçus.',
          'Choisir un contrat, les légumes ou l’un des autres : les chiffres et la liste suivent.',
          'Filtrer par état : à traiter, chèques attendus, en main ou remis, virements attendus ou reçus, rejetés ou manquants, rendus ou annulés.',
          'Remettre à la ferme, d’un bouton par saison, tous les chèques en main d’une saison d’un autre contrat, sauf ceux d’un contrat annulé.',
          'Repérer les chèques rejetés et les virements manquants : on les corrige depuis la fiche du contrat légumes, ou de la commande pour les autres contrats.',
          'Retrouver un chèque par adhérent, par numéro de contrat ou par numéro de chèque.'
        ],
        hint: 'Les chèques attendus sont ceux des autres contrats : ils naissent à la signature du contrat et passent « en main » quand l’adhérent les remet. Ceux d’un contrat annulé passent « Annulé » s’ils étaient encore attendus.'
      },
      {
        title: 'Tarifs',
        path: '/admin/tarifs',
        purpose: 'Le prix du panier à la semaine, petit et grand, d’où découle le prix de chaque formule.',
        abilities: [
          'Voir les prix en vigueur, le total de chaque formule — annuelle ou découverte, tarif normal ou solidaire — et le nombre de contrats créés à ces prix.',
          'Programmer de nouveaux prix à partir d’une date d’effet, au plus tôt le lendemain : l’aperçu montre chaque formule avant et après.',
          'Retirer des prix programmés tant qu’aucun contrat ni aucune demande d’abonnement ne les utilise.',
          'Retrouver dans l’historique les prix des périodes passées et le nombre de contrats de chacune.'
        ],
        hint: 'Un contrat garde le prix avec lequel il a été créé, même quand de nouveaux prix entrent en vigueur. Une demande d’abonnement prend les prix en vigueur au premier jour de son contrat, tels que programmés le jour de son envoi, et les garde ensuite : envoyée en décembre, elle prend ceux du 1er janvier. Programmer ou retirer des prix demande votre mot de passe. Les prix des autres contrats ne se règlent pas ici : ils se fixent avec chaque produit, dans la saison du contrat.'
      }
    ]
  },
  {
    id: 'fermes',
    title: 'Les fermes et les produits',
    lead: 'Ce qui alimente les paniers, ce que le site public montre des producteurs, et l’accès des fermes à leur espace.',
    screens: [
      {
        title: 'Candidatures de fermes',
        path: '/admin/demandes-producteurs',
        purpose: 'Les fermes qui proposent de rejoindre l’AMAP.',
        abilities: [
          'Lire la candidature : exploitation, production, certification, lieu, disponibilités.',
          'Noter l’avis de l’équipe : absent des emails, mais communicable au candidat s’il exerce son droit d’accès.',
          'Accepter : la fiche de la ferme est créée dans la foulée, masquée du site public jusqu’à ce que vous l’activiez dans Producteurs.',
          'Passer la candidature à l’étude, ou la refuser. Accepter comme refuser envoie un email de réponse au candidat.'
        ],
        hint: 'Chaque nouvelle candidature part par email à la boîte de l’AMAP, dans la limite de vingt par jour ; au-delà, elle reste visible ici. La fiche créée reprend l’exploitation, l’exploitant·e, l’email, le téléphone, l’adresse, la ville, le code postal, la distance, la certification bio et les produits (en description). Le message, le texte des certifications et les disponibilités restent dans la candidature. Ajoutez la photo et la spécialité dans Producteurs, puis activez la fiche. Si une fiche porte déjà cet email, elle est reprise telle quelle au lieu d’être créée une seconde fois.'
      },
      {
        title: 'Accès espace producteur',
        path: '/admin/acces-producteurs',
        purpose: 'Les comptes qui demandent à tenir eux-mêmes les produits et les absences d’une ferme, depuis l’espace producteur ; la fiche de la ferme reste à l’équipe.',
        abilities: [
          'Lire la demande : le compte, son rôle actuel et la ferme qu’il déclare.',
          'Accorder l’accès en choisissant la fiche de la ferme : le compte devient producteur et sa session en cours se ferme.',
          'Refuser : une nouvelle demande ne lui sera possible que dans trente jours.',
          'Changer de fiche un compte rattaché à la mauvaise ferme : il reste producteur, sans délai d’attente.',
          'Retirer l’accès : le compte retrouve son rôle d’avant.',
          'Écrire des notes internes : absentes des emails et de l’export, mais communicables au demandeur s’il exerce son droit d’accès.'
        ],
        hint: 'Chaque nouvelle demande allume la pastille du menu et part par email à la boîte de l’AMAP. Chaque geste demande votre mot de passe, sauf le refus. Seule une fiche active, hors exemple, peut recevoir un compte, et jamais un compte administrateur. Un accès retiré ou une demande refusée par erreur se rétablit ou se rouvre depuis la demande, dans les trente jours. Un email prévient la personne quand l’accès est accordé, refusé, retiré, rétabli ou change de fiche, sans motif en cas de refus ; rouvrir une demande n’envoie rien.'
      },
      {
        title: 'Producteurs',
        path: '/admin/producteurs',
        purpose: 'Les fermes partenaires, telles qu’elles apparaissent sur le site.',
        abilities: [
          'Créer ou modifier une fiche : nom, commune, distance, spécialité, certification, photo, contact, site ou réseau ; et, pour les contrats, la rue, l’exploitant·e et le SIRET. La rue et le SIRET ne paraissent jamais sur la page publique ; l’exploitant·e, seulement pour la ferme principale.',
          'Choisir la ferme principale, mise en avant en tête de la page des producteurs : une seule à la fois, la cocher sur une fiche la retire de l’autre.',
          'Rendre une ferme visible sur le site public, ou la masquer.',
          'Supprimer une ferme qui ne porte aucun produit ; sinon, la masquer.',
          'Déclarer une absence sur une période (congés, récolte manquée), avec son motif.',
          'Tenir la fiche de chaque ferme, téléphone compris, même quand elle a un compte producteur : la ferme la lit dans son espace sans pouvoir la modifier, et vous écrit pour la corriger. Les absences qu’elle déclare elle-même se retrouvent ici.'
        ],
        hint: 'Pendant une absence, les produits de cette ferme ne sont pas proposés sur l’étal du panier. Une fiche à laquelle un compte producteur est rattaché ne se masque ni ne se supprime : retirez d’abord l’accès dans Accès espace producteur. La certification décide aussi de la mention bio imprimée sur les autres contrats.'
      },
      {
        title: 'Produits',
        path: '/admin/produits',
        purpose: 'Le catalogue dans lequel les paniers sont composés.',
        abilities: [
          'Ajouter un produit : nom, catégorie, ferme d’origine, description. Un même nom ne sert qu’une fois par ferme.',
          'Indiquer ses saisons et les formats de panier où il a le droit d’entrer.',
          'Le rendre disponible, ou l’écarter sans le supprimer.',
          'Supprimer un produit, tant qu’il n’a jamais été mis dans un panier.',
          'Chercher un produit par son nom ou celui de sa ferme, et filtrer le catalogue par ferme, y compris les produits qu’une ferme ajoute elle-même depuis son espace producteur.'
        ],
        hint: 'Une ferme ne supprime jamais un produit elle-même : elle en demande la suppression. Le produit devient aussitôt indisponible, et ne peut pas être remis en disponibilité tant que la demande court ; la ferme peut l’annuler. La demande se lit dans le Journal d’audit, sous « Demande de suppression produit ».'
      },
      {
        title: 'Recettes',
        path: '/admin/recettes',
        purpose: 'Les recettes du site, celles que le panier de la semaine suggère.',
        abilities: [
          'Ajouter une recette : titre, durée, nombre de parts, catégorie et origine, ingrédients avec leur mesure, puis les étapes. Elle est enregistrée en brouillon, invisible sur le site.',
          'Cocher sous chaque étape les ingrédients qu’elle utilise, et changer l’ordre des ingrédients ou des étapes avec les flèches.',
          'Corriger une recette, y compris les cent du départ, puis la publier ou la retirer du site sans la supprimer.',
          'Chercher une recette par son titre, et filtrer la liste entre recettes publiées et brouillons.'
        ],
        hint: 'Chaque champ a un nombre de mots limité, compté en direct, et un nom d’ingrédient prend l’orthographe du catalogue : « oeuf » devient « Œuf ». Pour une photo, envoyez-la à la personne qui s’occupe du site : elle la met en ligne sous le numéro de la recette. Cochez « Photo en ligne » après sa confirmation : d’ici là, la fiche publique montre la vignette à pictogramme, case cochée ou non.'
      }
    ]
  },
  {
    id: 'messages',
    title: 'Parler aux adhérents',
    lead: 'Tout ce qui sort du site vers les boîtes mail des adhérents, et tout ce qui en revient.',
    screens: [
      {
        title: 'Messages de contact',
        path: '/admin/messages',
        purpose: 'Les messages envoyés depuis le formulaire de contact du site.',
        abilities: [
          'Lire les messages, les non lus en premier.',
          'Répondre par email : le bouton ouvre votre logiciel de messagerie, sujet déjà rempli.',
          'Marquer un message comme lu, l’archiver, ou le supprimer.'
        ]
      },
      {
        title: 'Communication',
        path: '/admin/communication',
        purpose: 'Les newsletters envoyées aux adhérents.',
        abilities: [
          'Rédiger un message mis en forme : gras, italique, titres, listes.',
          'Choisir à qui il part : tous les comptes du site, producteurs et administrateurs compris ; les adhérents dont le contrat légumes est actif ; ceux d’entre eux au tarif solidaire ; ou un envoi de test, à vous seul.',
          'Envoyer tout de suite, programmer pour plus tard, ou garder en brouillon.',
          'Annuler une programmation, ou supprimer un brouillon.'
        ],
        hint: 'Une newsletter ne part qu’aux personnes qui ne l’ont pas coupée, et jamais aux adresses écartées dans Suivi des emails. Le type « Alerte » passe outre les désabonnements : réservez-le aux informations de service, comme une distribution annulée, jamais à une annonce ordinaire.'
      },
      {
        title: 'Suivi des emails',
        path: '/admin/emails',
        purpose: 'Savoir si les messages du site arrivent vraiment à destination.',
        abilities: [
          'Voir sur les trente derniers jours ce qui est parti, ce qui n’est jamais arrivé, ce qui a été signalé comme indésirable.',
          'Repérer les adresses écartées : des boîtes que le service d’envoi considère comme mortes.',
          'Remettre une adresse en service une fois corrigée avec l’adhérent.',
          'Chercher dans le journal des envois si telle personne a bien reçu tel email.'
        ],
        hint: 'Une adresse qui n’existe plus renvoie chaque message d’où il vient. Insister ne sert à rien — personne ne lit derrière — et à force, les grandes messageries prennent l’AMAP pour un expéditeur douteux et rangent tous ses emails dans les indésirables, y compris ceux qui arrivaient bien. D’où la mise à l’écart de ces adresses.'
      },
      {
        title: 'Fermetures AMAP',
        path: '/admin/fermetures',
        purpose: 'Les semaines sans distribution : congés, jours fériés, empêchement.',
        abilities: [
          'Déclarer une période de fermeture, avec son motif.',
          'Prévenir les adhérents dont le contrat légumes est actif, par une newsletter envoyée automatiquement à la création comme à la modification. Elle part en « Alerte » : même ceux qui ont coupé la newsletter la reçoivent.',
          'Suivre les jours déjà consommés sur le quota de l’année : trois semaines, soit 21 jours par année civile. Au-delà, la fermeture est refusée.'
        ],
        hint: 'Une semaine fermée n’a pas de panier : le site n’y prépare pas de brouillon, et refuse d’y créer ou d’y dupliquer un panier. Une fermeture est refusée tant qu’une permanence est prévue dans sa période : supprimez-la ou déplacez-la d’abord. De même tant qu’une livraison d’un autre contrat (épicerie, œufs…) y tombe : déplacez-la d’abord, ses adhérents en sont prévenus ; et une date de livraison ne s’ajoute ni ne se déplace dans une fermeture. Une fermeture passée ou en cours ne se modifie ni ne se supprime. Supprimer une fermeture à venir qui a été annoncée envoie un démenti aux abonnés actifs, par le même canal ; celle qui n’a jamais été annoncée se supprime sans rien envoyer.'
      }
    ]
  },
  {
    id: 'coulisses',
    title: 'En coulisse',
    lead: 'Deux écrans qu’on ouvre rarement, mais qu’il vaut mieux connaître.',
    screens: [
      {
        title: 'Journal d’audit',
        path: '/admin/journal',
        purpose: 'La trace de ce que les administrateurs font dans l’administration, et de ce que les producteurs font dans leur espace.',
        abilities: [
          'Voir qui a fait quoi, quand, et sur quel adhérent ou quel contrat.',
          'Retrouver aussi les tentatives refusées : mot de passe erroné, geste interdit.',
          'Ne garder que les actions critiques, ou seulement les importantes.'
        ],
        hint: 'Le journal s’écrit tout seul et ne se modifie pas : c’est là qu’on regarde en cas de doute sur une manipulation. Pour un geste fait par un producteur, la colonne « Admin » affiche son adresse.'
      },
      {
        title: 'Paramètres',
        path: '/admin/parametres',
        purpose: 'Les quelques réglages de la plateforme.',
        abilities: [
          'Supprimer les données d’exemple installées pour les essais : fermes, produits et points de retrait fictifs.'
        ],
        hint: 'Rien qui touche aux tarifs, aux données des adhérents ou à la facturation n’est réglable ici.'
      }
    ]
  }
];

/* Les questions qui arrivent par téléphone ou sur le stand, et la réponse à
   donner sans avoir à ouvrir l'administration. */
const SITUATIONS = [
  {
    question: 'Je n’ai pas reçu l’email de confirmation.',
    answer: 'Le site sait le renvoyer tout seul. Sur la page de connexion, après une tentative avec une adresse non confirmée, un message propose « faites-vous en renvoyer un ». L’adresse directe, à dicter au téléphone, est auxptitspois.fr/auth/renvoyer-confirmation. Avant de relancer, faites regarder dans les courriers indésirables : c’est là qu’ils atterrissent neuf fois sur dix. Le site n’accepte qu’un renvoi toutes les cinq minutes, inutile d’insister entre-temps.'
  },
  {
    question: 'Le lien de confirmation dit qu’il a expiré.',
    answer: 'C’est normal passé vingt-quatre heures : chaque lien a une durée de vie, faute de quoi une vieille boîte mail piratée rouvrirait un compte des mois plus tard. La page qui annonce l’échec propose un bouton « Recevoir un nouveau lien », il n’y a rien d’autre à faire.'
  },
  {
    question: 'Le lien ouvre une page qui réclame un code d’accès.',
    answer: 'Tant que le site n’est pas ouvert au public, toutes ses pages sont derrière le code d’invitation, y compris les liens de confirmation. Le code est retenu sur l’appareil qui l’a saisi : quelqu’un qui s’inscrit sur son ordinateur puis ouvre le lien sur son téléphone retombe donc sur la porte. Il faut entrer le code une fois sur ce téléphone, puis rouvrir le lien. Cette question disparaîtra d’elle-même à l’ouverture publique.'
  },
  {
    question: 'La personne assure n’avoir jamais rien reçu, même après relance.',
    answer: 'Ouvrez Utilisateurs et relisez l’adresse enregistrée, lettre à lettre : une faute de frappe à l’inscription envoie tous les messages dans le vide. Une adresse ne se corrige pas depuis l’administration ; dans ce cas, supprimez le compte et faites refaire l’inscription avec la bonne adresse.'
  },
  {
    question: 'J’ai oublié mon mot de passe.',
    answer: 'Sur la page de connexion, le lien « Mot de passe oublié ? » envoie un email pour en choisir un nouveau. Ce lien ne vaut qu’une heure : passé ce délai, il suffit d’en redemander un.'
  },
  {
    question: 'Je veux changer d’adresse email.',
    answer: 'L’adhérent le fait lui-même, connecté, dans « Mes informations » de son compte, avec « Changer d’adresse email » et son mot de passe. Un lien part vers la nouvelle adresse et vaut vingt-quatre heures : tant qu’il n’est pas ouvert, l’ancienne adresse reste celle du compte.'
  }
];

export default function AdminAidePage() {
  return (
    <div className="admin-help">
      <div className="admin-page-head">
        <div>
          <h1 className="admin-title">Aide</h1>
          <p className="admin-title-lead">
            Une carte par écran de l’administration : à quoi il sert, et ce qu’on peut y faire.
            Aucune connaissance technique n’est nécessaire pour s’en servir.
          </p>
        </div>
      </div>

      <nav className="admin-help-summary" aria-label="Familles d’écrans">
        {FAMILIES.map((family) => (
          <a key={family.id} href={`#${family.id}`} className="admin-pill">
            {family.title}
          </a>
        ))}
        <a href="#connexion" className="admin-pill">
          Problèmes de connexion
        </a>
      </nav>

      {FAMILIES.map((family) => (
        <section key={family.id} id={family.id} className="admin-help-family">
          <div className="admin-help-family-head">
            <h2 className="admin-help-family-title">{family.title}</h2>
            <p className="admin-help-family-lead">{family.lead}</p>
          </div>

          <div className="admin-help-grid">
            {family.screens.map((screen) => (
              <article key={screen.path} className="admin-help-card">
                <h3 className="admin-help-card-title">{screen.title}</h3>

                <div className="admin-help-card-body">
                  <p className="admin-help-card-purpose">{screen.purpose}</p>

                  <span className="admin-mono-label admin-help-card-label">Ce qu’on y fait</span>
                  <ul className="admin-help-list">
                    {screen.abilities.map((ability) => (
                      <li key={ability}>{ability}</li>
                    ))}
                  </ul>

                  {screen.hint && (
                    <p className="admin-help-hint">
                      <span className="admin-mono-label">Bon à savoir</span>
                      {screen.hint}
                    </p>
                  )}
                </div>

                <Link href={screen.path} className="admin-btn-link admin-help-card-link">
                  Ouvrir {screen.title} <span aria-hidden="true">→</span>
                </Link>
              </article>
            ))}
          </div>
        </section>
      ))}

      <section id="connexion" className="admin-help-family">
        <div className="admin-help-family-head">
          <h2 className="admin-help-family-title">Quand quelqu’un n’arrive pas à se connecter</h2>
          <p className="admin-help-family-lead">
            Un compte ne s’ouvre qu’une fois l’adresse email confirmée. Voici ce qui bloque
            le plus souvent, et la réponse à donner.
          </p>
        </div>

        <dl className="admin-help-situations">
          {SITUATIONS.map((situation) => (
            <div key={situation.question} className="admin-help-situation">
              <dt className="admin-help-situation-question">{situation.question}</dt>
              <dd className="admin-help-situation-answer">{situation.answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="admin-help-closing">
        <h2 className="admin-help-closing-title">Une question qui n’a pas sa réponse ici ?</h2>
        <p className="admin-help-closing-note">
          Écrivez à l’équipe qui maintient le site,{' '}
          <a className="admin-help-mail" href="mailto:contact@lechoppeducode.com">
            contact@lechoppeducode.com
          </a>{' '}
          : cette page grandira au fil des questions posées.
        </p>
      </section>
    </div>
  );
}
