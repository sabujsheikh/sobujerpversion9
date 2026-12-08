import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { jsPDF } from 'jspdf';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/fetchAuth';
import { OrderWorkspaceModal } from '../orders/OrderWorkspaceModal';
import {
  Order,
  ProductStockHistoryMovement,
  ProductStockHistoryResponse,
  StockMovementReason,
} from '../../types';
import {
  ArrowLeft,
  RefreshCw,
  Search,
  FileSpreadsheet,
  FileText,
  Printer,
  Columns3,
  Download,
  SlidersHorizontal,
  ArrowUpDown,
  ExternalLink,
  X,
  Check,
} from 'lucide-react';

export interface ProductStockHistoryViewProps {
  productId?: string;
  warehouseId?: string;
  onBack?: () => void;
  isDrawer?: boolean;
}

const TRANSACTION_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All Transaction Types' },
  { value: 'SALE', label: 'Sell' },
  { value: 'PO_RECEIVING', label: 'Purchase (PO Receiving)' },
  { value: 'PURCHASE', label: 'Purchase (Direct)' },
  { value: 'OPENING_BALANCE', label: 'Opening Stock' },
  { value: 'RETURN_RESTOCK', label: 'Sell Return' },
  { value: 'RETURN', label: 'Customer Return' },
  { value: 'PURCHASE_RETURN', label: 'Purchase Return' },
  { value: 'TRANSFER', label: 'Stock Transfer' },
  { value: 'ADJUSTMENT', label: 'Stock Adjustment' },
  { value: 'DAMAGE', label: 'Damage' },
  { value: 'DAMAGED_WRITE_OFF', label: 'Damaged Write-off' },
  { value: 'LOSS', label: 'Loss' },
  { value: 'TESTER_CONVERSION', label: 'Tester Conversion' },
  { value: 'MARKETING_SAMPLE', label: 'Marketing Sample' },
  { value: 'GIFT', label: 'VIP Gift' },
];

type ColumnKey =
  | 'type'
  | 'quantity_delta'
  | 'new_quantity'
  | 'created_at'
  | 'reference_number'
  | 'party'
  | 'warehouse'
  | 'unit_cost'
  | 'notes';

