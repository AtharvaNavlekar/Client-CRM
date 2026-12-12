import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CarFront,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/Badge';
import { api } from '../../services/api';
import { sessionSnapshot } from '../../services/browserSession';
import { useAuth } from '../../context/AuthContext';
import type {
  LoanProduct,
  LoanProductCategory,
  LoanProductDetail,
  LoanProductListResponse,
  LoanProductStatus,
} from '../../types';
import {
  formatMinorCurrency,
  formatTenureRange,
  INTEREST_RATE_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  PRODUCT_CATEGORY_SHORT,
} from './loanProductFormatters';
import { LoanProductFormModal } from './LoanProductFormModal';
import { LoanProductDetailPanel } from './LoanProductDetailPanel';

const ALL_CATEGORIES = Object.keys(PRODUCT_CATEGORY_LABELS) as LoanProductCategory[];

export const LoanProductsView: React.FC = () => {
  const { currentUser, securityContext } = useAuth();
  const [listData, setListData] = useState<LoanProductListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'' | LoanProductStatus>('');

  // Selected product detail
  const [selectedDetail, setSelectedDetail] = useState<LoanProductDetail | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  // Create / Edit modal
  const [formModalState, setFormModalState] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    product?: LoanProduct | null;
  }>({ open: false, mode: 'create', product: null });

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);

  const canFetchLoanProducts = Boolean(
    currentUser &&
      !securityContext?.mfaSetupOnly &&
      !(securityContext?.isPlatformStaff && !securityContext?.impersonating) &&
      sessionSnapshot().token
  );

  const loadProducts = useCallback(async () => {
    if (!canFetchLoanProducts) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.getLoanProducts({
        search: debouncedSearch || undefined,
        category: categoryFilter || undefined,
        status: statusFilter || undefined,
      });
      setListData(res);
    } catch (err: any) {
      if (err?.status === 401 && !sessionSnapshot().token) return;
      setError(err?.message || 'Unable to load loan products.');
    } finally {
      setLoading(false);
    }
  }, [canFetchLoanProducts, debouncedSearch, categoryFilter, statusFilter]);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const openProductDetail = async (productId: string) => {
    setLoadingDetailId(productId);
    setError(null);
    try {
      const detail = await api.getLoanProduct(productId);
      setSelectedDetail(detail);
    } catch (err: any) {
      setError(err?.message || 'Unable to load loan product details.');
    } finally {
      setLoadingDetailId(null);
    }
  };

  const handleFormSubmit = async (payload: Record<string, unknown>) => {
    if (formModalState.mode === 'create') {
      const created = await api.createLoanProduct(payload);
      setSelectedDetail(created);
      await loadProducts();
    } else if (formModalState.product) {
      const updated = await api.updateLoanProduct(formModalState.product.id, payload);
      setSelectedDetail(updated);
      await loadProducts();
    }
  };

  const handleDetailUpdated = async (updated: LoanProductDetail) => {
    setSelectedDetail(updated);
    await loadProducts();
  };

  const canManage = listData?.permissions.canManage ?? false;
  const activeOnly = listData?.permissions.activeOnly ?? false;
  const products = listData?.products ?? [];
  const summary = listData?.summary ?? { total: 0, active: 0, inactive: 0, totalRevisions: 0 };

  return (
    <div className="max-w-7xl mx-auto space-y-5 font-body">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold font-heading tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Loan Products
          </h1>
          <p className="text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8] mt-0.5">
            {activeOnly
              ? 'Active automotive and retail finance products available for your operational workflow.'
              : 'Tenant-configurable automotive finance product catalog, eligibility policies, document checklists, and workflow stages.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={loadProducts}
            disabled={loading}
          >
            Refresh
          </Button>
          {canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="w-4 h-4" />}
              onClick={() => setFormModalState({ open: true, mode: 'create', product: null })}
            >
              New Loan Product
            </Button>
          )}
        </div>
      </div>

      {/* Real-Data KPI Summary Strip (zero fake metrics, clean hairline separation) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0] dark:divide-[#334155]">
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            {activeOnly ? 'Available Products' : 'Configured Products'}
          </p>
          <p className="text-2xl font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9] mt-1 tabular-nums">
            {loading && !listData ? '—' : summary.total}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            Active
          </p>
          <p className="text-2xl font-bold font-heading text-[#065F46] dark:text-[#6EE7B7] mt-1 tabular-nums">
            {loading && !listData ? '—' : summary.active}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            Inactive / Draft
          </p>
          <p className="text-2xl font-bold font-heading text-[#475569] dark:text-[#94A3B8] mt-1 tabular-nums">
            {loading && !listData ? '—' : summary.inactive}
          </p>
        </div>
        <div className="p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
            Policy Revisions
          </p>
          <p className="text-2xl font-bold font-heading text-[#00695C] dark:text-[#80D5C4] mt-1 tabular-nums">
            {loading && !listData ? '—' : summary.totalRevisions}
          </p>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[#FFDAD6] dark:bg-[#93000A]/40 border border-[#FFB4AB] dark:border-[#93000A] text-[#410002] dark:text-[#FFDAD6] text-xs font-medium"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1 rounded hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl p-3.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by product code, name, or notes..."
            aria-label="Search loan products"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#E2E8F0] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4]"
          />
        </div>

        <div className="flex items-center gap-2">
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by product category"
            className="h-9 px-3 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#E2E8F0] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
          >
            <option value="">All Categories</option>
            {ALL_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {PRODUCT_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>
        </div>

        {!activeOnly && (
          <div
            role="group"
            aria-label="Filter by product status"
            className="inline-flex rounded-lg border border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] p-0.5"
          >
            {(
              [
                { value: '', label: 'All' },
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                  statusFilter === opt.value
                    ? 'bg-[#00695C] text-white dark:bg-[#80D5C4] dark:text-[#003830]'
                    : 'text-[#475569] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Product Listing Table */}
      <div className="bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-2xl overflow-hidden">
        {loading && !listData ? (
          <div className="p-6 space-y-3">
            <div className="h-11 rounded-lg bg-[#F1F5F4] dark:bg-[#1E293B] animate-pulse" />
            <div className="h-11 rounded-lg bg-[#F1F5F4] dark:bg-[#1E293B] animate-pulse" />
            <div className="h-11 rounded-lg bg-[#F1F5F4] dark:bg-[#1E293B] animate-pulse" />
          </div>
        ) : products.length === 0 ? (
          <div className="py-12 px-6 text-center">
            <div className="w-12 h-12 mx-auto rounded-2xl bg-[#CCE8E1]/60 dark:bg-[#004F46]/40 text-[#00695C] dark:text-[#80D5C4] flex items-center justify-center mb-3">
              <CarFront className="w-6 h-6" />
            </div>
            <h2 className="text-base font-bold font-heading text-[#0F172A] dark:text-[#F1F5F9]">
              {debouncedSearch || categoryFilter || statusFilter
                ? 'No matching loan products'
                : 'No loan products configured yet'}
            </h2>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-md mx-auto mt-1.5 leading-relaxed">
              {debouncedSearch || categoryFilter || statusFilter
                ? 'Adjust your search term, category, or status filter to see available products.'
                : canManage
                ? 'Create your first tenant-configurable product (Car Loan, Used Car Loan, Personal Loan, Business Loan, or Custom) to define amount bounds, tenure, eligibility conditions, document checklists, and workflows.'
                : 'Your organization has not activated any loan products yet. Contact your tenant administrator.'}
            </p>
            {canManage && !debouncedSearch && !categoryFilter && !statusFilter && (
              <div className="mt-4">
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus className="w-4 h-4" />}
                  onClick={() => setFormModalState({ open: true, mode: 'create', product: null })}
                >
                  Create First Loan Product
                </Button>
              </div>
            )}
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Loan products catalog table"
            className="overflow-x-auto"
          >
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] dark:border-[#334155] bg-[#F8FAF9] dark:bg-[#111514] text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                  <th className="py-3 pl-5 pr-3">Code</th>
                  <th className="py-3 px-3">Product &amp; Category</th>
                  <th className="py-3 px-3">Amount Range</th>
                  <th className="py-3 px-3">Tenure</th>
                  <th className="py-3 px-3">Rate Type</th>
                  <th className="py-3 px-3">Policy Rev</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 pl-3 pr-5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] dark:divide-[#334155] text-xs">
                {products.map((prod) => {
                  const isSelected = selectedDetail?.product.id === prod.id;
                  return (
                    <tr
                      key={prod.id}
                      onClick={() => openProductDetail(prod.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#CCE8E1]/35 dark:bg-[#004F46]/30'
                          : 'hover:bg-[#F8FAF9] dark:hover:bg-[#1E293B]/50'
                      }`}
                    >
                      <td className="py-3.5 pl-5 pr-3 font-mono font-semibold text-[#00695C] dark:text-[#80D5C4] whitespace-nowrap">
                        {prod.code}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                          {prod.name}
                        </div>
                        <div className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                          {PRODUCT_CATEGORY_SHORT[prod.category]} · {PRODUCT_CATEGORY_LABELS[prod.category]}
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-[#334155] dark:text-[#CBD5E1] tabular-nums whitespace-nowrap">
                        {formatMinorCurrency(prod.minAmountMinor, prod.currency)} –{' '}
                        {formatMinorCurrency(prod.maxAmountMinor, prod.currency)}
                      </td>
                      <td className="py-3.5 px-3 text-[#475569] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                        {formatTenureRange(prod.minTenureMonths, prod.maxTenureMonths)}
                      </td>
                      <td className="py-3.5 px-3 text-[#475569] dark:text-[#94A3B8] whitespace-nowrap">
                        {INTEREST_RATE_TYPE_LABELS[prod.interestRateType]}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-[#475569] dark:text-[#94A3B8] tabular-nums whitespace-nowrap">
                        v{prod.currentRevisionNumber}
                      </td>
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <StatusBadge
                          status={prod.status === 'active' ? 'Active' : 'Inactive'}
                          tone={prod.status === 'active' ? 'success' : 'neutral'}
                        />
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#00695C] dark:text-[#80D5C4]">
                          {loadingDetailId === prod.id ? 'Loading...' : 'Inspect'}
                          <ChevronRight className="w-3.5 h-3.5" />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Product Detail & Policy Configuration Panel */}
      {selectedDetail && (
        <LoanProductDetailPanel
          detail={selectedDetail}
          onClose={() => setSelectedDetail(null)}
          onEditMetadata={() =>
            setFormModalState({ open: true, mode: 'edit', product: selectedDetail.product })
          }
          onDetailUpdated={handleDetailUpdated}
        />
      )}

      {/* Create / Edit Modal */}
      <LoanProductFormModal
        isOpen={formModalState.open}
        mode={formModalState.mode}
        initialProduct={formModalState.product}
        onClose={() => setFormModalState({ open: false, mode: 'create', product: null })}
        onSubmit={handleFormSubmit}
      />
    </div>
  );
};
