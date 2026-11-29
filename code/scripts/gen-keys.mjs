// Sinh cặp khóa RS256 cho môi trường phát triển (thiết kế 7.3). Môi trường thật đặt khóa trong Secret.
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
mkdirSync(new URL('../shared/keys/', import.meta.url), { recursive: true });
writeFileSync(new URL('../shared/keys/jwt_private.pem', import.meta.url), privateKey);
writeFileSync(new URL('../shared/keys/jwt_public.pem', import.meta.url), publicKey);
console.log('Đã sinh shared/keys/jwt_private.pem và jwt_public.pem');
