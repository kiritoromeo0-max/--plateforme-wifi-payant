import PDFDocument from 'pdfkit';

export interface ReceiptData {
  reference: string;
  purchaseReference: string;
  planName: string;
  amount: number;
  currency: string;
  paymentMethod: string;
  provider: string;
  status: string;
  confirmedAt: Date;
  simulation: boolean;
}

const paymentMethodLabels: Record<string, string> = {
  ORANGE_MONEY: 'Orange Money',
  MTN_MOBILE_MONEY: 'MTN Mobile Money',
  WAVE: 'Wave',
};

export function generateReceiptPdf(data: ReceiptData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: 'A4',
      margin: 54,
      info: { Title: `Reçu de paiement ${data.reference}`, Author: 'Plateforme Wi-Fi payant' },
    });
    const chunks: Buffer[] = [];
    document.on('data', (chunk: Buffer | Uint8Array) => chunks.push(Buffer.from(chunk)));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);

    document.font('Helvetica').fontSize(21).fillColor('#101c32').text('Plateforme Wi-Fi payant');
    document.moveDown(0.35).fontSize(16).fillColor('#315de8').text('Reçu de paiement');
    if (data.simulation) {
      document.moveDown(0.4).fontSize(11).fillColor('#9a6700')
        .text('SIMULATION — DOCUMENT DE TEST SANS VALEUR DE PAIEMENT');
    }

    document.moveDown(1.2).fontSize(11).fillColor('#17243b');
    const rows: Array<[string, string]> = [
      ['Référence du reçu', data.reference],
      ['Référence de la commande', data.purchaseReference],
      ['Date et heure de confirmation', new Intl.DateTimeFormat('fr-CI', {
        dateStyle: 'medium',
        timeStyle: 'long',
        timeZone: 'Africa/Abidjan',
      }).format(data.confirmedAt)],
      ['Forfait acheté', data.planName],
      ['Montant confirmé', `${new Intl.NumberFormat('fr-CI', { maximumFractionDigits: 0 }).format(data.amount)} ${data.currency}`],
      ['Moyen de paiement', paymentMethodLabels[data.paymentMethod] ?? data.paymentMethod],
      ['Fournisseur', data.provider],
      ['Statut de la transaction', data.status],
      ['Identifiant marchand', data.reference],
    ];
    for (const [label, value] of rows) {
      document.font('Helvetica-Bold').fillColor('#526179').text(label, { continued: false });
      document.font('Helvetica').fillColor('#17243b').text(value, { continued: false });
      document.moveDown(0.55);
    }
    document.moveDown().fontSize(9).fillColor('#718096')
      .text('Ce reçu est établi à partir de la transaction enregistrée et confirmée par le serveur. Il ne constitue pas une facture fiscale et ne contient aucune donnée réglementaire non fournie par l’exploitant.', {
        width: 480,
        lineGap: 4,
      });
    document.end();
  });
}
