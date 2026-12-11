import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  downloadPagesAsPdf,
  exportTableToExcel,
  paginateReportRows,
  type ExcelTableExportPayload,
  type PageOrientation,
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
  defaultOrientation?: PageOrientation;
  buttonLabel?: string;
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
  defaultOrientation = "portrait",
}: ExportReportModalProps<Row>) {
  const [orientation, setOrientation] = useState<PageOrientation>(defaultOrientation);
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
    setSelectedKeys(columns.map((column) => column.key));
    setError("");
    setPortalContainer(getPrintPortal());
    document.body.classList.add("print-portal-active");
    return () => {
      document.body.classList.remove("print-portal-active");
    };
  }, [isOpen, defaultOrientation]);

  const visibleColumns = useMemo(
    () => columns.filter((column) => selectedKeys.includes(column.key)),
    [columns, selectedKeys],
  );
  const pageRows = useMemo(
    () => paginateReportRows(rows, visibleColumns, orientation),
    [rows, visibleColumns, orientation],
  );
  const timestamp = useMemo(
    () => new Intl.DateTimeFormat("fa-IR-u-ca-persian-nu-arabext", {
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran",
    }).format(new Date()),
    [isOpen],
  );
  const pageWidth = orientation === "portrait" ? 794 : 1123;
  const pageHeight = orientation === "portrait" ? 1123 : 794;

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
      await downloadPagesAsPdf(pageElements, filenameBase || title, orientation);
    } catch {
      setError("ساخت PDF انجام نشد. چاپ مستقیم همچنان در دسترس است.");
    } finally {
      setIsCreatingPdf(false);
    }
  }

  if (!isOpen) return null;

  const paperPages = pageRows.map((page, pageIndex) => (
    <article
      className="report-print-page"
      data-report-page="true"
      data-orientation={orientation}
      key={"page-" + pageIndex}
      style={{ width: pageWidth + "px", height: pageHeight + "px" }}
      dir="rtl"
    >
      <header className="report-page-header">
        <strong>{companyName}</strong>
        <h1>{title}</h1>
        <div className="report-page-meta">
          <span>زمان تهیه: {timestamp}</span>
          <span>تعداد رکوردها: {new Intl.NumberFormat("fa-IR").format(rows.length)}</span>
        </div>
      </header>

      {visibleColumns.length > 0 ? (
        <table className="report-page-table">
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
      <style>{ "@media print { @page { size: A4 " + orientation + "; margin: 0; } }" }</style>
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
              <div className="export-control-heading">
                <strong>جهت کاغذ A4</strong>
                <div className="export-orientation-toggle">
                  <button type="button" aria-pressed={orientation === "portrait"} className={orientation === "portrait" ? "selected" : ""} onClick={() => setOrientation("portrait")}>عمودی</button>
                  <button type="button" aria-pressed={orientation === "landscape"} className={orientation === "landscape" ? "selected" : ""} onClick={() => setOrientation("landscape")}>افقی</button>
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

export function ExportReportButton<Row>(props: ExportReportButtonProps<Row>) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="export-report-trigger"
        onClick={() => setIsOpen(true)}
        disabled={props.disabled ?? props.rows.length === 0}
      >
        <span aria-hidden="true">⇩</span>
        {props.buttonLabel || "خروجی گزارش"}
      </button>
      <ExportReportModal {...props} isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
