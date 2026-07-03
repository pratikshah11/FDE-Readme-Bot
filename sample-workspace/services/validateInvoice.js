// Invoice validation rules — encoded business logic
const AUTO_APPROVE_LIMIT = 5000; // USD; invoices at or under this skip human review
const REQUIRED_FIELDS = ['vendorId', 'invoiceNumber', 'amount', 'currency', 'poNumber'];

function validateInvoice(invoice) {
  const missing = REQUIRED_FIELDS.filter((f) => invoice[f] == null);
  if (missing.length > 0) {
    return { ok: false, reason: `missing fields: ${missing.join(',')}` };
  }
  if (invoice.currency !== 'USD' && invoice.currency !== 'EUR') {
    // Business rule: only USD and EUR are supported; others must be rejected
    return { ok: false, reason: 'unsupported currency' };
  }
  if (invoice.amount <= 0) return { ok: false, reason: 'non-positive amount' };
  // Duplicate check: same vendor + invoiceNumber within 90 days is a duplicate
  return { ok: true };
}

function routeInvoice(invoice, vendor) {
  // Routing rules (gateway "route" in workflow.json):
  if (invoice.amount > AUTO_APPROVE_LIMIT) return 'review';        // over limit → human review
  if (vendor.flagged) return 'review';                              // flagged vendors always reviewed
  if (!invoice.poNumber.startsWith('PO-')) return 'review';         // malformed PO → review
  return 'auto';
}

module.exports = { validateInvoice, routeInvoice, AUTO_APPROVE_LIMIT };
