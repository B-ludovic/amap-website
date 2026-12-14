import crypto from 'crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { prisma } from '../config/database.js';
import { HttpInternalServerError } from '../utils/httpErrors.js';

export const CLE_TOTP_VALIDE = /^[0-9a-f]{64}$/i;

const EMETTEUR = 'Aux P\'tits Pois';
const ALPHABET_SECOURS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const NOMBRE_CODES_SECOURS = 10;

const cle = () => {
  const brute = process.env.TOTP_ENCRYPTION_KEY;
  if (!brute || !CLE_TOTP_VALIDE.test(brute)) {
    throw new HttpInternalServerError('Double authentification indisponible : TOTP_ENCRYPTION_KEY manquante ou invalide.');
  }
  return Buffer.from(brute, 'hex');
};

// « iv.tag.chiffré » en base64url ; GCM refuse au déchiffrement tout paquet retouché.
export function chiffrer(texte) {
  const iv = crypto.randomBytes(12);
  const chiffreur = crypto.createCipheriv('aes-256-gcm', cle(), iv);
  const chiffre = Buffer.concat([chiffreur.update(texte, 'utf8'), chiffreur.final()]);

  return [iv, chiffreur.getAuthTag(), chiffre].map((b) => b.toString('base64url')).join('.');
}

export function dechiffrer(paquet) {
  const [iv, tag, chiffre] = String(paquet).split('.').map((p) => Buffer.from(p, 'base64url'));
  const dechiffreur = crypto.createDecipheriv('aes-256-gcm', cle(), iv);
  dechiffreur.setAuthTag(tag);

  return Buffer.concat([dechiffreur.update(chiffre), dechiffreur.final()]).toString('utf8');
}

export const nouveauSecret = () => new OTPAuth.Secret({ size: 20 }).base32;

const totp = (secret, email) => new OTPAuth.TOTP({
  issuer: EMETTEUR,
  label: email,
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  secret: OTPAuth.Secret.fromBase32(secret),
});

export async function inscription(secret, email) {
  const url = totp(secret, email).toString();
  return { secret, otpauthUrl: url, qrCode: await QRCode.toDataURL(url, { margin: 1, width: 240 }) };
}

// Pas de temps du code accepté (une période d'écart tolérée), ou null.
export function pasDuCode(secret, code) {
  const jeton = String(code ?? '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(jeton)) return null;

  const generateur = totp(secret, '');
  const ecart = generateur.validate({ token: jeton, window: 1 });

  return ecart === null ? null : generateur.counter() + ecart;
}

export function genererCodesSecours() {
  return Array.from({ length: NOMBRE_CODES_SECOURS }, () => {
    const brut = Array.from({ length: 10 }, () => ALPHABET_SECOURS[crypto.randomInt(ALPHABET_SECOURS.length)]).join('');
    return `${brut.slice(0, 5)}-${brut.slice(5)}`;
  });
}

// HMAC sous la clé TOTP : la base seule ne suffit pas à retrouver un code par force brute.
export const empreinteCodeSecours = (code) => crypto
  .createHmac('sha256', cle())
  .update(`secours:${String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')}`)
  .digest('hex');

/* 'code', 'secours' ou null. Un code déjà servi est refusé : le pas de temps
   n'avance qu'une fois, et un code de secours ne se consomme qu'une fois. */
export async function verifierSecondFacteur(user, { code, recoveryCode }) {
  if (typeof recoveryCode === 'string' && recoveryCode.trim()) {
    const { count } = await prisma.totpRecoveryCode.updateMany({
      where: { userId: user.id, codeHash: empreinteCodeSecours(recoveryCode), usedAt: null },
      data: { usedAt: new Date() },
    });
    return count > 0 ? 'secours' : null;
  }

  const pas = pasDuCode(dechiffrer(user.totpSecret), code);
  if (pas === null) return null;

  const { count } = await prisma.user.updateMany({
    where: { id: user.id, OR: [{ totpLastStep: null }, { totpLastStep: { lt: pas } }] },
    data: { totpLastStep: pas },
  });
  return count === 1 ? 'code' : null;
}
