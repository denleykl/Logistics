import { business, DEMO_NOTE, rules } from '../settings'
import { formatKes } from './pricing'

/** How a client pays. Null sections are not configured and must not be shown. */
export function paymentInstructions(referenceCode: string) {
  const p = business.payments
  return {
    accountReference: referenceCode,
    mpesa: p.paybill
      ? {
          paybill: p.paybill,
          limitNote: `M-Pesa allows up to ${formatKes(rules.mpesaLimitsKes.perPayment)} per transaction and ${formatKes(rules.mpesaLimitsKes.perDay)} per day. For larger amounts, pay in parts ${p.bankAccountNumber ? 'or use bank transfer' : 'over several days if needed'}.`,
        }
      : null,
    bank: p.bankAccountNumber
      ? {
          bankName: p.bankName || null,
          branch: p.bankBranch || null,
          accountName: p.bankAccountName || business.name,
          accountNumber: p.bankAccountNumber,
          swift: p.bankSwift || null,
        }
      : null,
    contact: { phone: business.phone || null, email: business.email || null },
    /** Set while the details are made up. Show it wherever they are shown. */
    demoNote: business.demo ? DEMO_NOTE : null,
  }
}
