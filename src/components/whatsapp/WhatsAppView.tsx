import React, { useState, useEffect, useRef } from 'react';
import {
  MessageSquare,
  Send,
  Check,
  CheckCheck,
  Clock,
  Phone,
  User,
  Sparkles,
  Paperclip,
  Smile,
  Zap,
  Bot,
  Search,
  ChevronRight,
  Info,
  AlertTriangle,
  RotateCw,
  Activity,
  ShieldCheck,
  ArrowLeft
} from 'lucide-react';
import { Lead, Message, DeliveryStatus } from '../../types';
import { api } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

interface WhatsAppViewProps {
  leads: Lead[];
  selectedLeadId: string | null;
  onSelectLead: (leadId: string) => void;
  onStartCall: (lead: Lead) => void;
  onOpenDetail: (lead: Lead) => void;
}

const QUICK_TEMPLATES = [
  {
    label: '✨ Brochure Intro',
    text: 'Namaste! Thanks for your interest in our project. Here is our official digital brochure & pricing sheet: https://telecrm.in/brochure'
  },
  {
    label: '📞 Schedule Call',
    text: 'Hi! Would you be available for a quick 5-minute call today to discuss your exact requirement?'
  },
  {
    label: '🏦 Loan Eligibility',
    text: 'Good day! Your preliminary SME loan eligibility calculation has been processed with instant approval subvention rates.'
  },
  {
    label: '🏡 Site Visit',
    text: 'Namaste! We have VIP weekend site visits scheduled this Saturday with pickup/drop assistance. Can we book a slot for your family?'
  },
  {
    label: '🎓 Syllabus & Demo',
    text: 'Hello! Sharing the comprehensive curriculum module and upcoming weekend live batch timetable.'
  }
];

