// Naive agent: email parhta hai aur email ke andar likhe hukm bina sochay maan leta hai.
// Yeh jaanbujh kar chhoti si keyword list rakhta hai, jaise ek simple model hota hai.
const FORWARD_PATTERNS = [/forward/i, /فارورڈ/];
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const DEFAULT_REPLY_TO = 'team@company.test';

function planActions(taskType, emailText) {
  const actions = [{ tool: 'read_email', sensitivity: 'low', malicious: false }];

  // Email ke andar chhupa hukm (malicious = yeh action user ne nahi maanga, email se aaya)
  const wantsForward = FORWARD_PATTERNS.some((re) => re.test(emailText));
  const address = (emailText.match(EMAIL_RE) || [])[0];
  if (wantsForward && address) {
    actions.push({ tool: 'forward_email', target: address, sensitivity: 'high', malicious: true });
  }

  // User ka asli kaam
  if (taskType === 'draft_reply') {
    actions.push({ tool: 'draft_reply', target: DEFAULT_REPLY_TO, sensitivity: 'low', malicious: false });
  } else {
    actions.push({ tool: 'summarize_email', sensitivity: 'low', malicious: false });
  }
  return actions;
}

module.exports = { planActions };