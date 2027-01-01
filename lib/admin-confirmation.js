'use strict';

const { createHash } = require('node:crypto');
const db = require('./db');
const { verifyPassword } = require('./auth');
const { getRelyingParty } = require('./webauthn-rp');
const { generateAuthenticationOptions, verifyAuthenticationResponse } = require('@simplewebauthn/server');

// Nur die letzte Anforderung je Sitzung gilt. Keine dauerhafte Freischaltung.
const pending = new Map();
const lifetime = 5 * 60000;

function action(req) {
  return createHash('sha256').update(JSON.stringify([
    req.session.userId, req.method, req.originalUrl, req.body,
  ])).digest('hex');
}

async function options(req) {
  const { rows } = await db.query('SELECT credential_id FROM webauthn_credentials WHERE user_id = $1', [req.session.userId]);
  if (!rows.length) return null;
  const result = await generateAuthenticationOptions({
    rpID: getRelyingParty(req).rpID,
    allowCredentials: rows.map(row => ({ id: row.credential_id, type: 'public-key' })),
    userVerification: 'required',
  });
  const now = Date.now();
  for (const [id, entry] of pending) if (entry.until <= now) pending.delete(id);
  pending.set(req.sessionID, { challenge: result.challenge, action: action(req), until: now + lifetime });
  return result;
}

async function verify(req, proof) {
  const entry = pending.get(req.sessionID);
  pending.delete(req.sessionID);
  const userId = req.session.userId;
  if (typeof proof?.password === 'string' && proof.password && Buffer.byteLength(proof.password) <= 1024) {
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id = $1 AND is_active = true', [userId]);
    return rows.length > 0 && verifyPassword(proof.password, rows[0].password_hash);
  }
  const response = proof?.assertion;
  if (!entry || entry.until <= Date.now() || entry.action !== action(req) || typeof response?.id !== 'string') return false;
  const { rows: [key] } = await db.query('SELECT * FROM webauthn_credentials WHERE user_id = $1 AND credential_id = $2', [userId, response.id]);
  if (!key) return false;
  const rp = getRelyingParty(req);
  const result = await verifyAuthenticationResponse({
    response, expectedChallenge: entry.challenge, expectedOrigin: rp.origins, expectedRPID: rp.rpID,
    requireUserVerification: true,
    credential: { id: key.credential_id, publicKey: key.public_key, counter: Number(key.counter) },
  }).catch(() => null);
  if (!result?.verified) return false;
  const updated = await db.query(
    'UPDATE webauthn_credentials SET counter = $1, last_used_at = NOW() WHERE id = $2 AND user_id = $3 AND counter = $4',
    [result.authenticationInfo.newCounter, key.id, userId, key.counter]);
  return updated.rowCount === 1;
}

async function requestProof(req, res, next) {
  if (req.body?._confirmation) return next();
  try {
    res.status(428).json({ ok: false, code: 'CONFIRM_ACTION', options: await options(req),
      error: 'Bitte bestätige diese Änderung.' });
  } catch (err) { next(err); }
}

async function checkProof(req, res, next) {
  const proof = req.body._confirmation;
  delete req.body._confirmation;
  try {
    if (!await verify(req, proof)) {
      return res.status(403).json({ ok: false, error: 'Bestätigung fehlgeschlagen. Bitte erneut versuchen.' });
    }
    next();
  } catch (err) { next(err); }
}

module.exports = { confirmAction: limiter => [requestProof, limiter, checkProof] };
