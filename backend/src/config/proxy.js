import crypto from 'node:crypto';
import { isIP } from 'node:net';

/* Les deux en-têtes que pose une règle de transformation de la zone Cloudflare
   d'auxptitspois.fr sur chaque requête vers l'API : le secret prouve que la
   requête a traversé la zone, l'adresse est ip.src, écrite par la règle
   par-dessus toute valeur envoyée par le client. X-Forwarded-For n'est plus lu :
   un Worker Cloudflare y écrit ce qu'il veut, depuis une adresse Cloudflare. */
export const EN_TETE_SECRET = 'x-zone-secret';
export const EN_TETE_IP = 'x-zone-client-ip';

// La sonde de santé de Render appelle le service de l'intérieur, sans passer par la zone.
const SANS_ZONE = new Set(['/api/health']);

const memeSecret = (recu, attendu) => {
  const a = Buffer.from(recu, 'utf8');
  const b = Buffer.from(attendu, 'utf8');

  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Tout ce qui arrive sans être passé par la zone est refusé ; le reste prend l'adresse posée par la règle.
export function porteDeLaZone(secret) {
  return (req, res, next) => {
    if (SANS_ZONE.has(req.path)) return next();

    const ip = req.get(EN_TETE_IP) ?? '';
    if (!memeSecret(req.get(EN_TETE_SECRET) ?? '', secret) || !isIP(ip)) {
      return res.status(403).json({ success: false, error: { message: 'Accès refusé.' } });
    }

    Object.defineProperty(req, 'ip', { value: ip, enumerable: true });
    next();
  };
}
