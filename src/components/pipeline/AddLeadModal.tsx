import React, { useState, useEffect } from 'react';
import { X, UserPlus, Phone, User, Tag, FileText, Briefcase, IndianRupee, Mail, Layers } from 'lucide-react';
import { MaterialDropdown } from '../common/MaterialDropdown';
import { Lead, LeadSource, User as UserType, CustomField, PipelineStageConfig } from '../../types';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { useAuth, usePolicy } from '../../context/AuthContext';

interface AddLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (lead: Partial<Lead>) => Promise<void>;
  users: UserType[];
  pipelineStages?: PipelineStageConfig[];
  customFields?: CustomField[];
}

export const AddLeadModal: React.FC<AddLeadModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  users,
  pipelineStages = [],
  customFields = []
}) => {
  const { currentUser } = useAuth();
  const { can } = usePolicy();
  const canAssignOthers = can('leads:reassign');

  const stageOptions = pipelineStages.length > 0
    ? pipelineStages.map((s) => ({ value: s.id, label: s.title }))
    : [
        { value: 'New', label: 'New' },
        { value: 'Contacted', label: 'Contacted' },
        { value: 'Follow-up', label: 'Follow-up' },
        { value: 'Negotiation', label: 'Negotiation' },
        { value: 'Won', label: 'Won' },
        { value: 'Lost', label: 'Lost' }
      ];

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+91 ');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState<LeadSource>('IndiaMART');
  const [stage, setStage] = useState<string>(stageOptions[0]?.value || 'New');
  const [industry, setIndustry] = useState('Lending');
  const [value, setValue] = useState('1500000');
  const [assignedRepId, setAssignedRepId] = useState(currentUser?.id || users[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [customFieldValues, setCustomFieldValues] = useState<Record<string, any>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string }>({});
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  const isDirty = Boolean(
    name.trim() ||
      (phone.trim() && phone.trim() !== '+91') ||
      email.trim() ||
      notes.trim() ||
      Object.keys(customFieldValues).length > 0
  );

  const requestClose = () => {
    if (isSubmitting) return;
    if (isDirty && !showDiscardConfirm) {
      setShowDiscardConfirm(true);
      return;
    }
    setShowDiscardConfirm(false);
    setFieldErrors({});
    setError('');
    onClose();
  };

  useEffect(() => {
    if (isOpen) {
      setAssignedRepId(currentUser?.id || users[0]?.id || '');
      setStage(pipelineStages[0]?.id || 'New');
      setError('');
      setFieldErrors({});
      setShowDiscardConfirm(false);
    }
  }, [isOpen, currentUser?.id, users, pipelineStages]);

  const modalRef = useModalFocusTrap(isOpen, requestClose, '#input-lead-name');

  if (!isOpen) return null;

  const handleCustomFieldChange = (field: CustomField, rawValue: string) => {
    setCustomFieldValues((prev) => {
      if (rawValue === '') {
        const next = { ...prev };
        delete next[field.id];
        return next;
      }
      return {
        ...prev,
        [field.id]: field.type === 'number' ? Number(rawValue) : rawValue
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextFieldErrors: { name?: string; phone?: string } = {};
    if (!name.trim()) {
      nextFieldErrors.name = 'Full name is required.';
    }
    if (!phone.trim() || phone.trim() === '+91') {
      nextFieldErrors.phone = 'Valid mobile number is required.';
    }
    if (nextFieldErrors.name || nextFieldErrors.phone) {
      setFieldErrors(nextFieldErrors);
      setError(nextFieldErrors.name || nextFieldErrors.phone || 'Please complete required fields.');
      return;
    }
    setFieldErrors({});

    for (const field of customFields) {
      const val = customFieldValues[field.id];
      if (field.required && (val === undefined || val === null || val === '')) {
        setError(`Custom field "${field.name}" is required`);
        return;
      }
    }

    setIsSubmitting(true);
    setError('');
    try {
      const payload: Partial<Lead> = {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        source,
        stage,
        industry,
        value: Number(value) || 0,
        notes: notes.trim(),
        customFields: Object.keys(customFieldValues).length > 0 ? customFieldValues : undefined
      };

      if (canAssignOthers && assignedRepId) {
        payload.assignedRepId = assignedRepId;
      }

      await onSubmit(payload);
      // reset form
      setName('');
      setPhone('+91 ');
      setEmail('');
      setNotes('');
      setCustomFieldValues({});
      setShowDiscardConfirm(false);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create lead');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        id="modal-add-lead"
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-add-lead-title"
        className="bg-white dark:bg-[#171D1B] w-full max-w-lg max-h-[90dvh] flex flex-col rounded-2xl shadow-2xl border border-[#D8E0DD] dark:border-[#34403C] overflow-hidden outline-none"
        tabIndex={-1}
      >
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#1E293B] text-white flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#00695C] flex items-center justify-center text-white shrink-0">
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 id="modal-add-lead-title" className="text-base font-bold truncate font-heading">Add New Sales Lead</h2>
              <p className="text-xs text-slate-300 truncate">Enter customer details for telecalling &amp; messaging outreach</p>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Close add lead dialog"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Inline Unsaved Changes Guard (no window.confirm) */}
        {showDiscardConfirm && (
          <div
            role="alert"
            className="px-4 sm:px-6 py-3 bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950 dark:text-amber-100"
          >
            <span className="font-medium">Discard unsaved lead details? Press Escape again or confirm below.</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDiscardConfirm(false)}
                className="min-h-[36px] px-3 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#171D1B] text-amber-900 dark:text-amber-200 font-semibold"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDiscardConfirm(false);
                  onClose();
                }}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold"
              >
                Discard &amp; close
              </button>
            </div>
          </div>
        )}

        {/* Modal Form (noValidate prevents native popup blocking Escape key) */}
        <form onSubmit={handleSubmit} noValidate className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {error && (
            <div id="add-lead-error" role="alert" aria-live="assertive" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 font-medium">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Lead Name */}
            <div>
              <label htmlFor="input-lead-name" className="block text-xs font-bold text-[#18211F] dark:text-[#F1F5F3] mb-1">
                Full Name *
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#52605C] dark:text-[#AFBBB7] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="input-lead-name"
                  type="text"
                  required
                  aria-invalid={Boolean(fieldErrors.name)}
                  aria-describedby={fieldErrors.name ? 'input-lead-name-error' : undefined}
                  placeholder="e.g. Vikram Malhotra"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((prev) => ({ ...prev, name: undefined }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 bg-[#F7F9F8] dark:bg-[#101513] border border-[#D8E0DD] dark:border-[#34403C] rounded-xl text-base sm:text-xs text-[#18211F] dark:text-[#F1F5F3] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
                />
              </div>
              {fieldErrors.name && (
                <p id="input-lead-name-error" className="text-[11px] text-rose-700 dark:text-rose-300 mt-1">
                  {fieldErrors.name}
                </p>
              )}
            </div>

            {/* Phone Number */}
            <div>
              <label htmlFor="input-lead-phone" className="block text-xs font-bold text-[#18211F] dark:text-[#F1F5F3] mb-1">
                Mobile Number *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#52605C] dark:text-[#AFBBB7] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="input-lead-phone"
                  type="text"
                  required
                  aria-invalid={Boolean(fieldErrors.phone)}
                  aria-describedby={fieldErrors.phone ? 'input-lead-phone-error' : undefined}
                  placeholder="+91 98201 12345"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (fieldErrors.phone) setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                  }}
                  className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 py-2 bg-[#F7F9F8] dark:bg-[#101513] border border-[#D8E0DD] dark:border-[#34403C] rounded-xl text-base sm:text-xs font-mono text-[#18211F] dark:text-[#F1F5F3] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
                />
              </div>
              {fieldErrors.phone && (
                <p id="input-lead-phone-error" className="text-[11px] text-rose-700 dark:text-rose-300 mt-1">
                  {fieldErrors.phone}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Email Address */}
            <div>
              <label htmlFor="input-lead-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="input-lead-email"
                  type="email"
                  placeholder="vikram@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
                />
              </div>
            </div>

            {/* Pipeline Stage */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Initial Pipeline Stage
              </label>
              <div className="relative">
                <Layers className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                <MaterialDropdown
                  id="select-lead-stage"
                  value={stage}
                  onChange={(val) => setStage(val)}
                  variant="form"
                  triggerClassName="pl-9"
                  options={stageOptions}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Lead Source */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Lead Source
              </label>
              <div className="relative">
                <Tag className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                <MaterialDropdown
                  id="select-lead-source"
                  value={source}
                  onChange={(val) => setSource(val as LeadSource)}
                  variant="form"
                  triggerClassName="pl-9"
                  options={[
                    { value: 'IndiaMART', label: 'IndiaMART' },
                    { value: 'WhatsApp', label: 'WhatsApp Inbound' },
                    { value: 'Website', label: 'Website Form' },
                    { value: 'Google Ads', label: 'Google Ads' },
                    { value: 'Facebook', label: 'Facebook Ads' },
                    { value: 'Manual', label: 'Manual Entry' },
                  ]}
                />
              </div>
            </div>

            {/* Target Industry */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Industry Vertical
              </label>
              <div className="relative">
                <Briefcase className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
                <MaterialDropdown
                  id="select-lead-industry"
                  value={industry}
                  onChange={(val) => setIndustry(val)}
                  variant="form"
                  triggerClassName="pl-9"
                  options={[
                    { value: 'Lending', label: 'Lending & NBFC Loans' },
                    { value: 'Auto Finance', label: 'Automotive Finance' },
                    { value: 'Real Estate', label: 'Real Estate (Residential/Commercial)' },
                    { value: 'Education', label: 'Education (EdTech / Certification)' },
                    { value: 'Insurance', label: 'Insurance (Health / Term / Motor)' },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {/* Estimated Deal Value */}
            <div>
              <label htmlFor="input-lead-value" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Estimated Deal Value (₹)
              </label>
              <div className="relative">
                <IndianRupee className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="input-lead-value"
                  type="number"
                  min={0}
                  placeholder="1500000"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
                />
              </div>
            </div>

            {/* Assigned Rep */}
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                Assign to Telecaller
              </label>
              {canAssignOthers ? (
                <MaterialDropdown
                  id="select-lead-rep"
                  value={assignedRepId}
                  onChange={(val) => setAssignedRepId(val)}
                  variant="form"
                  options={users.map((u) => ({ value: u.id, label: `${u.name} (${u.role})` }))}
                />
              ) : (
                <div className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-600 dark:text-slate-300 flex items-center">
                  {currentUser?.name || 'Current User'} (Self-assigned)
                </div>
              )}
            </div>
          </div>

          {/* Dynamic Tenant Custom Fields */}
          {customFields.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Organization Custom Fields
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {customFields.map((field) => (
                  <div key={field.id}>
                    <label htmlFor={`custom-field-${field.id}`} className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                      {field.name} {field.required ? '*' : ''}
                    </label>
                    {field.type === 'select' ? (
                      <MaterialDropdown
                        id={`custom-field-${field.id}`}
                        value={String(customFieldValues[field.id] ?? '')}
                        onChange={(val) => handleCustomFieldChange(field, val)}
                        variant="form"
                        options={[
                          { value: '', label: `Select ${field.name}...` },
                          ...(field.options || []).map((opt) => ({ value: opt, label: opt }))
                        ]}
                      />
                    ) : (
                      <input
                        id={`custom-field-${field.id}`}
                        type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                        required={Boolean(field.required)}
                        value={customFieldValues[field.id] ?? ''}
                        onChange={(e) => handleCustomFieldChange(field, e.target.value)}
                        placeholder={`Enter ${field.name}`}
                        className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
                      />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Requirement Notes */}
          <div>
            <label htmlFor="textarea-lead-notes" className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              Customer Notes / Requirement Summary
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <textarea
                id="textarea-lead-notes"
                rows={3}
                placeholder="e.g. Inquired about loan eligibility, prefers morning 11 AM calls on WhatsApp..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-base sm:text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#00695C]"
              />
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex items-center justify-end space-x-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 transition-colors"
            >
              Cancel
            </button>
            <button
              id="btn-submit-lead"
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] px-5 py-2 rounded-xl text-xs font-bold text-white bg-[#00695C] hover:bg-[#245b4c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-50 transition-all shadow-xs"
            >
              {isSubmitting ? 'Saving Lead...' : 'Create Lead'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

