import { BlockList, isIP, isIPv4 } from 'node:net';

// Plages publiées sur cloudflare.com/ips-v4 et /ips-v6, relevées le 30/11/2026.
const CLOUDFLARE_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
  '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
  '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CLOUDFLARE_V6 = [
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32',
  '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];

// Adresses qu'aucun client ne présente depuis Internet : bouclage, réseaux privés et partagés, lien local.
const INTERNES_V4 = ['127.0.0.0/8', '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', '169.254.0.0/16'];
const INTERNES_V6 = ['::1/128', 'fc00::/7', 'fe80::/10'];

const relais = new BlockList();
const ajouter = (plages, famille) => {
  for (const plage of plages) {
    const [reseau, prefixe] = plage.split('/');
    relais.addSubnet(reseau, Number(prefixe), famille);
  }
};
ajouter([...CLOUDFLARE_V4, ...INTERNES_V4], 'ipv4');
ajouter([...CLOUDFLARE_V6, ...INTERNES_V6], 'ipv6');

/* Fonction de confiance de « trust proxy ». L'API passe par Cloudflare, puis
   par le proxy de Render ; Cloudflare ajoute l'adresse du client à la fin de
   X-Forwarded-For. Express lit la chaîne de droite à gauche et s'arrête à la
   première adresse qui n'est ni Cloudflare ni interne : celle du client. Le
   rang 0, voisin direct du serveur, est le proxy de Render. Ce qu'un client
   écrit lui-même à gauche de sa propre adresse n'est jamais lu. */
export function relaisDeConfiance(adresse, rang) {
  if (rang === 0) return true;
  const ip = adresse.toLowerCase().startsWith('::ffff:') && isIPv4(adresse.slice(7)) ? adresse.slice(7) : adresse;
  if (!isIP(ip)) return false;
  return relais.check(ip, isIPv4(ip) ? 'ipv4' : 'ipv6');
}
