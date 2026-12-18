import React, { useState, useRef, useEffect } from 'react';
import { X, Upload, FileSpreadsheet, Download, Check, AlertCircle } from 'lucide-react';
import { MaterialDropdown } from '../common/MaterialDropdown';
import { Lead, User } from '../../types';
import { csvContactRestrictions, parseLeadCsv } from '../../utils/leadImport';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { api } from '../../services/api';

export const ALLOWED_LEAD_SOURCES = [
  'Website',
  'WhatsApp',
  'Facebook',
  'Google Ads',
  'IndiaMART',
  'Manual',
] as const;

export function normalizeImportSource(raw?: string): { source: Lead['source']; defaulted: boolean } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    return { source: 'Manual', defaulted: false };
  }
  const matched = ALLOWED_LEAD_SOURCES.find((allowed) => allowed.toLowerCase() === trimmed.toLowerCase());
  if (matched) {
    return { source: matched, defaulted: false };
  }
  return { source: 'Manual', defaulted: true };
}

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete?: (leads: Partial<Lead>[]) => void;
  users?: User[];
}
export const BulkImportModal: React.FC<BulkImportModalProps> = ({
  isOpen,
  onClose,
  onImportComplete,
  users
}) => {
  const [csvText, setCsvText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const [csvRows, setCsvRows] = useState<string[][]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [jobStatus, setJobStatus] = useState<string | null>(null);
  const [jobSummary, setJobSummary] = useState<{ importedCount: number; skippedCount: number; failedCount: number } | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearPoll = () => {
    if (pollIntervalRef.current) {
      clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      clearPoll();
    }
    return () => clearPoll();
  }, [isOpen]);

  // Column mapping states
  const [nameCol, setNameCol] = useState('name');
  const [phoneCol, setPhoneCol] = useState('phone');
  const [sourceCol, setSourceCol] = useState('source');
  const [notesCol, setNotesCol] = useState('notes');
  const [valueCol, setValueCol] = useState('value');
  const [industryCol, setIndustryCol] = useState('industry');

  const modalRef = useModalFocusTrap(isOpen, onClose);

  if (!isOpen) return null;

  const sampleCsv = `name,phone,source,notes,value,industry
Abhishek Saxena,+91 98765 43210,IndiaMART,Interested in 50L SME loan for manufacturing machinery,5000000,Lending
Kavita Raman,+91 98111 22334,WhatsApp,Wants MBA executive weekend batch fee schedule,250000,Education
Manish Choudhary,+91 99222 33445,Website,Looking for ready-to-move 2BHK in Bangalore East,7500000,Real Estate
Bhavna Mehra,+91 98444 55667,Google Ads,Health insurance plan for senior citizen parents,65000,Insurance`;

  const handleDownloadSample = () => {
    const blob = new Blob([sampleCsv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', 'dialpulse_sample_leads_india.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleLoadSample = () => {
    setCsvText(sampleCsv);
    parseCsv(sampleCsv);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const text = evt.target?.result as string;
      setCsvText(text);
      parseCsv(text);
    };
    reader.readAsText(file);
  };

  const parseCsv = (text: string) => {
    setError('');
    let rawHeaders: string[], rows: string[][];
    try {
      [rawHeaders, ...rows] = parseLeadCsv(text);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid CSV.');
      setHeaders([]);
      setCsvRows([]);
      return;
    }
    setHeaders(rawHeaders);
    setCsvRows(rows);

    // Auto-detect mappings
    const lowerHeaders = rawHeaders.map(h => h.toLowerCase());
    const findMatch = (keys: string[]) => {
      const idx = lowerHeaders.findIndex(h => keys.some(k => h.includes(k)));
      return idx !== -1 ? rawHeaders[idx] : '';
    };

    setNameCol(findMatch(['name', 'lead', 'customer', 'contact']));
    setPhoneCol(findMatch(['phone', 'mobile', 'tel', 'whatsapp', 'number']));
    setSourceCol(findMatch(['source', 'channel', 'origin', 'platform']));
    setNotesCol(findMatch(['note', 'remark', 'requirement', 'desc']));
    setValueCol(findMatch(['val', 'amount', 'budget', 'price']));
    setIndustryCol(findMatch(['industry', 'sector', 'company', 'vertical']));

  };

  const previewRows = csvRows.slice(0, 5).map(values => Object.fromEntries(headers.map((key, i) => [key, values[i]])));
  const previewSourceIdx = headers.indexOf(sourceCol);
  const unrecognizedSources = previewSourceIdx >= 0
    ? Array.from(
        new Set(
          csvRows
            .map((cells) => (cells[previewSourceIdx] ?? '').trim())
            .filter((raw) => raw.length > 0 && normalizeImportSource(raw).defaulted)
        )
      )
    : [];

  const handleExecuteImport = async () => {
    if (!csvText) {
      setError('Please upload or paste CSV data first');
      return;
    }

    const nameIdx = headers.indexOf(nameCol);
    const phoneIdx = headers.indexOf(phoneCol);
    if (nameIdx < 0 || phoneIdx < 0 || nameIdx === phoneIdx) {
      setError('Select separate name and phone columns.');
      return;
    }
    const sourceIdx = headers.indexOf(sourceCol);
    const notesIdx = headers.indexOf(notesCol);
    const valueIdx = headers.indexOf(valueCol);
    const industryIdx = headers.indexOf(industryCol);
    const leadsToImport: Partial<Lead>[] = [];

    for (const [index, cells] of csvRows.entries()) {
      try {
        const value = valueIdx >= 0 ? cells[valueIdx] : '';
        if (value && (!/^\d+(?:\.\d+)?$/.test(value) || Number(value) > 1e12)) {
          throw new Error('Deal value must be a non-negative number up to 1 trillion.');
        }
        const rawSource = sourceIdx >= 0 ? cells[sourceIdx] : undefined;
        const { source } = normalizeImportSource(rawSource);
        const industry = industryIdx >= 0 ? (cells[industryIdx]?.trim() || undefined) : undefined;
        leadsToImport.push({
          name: cells[nameIdx],
          phone: cells[phoneIdx],
          source,
          notes: notesIdx >= 0 ? cells[notesIdx] : undefined,
          value: value ? Number(value) : undefined,
          industry,
          ...csvContactRestrictions(headers, cells)
        });
      } catch (err) {
        setError(`Row ${index + 2}: ${err instanceof Error ? err.message : 'Invalid lead data.'}`);
        return;
      }
    }

    if (leadsToImport.length === 0) {
      setError('No valid lead rows found in CSV');
      return;
    }

    setIsProcessing(true);
    setError('');
    setJobSummary(null);
    clearPoll();
    try {
      const res = await api.importLeads(leadsToImport);

      if (!res || !res.jobId) {
        throw new Error('Server did not return a valid background import job ID.');
      }

      setJobId(res.jobId);
      setJobStatus('QUEUED');

      pollIntervalRef.current = setInterval(async () => {
        try {
          const jobData = await api.getJob(res.jobId);
          setJobStatus(jobData.status);
          if (jobData.status === 'COMPLETED') {
            clearPoll();
            setIsProcessing(false);
            const result = jobData.resultMetadata || {};
            setJobSummary({
              importedCount: result.importedCount ?? 0,
              skippedCount: result.skippedCount ?? 0,
              failedCount: result.failedCount ?? 0
            });
            if (onImportComplete) {
              onImportComplete(leadsToImport);
            }
          } else if (jobData.status === 'FAILED') {
            clearPoll();
            setIsProcessing(false);
            setError(jobData.errorDetails?.message || 'Import job failed on server.');
          }
        } catch (pollErr: any) {
          clearPoll();
          setIsProcessing(false);
          setError(pollErr?.message || 'Failed to poll import job status.');
        }
      }, 1500);
    } catch (err: any) {
      setError(err?.message || 'Import failed. Please ensure the background job queue is available.');
      setIsProcessing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
      <div
        id="modal-bulk-import"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-bulk-import-title"
        className="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[90dvh] outline-none"
        tabIndex={-1}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#1E293B] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#00695C] flex items-center justify-center text-white shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id="modal-bulk-import-title" className="text-base font-bold truncate">Bulk CSV Lead Importer</h2>
              <p className="text-xs text-slate-300 truncate">Optional isOptedOut and isPaused30Days columns accept true or false.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bulk import dialog"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-4 rounded-xl bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 border border-rose-200 dark:border-rose-900 flex items-start space-x-3 text-sm">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold mb-1">Import Error</p>
                <p>{error}</p>
              </div>
            </div>
          )}
          
          {jobId && !jobSummary && (
            <div className="p-4 rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-900 flex items-center space-x-3 text-sm">
              {isProcessing && <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />}
              <div>
                <p className="font-bold mb-0">Background Import Job ({jobId})</p>
                <p>Status: {jobStatus || 'Unknown'}</p>
              </div>
            </div>
          )}

          {jobSummary && (
            <div className="p-4 rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 text-xs space-y-1">
              <p className="font-bold text-sm">Import Complete</p>
              <p>
                Imported: <strong>{jobSummary.importedCount}</strong> • Skipped duplicates: <strong>{jobSummary.skippedCount}</strong> • Failed rows: <strong>{jobSummary.failedCount}</strong>
              </p>
            </div>
          )}
          {/* Quick sample buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-teal-50/50 dark:bg-teal-950/30 border border-teal-200/60 dark:border-teal-900/60">
            <div className="text-xs text-teal-900 dark:text-teal-200">
              <span className="font-bold">Need a template?</span> We have prepared a sample Indian SMB leads sheet.
            </div>
            <div className="flex items-center space-x-2">
              <button
                type="button"
                onClick={handleLoadSample}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-700 hover:bg-teal-100 dark:hover:bg-teal-900/50"
              >
                Load Sample Data
              </button>
              <button
                type="button"
                onClick={handleDownloadSample}
                className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#00695C] text-white hover:bg-[#255e4e] flex items-center space-x-1"
              >
                <Download className="w-3 h-3" />
                <span>Download .CSV</span>
              </button>
            </div>
          </div>

          {/* File Upload & Paste input */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              Upload CSV File or Paste Raw CSV Text
            </label>
            <div className="flex items-center space-x-3 mb-2">
              <label className="cursor-pointer px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 flex items-center space-x-2">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>Choose .CSV File</span>
                <input
                  type="file"
                  accept=".csv"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              <span className="text-xs text-slate-400">or paste directly below:</span>
            </div>

            <textarea
              rows={4}
              id="textarea-csv-data"
              placeholder="name,phone,source,notes,value&#10;Vikram Malhotra,+91 98201 12345,IndiaMART,Gurgaon 3BHK query,25000000"
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                parseCsv(e.target.value);
              }}
              className="w-full p-3 font-mono text-base sm:text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
            />
          </div>

          {/* Column Mapping Selectors */}
          {headers.length > 0 && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3">
                Map CSV Columns to Lead Fields
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Customer Name *
                  </label>
                  <MaterialDropdown
                    value={nameCol}
                    onChange={(val) => setNameCol(val)}
                    variant="form"
                    options={headers.map(h => ({ value: h, label: h }))}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Phone / Mobile *
                  </label>
                  <MaterialDropdown
                    value={phoneCol}
                    onChange={(val) => setPhoneCol(val)}
                    variant="form"
                    options={headers.map(h => ({ value: h, label: h }))}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Lead Source
                  </label>
                  <MaterialDropdown
                    value={sourceCol}
                    onChange={(val) => setSourceCol(val)}
                    variant="form"
                    options={headers.map(h => ({ value: h, label: h }))}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Notes / Requirements
                  </label>
                  <MaterialDropdown
                    value={notesCol}
                    onChange={(val) => setNotesCol(val)}
                    variant="form"
                    options={headers.map(h => ({ value: h, label: h }))}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Deal Value (₹)
                  </label>
                  <MaterialDropdown
                    value={valueCol}
                    onChange={(val) => setValueCol(val)}
                    variant="form"
                    options={headers.map(h => ({ value: h, label: h }))}
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Industry / Sector
                  </label>
                  <MaterialDropdown
                    value={industryCol}
                    onChange={(val) => setIndustryCol(val)}
                    variant="form"
                    options={[{ value: '', label: '— Not mapped —' }, ...headers.map(h => ({ value: h, label: h }))]}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Preview rows table */}
          {previewRows.length > 0 && (
            <div className="space-y-2">
              {unrecognizedSources.length > 0 && (
                <div
                  role="status"
                  className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span>
                    Unrecognized source value{unrecognizedSources.length > 1 ? 's' : ''} ({unrecognizedSources.slice(0, 4).join(', ')}
                    {unrecognizedSources.length > 4 ? ` +${unrecognizedSources.length - 4} more` : ''}) will be imported as <strong>Manual</strong>.
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Data Preview (First {previewRows.length} Rows)
                </span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                  Ready to map & import
                </span>
              </div>
              <div
                tabIndex={0}
                role="region"
                aria-label="CSV import preview table"
                className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
              >
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="p-2.5">Name ({nameCol})</th>
                      <th className="p-2.5">Phone ({phoneCol})</th>
                      <th className="p-2.5">Source ({sourceCol || 'Manual'})</th>
                      {industryCol && <th className="p-2.5">Industry ({industryCol})</th>}
                      <th className="p-2.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-800 dark:text-slate-200 font-normal">
                    {previewRows.map((r, i) => {
                      const rawSource = sourceCol ? r[sourceCol] : '';
                      const normalized = normalizeImportSource(rawSource);
                      return (
                        <tr key={i} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="p-2.5 font-medium">{r[nameCol]}</td>
                          <td className="p-2.5 font-mono text-slate-600 dark:text-slate-400">{r[phoneCol]}</td>
                          <td className="p-2.5">
                            <span>{normalized.source}</span>
                            {normalized.defaulted && (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-200 text-[10px] font-semibold">
                                was "{rawSource}"
                              </span>
                            )}
                          </td>
                          {industryCol && <td className="p-2.5 text-slate-600 dark:text-slate-300">{r[industryCol] || '-'}</td>}
                          <td className="p-2.5 text-slate-500 truncate max-w-xs">{r[notesCol] || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 transition-colors"
          >
            Cancel
          </button>
          <button
            id="btn-confirm-import"
            type="button"
            onClick={handleExecuteImport}
            disabled={isProcessing || !csvRows.length}
            className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#00695C] hover:bg-[#255e4e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-50 transition-all flex items-center space-x-1.5 shadow-xs"
          >
            <Check className="w-4 h-4" />
            <span>{isProcessing ? 'Importing Leads...' : 'Import Leads to Pipeline'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
