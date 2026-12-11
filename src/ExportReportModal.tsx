import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  downloadPagesAsPdf,
  exportTableToExcel,
  paginateReportRows,
  type ExcelTableExportPayload,
  type ReportHeaderMetric,
  type PageOrientation,
  type PaperSize,
} from "./exportDocuments";

export interface ExportColumn<Row> {
  key: string;
  label: string;
  width?: number;
  value: (row: Row) => string | number | null | undefined;
}

interface ExportReportButtonProps<Row> {
  title: string;
  columns: readonly ExportColumn<Row>[];
  rows: readonly Row[];
  filenameBase?: string;
  companyName?: string;
  headerSubtitle?: string;
  headerDate?: string | null;
  headerMetrics?: readonly ReportHeaderMetric[];
  multiplier?: string | null;
  maxRowsPerPage?: number;
  largeCenteredTable?: boolean;
  defaultOrientation?: PageOrientation;
  defaultPaperSize?: PaperSize;
  buttonLabel?: string;
  iconOnly?: boolean;
  iconType?: "download" | "printer";
  disabled?: boolean;
}

interface ExportReportModalProps<Row> extends ExportReportButtonProps<Row> {
  isOpen: boolean;
  onClose: () => void;
}

function getPrintPortal(): HTMLElement {
  let portal = document.getElementById("app-print-portal");
  if (!portal) {
    portal = document.createElement("div");
    portal.id = "app-print-portal";
    document.body.appendChild(portal);
  }
  return portal;
}

function cellText(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  return typeof value === "number" ? new Intl.NumberFormat("fa-IR").format(value) : String(value);
}