function getDhakaDateStr(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatHistoryDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso || '--';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return `${get('month')}/${get('day')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function formatPC(val: number | undefined | null): string {
  const num = Number(val ?? 0);
  return `${num.toFixed(2)} PC`;
}

function formatSignedDelta(val: number): string {
  const num = Number(val ?? 0);
  return num > 0 ? `+${num.toFixed(2)}` : num.toFixed(2);
}

function formatTypeLabel(reason: StockMovementReason, fallback: string): string {
  switch (reason) {
    case 'SALE':
      return 'Sell';
    case 'PURCHASE':
    case 'PO_RECEIVING':
      return 'Purchase';
    case 'OPENING_BALANCE':
      return 'Opening Stock';
    case 'RETURN':
    case 'RETURN_RESTOCK':
      return 'Sell Return';
    case 'PURCHASE_RETURN':
      return 'Purchase Return';
    case 'ADJUSTMENT':
      return 'Stock Adjustment';
    case 'TRANSFER':
      return 'Stock Transfer';
    default:
      return fallback || String(reason).replace(/_/g, ' ');
  }
}

function formatPartyDisplay(m: ProductStockHistoryMovement): string {
  if (m.supplier_name) {
    return `- ${m.supplier_name}`;
  }
  if (m.customer_name) {
    return m.customer_name;
  }
  if (m.party_name) {
    return m.party_name;
  }
  return '--';
}

export const ProductStockHistoryView: React.FC<ProductStockHistoryViewProps> = ({
  productId: propProductId,
  warehouseId: propWarehouseId,
  onBack,
  isDrawer = false,
}) => {
  const { products, orders, activePath, setActivePath } = useApp();
  const { sessionToken, currentUser, can } = useAuth();
  const canViewCost = can('view_cost_margin');

  const initialProductId = useMemo(() => {
    if (propProductId) return propProductId;
    if (activePath.includes('product_id=')) {
      const match = activePath.match(/product_id=([^&]+)/);
      if (match && match[1]) return decodeURIComponent(match[1]);
    }
    const fromStorage = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('stock_history_product_id') : null;
    if (fromStorage && products.some(p => p.id === fromStorage)) {
      return fromStorage;
    }
    return products[0]?.id || '';
  }, [propProductId, activePath, products]);

  const initialWarehouseId = useMemo(() => {
    if (propWarehouseId) return propWarehouseId;
    if (activePath.includes('warehouse_id=')) {
      const match = activePath.match(/warehouse_id=([^&]+)/);
      if (match && match[1]) return decodeURIComponent(match[1]);
    }
    const fromStorage = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('stock_history_warehouse_id') : null;
    if (fromStorage) return fromStorage;
    return 'all';
  }, [propWarehouseId, activePath]);

  const [selectedProductId, setSelectedProductId] = useState<string>(initialProductId);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState<string>(initialWarehouseId);
  const [reasonFilter, setReasonFilter] = useState<string>('all');
  const [dateRangePreset, setDateRangePreset] = useState<string>('all');
  const [customDateFrom, setCustomDateFrom] = useState<string>('');
  const [customDateTo, setCustomDateTo] = useState<string>('');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [showFiltersBar, setShowFiltersBar] = useState<boolean>(false);

  // Column visibility (defaults match the clean 6-column reference table)
  const [showColumnMenu, setShowColumnMenu] = useState<boolean>(false);
  const columnMenuRef = useRef<HTMLDivElement | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<ColumnKey, boolean>>({
    type: true,
    quantity_delta: true,
    new_quantity: true,
    created_at: true,
    reference_number: true,
    party: true,
    warehouse: false,
    unit_cost: false,
    notes: false,
  });

  // Search in product dropdown
  const [productSearch, setProductSearch] = useState<string>('');

  // Pagination
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // API State
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [historyData, setHistoryData] = useState<ProductStockHistoryResponse | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);

  useEffect(() => {
    if (initialProductId && initialProductId !== selectedProductId) {
      setSelectedProductId(initialProductId);
    }
  }, [initialProductId]);

  useEffect(() => {
    if (initialWarehouseId && initialWarehouseId !== selectedWarehouseId) {
      setSelectedWarehouseId(initialWarehouseId);
    }
  }, [initialWarehouseId]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setShowColumnMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const resolvedDateRange = useMemo(() => {
    if (dateRangePreset === 'all') return { from: '', to: '' };
    const now = new Date();
    const todayStr = getDhakaDateStr(now);
    if (dateRangePreset === 'today') {
      return { from: todayStr, to: todayStr };
    }
    if (dateRangePreset === 'last_7') {
      const past7 = new Date(now.getTime() - 6 * 86400000);
      return { from: getDhakaDateStr(past7), to: todayStr };
    }
    if (dateRangePreset === 'last_30') {
      const past30 = new Date(now.getTime() - 29 * 86400000);
      return { from: getDhakaDateStr(past30), to: todayStr };
    }
    if (dateRangePreset === 'this_month') {
      return { from: `${todayStr.slice(0, 7)}-01`, to: todayStr };
    }
    if (dateRangePreset === 'custom') {
      return { from: customDateFrom, to: customDateTo };
    }
    return { from: '', to: '' };
  }, [dateRangePreset, customDateFrom, customDateTo]);

  const buildQueryParams = useCallback(
    (pageOverride?: number, pageSizeOverride?: number) => {
      const params = new URLSearchParams();
      params.set('page', String(pageOverride ?? currentPage));
      params.set('page_size', String(pageSizeOverride ?? pageSize));
      params.set('sort_order', sortOrder);
      if (selectedWarehouseId !== 'all') {
        params.set('warehouse_id', selectedWarehouseId);
      }
      if (reasonFilter !== 'all') {
        params.set('movement_reason', reasonFilter);
      }
      if (resolvedDateRange.from) {
        params.set('date_from', resolvedDateRange.from);
      }
      if (resolvedDateRange.to) {
        params.set('date_to', resolvedDateRange.to);
      }
      if (ledgerSearch.trim()) {
        params.set('search', ledgerSearch.trim());
      }
      return params;
    },
    [currentPage, pageSize, sortOrder, selectedWarehouseId, reasonFilter, resolvedDateRange, ledgerSearch]
  );

  const fetchHistory = useCallback(async () => {
    if (!selectedProductId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    try {
      const params = buildQueryParams();
      const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('mirage_session_token') : null);
      const headers: Record<string, string> = {};
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await apiFetch(`/api/reports/stock/${selectedProductId}/history?${params.toString()}`, { headers });
      if (!res.ok) {
        throw new Error(`Failed to load product stock history: HTTP ${res.status}`);
      }
      const data: ProductStockHistoryResponse = await res.json();
      setHistoryData(data);
    } catch (err: any) {
      setError(err.message || 'Error fetching history');
    } finally {
      setLoading(false);
    }
  }, [selectedProductId, buildQueryParams, sessionToken, currentUser]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  const handleProductChange = (id: string) => {
    setSelectedProductId(id);
    setCurrentPage(1);
    try {
      sessionStorage.setItem('stock_history_product_id', id);
    } catch {}
  };

  const handleWarehouseChange = (whId: string) => {
    setSelectedWarehouseId(whId);
    setCurrentPage(1);
    try {
      sessionStorage.setItem('stock_history_warehouse_id', whId);
    } catch {}
  };

  const filteredProducts = useMemo(() => {
    if (!productSearch.trim()) return products;
    const q = productSearch.toLowerCase();
    return products.filter(
      p =>
        p.display_name.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
    );
  }, [products, productSearch]);

  const productFromContext = products.find(p => p.id === selectedProductId);
  const selectedProduct = productFromContext || historyData?.product;
  const productName =
    productFromContext?.name ||
    historyData?.product?.name ||
    selectedProduct?.display_name ||
    '';
  const productBrand = selectedProduct?.brand || '';
  const productSize = productFromContext?.size_variant || historyData?.product?.size_variant || '';
  const productConc = productFromContext?.concentration || historyData?.product?.concentration || '';
  const variationLabel = [productSize, productConc].filter(Boolean).join(' - ');
  const topProductSummaryLine =
    [productName, productBrand, variationLabel].filter(Boolean).join(', ') ||
    selectedProduct?.display_name ||
    'Select a product';
  const cardProductSubline =
    [productBrand, variationLabel].filter(Boolean).join(' , ') ||
    selectedProduct?.display_name ||
    '';

  const summary = historyData?.summary;
  const movements = historyData?.movements || [];
  const total = historyData?.total || 0;
  const totalPages = historyData?.total_pages || 1;
  const isFromReports = activePath.startsWith('/reports');

  const hasActiveFilters =
    reasonFilter !== 'all' ||
    dateRangePreset !== 'all' ||
    ledgerSearch.trim() !== '';

  const resetFilters = () => {
    setReasonFilter('all');
    setDateRangePreset('all');
    setCustomDateFrom('');
    setCustomDateTo('');
    setLedgerSearch('');
    setCurrentPage(1);
  };

  const fetchAllFilteredMovements = async (): Promise<ProductStockHistoryMovement[]> => {
    if (!selectedProductId) return [];
    const token = sessionToken || (typeof localStorage !== 'undefined' ? localStorage.getItem('mirage_session_token') : null);
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const params = buildQueryParams(1, 100);
    const firstRes = await apiFetch(`/api/reports/stock/${selectedProductId}/history?${params.toString()}`, { headers });
    if (!firstRes.ok) return movements;
    const firstData: ProductStockHistoryResponse = await firstRes.json();
    let allRows: ProductStockHistoryMovement[] = [...firstData.movements];

    for (let p = 2; p <= firstData.total_pages; p++) {
      const nextParams = buildQueryParams(p, 100);
      const nextRes = await apiFetch(`/api/reports/stock/${selectedProductId}/history?${nextParams.toString()}`, { headers });
      if (!nextRes.ok) break;
      const nextData: ProductStockHistoryResponse = await nextRes.json();
      allRows = allRows.concat(nextData.movements);
    }
    return allRows;
  };

  const getExportColumnsAndRows = (rows: ProductStockHistoryMovement[]) => {
    const headers: string[] = [];
    if (visibleCols.type) headers.push('Type');
    if (visibleCols.quantity_delta) headers.push('Quantity change');
    if (visibleCols.new_quantity) headers.push('New Quantity');
    if (visibleCols.created_at) headers.push('Date');
    if (visibleCols.reference_number) headers.push('Reference No');
    if (visibleCols.party) headers.push('Customer/Supplier information');
    if (visibleCols.warehouse) headers.push('Warehouse');
    if (visibleCols.unit_cost && canViewCost) headers.push('Unit Cost (BDT)');
    if (visibleCols.notes) headers.push('Notes');

    const body = rows.map(m => {
      const row: (string | number)[] = [];
      if (visibleCols.type) row.push(formatTypeLabel(m.movement_reason, m.reason_label));
      if (visibleCols.quantity_delta) row.push(formatSignedDelta(m.quantity_delta));
      if (visibleCols.new_quantity) row.push(m.new_quantity.toFixed(2));
      if (visibleCols.created_at) row.push(formatHistoryDateTime(m.created_at));
      if (visibleCols.reference_number) row.push(m.reference_number || m.reference_id || '--');
      if (visibleCols.party) row.push(formatPartyDisplay(m));
      if (visibleCols.warehouse) row.push(m.warehouse_name || m.warehouse_id);
      if (visibleCols.unit_cost && canViewCost) row.push(m.unit_cost ?? 0);
      if (visibleCols.notes) row.push(m.notes || '--');
      return row;
    });

    return { headers, body };
  };

  const handleExportCsv = async () => {
    if (!selectedProductId) return;
    setExporting(true);
    try {
      const allRows = await fetchAllFilteredMovements();
      const { headers, body } = getExportColumnsAndRows(allRows);
      const csvEscape = (v: string | number | null | undefined) =>
        `"${String(v ?? '').replace(/"/g, '""')}"`;

      const csv = [headers.map(csvEscape).join(','), ...body.map(r => r.map(csvEscape).join(','))].join('\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `stock_history_${selectedProduct?.sku || selectedProductId}_${getDhakaDateStr(new Date())}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.warn('Export CSV failed', err);
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    if (!selectedProductId) return;
    setExporting(true);
    try {
      const allRows = await fetchAllFilteredMovements();
      const { headers, body } = getExportColumnsAndRows(allRows);
      const xmlEscape = (v: string | number) =>
        String(v ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      const headerXml = `<Row>${headers
        .map(h => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
        .join('')}</Row>`;
      const rowsXml = body
        .map(
          r =>
            `<Row>${r
              .map(cell => `<Cell><Data ss:Type="String">${xmlEscape(cell)}</Data></Cell>`)
              .join('')}</Row>`
        )
        .join('');

      const workbookXml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Header"><Font ss:Bold="1"/></Style>
 </Styles>
 <Worksheet ss:Name="Product Stock History">
  <Table>
   <Row><Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(`${productName} (${selectedProduct?.sku || ''})`)}</Data></Cell></Row>
   <Row><Cell><Data ss:Type="String">${xmlEscape(cardProductSubline)}</Data></Cell></Row>
   <Row/>
   ${headerXml}
   ${rowsXml}
  </Table>
 </Worksheet>
</Workbook>`;

      const blob = new Blob([workbookXml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `stock_history_${selectedProduct?.sku || selectedProductId}_${getDhakaDateStr(new Date())}.xls`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.warn('Export Excel failed', err);
    } finally {
      setExporting(false);
    }
  };

  const handleExportPdf = async () => {
    if (!selectedProductId) return;
    setExporting(true);
    try {
      const allRows = await fetchAllFilteredMovements();
      const { headers, body } = getExportColumnsAndRows(allRows);
      const doc = new jsPDF({ orientation: headers.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 32;
      let y = 36;

      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text('Product stock history', margin, y);
      y += 18;

      doc.setFontSize(11);
      doc.text(`${productName} (${selectedProduct?.sku || ''})`, margin, y);
      y += 14;
      doc.setFontSize(9);
      doc.setFont('helvetica', 'normal');
      doc.text(cardProductSubline, margin, y);
      y += 18;

      if (summary) {
        doc.setFont('helvetica', 'bold');
        doc.text(
          `Inflow: ${formatPC(summary.total_inflow)}   |   Outflow: ${formatPC(summary.total_outflow)}   |   Current stock: ${formatPC(summary.current_stock)}`,
          margin,
          y
        );
        y += 18;
      }

      const usableWidth = pageWidth - margin * 2;
      const colWidth = usableWidth / Math.max(1, headers.length);

      const drawHeader = () => {
        doc.setFillColor(241, 245, 249);
        doc.rect(margin, y - 10, usableWidth, 18, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        headers.forEach((h, i) => {
          doc.text(String(h).slice(0, 22), margin + i * colWidth + 4, y + 2);
        });
        y += 16;
      };

      drawHeader();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);

      for (const r of body) {
        if (y > pageHeight - 36) {
          doc.addPage();
          y = 36;
          drawHeader();
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(8);
        }
        r.forEach((cell, i) => {
          doc.text(String(cell ?? '').slice(0, 26), margin + i * colWidth + 4, y);
        });
        doc.setDrawColor(226, 232, 240);
        doc.line(margin, y + 4, pageWidth - margin, y + 4);
        y += 16;
      }

      doc.save(`stock_history_${selectedProduct?.sku || selectedProductId}_${getDhakaDateStr(new Date())}.pdf`);
    } catch (err) {
      console.warn('Export PDF failed', err);
    } finally {
      setExporting(false);
    }
  };

  const findMatchedOrder = (refNum?: string, rawRef?: string): Order | undefined => {
    const candidates = [refNum, rawRef].filter(Boolean).map(s => String(s).trim());
    return orders.find(o => candidates.includes(o.id) || candidates.includes(o.invoice_number));
  };

  const handleReferenceNavigate = (m: ProductStockHistoryMovement) => {
    const refStr = (m.reference_number || m.reference_id || '').trim();
    if (!refStr || refStr === '-' || refStr === '--') return;

    const matchedOrder = findMatchedOrder(m.reference_number, m.reference_id);
    if (matchedOrder) {
      setSelectedOrder(matchedOrder);
      return;
    }
    if (refStr.startsWith('PO-') || refStr.startsWith('PO2') || refStr.startsWith('PUR-') || refStr.startsWith('PR-')) {
      setActivePath('/purchasing/orders');
      return;
    }
    if (refStr.startsWith('TRF-')) {
      setActivePath('/inventory/transfer');
      return;
    }
    if (refStr.startsWith('RET-') || refStr.startsWith('RTO-')) {
      setActivePath('/orders/returns');
      return;
    }
    if (refStr.startsWith('CHK-') || refStr.startsWith('SA')) {
      setActivePath('/inventory/stock-check');
    }
  };

  const isReferenceClickable = (m: ProductStockHistoryMovement) => {
    if (findMatchedOrder(m.reference_number, m.reference_id)) return true;
    const refStr = (m.reference_number || m.reference_id || '').trim();
    return ['PO-', 'PO2', 'PUR-', 'PR-', 'TRF-', 'RET-', 'RTO-', 'CHK-', 'SA'].some(prefix => refStr.startsWith(prefix));
  };

  const visibleColCount =
    (visibleCols.type ? 1 : 0) +
    (visibleCols.quantity_delta ? 1 : 0) +
    (visibleCols.new_quantity ? 1 : 0) +
    (visibleCols.created_at ? 1 : 0) +
    (visibleCols.reference_number ? 1 : 0) +
    (visibleCols.party ? 1 : 0) +
    (visibleCols.warehouse ? 1 : 0) +
    (visibleCols.unit_cost && canViewCost ? 1 : 0) +
    (visibleCols.notes ? 1 : 0);

  const toggleColumn = (key: ColumnKey) => {
    setVisibleCols(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Page numbers window for pagination controls (Previous | 1 2 3 | Next)
  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, currentPage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }, [currentPage, totalPages]);

  const columnOptions: { key: ColumnKey; label: string; costGated?: boolean }[] = [
    { key: 'type', label: 'Type' },
    { key: 'quantity_delta', label: 'Quantity change' },
    { key: 'new_quantity', label: 'New Quantity' },
    { key: 'created_at', label: 'Date' },
    { key: 'reference_number', label: 'Reference No' },
    { key: 'party', label: 'Customer/Supplier information' },
    { key: 'warehouse', label: 'Warehouse' },
    { key: 'unit_cost', label: 'Unit Cost', costGated: true },
    { key: 'notes', label: 'Notes' },
  ];

  return (
    <div className="space-y-4 erp-page-workspace pb-8">
      {/* Page Title & Back/Refresh Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-[var(--text)] tracking-tight">
          Product stock history
        </h1>
        <div className="flex items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={() => {
              if (onBack) {
                onBack();
              } else if (isFromReports) {
                setActivePath('/reports/inventory-valuation');
              } else {
                setActivePath('/inventory/stock-report');
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            {isDrawer ? <X className="w-3.5 h-3.5" /> : <ArrowLeft className="w-3.5 h-3.5" />}
            {isDrawer ? 'Close' : isFromReports ? 'Inventory Sheet' : 'Stock Report'}
          </button>
          <button
            type="button"
            onClick={fetchHistory}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--card)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Card 1: Product & Business Location Selector */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-5 shadow-xs space-y-3">
        <div className="text-sm font-medium text-[#2b6cb0] dark:text-sky-400">
          {topProductSummaryLine}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Product Selector */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="stock-history-product-select"
                className="text-xs font-bold text-[var(--text)]"
              >
                Product:
              </label>
              <div className="relative w-44 print:hidden">
                <Search className="w-3 h-3 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  placeholder="Quick find SKU/name..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  className="w-full pl-6 pr-2 py-0.5 text-[11px] rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>
            </div>
            <select
              id="stock-history-product-select"
              aria-label="Product"
              value={selectedProductId}
              onChange={(e) => handleProductChange(e.target.value)}
              className="w-full text-xs bg-[var(--card)] border border-[var(--border)] text-[var(--text)] rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
            >
              {filteredProducts.length === 0 ? (
                <option value="">No products match &quot;{productSearch}&quot;</option>
              ) : (
                filteredProducts.map((p) => {
                  const pVar = [p.size_variant, p.concentration].filter(Boolean).join(' - ');
                  const label = `${p.name} - ${p.sku}${p.brand ? `, ${p.brand}` : ''}${pVar ? `, ${pVar}` : ''}`;
                  return (
                    <option key={p.id} value={p.id}>
                      {label}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {/* Business Location Selector */}
          <div className="space-y-1">
            <label
              htmlFor="stock-history-location-select"
              className="block text-xs font-bold text-[var(--text)]"
            >
              Business Location:
            </label>
            <select
              id="stock-history-location-select"
              aria-label="Business Location"
              value={selectedWarehouseId}
              onChange={(e) => handleWarehouseChange(e.target.value)}
              className="w-full text-xs bg-[var(--card)] border border-[var(--border)] text-[var(--text)] rounded px-3 py-2 focus:outline-none focus:ring-1 focus:ring-[var(--accent)] cursor-pointer"
            >
              <option value="all">All Locations (Consolidated)</option>
              <option value="wh_shop">Shop Floor (Showroom)</option>
              <option value="wh_main">Main / Back-store (2nd Floor)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Card 2: Product Detail Header, 3-Column Summary & Movement Ledger */}
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-lg p-5 shadow-xs space-y-5">
        {/* Product Heading */}
        <div>
          <h2 className="text-base font-medium text-[#2b6cb0] dark:text-sky-400">
            {productName} ({selectedProduct?.sku || '--'})
          </h2>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {cardProductSubline}
          </p>
        </div>

        {/* 3-Column Summary Breakdown (Quantities In / Quantities Out / Totals) */}
        {summary && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8 pb-4 border-b border-[var(--border)]">
            {/* Quantities In */}
            <div>
              <h3 className="text-xs font-bold text-[var(--text)] mb-2">Quantities In</h3>
              <div className="divide-y divide-[var(--border)]/60 text-xs">
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Total Purchase</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.total_purchase)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Opening Stock</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.opening_stock)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Total Sell Return</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.total_sell_return)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Stock Transfers (In)</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.stock_transfers_in)}</span>
                </div>
                {(summary.positive_adjustments || 0) > 0 && (
                  <div className="flex items-center justify-between py-1.5">
                    <span className="font-semibold text-[var(--text)]">Audit Adjustments (In)</span>
                    <span className="font-num text-[var(--text)]">{formatPC(summary.positive_adjustments)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Quantities Out */}
            <div>
              <h3 className="text-xs font-bold text-[var(--text)] mb-2">Quantities Out</h3>
              <div className="divide-y divide-[var(--border)]/60 text-xs">
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Total Sold</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.total_sold)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Total Stock Adjustment</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.total_stock_adjustment)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Total Purchase Return</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.total_purchase_return)}</span>
                </div>
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Stock Transfers (Out)</span>
                  <span className="font-num text-[var(--text)]">{formatPC(summary.stock_transfers_out)}</span>
                </div>
              </div>
            </div>

            {/* Totals */}
            <div>
              <h3 className="text-xs font-bold text-[var(--text)] mb-2">Totals</h3>
              <div className="divide-y divide-[var(--border)]/60 text-xs">
                <div className="flex items-center justify-between py-1.5">
                  <span className="font-semibold text-[var(--text)]">Current stock</span>
                  <span className="font-num font-semibold text-[var(--text)]">
                    {formatPC(summary.current_stock)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Toolbar Row: Show entries | Export CSV / Export Excel / Print / Column visibility / Export PDF | Filters */}
        <div className="space-y-2.5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Show N entries */}
            <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
              <span>Show</span>
              <select
                aria-label="Entries per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="bg-[var(--card)] border border-[var(--border)] rounded px-2 py-1 text-xs text-[var(--text)] cursor-pointer focus:outline-none"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <span>entries</span>
            </div>

            {/* DataTable-style Export & Visibility Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center rounded border border-[var(--border)] bg-[var(--surface-sunken)] divide-x divide-[var(--border)]">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={loading || exporting || movements.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Export CSV
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={loading || exporting || movements.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Export Excel
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                >
                  <Printer className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Print
                </button>
                <div className="relative" ref={columnMenuRef}>
                  <button
                    type="button"
                    onClick={() => setShowColumnMenu(prev => !prev)}
                    aria-expanded={showColumnMenu}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                  >
                    <Columns3 className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    Column visibility
                  </button>
                  {showColumnMenu && (
                    <div className="absolute right-0 mt-1 w-56 rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-lg z-40 py-1.5">
                      {columnOptions
                        .filter(col => !col.costGated || canViewCost)
                        .map(col => (
                          <button
                            key={col.key}
                            type="button"
                            onClick={() => toggleColumn(col.key)}
                            className="w-full flex items-center justify-between px-3 py-1.5 text-xs text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer text-left"
                          >
                            <span>{col.label}</span>
                            {visibleCols[col.key] && (
                              <Check className="w-3.5 h-3.5 text-[var(--accent)]" />
                            )}
                          </button>
                        ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  disabled={loading || exporting || movements.length === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                  Export PDF
                </button>
              </div>
            </div>

            {/* Filter Toggle & Quick Search */}
            <div className="flex items-center gap-2">
              <div className="relative w-44">
                <Search className="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => {
                    setLedgerSearch(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search ref, party..."
                  className="w-full pl-7 pr-2 py-1 text-xs rounded border border-[var(--border)] bg-[var(--surface-sunken)] text-[var(--text)] focus:outline-none focus:ring-1 focus:ring-[var(--accent)]"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowFiltersBar(prev => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border text-xs font-medium cursor-pointer transition-colors ${
                  showFiltersBar || hasActiveFilters
                    ? 'border-[var(--accent)] text-[var(--accent)] bg-[var(--accent)]/10'
                    : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Filters
              </button>
            </div>
          </div>

          {/* Expandable Filter Row (Transaction Type, Date Range, Sort Order) */}
          {(showFiltersBar || hasActiveFilters) && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border)]/70">
              <select
                aria-label="Transaction Type"
                value={reasonFilter}
                onChange={(e) => {
                  setReasonFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded px-2.5 py-1.5 text-[var(--text)] focus:outline-none cursor-pointer"
              >
                {TRANSACTION_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Date Range"
                value={dateRangePreset}
                onChange={(e) => {
                  setDateRangePreset(e.target.value);
                  setCurrentPage(1);
                }}
                className="text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded px-2.5 py-1.5 text-[var(--text)] focus:outline-none cursor-pointer"
              >
                <option value="all">All Dates</option>
                <option value="today">Today</option>
                <option value="last_7">Last 7 Days</option>
                <option value="last_30">Last 30 Days</option>
                <option value="this_month">This Month</option>
                <option value="custom">Custom Range</option>
              </select>

              {dateRangePreset === 'custom' && (
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    aria-label="Start Date"
                    value={customDateFrom}
                    onChange={(e) => {
                      setCustomDateFrom(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded px-2 py-1 text-[var(--text)] focus:outline-none"
                  />
                  <span className="text-xs text-[var(--text-muted)]">to</span>
                  <input
                    type="date"
                    aria-label="End Date"
                    value={customDateTo}
                    onChange={(e) => {
                      setCustomDateTo(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="text-xs bg-[var(--surface-sunken)] border border-[var(--border)] rounded px-2 py-1 text-[var(--text)] focus:outline-none"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'));
                  setCurrentPage(1);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface-sunken)] hover:bg-[var(--surface-hover)] text-xs font-medium text-[var(--text)] cursor-pointer whitespace-nowrap"
              >
                <ArrowUpDown className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs text-rose-600 hover:underline font-semibold px-2 py-1 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          )}
        </div>

        {/* Error Message */}
        {error && (
          <div className="p-3 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 rounded-lg text-xs font-semibold">
            {error}
          </div>
        )}

        {/* Ledger Table matching Reference Screenshot 2 */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[11px] font-bold text-[var(--text)]">
                {visibleCols.type && <th className="py-2.5 px-3 whitespace-nowrap">Type</th>}
                {visibleCols.quantity_delta && <th className="py-2.5 px-3 whitespace-nowrap">Quantity change</th>}
                {visibleCols.new_quantity && <th className="py-2.5 px-3 whitespace-nowrap">New Quantity</th>}
                {visibleCols.created_at && <th className="py-2.5 px-3 whitespace-nowrap">Date</th>}
                {visibleCols.reference_number && <th className="py-2.5 px-3 whitespace-nowrap">Reference No</th>}
                {visibleCols.party && <th className="py-2.5 px-3 whitespace-nowrap">Customer/Supplier information</th>}
                {visibleCols.warehouse && <th className="py-2.5 px-3 whitespace-nowrap">Warehouse</th>}
                {visibleCols.unit_cost && canViewCost && <th className="py-2.5 px-3 text-right whitespace-nowrap">Unit Cost</th>}
                {visibleCols.notes && <th className="py-2.5 px-3 whitespace-nowrap">Notes</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]/70">
              {loading ? (
                <tr>
                  <td colSpan={Math.max(1, visibleColCount)} className="py-12 text-center text-[var(--text-muted)]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <RefreshCw className="w-5 h-5 animate-spin text-[var(--accent)]" />
                      <span>Loading product stock history...</span>
                    </div>
                  </td>
                </tr>
              ) : movements.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, visibleColCount)} className="py-12 text-center text-[var(--text-muted)]">
                    No stock movements found matching the selected filters.
                  </td>
                </tr>
              ) : (
                movements.map((m) => {
                  const isPositive = m.quantity_delta > 0;
                  const isNegative = m.quantity_delta < 0;
                  const displayRef = m.reference_number || m.reference_id || '--';
                  const clickable = isReferenceClickable(m);
                  const partyText = formatPartyDisplay(m);

                  return (
                    <tr
                      key={m.id}
                      className="odd:bg-[var(--surface-sunken)]/40 even:bg-[var(--card)] hover:bg-[var(--surface-hover)] transition-colors"
                    >
                      {visibleCols.type && (
                        <td className="py-2 px-3 whitespace-nowrap text-[var(--text)]">
                          {formatTypeLabel(m.movement_reason, m.reason_label)}
                        </td>
                      )}

                      {visibleCols.quantity_delta && (
                        <td
                          className={`py-2 px-3 font-num font-medium whitespace-nowrap ${
                            isPositive
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isNegative
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {formatSignedDelta(m.quantity_delta)}
                        </td>
                      )}

                      {visibleCols.new_quantity && (
                        <td
                          className="py-2 px-3 font-num text-[var(--text)] whitespace-nowrap"
                          title={`Previous balance: ${m.previous_quantity.toFixed(2)}`}
                        >
                          {m.new_quantity.toFixed(2)}
                        </td>
                      )}

                      {visibleCols.created_at && (
                        <td className="py-2 px-3 font-num text-[var(--text)] whitespace-nowrap">
                          {formatHistoryDateTime(m.created_at)}
                        </td>
                      )}

                      {visibleCols.reference_number && (
                        <td className="py-2 px-3 font-num whitespace-nowrap">
                          {clickable ? (
                            <button
                              type="button"
                              onClick={() => handleReferenceNavigate(m)}
                              className="inline-flex items-center gap-1 text-[#2b6cb0] dark:text-sky-400 hover:underline cursor-pointer"
                              title="Open referenced record"
                            >
                              <span>{displayRef}</span>
                              <ExternalLink className="w-3 h-3 opacity-70" />
                            </button>
                          ) : (
                            <span className="text-[var(--text)]">{displayRef}</span>
                          )}
                        </td>
                      )}

                      {visibleCols.party && (
                        <td className="py-2 px-3 text-[var(--text)] whitespace-nowrap">
                          {partyText}
                        </td>
                      )}

                      {visibleCols.warehouse && (
                        <td className="py-2 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                          {m.warehouse_name || m.warehouse_id}
                        </td>
                      )}

                      {visibleCols.unit_cost && canViewCost && (
                        <td className="py-2 px-3 text-right font-num text-[var(--text-secondary)] whitespace-nowrap">
                          {m.unit_cost !== null ? `৳${m.unit_cost.toLocaleString()}` : '--'}
                        </td>
                      )}

                      {visibleCols.notes && (
                        <td className="py-2 px-3 text-[var(--text-muted)] max-w-xs truncate" title={m.notes || ''}>
                          {m.notes || '--'}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Pagination Row */}
        <div className="pt-3 border-t border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="text-[var(--text-secondary)] font-num">
            Showing {total > 0 ? (currentPage - 1) * pageSize + 1 : 0} to {Math.min(currentPage * pageSize, total)} of {total} entries
          </div>

          <div className="inline-flex items-center border border-[var(--border)] rounded overflow-hidden divide-x divide-[var(--border)] print:hidden">
            <button
              type="button"
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage <= 1 || loading}
              className="px-3 py-1.5 bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Previous
            </button>

            {pageNumbers.map(num => (
              <button
                key={num}
                type="button"
                onClick={() => setCurrentPage(num)}
                className={`px-3 py-1.5 font-num font-semibold cursor-pointer transition-colors ${
                  num === currentPage
                    ? 'bg-[#2b6cb0] text-white'
                    : 'bg-[var(--card)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                {num}
              </button>
            ))}

            <button
              type="button"
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || loading}
              className="px-3 py-1.5 bg-[var(--card)] text-[var(--text-secondary)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Referenced Order Workspace Modal */}
      {selectedOrder && (
        <OrderWorkspaceModal
          order={selectedOrder}
          onClose={() => setSelectedOrder(null)}
        />
      )}
    </div>
  );
};
