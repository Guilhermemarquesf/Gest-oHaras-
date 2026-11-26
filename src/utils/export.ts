import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { AuditLogEntry, DietPlan, FinancialEntry, HealthRecord, Horse, HorseMovement, TrainingRecord } from '../types';
import {
  ALLOCATION_TYPE_LABELS,
  ENTRY_TYPE_LABELS,
  FINANCIAL_CATEGORY_LABELS,
  FINANCIAL_STATUS_LABELS,
  formatCurrency,
  formatDate,
  formatDateTime,
  HEALTH_TYPE_LABELS,
  HORSE_CATEGORY_LABELS,
  HORSE_SEX_LABELS,
  HORSE_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
  TRAINING_KIND_LABELS,
} from './format';

export function buildCsvString(
  headers: string[],
  rows: (string | number)[][],
): string {
  const escapeCell = (cell: string | number) => {
    const str = String(cell ?? '').replace(/"/g, '""');
    return `"${str}"`;
  };
  return [
    headers.map(escapeCell).join(';'),
    ...rows.map((row) => row.map(escapeCell).join(';')),
  ].join('\r\n');
}

export function buildPlantelCsvBlob(horses: Horse[]): { blob: Blob; content: string; bytes: number } {
  const headers = [
    'ID',
    'Nome',
    'Registro',
    'Microchip',
    'Raça',
    'Sexo',
    'Pelagem',
    'Nascimento',
    'Categoria',
    'Localização',
    'Status',
    'Proprietário / Pensionista',
    'Pai',
    'Mãe',
    'Avô Paterno',
    'Avó Paterna',
    'Avô Materno',
    'Avó Materna',
    'Observações',
  ];
  const rows = horses.map((h) => [
    h.id,
    h.name,
    h.registrationNumber || '',
    h.microchip || '',
    h.breed || '',
    HORSE_SEX_LABELS[h.sex] || h.sex,
    h.coat || '',
    h.birthDate || '',
    HORSE_CATEGORY_LABELS[h.category] || h.category,
    h.location || '',
    HORSE_STATUS_LABELS[h.status] || h.status,
    h.clientName || 'Próprio do Haras',
    h.sireName || '',
    h.damName || '',
    h.paternalGrandsire || '',
    h.paternalGranddam || '',
    h.maternalGrandsire || '',
    h.maternalGranddam || '',
    h.notes || '',
  ]);
  const content = '\uFEFF' + buildCsvString(headers, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  return { blob, content, bytes: blob.size };
}

export function buildFinanceiroCsvBlob(entries: FinancialEntry[]): { blob: Blob; content: string; bytes: number } {
  const headers = [
    'ID',
    'Data',
    'Mês Referência',
    'Tipo',
    'Categoria',
    'Descrição',
    'Valor Total (BRL)',
    'Status',
    'Forma de Pagamento',
    'Tipo de Rateio',
    'Animais / Alocação',
    'Cliente Pensão',
    'Estornado',
    'Motivo Estorno',
    'Registrado Por',
    'Observações',
  ];
  const rows = entries.map((f) => [
    f.id,
    formatDate(f.dateMillis),
    f.monthKey,
    f.entryType,
    FINANCIAL_CATEGORY_LABELS[f.category] || f.category,
    f.description,
    f.totalAmount.toFixed(2).replace('.', ','),
    FINANCIAL_STATUS_LABELS[f.status] || f.status,
    f.paymentMethod || '',
    ALLOCATION_TYPE_LABELS[f.allocationType] || f.allocationType,
    f.horseNamesSummary || '',
    f.clientName || '',
    f.reversed ? 'Sim' : 'Não',
    f.reversalReason || '',
    f.createdBy || '',
    f.notes || '',
  ]);
  const content = '\uFEFF' + buildCsvString(headers, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  return { blob, content, bytes: blob.size };
}

export function exportToCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
): void {
  const csvContent = buildCsvString(headers, rows);
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportTableToPdf(params: {
  filename: string;
  title: string;
  subtitle: string;
  orgName: string;
  headers: string[];
  rows: (string | number)[][];
  summaryLines?: string[];
  landscape?: boolean;
}): void {
  const doc = new jsPDF({
    orientation: params.landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, doc.internal.pageSize.getWidth(), 24, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('EquiGestão Pro', 14, 10);

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(params.orgName, 14, 17);

  doc.setFontSize(8.5);
  doc.text(
    `Emitido em ${formatDateTime(Date.now())}`,
    doc.internal.pageSize.getWidth() - 14,
    17,
    { align: 'right' },
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(params.title, 14, 34);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(params.subtitle, 14, 40);

  let startY = 45;
  if (params.summaryLines && params.summaryLines.length > 0) {
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    params.summaryLines.forEach((line, idx) => {
      doc.text(line, 14, startY + idx * 5);
    });
    startY += params.summaryLines.length * 5 + 3;
  }

  autoTable(doc, {
    startY,
    head: [params.headers],
    body: params.rows.map((r) => r.map((c) => String(c ?? ''))),
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(params.filename.endsWith('.pdf') ? params.filename : `${params.filename}.pdf`);
}

export function exportHorseDossierPdf(params: {
  orgName: string;
  horse: Horse;
  healthRecords: HealthRecord[];
  movements: HorseMovement[];
  diets: DietPlan[];
  financialEntries: FinancialEntry[];
}): void {
  const { orgName, horse, healthRecords, movements, diets, financialEntries } = params;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, 210, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text(`Dossiê do Animal — ${horse.name}`, 14, 10);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.text(orgName, 14, 17);
  doc.text(`Gerado em ${formatDateTime(Date.now())}`, 196, 17, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Identificação & Localização', 14, 33);

  autoTable(doc, {
    startY: 36,
    body: [
      ['Nome', horse.name, 'Registro', horse.registrationNumber || '—'],
      ['Raça', horse.breed || '—', 'Microchip', horse.microchip || '—'],
      ['Pelagem', horse.coat || '—', 'Sexo', HORSE_SEX_LABELS[horse.sex]],
      ['Nascimento', horse.birthDate || '—', 'Categoria', HORSE_CATEGORY_LABELS[horse.category]],
      ['Localização', horse.location || '—', 'Status', HORSE_STATUS_LABELS[horse.status]],
      ['Pensionista', horse.clientName || 'Próprio do Haras', 'Observações', horse.notes || '—'],
    ],
    styles: { fontSize: 8.5, cellPadding: 2 },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 28 },
      2: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 28 },
    },
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 90;
  nextY += 8;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Genealogia (Pedigree)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Linhagem', 'Pais', 'Avós']],
    body: [
      ['Paterna', horse.sireName || '—', `${horse.paternalGrandsire || '—'} × ${horse.paternalGranddam || '—'}`],
      ['Materna', horse.damName || '—', `${horse.maternalGrandsire || '—'} × ${horse.maternalGranddam || '—'}`],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 25;
  nextY += 8;

  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('Histórico Sanitário & GTA', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Tipo', 'Procedimento', 'Aplicação', 'Próx. Vencimento', 'Profissional', 'Custo']],
    body:
      healthRecords.length > 0
        ? healthRecords.map((r) => [
            HEALTH_TYPE_LABELS[r.recordType],
            r.title,
            formatDate(r.appliedDateMillis),
            r.nextDueDateMillis ? formatDate(r.nextDueDateMillis) : '—',
            r.professional || '—',
            formatCurrency(r.cost),
          ])
        : [['—', 'Nenhum registro sanitário lançado', '—', '—', '—', '—']],
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255] },
    margin: { left: 14, right: 14 },
  });

  nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 25;
  nextY += 8;

  if (diets.length > 0) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Dieta Diária Ativa', 14, nextY);
    autoTable(doc, {
      startY: nextY + 3,
      head: [['Insumo', 'Manhã', 'Tarde', 'Noite', 'Unidade']],
      body: diets.map((d) => [d.feedItemName, d.morningQty, d.afternoonQty, d.nightQty, d.unit]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 25;
    nextY += 8;
  }

  if (movements.length > 0) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Movimentações Recentes', 14, nextY);
    autoTable(doc, {
      startY: nextY + 3,
      head: [['Data', 'Tipo', 'Origem', 'Destino', 'Motivo']],
      body: movements.slice(0, 10).map((m) => [
        formatDate(m.movementDateMillis),
        MOVEMENT_TYPE_LABELS[m.movementType],
        m.fromLocation || '—',
        m.toLocation || '—',
        m.reason || '—',
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });
    nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 25;
    nextY += 8;
  }

  if (financialEntries.length > 0) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Custos & Lançamentos Alocados', 14, nextY);
    autoTable(doc, {
      startY: nextY + 3,
      head: [['Data', 'Categoria', 'Descrição', 'Status', 'Valor Total']],
      body: financialEntries.slice(0, 15).map((f) => [
        formatDate(f.dateMillis),
        FINANCIAL_CATEGORY_LABELS[f.category],
        f.description,
        FINANCIAL_STATUS_LABELS[f.status],
        formatCurrency(f.totalAmount),
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [20, 83, 45], textColor: [255, 255, 255] },
      margin: { left: 14, right: 14 },
    });
  }

  doc.save(`dossie_${horse.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
}

const MONTHS_PT_FULL = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
];

function formatMonthReferencePt(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const m = Number(mStr);
  if (!yStr || !m || m < 1 || m > 12) return monthKey;
  return `${MONTHS_PT_FULL[m - 1]} de ${yStr}`;
}

export function exportMonthlyFinancialSummaryPdf(params: {
  orgName: string;
  monthKey: string;
  entries: FinancialEntry[];
}): void {
  const { orgName, monthKey, entries } = params;
  const monthEntries = entries.filter((e) => e.monthKey === monthKey);
  const valid = monthEntries.filter((e) => !e.reversed);
  const reversedCount = monthEntries.length - valid.length;

  const receitas = valid.filter((e) => e.entryType === 'RECEITA');
  const despesas = valid.filter((e) => e.entryType === 'DESPESA');

  const totalEntradas = receitas.reduce((s, e) => s + e.totalAmount, 0);
  const totalSaidas = despesas.reduce((s, e) => s + e.totalAmount, 0);
  const saldoConsolidado = totalEntradas - totalSaidas;

  const entradasPagas = receitas.filter((e) => e.status === 'PAGO').reduce((s, e) => s + e.totalAmount, 0);
  const entradasEmAberto = totalEntradas - entradasPagas;
  const saidasPagas = despesas.filter((e) => e.status === 'PAGO').reduce((s, e) => s + e.totalAmount, 0);
  const saidasEmAberto = totalSaidas - saidasPagas;
  const saldoLiquidado = entradasPagas - saidasPagas;
  const saldoEmAberto = entradasEmAberto - saidasEmAberto;

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('EquiGestão Pro', 14, 10);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(orgName, 14, 17);
  doc.setFontSize(8.5);
  doc.text(`Emitido em ${formatDateTime(Date.now())}`, pageWidth - 14, 17, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`Relatório Mensal Resumido — ${formatMonthReferencePt(monthKey)}`, 14, 34);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Competência ${monthKey} · ${valid.length} lançamento(s) válido(s)${reversedCount > 0 ? ` · ${reversedCount} estornado(s) desconsiderado(s)` : ''}`,
    14,
    40,
  );

  // 1. Balanço Consolidado do Mês
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Balanço Consolidado do Mês', 14, 50);

  autoTable(doc, {
    startY: 53,
    head: [['Indicador', 'Liquidado (Pago)', 'Em Aberto (Pend./Atras.)', 'Total Consolidado']],
    body: [
      [
        'Entradas (Receitas)',
        formatCurrency(entradasPagas),
        formatCurrency(entradasEmAberto),
        formatCurrency(totalEntradas),
      ],
      [
        'Saídas (Despesas)',
        formatCurrency(saidasPagas),
        formatCurrency(saidasEmAberto),
        formatCurrency(totalSaidas),
      ],
      [
        'Saldo Consolidado do Mês',
        formatCurrency(saldoLiquidado),
        formatCurrency(saldoEmAberto),
        formatCurrency(saldoConsolidado),
      ],
    ],
    styles: {
      fontSize: 9,
      cellPadding: 3,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { fontStyle: 'bold' },
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.row.index === 2) {
        hookData.cell.styles.fillColor = saldoConsolidado >= 0 ? [236, 253, 245] : [254, 242, 242];
        hookData.cell.styles.textColor = saldoConsolidado >= 0 ? [20, 83, 45] : [185, 28, 28];
        hookData.cell.styles.fontStyle = 'bold';
      }
    },
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95;
  nextY += 9;

  // 2. Resumo por Categoria
  const categoryMap = new Map<string, { entryType: FinancialEntry['entryType']; category: FinancialEntry['category']; count: number; total: number }>();
  valid.forEach((e) => {
    const key = `${e.entryType}::${e.category}`;
    const cur = categoryMap.get(key) || {
      entryType: e.entryType,
      category: e.category,
      count: 0,
      total: 0,
    };
    cur.count += 1;
    cur.total += e.totalAmount;
    categoryMap.set(key, cur);
  });

  const categoryRows = Array.from(categoryMap.values())
    .sort((a, b) => {
      if (a.entryType !== b.entryType) return a.entryType === 'RECEITA' ? -1 : 1;
      return b.total - a.total;
    })
    .map((item) => {
      const base = item.entryType === 'RECEITA' ? totalEntradas : totalSaidas;
      const pct = base > 0 ? ((item.total / base) * 100).toFixed(1).replace('.', ',') : '0,0';
      return [
        ENTRY_TYPE_LABELS[item.entryType],
        FINANCIAL_CATEGORY_LABELS[item.category] || item.category,
        String(item.count),
        formatCurrency(item.total),
        `${pct}%`,
      ];
    });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Distribuição por Categoria (Entradas e Saídas)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Tipo', 'Categoria', 'Qtd.', 'Valor Consolidado', '% do Tipo']],
    body:
      categoryRows.length > 0
        ? categoryRows
        : [['—', 'Nenhum lançamento válido encontrado neste mês', '0', formatCurrency(0), '0,0%']],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right', fontStyle: 'bold' },
      4: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? nextY + 30;
  nextY += 9;

  // 3. Resumo por Status de Liquidação
  const statuses: FinancialEntry['status'][] = ['PAGO', 'PENDENTE', 'ATRASADO'];
  const statusRows = statuses.map((st) => {
    const items = valid.filter((e) => e.status === st);
    const ent = items.filter((e) => e.entryType === 'RECEITA').reduce((s, e) => s + e.totalAmount, 0);
    const sai = items.filter((e) => e.entryType === 'DESPESA').reduce((s, e) => s + e.totalAmount, 0);
    return [
      FINANCIAL_STATUS_LABELS[st],
      String(items.length),
      formatCurrency(ent),
      formatCurrency(sai),
      formatCurrency(ent - sai),
    ];
  });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('3. Resumo por Status de Liquidação', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Status', 'Lançamentos', 'Entradas', 'Saídas', 'Saldo Líquido']],
    body: statusRows,
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
    margin: { left: 14, right: 14 },
  });

  doc.save(`relatorio_mensal_resumido_${monthKey}.pdf`);
}

function formatUnknownTimestamp(val: unknown): string {
  if (!val) return '—';
  if (typeof val === 'number') return formatDateTime(val);
  if (val instanceof Date) return formatDateTime(val.getTime());
  if (typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return formatDateTime((val as { toMillis: () => number }).toMillis());
  }
  return '—';
}

function formatBirthDateForSheet(val?: string): string {
  if (!val) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  return val;
}

export function exportPlantelToXlsx(params: {
  orgName: string;
  orgCity?: string;
  horses: Horse[];
}): void {
  const { orgName, orgCity, horses } = params;
  const exportedAt = Date.now();

  const horseRows = horses.map((h) => ({
    ID: h.id,
    Nome: h.name,
    Registro: h.registrationNumber || '',
    Microchip: h.microchip || '',
    Raça: h.breed || '',
    Sexo: HORSE_SEX_LABELS[h.sex] || h.sex,
    Pelagem: h.coat || '',
    'Data de Nascimento': formatBirthDateForSheet(h.birthDate),
    Categoria: HORSE_CATEGORY_LABELS[h.category] || h.category,
    Localização: h.location || '',
    Status: HORSE_STATUS_LABELS[h.status] || h.status,
    'Proprietário / Pensionista': h.clientName || 'Próprio do Haras',
    Pai: h.sireName || '',
    Mãe: h.damName || '',
    'Avô Paterno': h.paternalGrandsire || '',
    'Avó Paterna': h.paternalGranddam || '',
    'Avô Materno': h.maternalGrandsire || '',
    'Avó Materna': h.maternalGranddam || '',
    Observações: h.notes || '',
    'Criado Em': formatUnknownTimestamp(h.createdAt),
    'Atualizado Em': formatUnknownTimestamp(h.updatedAt),
  }));

  const activeCount = horses.filter((h) => h.status === 'ATIVO').length;
  const treatmentCount = horses.filter((h) => h.status === 'TRATAMENTO').length;
  const restCount = horses.filter((h) => h.status === 'DESCANSO').length;
  const inactiveCount = horses.filter((h) => h.status === 'INATIVO').length;

  const metadataRows = [
    { Campo: 'Sistema', Valor: 'EquiGestão Pro' },
    { Campo: 'Propriedade / Organização', Valor: orgName },
    { Campo: 'Cidade / UF', Valor: orgCity || '—' },
    { Campo: 'Data e Hora da Exportação', Valor: formatDateTime(exportedAt) },
    { Campo: 'Total de Cavalos Exportados', Valor: horses.length },
    { Campo: 'Ativos', Valor: activeCount },
    { Campo: 'Em Tratamento', Valor: treatmentCount },
    { Campo: 'Descanso', Valor: restCount },
    { Campo: 'Inativos', Valor: inactiveCount },
    { Campo: 'Escopo', Valor: 'Todos os registros cadastrados no plantel' },
  ];

  const wb = XLSX.utils.book_new();
  wb.Props = {
    Title: `Plantel — ${orgName}`,
    Subject: 'Exportação completa de cavalos e metadados',
    Author: 'EquiGestão Pro',
    Company: orgName,
    CreatedDate: new Date(exportedAt),
  };

  const wsHorses = XLSX.utils.json_to_sheet(horseRows);
  wsHorses['!cols'] = [
    { wch: 22 }, // ID
    { wch: 22 }, // Nome
    { wch: 18 }, // Registro
    { wch: 18 }, // Microchip
    { wch: 22 }, // Raça
    { wch: 12 }, // Sexo
    { wch: 16 }, // Pelagem
    { wch: 14 }, // Nascimento
    { wch: 18 }, // Categoria
    { wch: 20 }, // Localização
    { wch: 14 }, // Status
    { wch: 24 }, // Proprietário
    { wch: 20 }, // Pai
    { wch: 20 }, // Mãe
    { wch: 20 }, // Avô Paterno
    { wch: 20 }, // Avó Paterna
    { wch: 20 }, // Avô Materno
    { wch: 20 }, // Avó Materna
    { wch: 32 }, // Observações
    { wch: 18 }, // Criado Em
    { wch: 18 }, // Atualizado Em
  ];
  XLSX.utils.book_append_sheet(wb, wsHorses, 'Plantel');

  const wsMeta = XLSX.utils.json_to_sheet(metadataRows);
  wsMeta['!cols'] = [{ wch: 30 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, wsMeta, 'Metadados');

  const dateStamp = new Date(exportedAt).toISOString().slice(0, 10);
  const orgSlug = orgName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'equigestao';

  XLSX.writeFile(wb, `plantel_${orgSlug}_${dateStamp}.xlsx`);
}

export function exportCriticalAuditAnnualPdf(params: {
  orgName: string;
  yearLabel: string;
  scopeLabel: string;
  entries: AuditLogEntry[];
  totalYearEvents: number;
  actorName: string;
}): void {
  const { orgName, yearLabel, scopeLabel, entries, totalYearEvents, actorName } = params;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('EquiGestão Pro', 14, 10);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(orgName, 14, 17);
  doc.setFontSize(8.5);
  doc.text(
    `Emitido por ${actorName} em ${formatDateTime(Date.now())}`,
    pageWidth - 14,
    17,
    { align: 'right' },
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`Relatório Anual de Alterações Críticas — ${yearLabel}`, 14, 34);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Escopo: ${scopeLabel} · ${entries.length} alteração(ões) listada(s) (de ${totalYearEvents} evento(s) no período)`,
    14,
    40,
  );

  const groupedByAction = new Map<string, { actionType: string; entityLabel: string; count: number }>();
  entries.forEach((item) => {
    const key = `${item.actionType}::${item.entityLabel}`;
    const cur = groupedByAction.get(key) || {
      actionType: item.actionType,
      entityLabel: item.entityLabel,
      count: 0,
    };
    cur.count += 1;
    groupedByAction.set(key, cur);
  });

  const summaryRows = Array.from(groupedByAction.values())
    .sort((a, b) => b.count - a.count)
    .map((g) => [
      g.actionType,
      g.entityLabel,
      String(g.count),
      entries.length > 0 ? `${((g.count / entries.length) * 100).toFixed(1).replace('.', ',')}%` : '0,0%',
    ]);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Resumo Consolidado por Tipo de Alteração', 14, 49);

  autoTable(doc, {
    startY: 52,
    head: [['Tipo de Ação', 'Módulo', 'Ocorrências', 'Participação']],
    body:
      summaryRows.length > 0
        ? summaryRows
        : [['—', 'Nenhuma alteração crítica encontrada no período anual selecionado', '0', '0,0%']],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  let nextY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 85;
  nextY += 8;

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('2. Registro Cronológico Detalhado (Trilha Imutável)', 14, nextY);

  autoTable(doc, {
    startY: nextY + 3,
    head: [['Data / Hora', 'Ação Crítica', 'Módulo', 'Resumo da Alteração', 'Responsável', 'Motivo / Justificativa']],
    body:
      entries.length > 0
        ? entries.map((a) => [
            formatDateTime(a.eventDateMillis),
            a.actionType,
            a.entityLabel,
            a.summary,
            a.actorName,
            a.reason || '—',
          ])
        : [['—', '—', '—', 'Nenhum registro encontrado para este filtro anual', '—', '—']],
    styles: {
      fontSize: 8,
      cellPadding: 2.3,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 34 },
      1: { cellWidth: 44, fontStyle: 'bold' },
      2: { cellWidth: 30 },
      4: { cellWidth: 36 },
    },
    margin: { left: 14, right: 14 },
  });

  const cleanYear = yearLabel.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  doc.save(`relatorio_alteracoes_criticas_${cleanYear}.pdf`);
}

function getTrainingIntensityFactor(intensity: string): number {
  const norm = (intensity || '').toLowerCase();
  if (norm.includes('alta')) return 2.0;
  if (norm.includes('leve')) return 1.0;
  return 1.5;
}

function formatDurationHm(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}min`;
}

function getPreviousMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!y || !m) return '';
  const prev = new Date(y, m - 2, 1);
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`;
}

function toMonthKeyFromMillis(millis: number): string {
  const d = new Date(millis);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function exportMonthlyTrainingPdf(params: {
  orgName: string;
  monthKey: string;
  horses: Horse[];
  records: TrainingRecord[];
}): void {
  const { orgName, monthKey, horses, records } = params;
  const prevMonthKey = getPreviousMonthKey(monthKey);

  const monthRecords = records
    .filter((r) => r.dateMillis && toMonthKeyFromMillis(r.dateMillis) === monthKey)
    .sort((a, b) => a.dateMillis - b.dateMillis);

  const prevMonthRecords = prevMonthKey
    ? records.filter((r) => r.dateMillis && toMonthKeyFromMillis(r.dateMillis) === prevMonthKey)
    : [];

  const horseRowsData = horses
    .map((horse) => {
      const curList = monthRecords.filter((r) => r.horseId === horse.id);
      const prevList = prevMonthRecords.filter((r) => r.horseId === horse.id);

      const curMinutes = curList.reduce((s, r) => s + (Number(r.durationMinutes) || 0), 0);
      const curWorkload = Math.round(
        curList.reduce((s, r) => s + (Number(r.durationMinutes) || 0) * getTrainingIntensityFactor(r.intensity), 0),
      );
      const prevWorkload = Math.round(
        prevList.reduce((s, r) => s + (Number(r.durationMinutes) || 0) * getTrainingIntensityFactor(r.intensity), 0),
      );

      let leveMin = 0;
      let modMin = 0;
      let altaMin = 0;
      curList.forEach((r) => {
        const mins = Math.max(0, Number(r.durationMinutes) || 0);
        const factor = getTrainingIntensityFactor(r.intensity);
        if (factor <= 1.0) leveMin += mins;
        else if (factor >= 2.0) altaMin += mins;
        else modMin += mins;
      });

      let progressLabel = 'Sem sessões no mês';
      if (curList.length > 0) {
        const delta = curWorkload - prevWorkload;
        if (prevWorkload > 0) {
          const pct = (delta / prevWorkload) * 100;
          const sign = delta >= 0 ? '+' : '';
          progressLabel = `${sign}${pct.toFixed(1).replace('.', ',')}% (${sign}${delta} pts)`;
        } else {
          progressLabel = `Novo (+${curWorkload} pts)`;
        }
      } else if (prevWorkload > 0) {
        progressLabel = `-100,0% (-${prevWorkload} pts)`;
      }

      return {
        horse,
        sessions: curList.length,
        curMinutes,
        curWorkload,
        prevWorkload,
        progressLabel,
        intensitySummary: curList.length > 0 ? `${leveMin}m / ${modMin}m / ${altaMin}m` : '—',
      };
    })
    .sort((a, b) => {
      if (b.curWorkload !== a.curWorkload) return b.curWorkload - a.curWorkload;
      return a.horse.name.localeCompare(b.horse.name);
    });

  const totalMinutes = monthRecords.reduce((s, r) => s + (Number(r.durationMinutes) || 0), 0);
  const totalWorkload = horseRowsData.reduce((s, r) => s + r.curWorkload, 0);
  const activeHorsesCount = horseRowsData.filter((r) => r.sessions > 0).length;
  const totalPrizes = monthRecords.reduce((s, r) => s + (Number(r.prizeAmount) || 0), 0);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFillColor(20, 83, 45);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('EquiGestão Pro', 14, 10);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(orgName, 14, 17);
  doc.setFontSize(8.5);
  doc.text(`Emitido em ${formatDateTime(Date.now())}`, pageWidth - 14, 17, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(`Relatório Mensal de Treinamento & Carga de Trabalho — ${formatMonthReferencePt(monthKey)}`, 14, 34);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Competência ${monthKey} · ${horses.length} cavalo(s) no plantel (${activeHorsesCount} ativo(s) em pista) · ${monthRecords.length} sessão(ões)`,
    14,
    40,
  );

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `Volume Total: ${formatDurationHm(totalMinutes)} (${(totalMinutes / 60).toFixed(1).replace('.', ',')} h)  |  Carga Acumulada: ${totalWorkload} pts  |  Premiações no Mês: ${formatCurrency(totalPrizes)}`,
    14,
    47,
  );

  doc.setFontSize(11);
  doc.text('1. Volume de Horas e Progresso de Carga por Cavalo do Plantel', 14, 55);

  autoTable(doc, {
    startY: 58,
    head: [
      [
        'Cavalo',
        'Categoria',
        'Sessões',
        'Volume de Horas',
        'Carga Atual (pts)',
        `Mês Ant. (${prevMonthKey || '—'})`,
        'Progresso de Carga',
        'Leve / Mod. / Alta',
      ],
    ],
    body:
      horseRowsData.length > 0
        ? horseRowsData.map((row) => [
            row.horse.name,
            HORSE_CATEGORY_LABELS[row.horse.category] || row.horse.category,
            String(row.sessions),
            `${formatDurationHm(row.curMinutes)} (${(row.curMinutes / 60).toFixed(1).replace('.', ',')}h)`,
            String(row.curWorkload),
            String(row.prevWorkload),
            row.progressLabel,
            row.intensitySummary,
          ])
        : [['—', 'Nenhum cavalo cadastrado no plantel', '0', '0h 00min', '0', '0', '—', '—']],
    styles: {
      fontSize: 8.5,
      cellPadding: 2.5,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [20, 83, 45],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { fontStyle: 'bold' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
    },
    margin: { left: 14, right: 14 },
  });

  if (monthRecords.length > 0) {
    const nextY = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 110) + 9;
    doc.setTextColor(15, 23, 42);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('2. Detalhamento das Sessões e Competições do Mês', 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['Data', 'Cavalo', 'Tipo', 'Modalidade', 'Duração', 'Intensidade', 'Carga (pts)', 'Treinador']],
      body: monthRecords.map((r) => {
        const mins = Math.max(0, Number(r.durationMinutes) || 0);
        const pts = Math.round(mins * getTrainingIntensityFactor(r.intensity));
        return [
          formatDate(r.dateMillis),
          r.horseName,
          TRAINING_KIND_LABELS[r.recordKind],
          r.recordKind === 'COMPETICAO' && r.eventName ? `${r.modality} (${r.eventName})` : r.modality,
          `${mins} min`,
          r.intensity || 'Moderada',
          String(pts),
          r.trainerName || '—',
        ];
      }),
      styles: {
        fontSize: 8,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [226, 232, 240],
        lineWidth: 0.2,
      },
      headStyles: {
        fillColor: [20, 83, 45],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [248, 250, 252],
      },
      columnStyles: {
        4: { halign: 'right' },
        6: { halign: 'right', fontStyle: 'bold' },
      },
      margin: { left: 14, right: 14 },
    });
  }

  doc.save(`relatorio_mensal_treinos_${monthKey}.pdf`);
}
