// Private lines inside a shared room. Everyone at a table holds the room key, so anything sent
// with it can be read by every player. Hands are sent on a second layer: each browser makes an
// ECDH key pair, and the host and that browser derive an AES key nobody else at the table has.

import { b64u } from './net.js';

const enc = new TextEncoder();
const dec = new TextDecoder();
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

export async function makeIdentity() {
  const pair = await crypto.subtle.generateKey(CURVE, false, ['deriveKey']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { pub: b64u.to(raw), tag: await tagOf(b64u.to(raw)), privateKey: pair.privateKey };
}

// Short public name for a key, used as the address for private messages.
export async function tagOf(pub) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(pub)));
  return Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function sharedKey(privateKey, peerPub) {
  const peer = await crypto.subtle.importKey('raw', b64u.from(peerPub), CURVE, false, []);
  return crypto.subtle.deriveKey({ name: 'ECDH', public: peer }, privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(key, data) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(data))));
  let bin = '';
  for (const b of ct) bin += String.fromCharCode(b);
  return { iv: b64u.to(iv), ct: btoa(bin) };
}

export async function unseal(key, { iv, ct }) {
  const bytes = Uint8Array.from(atob(ct), (ch) => ch.charCodeAt(0));
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u.from(iv) }, key, bytes);
  return JSON.parse(dec.decode(plain));
}
