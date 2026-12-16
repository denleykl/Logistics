import { config } from '../config'

/** How a client pays. Null sections are not configured and must not be shown. */
export function paymentInstructions(referenceCode: string) {
  const p = config.payments
  return {
    accountReference: referenceCode,
    mpesa: p.paybill
      ? {
          paybill: p.paybill,
          // Safaricom limits (since Sept 2023). Check before relying on them: safaricom.co.ke M-PESA charges.
          limitNote: 'M-Pesa allows up to KES 250,000 per transaction and KES 500,000 per day. For larger amounts, pay in parts or use bank transfer.',
        }
      : null,
    bank: p.bankAccountNumber
      ? {
          bankName: p.bankName ?? null,
          branch: p.bankBranch ?? null,
          accountName: p.bankAccountName ?? config.company.name,
          accountNumber: p.bankAccountNumber,
          swift: p.bankSwift ?? null,
        }
      : null,
    contact: { phone: config.company.phone ?? null, email: config.company.email ?? null },
  }
}