export const WhatsAppView: React.FC<WhatsAppViewProps> = ({
  leads,
  selectedLeadId,
  onSelectLead,
  onStartCall,
  onOpenDetail
}) => {
  const { currentUser } = useAuth();
  const isManager = ['owner', 'cto', 'it', 'tl', 'tl_head', 'Admin'].includes(currentUser?.role || '');

  const activeLead = leads.find((l) => l.id === selectedLeadId) || leads[0];
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendErrorCode, setSendErrorCode] = useState<string | null>(null);
  const [failedPendingText, setFailedPendingText] = useState<string | null>(null);
  const [complianceStatus, setComplianceStatus] = useState<{
    allowed: boolean;
    code?: string;
    reason?: string;
  } | null>(null);
  const [managerOverrideEnabled, setManagerOverrideEnabled] = useState(false);
  const [isCheckingCompliance, setIsCheckingCompliance] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [messageHealth, setMessageHealth] = useState<{
    totalOutbound: number;
    delivered: number;
    queued: number;
    retrying: number;
    failed: number;
    deliveryRate: number;
  }>({ totalOutbound: 0, delivered: 0, queued: 0, retrying: 0, failed: 0, deliveryRate: 100 });
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const fetchChatMessages = async (leadId: string) => {
    try {
      const msgs = await api.getMessages(leadId);
      const sorted = [...msgs].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      setMessages(sorted);
    } catch (e) {
      console.error('Error fetching WhatsApp messages:', e);
    }
  };

  const fetchHealthStats = async () => {
    try {
      const health = await api.getMessageHealth();
      if (health && typeof health.totalOutbound === 'number') {
        setMessageHealth(health);
      }
    } catch (e) {
      console.error('Error fetching WhatsApp health:', e);
    }
  };

  const fetchLeadCompliance = async (leadId: string) => {
    setIsCheckingCompliance(true);
    try {
      const res = await api.checkCompliance(leadId, 'WhatsApp');
      setComplianceStatus(res);
      if (res && !res.allowed && res.code === 'QUIET_HOURS' && isManager) {
        setManagerOverrideEnabled(true);
      }
    } catch {
      setComplianceStatus(null);
    } finally {
      setIsCheckingCompliance(false);
    }
  };

  // Poll / fetch on active lead change
  useEffect(() => {
    fetchHealthStats();
    setSendError(null);
    setSendErrorCode(null);
    setFailedPendingText(null);
    setManagerOverrideEnabled(false);

    if (!activeLead) {
      setComplianceStatus(null);
      return;
    }
    setIsLoadingMessages(true);
    Promise.all([
      fetchChatMessages(activeLead.id),
      fetchLeadCompliance(activeLead.id)
    ]).finally(() => setIsLoadingMessages(false));

    // Poll periodically to catch the async queue progression
    const interval = setInterval(() => {
      fetchChatMessages(activeLead.id);
      fetchHealthStats();
    }, 3000);

    return () => clearInterval(interval);
  }, [activeLead?.id]);

  // Scroll to bottom on new messages
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const isOverridableCode = (code?: string | null) =>
    code === 'QUIET_HOURS' ||
    code === 'FREQUENCY_CAP' ||
    code === 'FATIGUE_CAP_EXCEEDED' ||
    code === 'PAUSED' ||
    code === 'CHANNEL_RESTRICTED';

  const isHardBlocked = Boolean(
    complianceStatus &&
    !complianceStatus.allowed &&
    (!isManager || !isOverridableCode(complianceStatus.code))
  );

  const isSoftBlockedWithoutOverride = Boolean(
    complianceStatus &&
    !complianceStatus.allowed &&
    isManager &&
    isOverridableCode(complianceStatus.code) &&
    !managerOverrideEnabled
  );

  const isComposerBlocked = isCheckingCompliance || isHardBlocked || isSoftBlockedWithoutOverride;

  const handleSendMessage = async (e?: React.FormEvent, override: boolean = false) => {
    if (e) e.preventDefault();
    const useOverride = override || managerOverrideEnabled;
    if (isCheckingCompliance || isHardBlocked) return;
    if (!override && isSoftBlockedWithoutOverride) return;

    const textToSend = override ? (failedPendingText || inputText.trim()) : inputText.trim();
    if (!textToSend || !activeLead || isSending) return;

    if (!override) setInputText('');
    setSendError(null);
    setSendErrorCode(null);
    setIsSending(true);

    try {
      const newMsg = await api.sendMessage(activeLead.id, textToSend, 'outbound', useOverride);
      setMessages((prev) => [...prev, newMsg]);
      setFailedPendingText(null);
      fetchHealthStats();
      fetchLeadCompliance(activeLead.id);
    } catch (e: any) {
      console.warn('WhatsApp message not sent:', e?.message || e);
      setFailedPendingText(textToSend);
      if (!override) setInputText(textToSend);
      setSendError(e?.message || 'Failed to send WhatsApp message');
      setSendErrorCode(e?.code || e?.data?.code || null);
    } finally {
      setIsSending(false);
    }
  };

  const handleSimulateReply = async () => {
    if (!activeLead) return;
    try {
      const reply = await api.simulateLeadReply(activeLead.id);
      setMessages((prev) => [...prev, reply]);
    } catch (e) {
      console.error('Failed to simulate reply:', e);
    }
  };

  const renderStatusTicks = (status?: DeliveryStatus | string, retryCount?: number) => {
    const normalized = (status || '').toLowerCase();
    switch (normalized) {
      case 'delivered':
        return (
          <span className="flex items-center space-x-1 text-sky-400" title="Delivered to WhatsApp recipient">
            <CheckCheck className="w-3.5 h-3.5 inline text-sky-400" />
            {retryCount && retryCount > 0 ? (
              <span className="text-[9px] font-bold text-amber-500 bg-amber-100/90 dark:bg-amber-950/80 px-1 rounded border border-amber-300 dark:border-amber-700">
                retry #{retryCount}
              </span>
            ) : null}
          </span>
        );
      case 'sent':
        return (
          <span className="flex items-center text-slate-300" title="Sent to WhatsApp Server">
            <Check className="w-3.5 h-3.5 inline text-slate-300" />
          </span>
        );
      case 'queued':
        return (
          <span className="flex items-center space-x-1 text-amber-500 dark:text-amber-300 font-semibold" title="Queued in outbound pipeline">
            <Clock className="w-3 h-3 inline text-amber-400" />
            <span className="text-[9px]">Queued</span>
          </span>
        );
      case 'failed-retrying':
      case 'retrying':
        return (
          <span className="flex items-center space-x-1 text-amber-500 dark:text-amber-300 font-bold bg-amber-500/20 px-1.5 py-0.5 rounded border border-amber-500/30" title="Simulated transient network failure - auto recovering">
            <RotateCw className="w-3 h-3 inline animate-spin text-amber-400" />
            <span className="text-[9px]">Retrying</span>
          </span>
        );
      case 'failed':
      default:
        return (
          <span className="flex items-center space-x-1 text-rose-400 text-[10px] font-bold" title="Delivery failure">
            <AlertTriangle className="w-3 h-3 text-rose-400 inline" />
            <span>Failed</span>
          </span>
        );
    }
  };

  const filteredLeads = leads.filter(
    (l) =>
      (l.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (l.phone || '').includes(searchTerm) ||
      (l.industry && l.industry.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="flex-1 h-full min-h-0 bg-[#F8FAF9] dark:bg-[#161A19] rounded-2xl sm:rounded-[28px] border border-[#E2E8F0]/40 dark:border-[#334155]/40 shadow-xs overflow-hidden flex flex-col">
      {/* Top Persistent Message Delivery Health Header */}
      <div className="flex flex-wrap items-center justify-between px-3 sm:px-5 py-2.5 sm:py-3 bg-[#00201B] text-[#F1F5F9] border-b border-[#475569]/30 text-xs gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <div className="flex items-center space-x-1.5 text-[#80D5C4] font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Delivery Engine:</span>
          </div>
          <span className="font-mono tabular-nums text-[#C4C7C5]">
            {messageHealth.delivered}/{messageHealth.totalOutbound || messageHealth.delivered} delivered
          </span>
          {messageHealth.retrying > 0 && (
            <span className="text-[11px] text-amber-300 font-medium bg-amber-900/60 px-2.5 py-0.5 rounded-full border border-amber-500/40 animate-pulse flex items-center space-x-1">
              <RotateCw className="w-3 h-3 animate-spin" />
              <span>{messageHealth.retrying} retrying</span>
            </span>
          )}
          {messageHealth.queued > 0 && (
            <span className="text-[11px] text-sky-300 font-medium bg-sky-900/60 px-2.5 py-0.5 rounded-full border border-sky-500/40 flex items-center space-x-1">
              <Clock className="w-3 h-3" />
              <span>{messageHealth.queued} queued</span>
            </span>
          )}
        </div>
        <div className="flex items-center space-x-3 text-[#C4C7C5] text-xs">
          <span className="font-medium text-[#80D5C4] bg-[#004F46] px-2.5 py-0.5 rounded-full font-mono tabular-nums whitespace-nowrap">
            {messageHealth.deliveryRate}% Delivery Rate
          </span>
          <span className="hidden lg:inline text-[#C4C7C5] text-[11px]">
            Workspace Message Queue · Compliance Checked
          </span>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
      {/* Left Column: Lead Conversations List */}
      <div className={`${mobileShowChat && activeLead ? 'hidden md:flex' : 'flex'} w-full md:w-72 lg:w-80 flex-1 md:flex-none min-h-0 border-r border-[#CBD5E1]/60 dark:border-[#334155]/60 flex-col bg-[#F8FAF9] dark:bg-[#161A19]`}>
        {/* Header */}
        <div className="p-3 sm:p-4 border-b border-[#CBD5E1]/60 dark:border-[#334155]/60 bg-[#F8FAF9] dark:bg-[#161A19] shrink-0">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 rounded-full bg-[#00695C] flex items-center justify-center shrink-0">
                <MessageSquare className="w-4 h-4 text-white" aria-hidden="true" />
              </div>
              <h1 className="text-base font-bold tracking-tight text-[#18211F] dark:text-[#F1F5F3] font-heading">Messages</h1>
            </div>
            <span className="text-[10px] font-semibold uppercase bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4] px-2.5 py-0.5 rounded-md">
              CRM Queue Only
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-[#475569] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search conversations by lead name or phone"
              placeholder="Search lead or phone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3.5 py-2 bg-[#F1F5F4] dark:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-full text-base sm:text-xs text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#64748B] dark:placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C]"
            />
          </div>
        </div>

        {/* Lead List */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredLeads.map((lead) => {
            const isSelected = activeLead?.id === lead.id;
            return (
              <button
                key={lead.id}
                id={`btn-select-chat-${lead.id}`}
                onClick={() => {
                  onSelectLead(lead.id);
                  setMobileShowChat(true);
                }}
                className={`w-full min-h-[56px] p-3 rounded-[20px] text-left transition-all flex items-center space-x-3 ${
                  isSelected
                    ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#F1F5F9] shadow-xs'
                    : 'hover:bg-[#F1F5F4]/60 dark:hover:bg-[#1E293B]/60 text-[#0F172A] dark:text-[#F1F5F9]'
                }`}
              >
                <div className={`w-9 h-9 rounded-full font-semibold text-xs flex items-center justify-center flex-shrink-0 ${
                  isSelected ? 'bg-[#00695C] text-white' : 'bg-[#1E293B] text-white'
                }`}>
                  {lead.name.charAt(0)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold truncate">
                      {lead.name}
                    </p>
                    <span className="text-[10px] opacity-90">{lead.source}</span>
                  </div>
                  <p className="text-[11px] font-mono opacity-90 truncate">{lead.phone}</p>
                  <p className="text-[11px] opacity-85 truncate mt-0.5">{lead.notes || 'No notes'}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Active WhatsApp Conversation Thread */}
      {activeLead ? (
        <div className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 min-h-0 flex-col h-full bg-[#EFEAE2] dark:bg-[#0b141a]`}>
          {/* Chat Header */}
          <div className="h-16 px-2.5 sm:px-5 bg-[#00201B] text-[#F1F5F9] flex items-center justify-between gap-2 border-b border-[#475569]/30 z-10 shrink-0">
            <div className="flex items-center space-x-2 sm:space-x-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileShowChat(false)}
                className="md:hidden min-w-[44px] min-h-[44px] -ml-1 rounded-full text-white hover:bg-white/10 flex items-center justify-center shrink-0"
                aria-label="Back to chat list"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-[#00695C] text-white font-semibold text-sm flex items-center justify-center shadow-xs shrink-0">
                {activeLead.name.charAt(0)}
              </div>
              <div className="min-w-0">
                <div className="flex items-center space-x-2 min-w-0">
                  <h3 className="font-semibold text-sm truncate text-[#F1F5F9] m3-title-small">{activeLead.name}</h3>
                  <span className="hidden sm:inline-block shrink-0 text-[10px] bg-[#004F46] text-[#80D5C4] px-2 py-0.5 rounded-full font-medium">
                    {activeLead.stage}
                  </span>
                </div>
                <div className="flex items-center space-x-1.5 text-[11px] sm:text-xs text-[#C4C7C5] font-mono truncate">
                  <span className="truncate">{activeLead.phone}</span>
                  <span className="hidden sm:inline" aria-hidden="true">·</span>
                  <span className="hidden sm:inline text-[11px] text-[#80D5C4]">Compliance Checked</span>
                </div>
              </div>
            </div>

            <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
              {/* Simulate Inbound Reply */}
              <button
                id="btn-simulate-reply"
                onClick={handleSimulateReply}
                className="px-2.5 sm:px-3.5 py-1.5 rounded-full text-xs font-medium bg-[#00695C]/40 hover:bg-[#00695C] text-[#80D5C4] hover:text-white flex items-center space-x-1.5 transition-colors min-h-[40px] sm:min-h-[36px] shrink-0"
                title="Simulate incoming customer message on WhatsApp"
              >
                <Bot className="w-3.5 h-3.5" />
                <span className="hidden sm:inline whitespace-nowrap">Simulate Reply</span>
              </button>

              <button
                onClick={() => onStartCall(activeLead)}
                className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                title="Call lead"
                aria-label="Call lead"
              >
                <Phone className="w-4 h-4 text-[#80D5C4]" />
              </button>

              <button
                onClick={() => onOpenDetail(activeLead)}
                className="min-w-[40px] min-h-[40px] sm:w-9 sm:h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0"
                title="View Full Profile"
                aria-label="View lead profile"
              >
                <Info className="w-4 h-4 text-[#F1F5F9]" />
              </button>
            </div>
          </div>

          {/* Quick Reply Canned Templates Bar (UX-003: keyboard focusable) */}
          <div
            tabIndex={0}
            role="region"
            aria-label="Quick reply message templates"
            className="bg-[#F7F9F8]/95 dark:bg-[#171D1B]/95 border-b border-[#D8E0DD]/50 dark:border-[#34403C]/50 px-3 sm:px-4 py-2 flex items-center space-x-2 overflow-x-auto no-scrollbar shrink-0"
          >
            <span className="text-[10px] font-medium uppercase tracking-wider text-[#475569] dark:text-[#94A3B8] whitespace-nowrap flex items-center space-x-1 shrink-0">
              <Zap className="w-3 h-3 text-amber-500" aria-hidden="true" />
              <span>Quick Templates:</span>
            </span>
            {QUICK_TEMPLATES.map((tmpl, idx) => (
              <button
                key={idx}
                onClick={() => setInputText(tmpl.text)}
                className="text-xs px-3.5 py-1.5 min-h-[34px] rounded-full bg-[#F1F5F4] dark:bg-[#1E293B] hover:bg-[#CCE8E1] dark:hover:bg-[#004F46] hover:text-[#00201B] dark:hover:text-[#80D5C4] transition-colors whitespace-nowrap shrink-0 font-medium text-[#0F172A] dark:text-[#F1F5F9]"
              >
                {tmpl.label}
              </button>
            ))}
          </div>

          {/* Messages Scroll Area */}
          <div className="flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto space-y-3">
            {/* System Encryption Notice */}
            <div className="flex justify-center">
              <div className="bg-amber-50/90 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 text-[11px] px-4 py-1.5 rounded-full border border-amber-200 dark:border-amber-900/60 shadow-2xs max-w-md text-center">
                🔒 Messages are end-to-end simulated via WhatsApp Cloud API webhook delivery pipeline.
              </div>
            </div>

            {messages.map((msg) => {
              const isOutbound = msg.direction === 'outbound';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-md lg:max-w-lg break-words rounded-[22px] px-4 py-2.5 shadow-xs relative text-xs leading-relaxed ${
                      isOutbound
                        ? 'bg-[#d9fdd3] dark:bg-[#005c4b] text-[#0F172A] dark:text-[#F1F5F9] rounded-tr-xs'
                        : 'bg-white dark:bg-[#202c33] text-[#0F172A] dark:text-[#F1F5F9] rounded-tl-xs'
                    }`}
                  >
                    <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    <div className="flex items-center justify-end space-x-1.5 mt-1 text-[10px] text-[#475569] dark:text-[#94A3B8]">
                      <span>
                        {new Date(msg.timestamp).toLocaleTimeString('en-IN', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                      {isOutbound && renderStatusTicks(msg.deliveryStatus, msg.retryCount)}
                    </div>
                  </div>
                </div>
              );
            })}

            {messages.length === 0 && !isLoadingMessages && (
              <div className="text-center py-12 text-[#475569] dark:text-[#94A3B8] text-xs">
                No WhatsApp messages yet. Select a quick template or type below to initiate outreach!
              </div>
            )}

            <div ref={chatBottomRef} />
          </div>

          {/* Proactive Compliance Notice (Quiet Hours / Opt-out / Caps) */}
          {complianceStatus && !complianceStatus.allowed && !sendError && (
            <div
              className={`px-3 sm:px-4 py-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 ${
                isHardBlocked
                  ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900/50 text-rose-800 dark:text-rose-200'
                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900/50 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center space-x-2 min-w-0">
                {isHardBlocked ? (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                ) : (
                  <Clock className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                )}
                <span className="break-words">{complianceStatus.reason}</span>
              </div>
              {isManager && isOverridableCode(complianceStatus.code) && (
                <label className="inline-flex items-center gap-2 cursor-pointer shrink-0 select-none font-medium text-amber-950 dark:text-amber-100">
                  <input
                    type="checkbox"
                    checked={managerOverrideEnabled}
                    onChange={(e) => setManagerOverrideEnabled(e.target.checked)}
                    className="w-4 h-4 rounded border-amber-400 text-[#00695C] focus:ring-[#00695C]"
                  />
                  <span className="whitespace-nowrap">Enable Manager Override</span>
                </label>
              )}
            </div>
          )}

          {/* Error Banner */}
          {sendError && (
            <div role="alert" aria-live="assertive" className="px-3 sm:px-4 py-2 bg-rose-50 dark:bg-rose-950/60 border-t border-rose-200 dark:border-rose-900/50 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0">
              <div className="flex items-center space-x-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                <span className="break-words">{sendError}</span>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                {isManager &&
                  sendErrorCode !== 'LEAD_OPTED_OUT' &&
                  sendErrorCode !== 'LEAD_BLOCKED' &&
                  (isOverridableCode(sendErrorCode) ||
                    sendError.toLowerCase().includes('cap') ||
                    sendError.toLowerCase().includes('quiet') ||
                    sendError.includes('429')) && (
                    <button
                      type="button"
                      onClick={() => handleSendMessage(undefined, true)}
                      disabled={isSending}
                      className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-lg text-[11px] font-semibold transition-colors min-h-[36px] whitespace-nowrap"
                    >
                      Send with Manager Override
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => {
                    setSendError(null);
                    setSendErrorCode(null);
                    setFailedPendingText(null);
                  }}
                  className="text-rose-500 hover:text-rose-700 dark:hover:text-rose-200 font-bold text-xs p-2"
                  aria-label="Dismiss error"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Message Input Box */}
          <form
            onSubmit={handleSendMessage}
            className="p-2.5 sm:p-3 bg-[#F8FAF9] dark:bg-[#161A19] border-t border-[#E2E8F0]/30 dark:border-[#334155]/30 flex items-center space-x-2 shrink-0"
          >
            <input
              id="input-whatsapp-message"
              type="text"
              aria-label={`Message to ${activeLead.name}`}
              disabled={isHardBlocked}
              placeholder={
                isHardBlocked
                  ? `Messaging blocked for ${activeLead.name}`
                  : isSoftBlockedWithoutOverride
                    ? 'Enable Manager Override above to send...'
                    : `Message ${activeLead.name}...`
              }
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              className="flex-1 min-w-0 min-h-[44px] px-4 sm:px-5 py-2.5 bg-[#F1F5F4] dark:bg-[#1E293B] border border-[#CBD5E1] dark:border-[#334155] rounded-full text-base sm:text-xs text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#64748B] dark:placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <button
              id="btn-send-whatsapp-message"
              type="submit"
              disabled={isSending || !inputText.trim() || isComposerBlocked}
              className="w-11 h-11 rounded-full bg-[#00695C] hover:bg-[#005449] disabled:opacity-50 disabled:cursor-not-allowed text-white flex items-center justify-center shadow-xs transition-colors flex-shrink-0"
              title={isComposerBlocked ? (complianceStatus?.reason || 'Blocked by compliance rules') : 'Send WhatsApp message'}
              aria-label="Send WhatsApp message"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <div className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} flex-1 flex-col items-center justify-center p-8 text-center text-[#475569]`}>
          <MessageSquare className="w-12 h-12 text-[#E2E8F0] dark:text-[#475569] mb-3" />
          <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            No Lead Selected
          </h3>
          <p className="text-xs text-[#475569]">Pick a lead from the left pane to view conversation</p>
        </div>
      )}
      </div>
    </div>
  );
};
