import assert from 'node:assert/strict';
import test from 'node:test';
import { getPublicWebPushStatus, validatePushEndpointUrl } from './webPushNotifier.ts';

test('validatePushEndpointUrl enforces HTTPS and blocks localhost/private IP endpoints', () => {
  assert.throws(() => validatePushEndpointUrl('http://fcm.googleapis.com/fcm/send/abc'), /HTTPS/);
  assert.throws(() => validatePushEndpointUrl('https://localhost:3000/push'), /not permitted/);
  assert.throws(() => validatePushEndpointUrl('https://127.0.0.1/push'), /not permitted/);
  assert.throws(() => validatePushEndpointUrl('https://192.168.1.50/push'), /not permitted/);
  assert.equal(
    validatePushEndpointUrl('https://fcm.googleapis.com/fcm/send/example-token'),
    'https://fcm.googleapis.com/fcm/send/example-token',
  );
});

test('getPublicWebPushStatus provisions valid VAPID public key cleanly', () => {
  const status = getPublicWebPushStatus();
  assert.equal(status.supported, true);
  assert.ok(status.publicKey.length >= 40);
  assert.equal(typeof status.enabled, 'boolean');
});
