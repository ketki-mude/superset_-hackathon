// receipt: computation trust receipts, signed with a key the resource owner controls.
//
// A receipt documents which checks ran and what was released. It does not prove that
// a computation was correct or that every privacy risk was eliminated.
import { generateKeyPairSync, sign, verify, createPrivateKey, createPublicKey } from 'node:crypto';
import { canonicalize, hashOf, sha256Hex } from '../canonical.js';

export const RECEIPT_VERSION = 'tc-receipt/1.0';
export const RECEIPT_STATEMENT =
  'This receipt records which checks were performed and what was released. It does not prove the computation was correct, guarantee anonymity, or certify regulatory compliance.';

export function generateSigningKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

export const keyFingerprint = (publicKeyPem) => 'sha256:' + sha256Hex(publicKeyPem.trim()).slice(0, 16);

/** SHA-256 over canonical JSON of the released output. */
export const hashOutput = (output) => hashOf(output);

export function signReceipt(body, { privateKeyPem, publicKeyPem, signer }) {
  const unsigned = { receiptVersion: RECEIPT_VERSION, statement: RECEIPT_STATEMENT, ...body };
  const value = sign(null, Buffer.from(canonicalize(unsigned)), createPrivateKey(privateKeyPem)).toString('base64');
  return {
    ...unsigned,
    signature: { algorithm: 'Ed25519', signer, publicKeyFingerprint: keyFingerprint(publicKeyPem), publicKeyPem, value },
  };
}

/**
 * Verifies the signature against the key embedded in the receipt and, when
 * `trustedFingerprints` is given, checks that the key belongs to a known owner node.
 */
export function verifyReceipt(receipt, { trustedFingerprints } = {}) {
  try {
    const { signature, ...body } = receipt;
    const valid = verify(null, Buffer.from(canonicalize(body)), createPublicKey(signature.publicKeyPem), Buffer.from(signature.value, 'base64'));
    const fingerprint = keyFingerprint(signature.publicKeyPem);
    const trusted = trustedFingerprints ? trustedFingerprints.includes(fingerprint) : null;
    return { valid, fingerprint, trusted, signer: signature.signer };
  } catch (err) {
    return { valid: false, error: err.message };
  }
}
