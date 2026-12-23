import type { PageText } from './pages.ts';

export const fr: PageText = {
  title: 'Dachshot · Assembler des captures en une longue image, gratuit',
  description: 'Assemble des captures qui se chevauchent, un enregistrement de l’écran ou une fenêtre que vous faites défiler en une seule longue image, dans le navigateur. Gratuit, sans filigrane, sans envoi.',
  promise: 'Gratuit et open source. Rien n’est envoyé.',
  how: 'Comment ça marche',
  steps: [
    ['Faites des captures en défilant', 'Laissez environ un quart de la dernière capture réapparaître dans la suivante. Un enregistrement de l’écran convient aussi. Sur un ordinateur, il suffit de défiler : Dachshot capture la fenêtre.'],
    ['Ajoutez-les toutes d’un coup', 'L’ordre n’a pas d’importance. Dachshot le retrouve, assemble ce qui va ensemble et ne garde qu’une des barres répétées.'],
    ['Coupez, masquez, enregistrez', 'Retirez ce que personne n’a besoin de voir, masquez les noms et les photos de profil d’un geste, puis enregistrez en PNG, JPEG ou PDF.'],
  ],
  questions: 'Questions fréquentes',
  answers: [
    ['Comment faire une longue capture sur un iPhone ?', 'Un iPhone ne capture une page entière que dans quelques apps, comme Safari. Pour les discussions et la plupart des autres, faites plusieurs captures qui se chevauchent, ou enregistrez l’écran en défilant, et ajoutez-les ici.'],
    ['Comment faire une capture défilante sous Windows ou sur un Mac ?', 'Cliquez sur « Capturer une fenêtre », choisissez la fenêtre et faites-la défiler. Cela marche avec tous les programmes, car le navigateur montre la fenêtre à Dachshot comme lors d’un appel vidéo. Ce qu’il voit ne quitte pas votre ordinateur. Si une partie a défilé trop vite, capturez-la simplement encore une fois.'],
    ['Mes images sont-elles envoyées ?', 'Non. Tout se passe sur votre appareil. Cette page ne peut se connecter à aucun serveur, elle ne pourrait donc pas les envoyer, même par erreur. Passez en mode avion et essayez.'],
    ['Mon travail est-il perdu si le téléphone ferme la page ?', 'Non. Tant que l’onglet existe, vous reprenez là où vous en étiez. La copie est chiffrée, reste sur votre appareil et disparaît avec l’onglet.'],
    ['Est-ce payant ?', 'Non. Ni publicité, ni compte, ni filigrane, ni limite de captures. Le code source est ouvert à tous.'],
    ['Et si j’ai sauté un passage ?', 'Un vide apparaît à cet endroit, et l’image enregistrée le montre aussi. Quand Dachshot n’est pas sûr, il vous demande de regarder.'],
    ['Peut-on masquer les noms d’une discussion ?', 'Oui. Un bouton masque toutes les photos de profil, tous les noms et le titre de la discussion. Cela marche aussi pour les commentaires sur le web, mais il en oublie davantage. Touchez autre chose, et tout ce qui est identique est masqué aussi. Relisez le résultat avant de le partager.'],
    ['Est-ce que ça marche pour les tableaux larges et les calendriers ?', 'Oui. Défilez sur le côté pendant les captures, et elles sont assemblées de gauche à droite. Vous pouvez aussi mettre côte à côte des images qui n’ont rien en commun.'],
    ['Peut-on découper les captures à la main sur un ordinateur ?', 'Oui. Peu importe si le cadre est chaque fois un peu plus large ou un peu plus à gauche. Dachshot aligne les images et garde ce que toutes montrent. Seul le zoom doit rester le même.'],
    ['Pourquoi une longue image est-elle floue dans une messagerie ?', 'Beaucoup de messageries réduisent les images très hautes. Envoyez un PDF, ou enregistrez le résultat en plusieurs images.'],
    ['Peut-on capturer une page web entière depuis le terminal ?', 'Oui. Dachshot est aussi une commande pour Node. Elle ouvre la page dans votre Chrome, défile jusqu’au bout, même si seule une discussion défile à l’intérieur de la page, et enregistre une seule longue image. Elle fait de même avec les applications Android, et montre la page entière aux agents d’IA. Elle se trouve sur github.com/cynkai/dachshot.'],
    ['Où est-ce que ça marche ?', 'Sur iPhone et iPad avec iOS 16.4 ou plus récent, sur les téléphones Android et sur les ordinateurs dont le navigateur est à jour. Ajoutée à l’écran d’accueil, la page fonctionne aussi sans internet. Sur Android, vous pouvez alors lui envoyer des captures depuis la galerie.'],
  ],
};
