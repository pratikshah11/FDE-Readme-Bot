// Human review screen — AP team approves or rejects invoices routed to review.
// Decision owner: accounts-payable team. SLA: 2 business days (see docs/process.md).
export default function ReviewInvoiceScreen({ invoice, vendor, onDecision }) {
  return (
    <form>
      <h1>Review invoice {invoice.invoiceNumber}</h1>
      <p>Vendor: {vendor.name} {vendor.flagged ? '(FLAGGED)' : ''}</p>
      <p>Amount: {invoice.amount} {invoice.currency}</p>
      {/* Reviewer must check PO match before approving amounts over the auto limit */}
      <label><input type="checkbox" required /> PO matched against po.csv</label>
      <button onClick={() => onDecision('approve')}>Approve</button>
      <button onClick={() => onDecision('reject')}>Reject — returns to vendor with reason</button>
    </form>
  );
}
