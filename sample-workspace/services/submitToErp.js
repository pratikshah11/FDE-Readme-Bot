// NetSuite ERP submission — external integration boundary
const RETRY_LIMIT = 3;

async function submitToErp(invoice, approvalMemo) {
  // Integration: NetSuite REST API (suitetalk). Owns the final "posted" decision.
  // On 429/5xx we retry up to RETRY_LIMIT with exponential backoff, then park
  // the invoice in the "failed-submissions" queue for manual replay.
  for (let attempt = 1; attempt <= RETRY_LIMIT; attempt++) {
    const res = await postToNetsuite(invoice, approvalMemo);
    if (res.ok) return { posted: true, erpId: res.id };
    if (!res.retryable) break;
    await sleep(2 ** attempt * 1000);
  }
  return { posted: false, queue: 'failed-submissions' };
}

async function postToNetsuite() { /* http client elided */ return { ok: true, id: 'ns-1' }; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { submitToErp };
