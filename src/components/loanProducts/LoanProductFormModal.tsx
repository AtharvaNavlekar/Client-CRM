import React, { useEffect, useState } from 'react';
import { X, AlertCircle } from 'lucide-react';
import { Button } from '../ui/Button';
import type {
  InterestRateType,
  LoanCustomerCategory,
  LoanProduct,
  LoanProductCategory,
  LoanProductStatus,
} from '../../types';
import {
  CUSTOMER_CATEGORY_LABELS,
  formatMinorUnitsInput,
  INTEREST_RATE_TYPE_LABELS,
  parseMajorToMinorUnits,
  PRODUCT_CATEGORY_LABELS,
} from './loanProductFormatters';

interface LoanProductFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialProduct?: LoanProduct | null;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}

const CATEGORIES = Object.keys(PRODUCT_CATEGORY_LABELS) as LoanProductCategory[];
const RATE_TYPES = Object.keys(INTEREST_RATE_TYPE_LABELS) as InterestRateType[];
const CUSTOMER_CATEGORIES = Object.keys(CUSTOMER_CATEGORY_LABELS) as LoanCustomerCategory[];
const CURRENCIES = ['INR', 'USD', 'AED', 'GBP', 'EUR', 'SGD'];

export const LoanProductFormModal: React.FC<LoanProductFormModalProps> = ({
  isOpen,
  mode,
  initialProduct,
  onClose,
  onSubmit,
}) => {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<LoanProductCategory>('car_loan');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<LoanProductStatus>('inactive');
  const [currency, setCurrency] = useState('INR');
  const [minAmount, setMinAmount] = useState('100000');
  const [maxAmount, setMaxAmount] = useState('2500000');
  const [minTenure, setMinTenure] = useState('12');
  const [maxTenure, setMaxTenure] = useState('84');
  const [interestRateType, setInterestRateType] = useState<InterestRateType>('unconfigured');
  const [customerCategories, setCustomerCategories] = useState<LoanCustomerCategory[]>(['salaried']);
  const [changeSummary, setChangeSummary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSubmitting(false);
    if (mode === 'edit' && initialProduct) {
      setCode(initialProduct.code);
      setName(initialProduct.name);
      setCategory(initialProduct.category);
      setDescription(initialProduct.description || '');
      setStatus(initialProduct.status);
      setCurrency(initialProduct.currency || 'INR');
      setMinAmount(formatMinorUnitsInput(initialProduct.minAmountMinor));
      setMaxAmount(formatMinorUnitsInput(initialProduct.maxAmountMinor));
      setMinTenure(String(initialProduct.minTenureMonths));
      setMaxTenure(String(initialProduct.maxTenureMonths));
      setInterestRateType(initialProduct.interestRateType || 'unconfigured');
      setCustomerCategories(initialProduct.applicableCustomerCategories || []);
      setChangeSummary('');
    } else {
      setCode('');
      setName('');
      setCategory('car_loan');
      setDescription('');
      setStatus('inactive');
      setCurrency('INR');
      setMinAmount('100000');
      setMaxAmount('2500000');
      setMinTenure('12');
      setMaxTenure('84');
      setInterestRateType('unconfigured');
      setCustomerCategories(['salaried', 'self_employed_business']);
      setChangeSummary('Initial product policy configuration');
    }
  }, [isOpen, mode, initialProduct]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const toggleCustomerCategory = (cat: LoanCustomerCategory) => {
    setCustomerCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(normalizedCode)) {
      setError('Product code must be 2–40 characters using letters, numbers, underscores, or hyphens.');
      return;
    }

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setError('Product name must be between 2 and 120 characters.');
      return;
    }

    const minAmountMinor = parseMajorToMinorUnits(minAmount);
    const maxAmountMinor = parseMajorToMinorUnits(maxAmount);
    if (minAmountMinor === null || maxAmountMinor === null) {
      setError('Enter valid non-negative loan amounts (up to 2 decimal places).');
      return;
    }
    if (minAmountMinor > maxAmountMinor) {
      setError('Minimum loan amount cannot exceed maximum loan amount.');
      return;
    }

    if (!/^\d+$/.test(minTenure.trim()) || !/^\d+$/.test(maxTenure.trim())) {
      setError('Tenure range must be whole numbers of months.');
      return;
    }
    const minTenureMonths = Number(minTenure.trim());
    const maxTenureMonths = Number(maxTenure.trim());
    if (minTenureMonths < 1 || maxTenureMonths > 600 || minTenureMonths > maxTenureMonths) {
      setError('Tenure must be between 1 and 600 months, with minimum <= maximum.');
      return;
    }

    const payload: Record<string, unknown> = {
      code: normalizedCode,
      name: trimmedName,
      category,
      description: description.trim(),
      currency,
      minAmountMinor,
      maxAmountMinor,
      minTenureMonths,
      maxTenureMonths,
      interestRateType,
      applicableCustomerCategories: customerCategories,
    };

    if (mode === 'create') {
      payload.status = status;
      if (changeSummary.trim()) {
        payload.changeSummary = changeSummary.trim();
      }
    } else if (initialProduct) {
      payload.version = initialProduct.version;
      if (changeSummary.trim()) {
        payload.changeSummary = changeSummary.trim();
      }
    }

    setSubmitting(true);
    try {
      await onSubmit(payload);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save loan product.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full h-10 px-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4] focus:border-transparent transition-shadow';
  const labelClass =
    'block text-xs font-semibold text-[#334155] dark:text-[#CBD5E1] mb-1.5';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loan-product-form-title"
    >
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] dark:border-[#334155]">
          <div>
            <h2
              id="loan-product-form-title"
              className="text-lg font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]"
            >
              {mode === 'create' ? 'Create Loan Product' : `Edit ${initialProduct?.name}`}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5">
              Tenant-configurable product catalog entry. Lender rates and approval rules remain configurable per policy revision.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#FFDAD6] dark:bg-[#93000A]/40 border border-[#FFB4AB] dark:border-[#93000A] text-[#410002] dark:text-[#FFDAD6] text-xs font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="lp-code" className={labelClass}>
                Product Code *
              </label>
              <input
                id="lp-code"
                type="text"
                required
                maxLength={40}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. CAR_LOAN_NEW"
                className={`${inputClass} font-mono uppercase`}
              />
              <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8] mt-1">
                Unique per tenant (A–Z, 0–9, _, -)
              </p>
            </div>

            <div>
              <label htmlFor="lp-category" className={labelClass}>
                Product Category *
              </label>
              <select
                id="lp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as LoanProductCategory)}
                className={inputClass}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {PRODUCT_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="lp-name" className={labelClass}>
              Product Name *
            </label>
            <input
              id="lp-name"
              type="text"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. New Car Retail Loan"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="lp-description" className={labelClass}>
              Description
            </label>
            <textarea
              id="lp-description"
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Operational guidance for telecallers and team leads handling this product..."
              className="w-full px-3 py-2 rounded-lg bg-[#FFFFFF] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
            />
          </div>

          {/* Financial Bounds */}
          <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#334155]">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                Loan Amount &amp; Tenure Bounds
              </h3>
              <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                Stored as exact integer minor units
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="lp-currency" className={labelClass}>
                  Currency
                </label>
                <select
                  id="lp-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className={inputClass}
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="lp-min-amount" className={labelClass}>
                  Min Amount ({currency}) *
                </label>
                <input
                  id="lp-min-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={minAmount}
                  onChange={(e) => setMinAmount(e.target.value)}
                  placeholder="100000"
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="lp-max-amount" className={labelClass}>
                  Max Amount ({currency}) *
                </label>
                <input
                  id="lp-max-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  value={maxAmount}
                  onChange={(e) => setMaxAmount(e.target.value)}
                  placeholder="2500000"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              <div>
                <label htmlFor="lp-min-tenure" className={labelClass}>
                  Min Tenure (Months) *
                </label>
                <input
                  id="lp-min-tenure"
                  type="number"
                  min={1}
                  max={600}
                  step={1}
                  required
                  value={minTenure}
                  onChange={(e) => setMinTenure(e.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="lp-max-tenure" className={labelClass}>
                  Max Tenure (Months) *
                </label>
                <input
                  id="lp-max-tenure"
                  type="number"
                  min={1}
                  max={600}
                  step={1}
                  required
                  value={maxTenure}
                  onChange={(e) => setMaxTenure(e.target.value)}
                  className={`${inputClass} tabular-nums`}
                />
              </div>

              <div>
                <label htmlFor="lp-rate-type" className={labelClass}>
                  Interest Rate Structure
                </label>
                <select
                  id="lp-rate-type"
                  value={interestRateType}
                  onChange={(e) => setInterestRateType(e.target.value as InterestRateType)}
                  className={inputClass}
                >
                  {RATE_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {INTEREST_RATE_TYPE_LABELS[rt]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Applicable Customer Categories */}
          <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#334155]">
            <label className={labelClass}>Applicable Customer Categories</label>
            <div className="flex flex-wrap gap-2">
              {CUSTOMER_CATEGORIES.map((cat) => {
                const selected = customerCategories.includes(cat);
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => toggleCustomerCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      selected
                        ? 'bg-[#CCE8E1] text-[#00201B] border-[#00695C]/40 dark:bg-[#004F46] dark:text-[#A3F2E4] dark:border-[#80D5C4]/50'
                        : 'bg-[#F8FAF9] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F4] dark:bg-[#111514] dark:text-[#94A3B8] dark:border-[#334155]'
                    }`}
                  >
                    {CUSTOMER_CATEGORY_LABELS[cat]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Initial Status (Create only) & Change Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E8F0] dark:border-[#334155]">
            {mode === 'create' && (
              <div>
                <label htmlFor="lp-status" className={labelClass}>
                  Initial Activation Status
                </label>
                <select
                  id="lp-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as LoanProductStatus)}
                  className={inputClass}
                >
                  <option value="inactive">Inactive (Draft / Pending Review)</option>
                  <option value="active">Active (Visible to Telecallers)</option>
                </select>
              </div>
            )}

            <div className={mode === 'create' ? '' : 'sm:col-span-2'}>
              <label htmlFor="lp-summary" className={labelClass}>
                Policy Change Note
              </label>
              <input
                id="lp-summary"
                type="text"
                maxLength={300}
                value={changeSummary}
                onChange={(e) => setChangeSummary(e.target.value)}
                placeholder={
                  mode === 'create'
                    ? 'Initial product policy configuration'
                    : 'Optional audit note describing this update'
                }
                className={inputClass}
              />
            </div>
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-[#E2E8F0] dark:border-[#334155]">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={submitting}>
              {mode === 'create' ? 'Create Loan Product' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
