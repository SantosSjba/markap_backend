import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { ClientRepository } from '../../../../crm/domain/repositories/client.repository';
import { CLIENT_REPOSITORY } from '../../../../crm/domain/repositories/client.repository';
import type { ProduccionQuotationDetail } from '../../../domain/repositories/produccion-sales.repository';
import { ProduccionQuotationsSupport } from './produccion-quotations.support';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const CURRENCY_SYMBOL: Record<string, string> = {
  PEN: 'S/',
  USD: 'US$',
  EUR: '€',
};

const CURRENCY_NAME: Record<string, string> = {
  PEN: 'soles (PEN)',
  USD: 'dólares (USD)',
  EUR: 'euros (EUR)',
};

function fmtMoney(amount: number, currency: string): string {
  return `${CURRENCY_SYMBOL[currency] ?? currency} ${amount.toLocaleString(
    'es-PE',
    { minimumFractionDigits: 2, maximumFractionDigits: 2 },
  )}`;
}

function fmtNumber(n: number): string {
  return n.toLocaleString('es-PE', { maximumFractionDigits: 4 });
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-PE', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: iso.endsWith('T00:00:00.000Z') ? 'UTC' : 'America/Lima',
  });
}

const STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Borrador',
  SENT: 'Enviada',
  ACCEPTED: 'Aceptada',
  REJECTED: 'Rechazada',
  EXPIRED: 'Vencida',
};

/** Vista imprimible para el cliente: precios y condiciones, nunca costos ni márgenes. */
@Injectable()
export class RenderProduccionQuotationHtmlUseCase {
  constructor(
    private readonly support: ProduccionQuotationsSupport,
    @Inject(CLIENT_REPOSITORY)
    private readonly clients: ClientRepository,
  ) {}

  async execute(id: string, applicationSlug = 'produccion'): Promise<string> {
    const quotation = await this.support.detailById(id, applicationSlug);
    const client = await this.clients.findById(quotation.clientId);
    if (!client) throw new NotFoundException('Cliente no encontrado');
    return this.buildHtml(quotation, client.fullName, client.documentNumber);
  }

