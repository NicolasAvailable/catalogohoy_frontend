import assert from 'node:assert/strict';
import test from 'node:test';
import { waDestination, waIdentity } from './whatsapp-identity.ts';

test('uses the matching profile for a sender with a hidden phone', () => {
  const contacts = [
    { user_id: 'DO.other', profile: { username: 'another' } },
    { user_id: 'DO.synthetic123', profile: { name: 'Sample', username: '@example' } },
  ];
  assert.deepEqual(waIdentity({ from_user_id: 'DO.synthetic123' }, contacts), {
    phone: null, id: 'DO.synthetic123', name: 'Sample', username: 'example',
  });
});

test('matches phone-only senders and enriches their scoped ID from the matching contact', () => {
  const peer = waIdentity({ from: '12025550123' }, [
    { wa_id: '+1 202 555 0123', user_id: 'US.sample', profile: { name: 'Sample' } },
  ]);
  assert.equal(peer.phone, '12025550123');
  assert.equal(peer.id, 'US.sample');
});

test('uses the destination of an outgoing echo and never derives a phone from an opaque ID', () => {
  const peer = waIdentity({ from: '12025550199', to_user_id: 'DO.id123456789' }, [], true);
  assert.equal(peer.phone, null);
  assert.deepEqual(waDestination(peer.phone, peer.id), { recipient: 'DO.id123456789' });
  assert.deepEqual(waDestination('+1 202 555 0123', peer.id), { to: '12025550123' });
  assert.equal(waDestination('@example'), null);
});

test('does not assign another contact or route using the display handle', () => {
  const contacts = [{ user_id: 'DO.other', wa_id: '12025550123', profile: { username: 'sample' } }];
  assert.equal(waIdentity({}, contacts).id, null);
  assert.equal(waIdentity({ from_user_id: 'DO.real' }, contacts).phone, null);
  assert.equal(waIdentity({ from: '12025550123', from_user_id: 'DO.real' }, contacts).username, null);
});
