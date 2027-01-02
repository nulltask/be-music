// Writes a new VAPID_KEY secret (a P-256 private key as a JSON Web Key) to standard output, to be piped straight into
// the secret store. Every subscription belongs to the key it was made with: replacing the key ends them all.
//   node packages/service-notifications/scripts/generate-key.ts | <command that stores the secret>
const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const { x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
if (process.stdout.isTTY) {
  console.error('This prints a secret: pipe it into the secret store instead of a terminal.');
  process.exitCode = 1;
} else process.stdout.write(JSON.stringify({ kty: 'EC', crv: 'P-256', x, y, d }));

export {};
