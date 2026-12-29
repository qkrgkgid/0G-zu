// Is the center's sending phone reachable? SMSGate wakes the phone when there
// is something to send, so a quiet phone is fine as long as the service
// answers and saw the phone lately.
const quiet = 120 * 60000;
export const phoneOn = (c, now) =>
  c.sms
    ? !c.sms.error && !!c.sms.checked && now - c.sms.seen < quiet
    : now - c.seen < 30000;
