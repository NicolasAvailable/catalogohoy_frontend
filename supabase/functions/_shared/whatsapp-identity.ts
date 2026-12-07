type WaContact = { wa_id?: string; user_id?: string; profile?: { name?: string; username?: string } };
type WaPeer = { from?: string; from_user_id?: string; to?: string; to_user_id?: string };

export function phoneDigits(value?: string | null) {
  return value && /^[+\d() .-]+$/.test(value) ? value.replace(/\D/g, '') || null : null;
}

export function scopedId(value?: string | null) {
  return value && /^[A-Z]{2}\.[a-zA-Z0-9]{1,128}$/.test(value) ? value : null;
}

export function waIdentity(message: WaPeer, contacts: WaContact[] = [], outgoing = false) {
  const address = outgoing ? message.to : message.from;
  const phone = phoneDigits(address);
  const id = scopedId(outgoing ? message.to_user_id : message.from_user_id) ?? scopedId(address);
  const contact = contacts.find(c =>
    (!id || !c.user_id || id === c.user_id) &&
    (!phone || !c.wa_id || phone === phoneDigits(c.wa_id)) &&
    ((id && id === c.user_id) || (phone && phone === phoneDigits(c.wa_id)))
  );
  return {
    phone: phone ?? phoneDigits(contact?.wa_id),
    id: id ?? scopedId(contact?.user_id),
    name: contact?.profile?.name?.trim() || null,
    username: contact?.profile?.username?.trim().replace(/^@/, '') || null,
  };
}

export function waDestination(phone?: string | null, id: string | null | undefined = phone) {
  const digits = phoneDigits(phone);
  if (digits && digits.length >= 8) return { to: digits };
  const recipient = scopedId(id);
  return recipient ? { recipient } : null;
}