  private buildHtml(
    q: ProduccionQuotationDetail,
    clientName: string,
    clientDocument: string,
  ): string {
    const money = (n: number) => escapeHtml(fmtMoney(n, q.currency));
    const hasLineDiscount = q.lines.some((l) => (l.discountPercent ?? 0) > 0);
    const lineRows = q.lines
      .map(
        (line, i) =>
          `<tr>
            <td class="num">${i + 1}</td>
            <td class="desc">${escapeHtml(line.description)}${line.dimensionsText ? `<br/><span class="note">Medidas: ${escapeHtml(line.dimensionsText)}</span>` : ''}${line.notes ? `<br/><span class="note">${escapeHtml(line.notes)}</span>` : ''}</td>
            <td class="num">${escapeHtml(fmtNumber(line.quantity))}</td>
            <td class="num">${money(line.unitPrice)}</td>
            ${hasLineDiscount ? `<td class="num">${line.discountPercent ? `${escapeHtml(fmtNumber(line.discountPercent))} %` : '—'}</td>` : ''}
            <td class="num">${money(line.lineSubtotal)}</td>
          </tr>`,
      )
      .join('');
    const cols = hasLineDiscount ? 6 : 5;
    const t = q.totals;
    const title = `Cotización ${q.code}`;

    const totalsRows = [
      q.discountAmount > 0
        ? `<div><span>Suma de líneas</span><span>${money(t.grossSubtotal)}</span></div>
           <div><span>Descuento</span><span>− ${money(q.discountAmount)}</span></div>`
        : '',
      `<div><span>Subtotal</span><span>${money(t.subtotal)}</span></div>`,
      q.igvEnabled
        ? `<div><span>IGV (${escapeHtml(fmtNumber(q.igvPercent))} %)</span><span>${money(t.igv)}</span></div>`
        : `<div class="muted"><span>Precios no incluyen IGV</span><span></span></div>`,
      `<div class="grand"><span>Total</span><span>${money(t.total)}</span></div>`,
      q.depositPercent > 0
        ? `<div class="deposit"><span>Adelanto sugerido (${escapeHtml(fmtNumber(q.depositPercent))} %)</span><span>${money(t.suggestedDeposit)}</span></div>`
        : '',
    ].join('');

    const conditions = [
      `<li><strong>Vigencia:</strong> hasta el ${escapeHtml(fmtDate(q.validUntil))}</li>`,
      `<li><strong>Plazo de entrega:</strong> ${q.leadTimeDays} días desde la confirmación del pedido</li>`,
      q.depositPercent > 0
        ? `<li><strong>Forma de pago:</strong> adelanto del ${escapeHtml(fmtNumber(q.depositPercent))} % y saldo contra entrega</li>`
        : '',
      q.deliveryTerms
        ? `<li><strong>Condiciones:</strong> ${escapeHtml(q.deliveryTerms)}</li>`
        : '',
      `<li><strong>Moneda:</strong> precios en ${escapeHtml(CURRENCY_NAME[q.currency] ?? q.currency)}</li>`,
    ].join('');

    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<title>${escapeHtml(title)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:Georgia,'Times New Roman',serif;color:#1a1a1a;padding:32px 40px;max-width:860px;margin:0 auto;background:#fff}
  .brand{font-family:system-ui,sans-serif;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#888;margin-bottom:28px}
  h1{font-family:system-ui,sans-serif;font-size:22px;font-weight:600;margin:0 0 6px}
  .subtitle{font-family:system-ui,sans-serif;font-size:13px;color:#555;margin:0 0 4px}
  .meta{font-family:system-ui,sans-serif;font-size:12px;color:#666;margin:0 0 20px}
  .meta span+span::before{content:" · "}
  .status{display:inline-block;font-family:system-ui,sans-serif;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;padding:3px 8px;border:1px solid #ccc;border-radius:4px;margin-bottom:16px}
  table{border-collapse:collapse;width:100%;font-family:system-ui,sans-serif;font-size:12px;margin-top:12px}
  th,td{border-bottom:1px solid #e5e5e5;padding:8px 6px;text-align:left;vertical-align:top}
  th{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#888;font-weight:600}
  td.desc{width:100%}
  td.num,th.num{text-align:right;white-space:nowrap;font-weight:500}
  .note{font-size:11px;color:#777}
  .totals{margin-top:18px;margin-left:auto;max-width:340px;font-family:system-ui,sans-serif;font-size:13px}
  .totals div{display:flex;justify-content:space-between;padding:5px 0;border-bottom:1px solid #eee}
  .totals .muted{color:#777;font-size:12px}
  .totals .grand{border-top:2px solid #1a1a1a;border-bottom:none;margin-top:8px;padding-top:10px;font-size:16px;font-weight:700}
  .totals .deposit{border-bottom:none;color:#444}
  .conditions{margin-top:24px;font-family:system-ui,sans-serif;font-size:12px;color:#333;line-height:1.6;padding-left:18px}
  .notes{margin-top:16px;font-family:system-ui,sans-serif;font-size:12px;color:#444;line-height:1.5}
  .footer{margin-top:36px;font-family:system-ui,sans-serif;font-size:11px;color:#888;line-height:1.5}
  @media print{body{padding:16px 20px}.footer{display:none}}
</style>
</head>
<body>
  <div class="brand">Markap Homes · Producción</div>
  <h1>${escapeHtml(title)}</h1>
  <p class="subtitle">${escapeHtml(clientName)} · ${escapeHtml(clientDocument)}</p>
  <p class="meta">
    <span>Emitida: ${escapeHtml(fmtDate(q.sentAt ?? q.updatedAt))}</span>
    <span>Vigencia: ${escapeHtml(fmtDate(q.validUntil))}</span>
    ${q.version > 1 ? `<span>Versión ${q.version}</span>` : ''}
  </p>
  <div class="status">${escapeHtml(STATUS_LABELS[q.status] ?? q.status)}</div>
  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Descripción</th>
        <th class="num">Cant.</th>
        <th class="num">P. unit.</th>
        ${hasLineDiscount ? '<th class="num">Desc.</th>' : ''}
        <th class="num">Importe</th>
      </tr>
    </thead>
    <tbody>
      ${lineRows || `<tr><td colspan="${cols}" class="note">Sin líneas</td></tr>`}
    </tbody>
  </table>
  <div class="totals">${totalsRows}</div>
  <ul class="conditions">${conditions}</ul>
  ${q.notes ? `<div class="notes"><strong>Notas:</strong> ${escapeHtml(q.notes)}</div>` : ''}
  <p class="footer">
    Documento comercial para el cliente.<br/>
    Para guardar como PDF: Archivo → Imprimir → Guardar como PDF.
  </p>
</body>
</html>`;
  }
}