function ExportReportModal<Row>({
  isOpen,
  onClose,
  title,
  columns,
  rows,
  filenameBase,
  companyName = "سامانه کارداد",
  headerSubtitle,
  headerDate,
  headerMetrics,
  multiplier = null,
  maxRowsPerPage,
  largeCenteredTable = false,
  defaultOrientation = "portrait",
  defaultPaperSize = "A4",
}: ExportReportModalProps<Row>) {
  const [orientation, setOrientation] = useState<PageOrientation>(defaultOrientation);
  const [paperSize, setPaperSize] = useState<PaperSize>(defaultPaperSize);
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => columns.map((column) => column.key));
  const [isCreatingExcel, setIsCreatingExcel] = useState(false);
  const [isCreatingPdf, setIsCreatingPdf] = useState(false);
  const [error, setError] = useState("");
  const [portalContainer, setPortalContainer] = useState<HTMLElement | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const generatedId = useId();

  useEffect(() => {
    if (!isOpen) return;
    setOrientation(defaultOrientation);
    setPaperSize(defaultPaperSize);
    setSelectedKeys(columns.map((column) => column.key));
    setError("");
    setPortalContainer(getPrintPortal());
    document.body.classList.add("print-portal-active");
    return () => {
      document.body.classList.remove("print-portal-active");
    };
  }, [isOpen, defaultOrientation, defaultPaperSize]);

  const visibleColumns = useMemo(
    () => columns.filter((column) => selectedKeys.includes(column.key)),
    [columns, selectedKeys],
  );
  const pageRows = useMemo(
    () => paginateReportRows(rows, visibleColumns, orientation, paperSize, {
      maxRowsPerPage,
      fontSize: largeCenteredTable ? 14 : 10,
    }),
    [rows, visibleColumns, orientation, paperSize, maxRowsPerPage, largeCenteredTable],
  );
  const pageWidth = paperSize === "A5"
    ? (orientation === "portrait" ? 559 : 794)
    : (orientation === "portrait" ? 794 : 1123);
  const pageHeight = paperSize === "A5"
    ? (orientation === "portrait" ? 794 : 559)
    : (orientation === "portrait" ? 1123 : 794);

  function toggleColumn(key: string) {
    setSelectedKeys((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }

  async function handleExcel() {
    if (visibleColumns.length === 0 || isCreatingExcel) return;
    setIsCreatingExcel(true);
    setError("");
    try {
      const payload: ExcelTableExportPayload = {
        title,
        companyName,
        headerSubtitle,
        headerDate,
        headerMetrics,
        multiplier,
        maxRowsPerPage,
        largeCenteredTable,
        paperSize,
        filenameBase: filenameBase || title,
        sheetName: title,
        orientation,
        headers: visibleColumns.map((column) => column.label),
        columnWidths: visibleColumns.map((column) => column.width || 18),
        rows: rows.map((row) => visibleColumns.map((column) => column.value(row))),
      };
      await exportTableToExcel(payload);
    } catch {
      setError("ساخت فایل اکسل انجام نشد. دوباره تلاش کنید.");
    } finally {
      setIsCreatingExcel(false);
    }
  }

  async function handlePdf() {
    if (visibleColumns.length === 0 || isCreatingPdf) return;
    const pageElements = Array.from(
      previewRef.current?.querySelectorAll<HTMLElement>("[data-report-page]") || [],
    );
    setIsCreatingPdf(true);
    setError("");
    try {
      await downloadPagesAsPdf(pageElements, filenameBase || title, orientation, paperSize);
    } catch {
      setError("ساخت PDF انجام نشد. چاپ مستقیم همچنان در دسترس است.");
    } finally {
      setIsCreatingPdf(false);
    }
  }

  if (!isOpen) return null;

  const paperPages = pageRows.map((page, pageIndex) => (
    <article
      className={largeCenteredTable ? "report-print-page report-print-page-large-centered" : "report-print-page"}
      data-report-page="true"
      data-orientation={orientation}
      data-paper-size={paperSize}
      key={"page-" + pageIndex}
      style={{ width: pageWidth + "px", height: pageHeight + "px" }}
      dir="rtl"
    >
      <header className="report-page-header">
        <strong>{companyName}</strong>
        <h1>{title}</h1>
        {headerDate
          ? <p className="report-page-subtitle report-page-subtitle-centered">{headerDate}</p>
          : headerSubtitle && <p className="report-page-subtitle">{headerSubtitle}</p>}
        {headerMetrics && headerMetrics.length > 0 ? (
          <div className="report-page-metrics">
            {headerMetrics.map((metric) => (
              <div className="report-page-metric" key={metric.label}>
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
              </div>
            ))}
          </div>
        ) : (
          <div className="report-page-meta">
            <span>ضریب: {multiplier?.trim() || "—"}</span>
          </div>
        )}
      </header>

      {visibleColumns.length > 0 ? (
        <table className={largeCenteredTable ? "report-page-table report-page-table-large-centered" : "report-page-table"}>
          <colgroup>
            {visibleColumns.map((column) => (
              <col key={column.key} style={{ width: ((column.width || 18) / visibleColumns.reduce((sum, item) => sum + (item.width || 18), 0) * 100) + "%" }} />
            ))}
          </colgroup>
          <thead>
            <tr>{visibleColumns.map((column) => <th key={column.key}>{column.label}</th>)}</tr>
          </thead>
          <tbody>
            {page.map((row, rowIndex) => (
              <tr key={"row-" + pageIndex + "-" + rowIndex}>
                {visibleColumns.map((column) => <td key={column.key}>{cellText(column.value(row))}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="report-no-columns">برای تهیه خروجی، دست‌کم یک ستون را انتخاب کنید.</p>
      )}

      <footer className="report-page-footer">
        <span>{title}</span>
        <span>صفحه {new Intl.NumberFormat("fa-IR").format(pageIndex + 1)} از {new Intl.NumberFormat("fa-IR").format(pageRows.length)}</span>
      </footer>
    </article>
  ));

  return (
    <>
      <style>{ "@media print { @page { size: " + paperSize + " " + orientation + "; margin: 0; } }" }</style>
      <div className="export-modal-backdrop" role="presentation">
        <section className="export-modal" role="dialog" aria-modal="true" aria-labelledby={generatedId + "-title"} dir="rtl">
          <header className="export-modal-header">
            <div>
              <span className="export-modal-kicker">خروجی و چاپ</span>
              <h2 id={generatedId + "-title"}>{title}</h2>
            </div>
            <button type="button" className="export-close-button" onClick={onClose} aria-label="بستن">×</button>
          </header>

          <div className="export-modal-controls">
            <section className="export-control-section">
              <div className="export-paper-settings">
                <div className="export-control-row">
                  <strong>اندازه کاغذ</strong>
                  <div className="export-orientation-toggle">
                    <button type="button" aria-pressed={paperSize === "A4"} className={paperSize === "A4" ? "selected" : ""} onClick={() => setPaperSize("A4")}>A4</button>
                    <button type="button" aria-pressed={paperSize === "A5"} className={paperSize === "A5" ? "selected" : ""} onClick={() => setPaperSize("A5")}>A5</button>
                  </div>
                </div>
                <div className="export-control-row">
                  <strong>جهت کاغذ</strong>
                  <div className="export-orientation-toggle">
                    <button type="button" aria-pressed={orientation === "portrait"} className={orientation === "portrait" ? "selected" : ""} onClick={() => setOrientation("portrait")}>عمودی</button>
                    <button type="button" aria-pressed={orientation === "landscape"} className={orientation === "landscape" ? "selected" : ""} onClick={() => setOrientation("landscape")}>افقی</button>
                  </div>
                </div>
              </div>
            </section>

            <section className="export-control-section">
              <div className="export-control-heading">
                <strong>ستون‌های خروجی</strong>
                <span>{new Intl.NumberFormat("fa-IR").format(visibleColumns.length)} از {new Intl.NumberFormat("fa-IR").format(columns.length)} ستون</span>
              </div>
              <div className="export-column-actions">
                <button type="button" onClick={() => setSelectedKeys(columns.map((column) => column.key))}>انتخاب همه</button>
                <button type="button" onClick={() => setSelectedKeys([])}>پاک کردن انتخاب</button>
              </div>
              <div className="export-column-grid">
                {columns.map((column) => (
                  <label className="export-column-option" key={column.key}>
                    <input
                      type="checkbox"
                      checked={selectedKeys.includes(column.key)}
                      onChange={() => toggleColumn(column.key)}
                    />
                    <span>{column.label}</span>
                  </label>
                ))}
              </div>
            </section>
          </div>

          {error && <p className="export-modal-error" role="alert">{error}</p>}
          <div className="export-preview-heading">
            <strong>پیش‌نمایش برگه‌ها</strong>
            <span>{new Intl.NumberFormat("fa-IR").format(pageRows.length)} صفحه · {new Intl.NumberFormat("fa-IR").format(rows.length)} رکورد</span>
          </div>
          <div className="export-preview-scroll" ref={previewRef}>{paperPages}</div>

          <footer className="export-modal-footer">
            <button type="button" className="export-secondary-button" onClick={onClose}>انصراف</button>
            <div className="export-primary-actions">
              <button type="button" className="export-excel-button" onClick={() => void handleExcel()} disabled={visibleColumns.length === 0 || isCreatingExcel}>
                {isCreatingExcel ? "در حال ساخت اکسل..." : "⇩ خروجی اکسل"}
              </button>
              <button type="button" className="export-pdf-button" onClick={() => void handlePdf()} disabled={visibleColumns.length === 0 || isCreatingPdf}>
                {isCreatingPdf ? "در حال ساخت PDF..." : "⇩ دانلود PDF"}
              </button>
              <button type="button" className="export-print-button" onClick={() => window.print()} disabled={visibleColumns.length === 0}>چاپ سند</button>
            </div>
          </footer>
        </section>
      </div>
      {portalContainer && createPortal(paperPages, portalContainer)}
    </>
  );
}

function ExportTriggerIcon({ type }: { type: "download" | "printer" }) {
  return type === "printer" ? (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M7 8V3h10v5M7 17H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <path d="M7 14h10v7H7zM17 11h.01" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4" />
    </svg>
  );
}

export function ExportReportButton<Row>(props: ExportReportButtonProps<Row>) {
  const [isOpen, setIsOpen] = useState(false);
  const accessibleLabel = props.buttonLabel || "خروجی گزارش";
  const isIconOnly = props.iconOnly ?? false;
  const iconType = props.iconType || "download";
  return (
    <>
      <button
        type="button"
        className={isIconOnly ? "export-report-trigger export-report-trigger-icon" : "export-report-trigger"}
        onClick={() => setIsOpen(true)}
        aria-label={isIconOnly ? accessibleLabel : undefined}
        title={accessibleLabel}
        disabled={props.disabled ?? props.rows.length === 0}
      >
        <ExportTriggerIcon type={iconType} />
        {!isIconOnly && accessibleLabel}
      </button>
      <ExportReportModal {...props} isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
