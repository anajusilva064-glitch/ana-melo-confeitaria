'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { CustomerEventType } from '@/types';
import { CUSTOMER_EVENT_TYPE_LABELS, formatDayMonthBR } from '@/lib/loyalty';
import { formatCurrency } from '@/lib/utils';
import {
  Calendar,
  CheckCircle2,
  Download,
  Heart,
  Lock,
  LogOut,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  User,
  X,
} from 'lucide-react';

const MONTHS = [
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

const EVENT_TYPE_OPTIONS: { value: CustomerEventType; label: string }[] = [
  { value: 'birthday_kids', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_kids },
  { value: 'birthday_adult', label: CUSTOMER_EVENT_TYPE_LABELS.birthday_adult },
  { value: 'wedding', label: CUSTOMER_EVENT_TYPE_LABELS.wedding },
  { value: 'baptism', label: CUSTOMER_EVENT_TYPE_LABELS.baptism },
  { value: 'corporate', label: CUSTOMER_EVENT_TYPE_LABELS.corporate },
  { value: 'other', label: CUSTOMER_EVENT_TYPE_LABELS.other },
];

export default function CustomerAccountModal() {
  const {
    customerAccount,
    myOrders,
    isLoadingOrders,
    rememberedGuest,
    isAccountModalOpen,
    setIsAccountModalOpen,
    accountModalTab,
    setAccountModalTab,
    login,
    register,
    logout,
    sendPasswordReset,
    updateProfile,
    deleteAccountData,
    addSavedDate,
    removeSavedDate,
    refreshMyOrders,
  } = useCustomerAuth();

  // Formulário Login / Cadastro
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regAcceptedPrivacy, setRegAcceptedPrivacy] = useState(true);
  const [regMarketingOptIn, setRegMarketingOptIn] = useState(true);

  // Perfil
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileMarketingOptIn, setProfileMarketingOptIn] = useState(true);

  // Nova data especial
  const [showAddDate, setShowAddDate] = useState(false);
  const [dateLabel, setDateLabel] = useState('');
  const [dateType, setDateType] = useState<CustomerEventType>('birthday_kids');
  const [dateDay, setDateDay] = useState(15);
  const [dateMonth, setDateMonth] = useState(6);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!isAccountModalOpen) {
      setFeedback(null);
      return;
    }

    if (customerAccount) {
      setProfileName(customerAccount.fullName);
      setProfilePhone(customerAccount.phone);
      setProfileMarketingOptIn(customerAccount.marketingOptIn);
      if (accountModalTab === 'login' || accountModalTab === 'register') {
        setAccountModalTab('orders');
      }
    } else {
      if (!regName && rememberedGuest.name) setRegName(rememberedGuest.name);
      if (!regPhone && rememberedGuest.phone) setRegPhone(rememberedGuest.phone);
      if (!regEmail && rememberedGuest.email) setRegEmail(rememberedGuest.email);
      if (!loginEmail && rememberedGuest.email) setLoginEmail(rememberedGuest.email);
      if (accountModalTab !== 'login' && accountModalTab !== 'register') {
        setAccountModalTab('login');
      }
    }
  }, [
    isAccountModalOpen,
    customerAccount,
    accountModalTab,
    setAccountModalTab,
    rememberedGuest.email,
    rememberedGuest.name,
    rememberedGuest.phone,
    regName,
    regPhone,
    regEmail,
    loginEmail,
  ]);

  if (!isAccountModalOpen) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const res = await login(loginEmail, loginPassword);
    setSubmitting(false);
    if (res.success) {
      setLoginPassword('');
      setFeedback({ type: 'success', text: res.message || 'Login realizado!' });
      setAccountModalTab('orders');
    } else {
      setFeedback({ type: 'error', text: res.message || 'Não foi possível entrar.' });
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regAcceptedPrivacy) {
      setFeedback({
        type: 'error',
        text: 'Para criar sua conta, confirme a leitura da Política de Privacidade e Termos de Uso.',
      });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const res = await register({
      fullName: regName,
      phone: regPhone,
      email: regEmail,
      password: regPassword,
      marketingOptIn: regMarketingOptIn,
    });
    setSubmitting(false);
    if (res.success) {
      setRegPassword('');
      setFeedback({ type: 'success', text: res.message || 'Conta criada!' });
      if (!res.requiresEmailConfirmation) {
        setAccountModalTab('orders');
      }
    } else {
      setFeedback({ type: 'error', text: res.message || 'Erro ao criar conta.' });
    }
  };

  const handleResetPassword = async () => {
    setSubmitting(true);
    setFeedback(null);
    const res = await sendPasswordReset(loginEmail);
    setSubmitting(false);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const res = await updateProfile({
      fullName: profileName,
      phone: profilePhone,
      marketingOptIn: profileMarketingOptIn,
    });
    setSubmitting(false);
    setFeedback({
      type: res.success ? 'success' : 'error',
      text: res.message || (res.success ? 'Perfil atualizado!' : 'Erro ao atualizar.'),
    });
  };

  const handleExportMyData = () => {
    if (!customerAccount) return;
    const payload = {
      exportadoEm: new Date().toISOString(),
      perfil: {
        nome: customerAccount.fullName,
        email: customerAccount.email,
        whatsapp: customerAccount.phone,
        autorizacaoLembretesWhatsApp: customerAccount.marketingOptIn,
        politicaAceitaEm: customerAccount.privacyAcceptedAt,
      },
      datasSalvas: customerAccount.savedEvents,
      pedidos: myOrders.map((o) => ({
        numero: o.orderNumber,
        data: o.scheduledDate,
        ocasiao: o.eventLabel,
        valorTotal: o.totalAmount,
        status: o.orderStatus,
        itens: o.items.map((i) => `${i.quantity}x ${i.productName}`),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meus-dados-ana-melo-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'success', text: 'Arquivo com seus dados (LGPD) baixado com sucesso!' });
  };

  const handleDeleteMyData = async () => {
    if (
      !confirm(
        'Deseja apagar seus dados pessoais, datas salvas e cancelar qualquer lembrete de WhatsApp? Você será desconectado.'
      )
    ) {
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const res = await deleteAccountData();
    setSubmitting(false);
    setFeedback({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const handleAddDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dateLabel.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    const currentYear = new Date().getFullYear();
    const res = await addSavedDate({
      label: dateLabel.trim(),
      eventType: dateType,
      eventDay: Math.max(1, Math.min(31, Number(dateDay) || 1)),
      eventMonth: Math.max(1, Math.min(12, Number(dateMonth) || 1)),
      originYear: currentYear - 1,
    });
    setSubmitting(false);
    if (res.success) {
      setDateLabel('');
      setShowAddDate(false);
      setFeedback({ type: 'success', text: 'Data especial salva! Te lembraremos antes da festa.' });
    } else {
      setFeedback({ type: 'error', text: res.message || 'Erro ao salvar data.' });
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'received':
        return 'Recebido / Agendado';
      case 'preparing':
        return 'Em Preparo';
      case 'ready':
        return 'Pronto para Retirada';
      case 'finished':
        return 'Entregue';
      case 'cancelled':
        return 'Cancelado';
      default:
        return status;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      onClick={() => setIsAccountModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md bg-white rounded-[28px] border border-[#2E1609]/[0.1] shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-[#241208] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-serif text-lg font-semibold tracking-[-0.01em] truncate">
              {customerAccount
                ? `Olá, ${customerAccount.fullName.split(' ')[0] || 'Cliente'}`
                : 'Minha Conta'}
            </h2>
            <p className="text-[11px] text-[#D8C4B2] truncate">
              {customerAccount
                ? customerAccount.email
                : 'Peça mais rápido, acompanhe pedidos e salve datas especiais'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAccountModalOpen(false)}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {feedback && (
            <div
              className={`p-3 rounded-2xl border text-xs flex items-start gap-2 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{feedback.text}</span>
            </div>
          )}

          {!customerAccount ? (
            <>
              {/* Pills Entrar / Criar conta */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F3EDE4]">
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setAccountModalTab('login');
                  }}
                  className={`py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    accountModalTab === 'login'
                      ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                      : 'text-[#7A6353] hover:text-[#241208]'
                  }`}
                >
                  Entrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setAccountModalTab('register');
                  }}
                  className={`py-2 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                    accountModalTab === 'register'
                      ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                      : 'text-[#7A6353] hover:text-[#241208]'
                  }`}
                >
                  Criar conta
                </button>
              </div>

              {accountModalTab === 'login' ? (
                <form onSubmit={handleLoginSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">E-mail</label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder="seu@email.com"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">Senha</label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        placeholder="Sua senha"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleResetPassword()}
                      disabled={submitting}
                      className="text-[11px] text-[#9B6B36] hover:underline cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-50 text-white font-semibold text-xs shadow-[0_2px_8px_rgba(36,18,8,0.18)] cursor-pointer"
                  >
                    {submitting ? 'Entrando...' : 'Entrar na minha conta'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit} className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">
                      Nome completo *
                    </label>
                    <div className="relative">
                      <User className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        placeholder="Como podemos te chamar?"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">
                      WhatsApp com DDD *
                    </label>
                    <div className="relative">
                      <Phone className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        placeholder="(44) 99999-9999"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">E-mail *</label>
                    <div className="relative">
                      <Mail className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        required
                        placeholder="seu@email.com"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">
                      Crie uma senha (mín. 6 caracteres) *
                    </label>
                    <div className="relative">
                      <Lock className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="password"
                        required
                        minLength={6}
                        placeholder="••••••••"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full pl-9 pr-3.5 py-2.5 rounded-xl apple-input"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    <label className="flex items-start gap-2 cursor-pointer text-[11px] text-[#5A4435]">
                      <input
                        type="checkbox"
                        checked={regAcceptedPrivacy}
                        onChange={(e) => setRegAcceptedPrivacy(e.target.checked)}
                        className="mt-0.5 rounded accent-[#241208]"
                      />
                      <span>
                        Li e concordo com a{' '}
                        <Link
                          href="/privacidade"
                          onClick={() => setIsAccountModalOpen(false)}
                          className="font-semibold text-[#9B6B36] underline"
                        >
                          Política de Privacidade (LGPD)
                        </Link>{' '}
                        e os{' '}
                        <Link
                          href="/termos"
                          onClick={() => setIsAccountModalOpen(false)}
                          className="font-semibold text-[#9B6B36] underline"
                        >
                          Termos de Uso
                        </Link>
                        . *
                      </span>
                    </label>

                    <label className="flex items-start gap-2 cursor-pointer text-[11px] text-[#5A4435]">
                      <input
                        type="checkbox"
                        checked={regMarketingOptIn}
                        onChange={(e) => setRegMarketingOptIn(e.target.checked)}
                        className="mt-0.5 rounded accent-[#241208]"
                      />
                      <span>
                        Autorizo receber lembretes das minhas datas comemorativas pelo WhatsApp (posso
                        cancelar quando quiser).
                      </span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-50 text-white font-semibold text-xs shadow-[0_2px_8px_rgba(36,18,8,0.18)] cursor-pointer"
                  >
                    {submitting ? 'Criando conta...' : 'Criar conta grátis'}
                  </button>
                </form>
              )}

              <p className="text-[11px] text-[#8E7765] text-center leading-relaxed pt-1">
                Criar conta é opcional — você também pode fechar seu pedido direto na sacola sem senha.
              </p>
            </>
          ) : (
            <>
              {/* Abas do Cliente Logado */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#F3EDE4]">
                {(
                  [
                    { id: 'orders', label: 'Pedidos', icon: ShoppingBag },
                    { id: 'dates', label: 'Datas', icon: Heart },
                    { id: 'profile', label: 'Dados', icon: User },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setFeedback(null);
                        setAccountModalTab(tab.id);
                      }}
                      className={`py-2 px-2 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        accountModalTab === tab.id
                          ? 'bg-white text-[#241208] shadow-[0_1px_3px_rgba(46,22,9,0.08)]'
                          : 'text-[#7A6353] hover:text-[#241208]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* ABA: MEUS PEDIDOS */}
              {accountModalTab === 'orders' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8E7765]">
                      Histórico ({myOrders.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void refreshMyOrders()}
                      disabled={isLoadingOrders}
                      className="text-[11px] font-medium text-[#9B6B36] hover:text-[#241208] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${isLoadingOrders ? 'animate-spin' : ''}`} />
                      <span>Atualizar</span>
                    </button>
                  </div>

                  {isLoadingOrders && myOrders.length === 0 ? (
                    <div className="py-8 text-center text-[#8E7765]">Buscando seus pedidos...</div>
                  ) : myOrders.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-center space-y-1.5">
                      <ShoppingBag className="w-6 h-6 text-[#C69255] mx-auto" />
                      <div className="font-semibold text-[#241208]">Nenhum pedido ainda</div>
                      <p className="text-[11px] text-[#7A6353]">
                        Seus próximos pedidos feitos pelo site aparecerão automaticamente aqui!
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {myOrders.map((ord) => (
                        <div
                          key={ord.id}
                          className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="font-mono font-bold text-[#241208]">
                                {ord.orderNumber}
                              </span>
                              {ord.eventLabel && (
                                <span className="px-2 py-0.5 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[10px] font-semibold truncate">
                                  {ord.eventLabel}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white border border-[#2E1609]/[0.08] text-[#5A4435] shrink-0">
                              {statusLabel(ord.orderStatus)}
                            </span>
                          </div>

                          <div className="text-[11px] text-[#6A5545]">
                            {ord.items.map((it) => `${it.quantity}x ${it.productName}`).join(', ')}
                          </div>

                          <div className="flex items-center justify-between pt-1.5 border-t border-[#2E1609]/[0.06] text-[11px]">
                            <span className="text-[#7A6353] inline-flex items-center gap-1">
                              <Calendar className="w-3 h-3 text-[#C69255]" />
                              {ord.scheduledDate
                                ? `${ord.scheduledDate.split('-').reverse().join('/')} · ${ord.scheduledTime}`
                                : 'Pronta entrega'}
                            </span>
                            <span className="font-semibold text-[#241208] tabular-nums">
                              {formatCurrency(ord.totalAmount)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ABA: MINHAS DATAS */}
              {accountModalTab === 'dates' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-[#7A6353]">
                      Salve aniversários e comemorações para receber nosso lembrete com antecedência.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddDate((v) => !v)}
                      className="px-3 py-1.5 rounded-full bg-[#241208] text-white text-[11px] font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Nova data</span>
                    </button>
                  </div>

                  {showAddDate && (
                    <form
                      onSubmit={handleAddDate}
                      className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-2.5"
                    >
                      <input
                        type="text"
                        required
                        placeholder="Ex: Aniversário do Miguel"
                        value={dateLabel}
                        onChange={(e) => setDateLabel(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      />
                      <select
                        value={dateType}
                        onChange={(e) => setDateType(e.target.value as CustomerEventType)}
                        className="w-full px-3 py-2 rounded-xl apple-input"
                      >
                        {EVENT_TYPE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={1}
                          max={31}
                          value={dateDay}
                          onChange={(e) => setDateDay(Number(e.target.value))}
                          placeholder="Dia"
                          className="w-full px-3 py-2 rounded-xl apple-input text-center"
                        />
                        <select
                          value={dateMonth}
                          onChange={(e) => setDateMonth(Number(e.target.value))}
                          className="w-full px-2.5 py-2 rounded-xl apple-input"
                        >
                          {MONTHS.map((m, idx) => (
                            <option key={m} value={idx + 1}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowAddDate(false)}
                          className="px-3 py-1.5 rounded-full bg-white border border-[#2E1609]/[0.1] text-[#6A5545] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={submitting}
                          className="px-4 py-1.5 rounded-full bg-[#241208] text-white font-medium cursor-pointer"
                        >
                          Salvar
                        </button>
                      </div>
                    </form>
                  )}

                  {customerAccount.savedEvents.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] text-center space-y-1">
                      <Heart className="w-6 h-6 text-[#C69255] mx-auto" />
                      <div className="font-semibold text-[#241208]">Nenhuma data salva</div>
                      <p className="text-[11px] text-[#7A6353]">
                        Adicione aniversários aqui ou informe a ocasião ao finalizar sua encomenda.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {customerAccount.savedEvents.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-[#9B6B36] tabular-nums">
                                {formatDayMonthBR(ev.eventDay, ev.eventMonth)}
                              </span>
                              <span className="font-medium text-[#241208] truncate">{ev.label}</span>
                            </div>
                            <span className="text-[10px] text-[#8E7765]">
                              {CUSTOMER_EVENT_TYPE_LABELS[ev.eventType] || 'Comemoração'}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void removeSavedDate(ev.id)}
                            className="p-1.5 rounded-full hover:bg-rose-50 text-[#9A8472] hover:text-rose-600 cursor-pointer"
                            title="Remover data"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* ABA: MEUS DADOS */}
              {accountModalTab === 'profile' && (
                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">Nome completo</label>
                    <input
                      type="text"
                      required
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">WhatsApp</label>
                    <input
                      type="tel"
                      value={profilePhone}
                      onChange={(e) => setProfilePhone(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#5A4435] block">E-mail</label>
                    <input
                      type="email"
                      disabled
                      value={customerAccount.email}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-[#F3EDE4] text-[#7A6353] border border-[#2E1609]/[0.07]"
                    />
                  </div>

                  {/* Preferência LGPD de lembretes */}
                  <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={profileMarketingOptIn}
                      onChange={(e) => setProfileMarketingOptIn(e.target.checked)}
                      className="mt-0.5 rounded accent-[#241208]"
                    />
                    <span className="text-[11px] text-[#5A4435] leading-relaxed">
                      <strong className="text-[#241208] block">Lembretes anuais pelo WhatsApp</strong>
                      Autorizo receber aviso antecipado das minhas datas comemorativas salvas.
                    </span>
                  </label>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                    <button
                      type="button"
                      onClick={() => void logout()}
                      className="px-3.5 py-2 rounded-full bg-[#F3EDE4] hover:bg-[#EAE0D2] text-[#5A4435] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sair</span>
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium cursor-pointer"
                    >
                      {submitting ? 'Salvando...' : 'Salvar dados'}
                    </button>
                  </div>

                  {/* Direitos do Titular (LGPD Art. 18) */}
                  <div className="pt-3 border-t border-[#2E1609]/[0.08] space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#6A5545]">
                      <ShieldCheck className="w-3.5 h-3.5 text-[#C69255]" />
                      <span>Privacidade & Direitos LGPD</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportMyData}
                        className="px-3 py-1.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-[#9B6B36]" />
                        <span>Exportar meus dados</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMyData()}
                        disabled={submitting}
                        className="px-3 py-1.5 rounded-full bg-rose-50 hover:bg-rose-100 border border-rose-200/80 text-rose-700 text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Apagar meus dados</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
