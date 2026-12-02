// Compose text only. Nothing here sends mail or attaches a file.
import { formatCents, BRAND } from '../public/invoice-money.js';
import { gmailComposeLinks } from '../public/gmail-compose.js';

export function buildInvoiceEmail(inv) {
  const to = String(inv.customer_email || '').trim();
  const name = String(inv.customer_name || '').trim().replace(/\s+/g, ' ');
  const first = name.split(' ')[0] || 'there';
  const company = inv.biz_name || BRAND.company_name;
  const subject = `Invoice ${inv.number} from ${company}`;
  const due = inv.due_date ? ` Due date: ${inv.due_date}.` : '';
  const body = [
    `Hi ${first},`,
    '',
    `Invoice ${inv.number} is ready. Balance due: ${formatCents(inv.balance_cents)}.${due}`,
    '',
    'The PDF is not attached to this message. Download it from your dashboard, attach that file in Gmail, then press Send yourself.',
    '',
    'Thank you,',
    inv.biz_owner || BRAND.owner_name,
    company,
    inv.biz_phone || BRAND.phone,
    inv.biz_email || BRAND.email,
  ].join('\n');
  const links = gmailComposeLinks({ to, subject, body }, 'desktop');
  return {
    to,
    subject,
    body,
    gmail_url: links.web_url,
    links,
    attaches_pdf: false,
    sends_email: false,
    app_install_detected: false,
    instructions: 'Download the PDF, open the Gmail compose window, attach the PDF yourself, then press Send. This dashboard does not send email and does not attach the file.',
  };
}
