'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { isSupabaseConfigured } from '@/lib/supabase';
import {
  listAdminUsers,
  approveUserAccess,
  rejectUserAccess,
  deleteUserAccess,
  updateAdminPassword,
  AdminUserProfile,
} from '@/lib/supabase-auth';
import {
  Settings,
  Save,
  Check,
  Sparkles,
  Store,
  ShieldCheck,
  Calendar,
  ExternalLink,
  CreditCard,
  QrCode,
  Clock,
  Ban,
  Plus,
  Trash2,
  AlertTriangle,
  Users,
  UserCheck,
  UserX,
  RefreshCw,
  KeyRound,
  Phone,
  Smartphone,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cloud,
  CloudOff,
  Upload,
  Download,
} from 'lucide-react';
import QRCode from 'qrcode';
import { generatePixPayload, validatePixKey, formatPixKey } from '@/lib/pix';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import { getAdminAuthHeaders } from '@/lib/auth-headers';

export default function AdminConfiguracoesPage() {
  const {
    settings,
    updateSettings,
    addBlockedDate,
    removeBlockedDate,
    ingredients,
    recipes,
    products,
    transactions,
    productionTasks,
    cloudSyncState,
    lastCloudSyncAt,
    cloudSyncError,
    pullFromCloud,
    pushAllLocalToCloud,
  } = useStore();

  const [formData, setFormData] = useState(settings);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [cloudActionMsg, setCloudActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [isRunningCloudAction, setIsRunningCloudAction] = useState(false);

  const handleManualPushCloud = async () => {
    setIsRunningCloudAction(true);
    setCloudActionMsg(null);
    const res = await pushAllLocalToCloud();
    setIsRunningCloudAction(false);
    setCloudActionMsg({ ok: res.success, text: res.message });
  };

  const handleManualPullCloud = async () => {
    setIsRunningCloudAction(true);
    setCloudActionMsg(null);
    const res = await pullFromCloud();
    setIsRunningCloudAction(false);
    setCloudActionMsg({ ok: res.success, text: res.message });
  };

  // Estado para gestão de usuários Supabase
  const [adminUsers, setAdminUsers] = useState<AdminUserProfile[]>([]);
  const [isLoadingUsers, setIsLoadingUsers] = useState(false);
  const [userActionMessage, setUserActionMessage] = useState<string | null>(null);

  // Estado para redefinição de senha pelo próprio administrador
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<{ success?: boolean; message?: string } | null>(null);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPasswordInput || newPasswordInput.length < 6) {
      setPasswordStatus({ success: false, message: 'A senha deve ter pelo menos 6 caracteres.' });
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordStatus({ success: false, message: 'As senhas não coincidem. Digite a mesma senha nos dois campos.' });
      return;
    }

    setIsUpdatingPassword(true);
    setPasswordStatus(null);
    const res = await updateAdminPassword(newPasswordInput);
    setIsUpdatingPassword(false);
    setPasswordStatus(res);
    if (res.success) {
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      setTimeout(() => setPasswordStatus(null), 4000);
    }
  };

  // Estados para Conexão Direta WhatsApp (QR Code Nativo)
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'checking'>('checking');
  const [qrCodeImage, setQrCodeImage] = useState<string | null>(null);
  const [isLoadingQr, setIsLoadingQr] = useState<boolean>(false);
  const [connectedPhone, setConnectedPhone] = useState<string | null>(null);
  const [testPhoneNumber, setTestPhoneNumber] = useState<string>('');
  const [testSendStatus, setTestSendStatus] = useState<string | null>(null);
  const [isSendingTest, setIsSendingTest] = useState<boolean>(false);

  const isConnectingRef = useRef(false);

  const checkWhatsAppStatus = useCallback(async () => {
    try {
      const headers = await getAdminAuthHeaders();
      const res = await fetch('/api/whatsapp/status', { cache: 'no-store', headers });
      const data = await res.json();
      if (data.connected || data.conectado) {
        isConnectingRef.current = false;
        setConnectionStatus('connected');
        setConnectedPhone(data.numeroConectado || 'WhatsApp Conectado');
        setQrCodeImage(null);
      } else if (data.qrCode || data.qrCodeDataUrl) {
        setConnectionStatus('connecting');
        setQrCodeImage(data.qrCode || data.qrCodeDataUrl);
      } else if (!isConnectingRef.current) {
        setConnectionStatus('disconnected');
      }
    } catch {
      if (!isConnectingRef.current) {
        setConnectionStatus('disconnected');
      }
    }
  }, []);

  useEffect(() => {
    checkWhatsAppStatus();
    const interval = setInterval(() => {
      checkWhatsAppStatus();
    }, 3500);
    return () => clearInterval(interval);
  }, [checkWhatsAppStatus]);

  const handleGenerateQrCode = async (forcarNovo = false) => {
    setIsLoadingQr(true);
    isConnectingRef.current = true;
    setConnectionStatus('connecting');
    try {
      const headers = await getAdminAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/whatsapp/qr', {
        method: 'POST',
        headers,
        body: JSON.stringify({ forcarNovoQr: forcarNovo }),
      });
      const data = await res.json();
      if (data.qrCode || data.qrCodeDataUrl) {
        setQrCodeImage(data.qrCode || data.qrCodeDataUrl);
        setConnectionStatus('connecting');
      } else if (data.connected || data.conectado) {
        isConnectingRef.current = false;
        setConnectionStatus('connected');
        setConnectedPhone(data.numeroConectado);
      } else if (data.ultimoErro || data.status === 'ERRO') {
        isConnectingRef.current = false;
        alert(data.ultimoErro || 'Erro ao gerar QR Code do WhatsApp. Tente novamente.');
        setConnectionStatus('disconnected');
      }
    } catch (err: unknown) {
      isConnectingRef.current = false;
      const msg = err instanceof Error ? err.message : 'Erro na requisição';
      alert(msg);
      setConnectionStatus('disconnected');
    } finally {
      setIsLoadingQr(false);
    }
  };

  const handleDisconnectWhatsApp = async () => {
    if (!confirm('Deseja realmente desconectar o WhatsApp do ateliê?')) return;
    try {
      isConnectingRef.current = false;
      const headers = await getAdminAuthHeaders();
      await fetch('/api/whatsapp/disconnect', { method: 'POST', headers });
      setConnectionStatus('disconnected');
      setQrCodeImage(null);
      setConnectedPhone(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao desconectar';
      alert(msg);
    }
  };

  const handleSendTestMessage = async () => {
    if (!testPhoneNumber.trim()) {
      alert('Informe um número de WhatsApp com DDD para testar (ex: 44999739472).');
      return;
    }
    setIsSendingTest(true);
    setTestSendStatus(null);
    try {
      const headers = await getAdminAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/whatsapp/send-notification', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: testPhoneNumber,
          message: '🎂 *Ana Melo Confeitaria*: Teste de conexão direta do WhatsApp realizado com sucesso! O sistema está pronto para disparar notificações automáticas.',
          orderNumber: '#TESTE',
          status: 'ready',
          customerName: 'Cliente Teste',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setTestSendStatus('Mensagem de teste enviada com sucesso no WhatsApp!');
      } else {
        setTestSendStatus(`Falha no envio: ${data.error || 'Verifique se o número possui WhatsApp'}`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro';
      setTestSendStatus(`Erro: ${msg}`);
    } finally {
      setIsSendingTest(false);
      setTimeout(() => setTestSendStatus(null), 5000);
    }
  };

  const fetchUsers = async () => {
    if (!isSupabaseConfigured) return;
    setIsLoadingUsers(true);
    const users = await listAdminUsers();
    setAdminUsers(users);
    setIsLoadingUsers(false);
  };

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleApprove = async (userId: string) => {
    setUserActionMessage(null);
    const ok = await approveUserAccess(userId, 'current-admin');
    if (ok) {
      setUserActionMessage('Usuário aprovado com sucesso!');
      await fetchUsers();
    } else {
      setUserActionMessage('Erro ao aprovar usuário.');
    }
    setTimeout(() => setUserActionMessage(null), 3500);
  };

  const handleReject = async (userId: string) => {
    setUserActionMessage(null);
    const ok = await rejectUserAccess(userId);
    if (ok) {
      setUserActionMessage('Acesso do usuário recusado/revogado.');
      await fetchUsers();
    } else {
      setUserActionMessage('Erro ao alterar status do usuário.');
    }
    setTimeout(() => setUserActionMessage(null), 3500);
  };

  const handleDeleteUser = async (userId: string) => {
    if (!confirm('Deseja realmente remover o registro deste usuário da lista de autorizações?')) {
      return;
    }
    setUserActionMessage(null);
    const ok = await deleteUserAccess(userId);
    if (ok) {
      setUserActionMessage('Usuário removido da lista.');
      await fetchUsers();
    } else {
      setUserActionMessage('Erro ao excluir usuário.');
    }
    setTimeout(() => setUserActionMessage(null), 3500);
  };

  React.useEffect(() => {
    setFormData(settings);
  }, [settings]);

  // Estados para Testador e Validação do Pix e Cartão
  const [showPixTester, setShowPixTester] = useState(false);
  const [testPixAmount, setTestPixAmount] = useState('10.00');
  const [testPixQrUrl, setTestPixQrUrl] = useState('');
  const [testPixPayload, setTestPixPayload] = useState('');
  const [copiedTestPix, setCopiedTestPix] = useState(false);
  const [copiedFormattedKey, setCopiedFormattedKey] = useState(false);
  const [showCardGuide, setShowCardGuide] = useState(false);
  const [mpStatus, setMpStatus] = useState<{ configured: boolean; isSandbox: boolean; loading: boolean }>({
    configured: false,
    isSandbox: false,
    loading: true,
  });

  useEffect(() => {
    fetch('/api/payments/mercadopago/config', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        setMpStatus({
          configured: Boolean(data?.configured),
          isSandbox: Boolean(data?.isSandbox),
          loading: false,
        });
      })
      .catch(() => setMpStatus({ configured: false, isSandbox: false, loading: false }));
  }, []);

  const pixKeyValidation = validatePixKey(formData.pixKey, formData.pixKeyType);

  useEffect(() => {
    if (!showPixTester) return;
    const amount = parseFloat(testPixAmount) || 10.00;
    const payload = generatePixPayload({
      pixKey: formData.pixKey,
      keyType: formData.pixKeyType,
      merchantName: formData.pixReceiverName || 'Ana Melo',
      merchantCity: formData.pixCity || 'UMUARAMA',
      amount,
      txId: '***',
    });
    setTestPixPayload(payload);
    QRCode.toDataURL(payload, {
      width: 260,
      margin: 1,
      color: { dark: '#2E1609', light: '#FFFFFF' },
    })
      .then(setTestPixQrUrl)
      .catch((err) => console.warn('Erro ao gerar QR Code de teste:', err));
  }, [showPixTester, formData.pixKey, formData.pixKeyType, formData.pixReceiverName, formData.pixCity, testPixAmount]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(formData);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2500);
  };

  return (
    <div className="space-y-6 max-w-4xl pb-16">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
          Configurações
        </h1>
        <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
          Dados da confeitaria, nuvem (Supabase), pagamentos (Pix e Cartão), sinal de 50%, WhatsApp e acessos do painel.
        </p>
      </div>

      {/* SINCRONIZAÇÃO COMPLETA EM NUVEM (SUPABASE) */}
      <section
        id="sincronizacao-nuvem"
        className="p-5 sm:p-6 rounded-[24px] apple-card space-y-4 scroll-mt-20"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2E1609]/[0.06] pb-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {cloudSyncState === 'table_missing' || cloudSyncState === 'error' || cloudSyncState === 'offline' ? (
              <CloudOff className="w-4 h-4 text-amber-600 shrink-0" />
            ) : (
              <Cloud className="w-4 h-4 text-[#C69255] shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[#241208]">
                Sincronização em Nuvem (Supabase)
              </h2>
              <p className="text-[11px] text-[#7A6353]">
                Mantém Estoque, Ficha Técnica, Cardápio, Sabores, Financeiro, To-Do e Configurações iguais em qualquer PC ou celular.
              </p>
            </div>
          </div>

          <span
            className={`px-3 py-1 rounded-full text-[11px] font-semibold self-start sm:self-auto whitespace-nowrap shrink-0 border ${
              cloudSyncState === 'synced'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : cloudSyncState === 'syncing'
                ? 'bg-[#FAF3EA] text-[#9B6B36] border-[#EED9BD]'
                : cloudSyncState === 'table_missing'
                ? 'bg-amber-50 text-amber-800 border-amber-200'
                : cloudSyncState === 'error'
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-stone-100 text-stone-600 border-stone-200'
            }`}
          >
            {cloudSyncState === 'synced'
              ? 'Sincronizado na nuvem'
              : cloudSyncState === 'syncing'
              ? 'Sincronizando...'
              : cloudSyncState === 'table_missing'
              ? 'Aguardando tabela no Supabase'
              : cloudSyncState === 'error'
              ? 'Erro na sincronização'
              : 'Offline / Local'}
          </span>
        </div>

        {/* Resumo dos módulos locais / sincronizados */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-center">
          {[
            { label: 'Insumos', value: ingredients.length },
            { label: 'Receitas', value: recipes.length },
            { label: 'Produtos', value: products.length },
            { label: 'Financeiro', value: transactions.length },
            { label: 'Produção', value: productionTasks.length },
          ].map((stat) => (
            <div
              key={stat.label}
              className="px-3 py-2.5 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.06]"
            >
              <span className="text-base font-semibold text-[#241208] tabular-nums block">
                {stat.value}
              </span>
              <span className="text-[10px] font-medium text-[#8E7765]">{stat.label}</span>
            </div>
          ))}
        </div>

        {cloudSyncState === 'table_missing' && (
          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-xs text-amber-900 space-y-1">
            <p className="font-semibold">Falta rodar 1 script SQL no Supabase</p>
            <p className="text-[11px] leading-relaxed">
              Execute o arquivo <code>supabase_full_sync.sql</code> no <strong>SQL Editor</strong> do seu painel Supabase e depois clique em <strong>Enviar dados deste PC para a nuvem</strong> abaixo.
            </p>
          </div>
        )}

        {cloudSyncError && cloudSyncState === 'error' && (
          <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {cloudSyncError}
          </div>
        )}

        {cloudActionMsg && (
          <div
            className={`p-3 rounded-2xl border text-xs font-medium ${
              cloudActionMsg.ok
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {cloudActionMsg.text}
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-[#8E7765]">
            {lastCloudSyncAt
              ? `Última sincronização: ${lastCloudSyncAt.toLocaleTimeString('pt-BR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              : 'Use o botão ao lado no PC onde você cadastrou o estoque para subir tudo agora.'}
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isRunningCloudAction}
              onClick={handleManualPullCloud}
              className="px-4 py-2 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 text-[#8A6D53]" />
              <span>Baixar da nuvem</span>
            </button>

            <button
              type="button"
              disabled={isRunningCloudAction}
              onClick={handleManualPushCloud}
              className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#DDA96D]" />
              <span>
                {isRunningCloudAction ? 'Sincronizando...' : 'Enviar dados deste PC para a nuvem'}
              </span>
            </button>
          </div>
        </div>
      </section>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Identidade do Ateliê & Privacidade */}
        <div className="p-6 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs space-y-4">
          <div className="flex items-center gap-2 border-b border-[#F2E8DF] pb-3">
            <Store className="w-4 h-4 text-[#C69255]" />
            <h2 className="font-serif text-base font-bold text-[#2E1609]">
              Dados do Ateliê & Contato
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">Nome Fantasia</label>
              <input
                type="text"
                value={formData.storeName}
                onChange={(e) => setFormData({ ...formData, storeName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609] font-medium"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">Slogan / Frase de Destaque</label>
              <input
                type="text"
                value={formData.tagline}
                onChange={(e) => setFormData({ ...formData, tagline: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609]"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">
                WhatsApp de Vendas (receberá os pedidos formatados)
              </label>
              <input
                type="text"
                value={formData.whatsapp}
                onChange={(e) => setFormData({ ...formData, whatsapp: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609] font-medium text-emerald-800"
              />
            </div>

            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">Instagram (@)</label>
              <input
                type="text"
                value={formData.instagram}
                onChange={(e) => setFormData({ ...formData, instagram: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609]"
              />
            </div>

            <div className="sm:col-span-2 space-y-3 p-4 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4]">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <label className="font-semibold text-[#2E1609] text-xs block">
                    Modo Residencial (Privacidade de Endereço)
                  </label>
                  <p className="text-[11px] text-[#7A5A43]">
                    Oculte a rua e número na loja pública para proteger a residência. O endereço completo só é enviado privadamente na confirmação do pedido pelo WhatsApp.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={!formData.showExactAddressPublicly}
                    onChange={(e) => setFormData({ ...formData, showExactAddressPublicly: !e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-stone-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2E1609]"></div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E8D5C4]">
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">
                    Endereço Real Completo (Privado / Confirmação)
                  </label>
                  <input
                    type="text"
                    value={formData.address}
                    onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#D5BFA8] bg-white text-xs font-medium focus:outline-hidden focus:border-[#2E1609]"
                    placeholder="Rua Marcio Bacaraim Possebom 2082"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#2E1609] mb-1">
                    Texto Exibido no Site Público
                  </label>
                  <input
                    type="text"
                    value={formData.publicAddressText || ''}
                    onChange={(e) => setFormData({ ...formData, publicAddressText: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-lg border border-[#D5BFA8] bg-white text-xs focus:outline-hidden focus:border-[#2E1609]"
                    placeholder="Ateliê em Umuarama - PR (Endereço enviado na confirmação)"
                  />
                </div>
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#2E1609] mb-1">Horários de Atendimento & Produção</label>
              <input
                type="text"
                value={formData.businessHours}
                onChange={(e) => setFormData({ ...formData, businessHours: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609]"
              />
            </div>
          </div>
        </div>

        {/* FORMAS DE PAGAMENTO: PIX E CARTÃO DIRETO */}
        <div className="p-6 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs space-y-5">
          <div className="flex items-center gap-2 border-b border-[#F2E8DF] pb-3">
            <QrCode className="w-4 h-4 text-[#C69255]" />
            <h2 className="font-serif text-base font-bold text-[#2E1609]">
              Formas de Pagamento Direto (Pix & Cartão)
            </h2>
          </div>

          {/* Pix Oficial */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#2E1609] flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                Pagamento via Pix Oficial (QR Code Automático + Copia e Cola)
              </span>
              <button
                type="button"
                onClick={() => setShowPixTester(!showPixTester)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] text-xs font-semibold text-[#2E1609] hover:bg-[#EFE4D8] transition-colors cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5 text-[#C69255]" />
                <span>{showPixTester ? 'Ocultar Testador' : 'Testar QR Code & Copia e Cola'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-[#7A5A43] mb-1">Tipo de Chave</label>
                <select
                  value={formData.pixKeyType}
                  onChange={(e) => setFormData({ ...formData, pixKeyType: e.target.value as any })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] bg-white text-xs"
                >
                  <option value="phone">Telefone Celular</option>
                  <option value="cpf">CPF</option>
                  <option value="cnpj">CNPJ</option>
                  <option value="email">E-mail</option>
                  <option value="random">Chave Aleatória (EVP)</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#7A5A43] mb-1">Chave Pix</label>
                <input
                  type="text"
                  value={formData.pixKey}
                  onChange={(e) => setFormData({ ...formData, pixKey: e.target.value })}
                  placeholder={formData.pixKeyType === 'phone' ? '44 99973-9472' : 'Sua chave'}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs font-mono focus:outline-hidden focus:border-[#2E1609]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#7A5A43] mb-1">Nome do Titular</label>
                <input
                  type="text"
                  value={formData.pixReceiverName}
                  onChange={(e) => setFormData({ ...formData, pixReceiverName: e.target.value })}
                  placeholder="Ana Melo"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs focus:outline-hidden focus:border-[#2E1609]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#7A5A43] mb-1">Cidade do Titular</label>
                <input
                  type="text"
                  value={formData.pixCity || 'UMUARAMA'}
                  onChange={(e) => setFormData({ ...formData, pixCity: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs focus:outline-hidden focus:border-[#2E1609]"
                  placeholder="UMUARAMA"
                />
              </div>
            </div>

            {/* Validação de Chave em Tempo Real */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] text-[11px]">
              <div className="flex items-center gap-2">
                {pixKeyValidation.isValid ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <div>
                  <span className={pixKeyValidation.isValid ? 'font-semibold text-emerald-900' : 'font-semibold text-amber-900'}>
                    {pixKeyValidation.message}
                  </span>
                  {pixKeyValidation.isValid && (
                    <span className="block text-[10px] text-[#7A5A43]">
                      Formatado para o Banco Central (EMVCo): <strong className="font-mono text-[#2E1609]">{pixKeyValidation.formattedKey}</strong>
                    </span>
                  )}
                </div>
              </div>
              {pixKeyValidation.isValid && (
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(pixKeyValidation.formattedKey);
                    setCopiedFormattedKey(true);
                    setTimeout(() => setCopiedFormattedKey(false), 2000);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-[#D5BFA8] text-[10px] font-medium text-[#2E1609] hover:bg-[#F2E8DF] transition-colors flex items-center gap-1"
                >
                  {copiedFormattedKey ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-[#C69255]" />}
                  <span>{copiedFormattedKey ? 'Copiada!' : 'Copiar Chave Padrão BCB'}</span>
                </button>
              )}
            </div>

            {/* TESTADOR INTERATIVO DE QR CODE PIX */}
            {showPixTester && (
              <div className="p-4 rounded-2xl bg-white border-2 border-[#C69255] shadow-sm space-y-4 animate-in fade-in duration-200">
                <div className="flex items-center justify-between border-b border-[#F2E8DF] pb-2">
                  <div className="flex items-center gap-2">
                    <QrCode className="w-4 h-4 text-[#C69255]" />
                    <span className="font-bold text-xs text-[#2E1609]">
                      Simulador em Tempo Real: Teste seu Pix no Aplicativo do Banco
                    </span>
                  </div>
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                    EMVCo Padrão Bacen
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                  <div className="md:col-span-5 flex flex-col items-center justify-center p-3 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4]">
                    {testPixQrUrl ? (
                      <img
                        src={testPixQrUrl}
                        alt="QR Code Pix Teste"
                        className="w-48 h-48 rounded-lg bg-white p-2 border border-[#E8D5C4] object-contain shadow-2xs"
                      />
                    ) : (
                      <div className="w-48 h-48 flex items-center justify-center text-xs text-[#7A5A43]">
                        Gerando QR Code...
                      </div>
                    )}
                    <span className="text-[10px] text-center text-[#7A5A43] mt-2 font-medium">
                      Abra o app do seu banco (Nubank, Inter, Itaú, etc.) e aponte a câmera para confirmar que aparece: <strong>{formData.pixReceiverName || 'Ana Melo'}</strong>
                    </span>
                  </div>

                  <div className="md:col-span-7 space-y-3 text-xs">
                    <div>
                      <label className="block font-semibold text-[#7A5A43] mb-1">
                        Valor de Teste para Simulação (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={testPixAmount}
                        onChange={(e) => setTestPixAmount(e.target.value)}
                        className="w-32 px-3 py-1.5 rounded-xl border border-[#D5BFA8] font-bold text-center text-sm"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block font-semibold text-[#7A5A43]">
                        Pix Copia e Cola Gerado (com valor exato):
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={testPixPayload}
                          className="w-full px-3 py-2 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] font-mono text-[11px] text-[#2E1609] select-all truncate"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(testPixPayload);
                            setCopiedTestPix(true);
                            setTimeout(() => setCopiedTestPix(false), 2500);
                          }}
                          className="px-3.5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white font-medium text-xs flex items-center gap-1.5 shrink-0 transition-colors"
                        >
                          {copiedTestPix ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedTestPix ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 leading-relaxed">
                      ✓ <strong>Como funciona na prática:</strong> Quando o cliente finaliza o pedido na sacola da loja, o sistema calcula o valor (total ou sinal de 50%) e monta esse QR Code e o Copia e Cola automaticamente na tela dele e na mensagem enviada para o WhatsApp.
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Mercado Pago Checkout Transparente (Pix Automático + Cartão dentro do site) */}
          <div className="pt-4 border-t border-[#F2E8DF] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold text-[#2E1609] flex items-center gap-2 flex-wrap">
                  <CreditCard className="w-4 h-4 text-[#C69255]" />
                  <span>Mercado Pago Transparente (Pix Automático + Cartão no Site)</span>
                  {!mpStatus.loading && (
                    mpStatus.configured ? (
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          mpStatus.isSandbox
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {mpStatus.isSandbox ? 'Modo Teste (Sandbox)' : 'Conectado (Produção)'}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200">
                        Aguardando Credenciais
                      </span>
                    )
                  )}
                </span>
                <span className="text-[11px] text-[#7A5A43] block mt-0.5">
                  O cliente paga por Pix ou Cartão dentro do próprio site e o pedido só entra na agenda após aprovação.
                </span>
              </div>

              <label className="flex items-center gap-2 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={formData.enableCardPayment}
                  onChange={(e) => setFormData({ ...formData, enableCardPayment: e.target.checked })}
                  className="rounded-sm border-[#D5BFA8] text-[#2E1609]"
                />
                <span className="text-xs font-semibold text-[#2E1609]">Aceitar Cartão</span>
              </label>
            </div>

            {/* Repasse de taxa do cartão ao cliente */}
            <div className="p-4 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3 text-xs">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="font-bold text-[#2E1609] block">
                    Repassar taxa do cartão para o cliente
                  </span>
                  <span className="text-[11px] text-[#7A5A43]">
                    Adiciona a taxa automaticamente no pagamento com cartão para você receber 100% líquido.
                  </span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={formData.passCardFeeToCustomer ?? true}
                    onChange={(e) =>
                      setFormData({ ...formData, passCardFeeToCustomer: e.target.checked })
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-stone-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2E1609]"></div>
                </label>
              </div>

              {(formData.passCardFeeToCustomer ?? true) && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E8D5C4]">
                  <div className="flex items-center gap-2">
                    <label className="font-semibold text-[#5A3821]">Taxa do Cartão (%):</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      max="30"
                      value={formData.cardFeePercent ?? 4.99}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          cardFeePercent: Math.max(0, parseFloat(e.target.value) || 0),
                        })
                      }
                      className="w-24 px-3 py-1.5 rounded-lg border border-[#D5BFA8] bg-white font-bold text-[#2E1609] text-center"
                    />
                    <span className="text-[#7A5A43]">%</span>
                  </div>

                  {(() => {
                    const sim = calculateCardChargeWithFee(100, formData.cardFeePercent ?? 4.99);
                    return (
                      <span className="text-[11px] text-[#5A3821]">
                        Exemplo em R$ 100,00: cliente paga{' '}
                        <strong>{formatCurrency(sim.grossAmount)}</strong> (taxa {formatCurrency(sim.feeAmount)})
                      </span>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Guia rápido de credenciais do Mercado Pago */}
            <div className="text-xs space-y-2">
              <button
                type="button"
                onClick={() => setShowCardGuide(!showCardGuide)}
                className="text-[11px] text-[#7A5A43] hover:text-[#2E1609] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <span>{showCardGuide ? 'Ocultar guia de credenciais do Mercado Pago' : 'Como configurar as chaves do Mercado Pago?'}</span>
                {showCardGuide ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showCardGuide && (
                <div className="p-4 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-2.5 text-[11px] text-[#5A3821]">
                  <p>
                    1. Acesse <strong>mercadopago.com.br/developers</strong> &gt; <strong>Suas integrações</strong> &gt; <strong>Criar aplicação</strong> (escolha <em>Pagamentos online / Checkout Transparente</em>).
                  </p>
                  <p>
                    2. Copie a <strong>Public Key</strong> e o <strong>Access Token</strong> (pode começar com as chaves de <strong>Teste</strong> para testar sem cobrar de verdade).
                  </p>
                  <p>
                    3. Adicione estas 2 variáveis no arquivo <code>.env.local</code> (local) e em <strong>Settings &gt; Environment Variables</strong> no Vercel:
                  </p>
                  <pre className="p-2.5 rounded-lg bg-white border border-[#E8D5C4] font-mono text-[10px] text-[#2E1609] overflow-x-auto">
{`NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY=APP_USR-ou-TEST-...
MERCADOPAGO_ACCESS_TOKEN=APP_USR-ou-TEST-...`}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* REGRA DE ENCOMENDAS: SINAL 50% + 50% NA VÉSPERA */}
        <div className="p-6 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-4 border-b border-[#F2E8DF] pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="w-4 h-4 text-[#C69255] shrink-0" />
              <h2 className="font-serif text-base font-bold text-[#2E1609]">
                Regra de Sinal (50% no Pedido + 50% na Véspera)
              </h2>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={formData.enableHalfDepositForPreOrders}
                onChange={(e) => setFormData({ ...formData, enableHalfDepositForPreOrders: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-stone-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2E1609]"></div>
            </label>
          </div>

          <p className="text-xs text-[#7A5A43] leading-relaxed">
            Quando ativado, o cliente pode optar na sacola entre pagar um <strong>sinal de 50%</strong> para reserva da data de produção ou <strong>100% à vista</strong>. No Calendário & Kanban de Encomendas, o status de pagamento exibirá separadamente o Sinal e o Restante.
          </p>
        </div>

        {/* PRAZOS MÍNIMOS DE ANTECEDÊNCIA */}
        <div className="p-6 rounded-2xl bg-white border border-[#E8D5C4] shadow-2xs space-y-4">
          <div className="flex items-center gap-2 border-b border-[#F2E8DF] pb-3">
            <Clock className="w-4 h-4 text-[#C69255]" />
            <h2 className="font-serif text-base font-bold text-[#2E1609]">
              Prazos Mínimos de Antecedência para Encomendas
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">
                Doces de Festa (Gourmet e Tradicionais)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={formData.minNoticeDaysSweets ?? 2}
                  onChange={(e) =>
                    setFormData({ ...formData, minNoticeDaysSweets: parseInt(e.target.value, 10) || 2 })
                  }
                  className="w-24 px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609] font-bold text-center"
                />
                <span className="text-[#7A5A43]">dias de antecedência mínima</span>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">
                Bolos Artesanais & Decorados
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={formData.minNoticeDaysCakes ?? 3}
                  onChange={(e) =>
                    setFormData({ ...formData, minNoticeDaysCakes: parseInt(e.target.value, 10) || 3 })
                  }
                  className="w-24 px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs sm:text-sm focus:outline-hidden focus:border-[#2E1609] font-bold text-center"
                />
                <span className="text-[#7A5A43]">dias de antecedência mínima</span>
              </div>
            </div>
          </div>
          <p className="text-[11px] text-[#7A5A43]">
            O seletor de data da sacola desabilitará datas anteriores a esse prazo automaticamente. O fechamento e bloqueio de datas da agenda agora é gerenciado diretamente na tela de <strong>Agenda & Calendário de Encomendas</strong>.
          </p>
        </div>

        {/* Central de Conexão WhatsApp (QR Code / API Cotafacil) */}
        <div className="p-6 rounded-2xl bg-white border border-[#D5BFA8] shadow-2xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#EFE4D8] pb-4 gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
                <QrCode className="w-5 h-5 text-emerald-600" />
              </div>
              <div>
                <h2 className="font-serif text-base font-bold text-[#2E1609] flex items-center gap-2">
                  <span>Conexão Direta WhatsApp (QR Code)</span>
                  {connectionStatus === 'connected' ? (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                      Conectado
                    </span>
                  ) : connectionStatus === 'connecting' ? (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-ping" />
                      Aguardando Leitura
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-300">
                      Desconectado
                    </span>
                  )}
                </h2>
                <p className="text-xs text-[#7A5A43]">
                  Conecte o WhatsApp do ateliê diretamente pelo sistema lendo o QR Code com a câmera do WhatsApp.
                </p>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer self-start sm:self-auto">
              <input
                type="checkbox"
                checked={formData.whatsappAutoNotify}
                onChange={(e) => setFormData({ ...formData, whatsappAutoNotify: e.target.checked })}
                className="rounded-sm border-[#D5BFA8] text-[#2E1609]"
              />
              <span className="text-xs font-semibold text-[#2E1609]">
                Disparo Automático Ativo
              </span>
            </label>
          </div>

          {/* STATUS: CONECTADO */}
          {connectionStatus === 'connected' && (
            <div className="p-5 rounded-2xl bg-emerald-50/80 border border-emerald-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-emerald-950 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>WhatsApp Pareado e Operando</span>
                    </h3>
                    <p className="text-[11px] text-emerald-800">
                      Dispositivo: <strong>{connectedPhone}</strong> • Instância: <code>{formData.whatsappInstanceName || 'anamelo'}</code>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={checkWhatsAppStatus}
                    className="px-3 py-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Verificar</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnectWhatsApp}
                    className="px-3 py-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold transition-colors shadow-xs"
                  >
                    Desconectar
                  </button>
                </div>
              </div>

              {/* Teste de Disparo Real */}
              <div className="pt-3 border-t border-emerald-200/70 space-y-2">
                <span className="text-xs font-bold text-emerald-950 block">
                  Testar Envio de Mensagem Direta:
                </span>
                <div className="flex flex-col sm:flex-row gap-2 max-w-md">
                  <input
                    type="tel"
                    placeholder="DDD + Telefone (ex: 44999739472)"
                    value={testPhoneNumber}
                    onChange={(e) => setTestPhoneNumber(e.target.value)}
                    className="flex-1 px-3.5 py-2 rounded-xl border border-emerald-300 bg-white text-xs text-[#2E1609] focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={handleSendTestMessage}
                    disabled={isSendingTest}
                    className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{isSendingTest ? 'Enviando...' : 'Testar Mensagem'}</span>
                  </button>
                </div>
                {testSendStatus && (
                  <p className="text-[11px] font-semibold text-emerald-900">
                    {testSendStatus}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* STATUS: CONECTANDO / EXIBINDO QR CODE */}
          {connectionStatus === 'connecting' && (
            <div className="p-6 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] text-center space-y-4">
              <div className="max-w-md mx-auto space-y-3">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold">
                  <span className="w-2 h-2 rounded-full bg-amber-600 animate-ping" />
                  <span>Escaneie com seu WhatsApp</span>
                </div>

                <h3 className="font-serif text-base font-bold text-[#2E1609]">
                  Aponte a câmera do WhatsApp para conectar
                </h3>

                {/* Box do QR Code */}
                <div className="w-64 h-64 mx-auto p-3 bg-white rounded-2xl border-2 border-[#D5BFA8] shadow-md flex items-center justify-center relative">
                  {isLoadingQr ? (
                    <div className="space-y-2 text-center text-xs text-[#7A5A43]">
                      <RefreshCw className="w-8 h-8 mx-auto animate-spin text-[#C69255]" />
                      <p>Gerando QR Code...</p>
                    </div>
                  ) : qrCodeImage ? (
                    <img
                      src={qrCodeImage}
                      alt="QR Code WhatsApp"
                      className="w-full h-full object-contain rounded-lg"
                    />
                  ) : (
                    <div className="space-y-2 text-center text-xs text-[#7A5A43]">
                      <RefreshCw className="w-8 h-8 mx-auto animate-spin text-[#C69255]" />
                      <p className="font-semibold">Sincronizando com WhatsApp...</p>
                    </div>
                  )}
                </div>

                {/* Instruções passo a passo */}
                <div className="text-left bg-white p-4 rounded-xl border border-[#E8D5C4] text-xs space-y-1.5 text-[#5A3821]">
                  <p className="font-bold text-[#2E1609]">Como conectar no seu celular:</p>
                  <p>1. Abra o <strong>WhatsApp</strong> no seu smartphone.</p>
                  <p>2. Toque em <strong>Configurações</strong> (iPhone) ou nos <strong>3 pontinhos</strong> (Android).</p>
                  <p>3. Selecione <strong>Aparelhos Conectados</strong> ➔ <strong>Conectar um aparelho</strong>.</p>
                  <p>4. Aponte a câmera para o QR Code acima. O sistema conectará automaticamente!</p>
                </div>

                <div className="flex justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleGenerateQrCode(true)}
                    disabled={isLoadingQr}
                    className="px-4 py-2 rounded-xl bg-white border border-[#D5BFA8] hover:bg-[#EFE4D8] text-xs font-semibold text-[#2E1609] flex items-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQr ? 'animate-spin' : ''}`} />
                    <span>Recarregar QR Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      isConnectingRef.current = false;
                      setConnectionStatus('disconnected');
                      setQrCodeImage(null);
                    }}
                    className="px-4 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-xs font-semibold text-stone-700 transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STATUS: DESCONECTADO OU CHECANDO */}
          {connectionStatus === 'disconnected' && (
            <div className="p-6 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] text-center space-y-3">
              <div className="w-14 h-14 rounded-3xl bg-white border border-[#D5BFA8] flex items-center justify-center text-[#2E1609] mx-auto shadow-2xs">
                <QrCode className="w-7 h-7 text-[#C69255]" />
              </div>
              <div className="space-y-1">
                <h3 className="font-serif text-base font-bold text-[#2E1609]">
                  Nenhum WhatsApp Conectado no Momento
                </h3>
                <p className="text-xs text-[#7A5A43] max-w-md mx-auto">
                  Clique no botão abaixo para gerar o QR Code na tela. Basta escanear com seu celular para o sistema começar a enviar as mensagens automáticas.
                </p>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => handleGenerateQrCode(true)}
                  disabled={isLoadingQr}
                  className="px-6 py-3 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white text-xs font-bold flex items-center justify-center gap-2 mx-auto shadow-sm transition-all cursor-pointer"
                >
                  <QrCode className="w-4 h-4 text-[#C69255]" />
                  <span>{isLoadingQr ? 'Gerando QR Code...' : 'Gerar QR Code para Conectar WhatsApp'}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Integração com Planilha do Parceiro (OneDrive / Excel) */}
        <div className="p-6 rounded-2xl bg-white border border-[#D5BFA8] shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-4 border-b border-[#EFE4D8] pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-4 h-4 text-[#C69255] shrink-0" />
              <h2 className="font-serif text-base font-bold text-[#2E1609]">
                Sincronização com Planilha do Parceiro (Excel / OneDrive)
              </h2>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={formData.partnerSyncEnabled}
                onChange={(e) => setFormData({ ...formData, partnerSyncEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-stone-300 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2E1609]"></div>
            </label>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-[#2E1609] mb-1">
                Link de Compartilhamento da Planilha (OneDrive / Excel Online)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  placeholder="https://1drv.ms/x/..."
                  value={formData.partnerSpreadsheetUrl || ''}
                  onChange={(e) => setFormData({ ...formData, partnerSpreadsheetUrl: e.target.value })}
                  className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs font-mono focus:outline-hidden focus:border-[#2E1609]"
                />
                {formData.partnerSpreadsheetUrl && (
                  <a
                    href={formData.partnerSpreadsheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] hover:bg-[#EFE4D8] text-[#2E1609] font-semibold text-xs flex items-center gap-1.5 transition-colors"
                  >
                    <span>Abrir Planilha</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>

            <p className="text-[11px] text-[#7A5A43] leading-relaxed">
              As encomendas preenchidas pelo parceiro nas abas mensais do Excel (como Vanessa, Mariana, Fabio, Amanda) são lidas em tempo real e convertidas em pedidos com data, quantidade e valores no <strong>Calendário & Kanban de Encomendas</strong>.
            </p>
          </div>
        </div>

        {/* Alterar Senha de Acesso do Administrador */}
        <div className="p-6 rounded-2xl bg-white border border-[#D5BFA8] shadow-2xs space-y-4">
          <div className="flex items-center gap-2.5 border-b border-[#EFE4D8] pb-4">
            <div className="w-9 h-9 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] flex items-center justify-center text-[#2E1609]">
              <KeyRound className="w-5 h-5 text-[#C69255]" />
            </div>
            <div>
              <h2 className="font-serif text-base font-bold text-[#2E1609]">
                Minha Senha de Acesso (Supabase)
              </h2>
              <p className="text-xs text-[#7A5A43]">
                Defina ou altere sua senha de login a qualquer momento diretamente por aqui.
              </p>
            </div>
          </div>

          {passwordStatus && (
            <div className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
              passwordStatus.success
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}>
              {passwordStatus.success ? (
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{passwordStatus.message}</span>
            </div>
          )}

          <form onSubmit={handleUpdatePassword} className="space-y-4 max-w-lg">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2E1609] mb-1.5">
                  Nova Senha (Mín. 6 caracteres)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] bg-[#FAF7F3] text-xs text-[#2E1609] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#2E1609] mb-1.5">
                  Confirmar Nova Senha
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] bg-[#FAF7F3] text-xs text-[#2E1609] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isUpdatingPassword}
              className="px-5 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#3D1F0D] text-white text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#C69255]" />
              <span>{isUpdatingPassword ? 'Salvando nova senha...' : 'Atualizar Minha Senha'}</span>
            </button>
          </form>
        </div>

        {/* Gestão de Usuários e Autorizações (Supabase Auth) */}
        <div className="p-6 rounded-2xl bg-white border border-[#D5BFA8] shadow-2xs space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-[#EFE4D8] pb-4 gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] flex items-center justify-center text-[#2E1609]">
                <Users className="w-5 h-5 text-[#C69255]" />
              </div>
              <div>
                <h2 className="font-serif text-base font-bold text-[#2E1609] flex items-center gap-2">
                  <span>Controle de Acesso e Usuários (Supabase Auth)</span>
                  <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Aprovação Obrigatória
                  </span>
                </h2>
                <p className="text-xs text-[#7A5A43]">
                  Apenas usuários aprovados pelo administrador conseguem entrar no sistema.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={fetchUsers}
              disabled={isLoadingUsers}
              className="px-3 py-1.5 rounded-xl border border-[#D5BFA8] hover:bg-[#FAF7F3] text-xs font-semibold text-[#2E1609] flex items-center gap-1.5 self-start sm:self-auto transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingUsers ? 'animate-spin' : ''}`} />
              <span>Atualizar Lista</span>
            </button>
          </div>

          {userActionMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>{userActionMessage}</span>
            </div>
          )}

          {!isSupabaseConfigured ? (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs space-y-2">
              <p className="font-semibold text-amber-950 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Supabase ainda não configurado no .env.local
              </p>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Para ativar a listagem e aprovação em tempo real pelo banco de dados, insira suas credenciais do Supabase no arquivo <code>.env.local</code> e execute o script <code>supabase_setup.sql</code> no seu SQL Editor do Supabase.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {adminUsers.length === 0 ? (
                <div className="text-center py-6 border border-dashed border-[#D5BFA8] rounded-xl text-xs text-[#7A5A43] space-y-1">
                  <p className="font-medium text-[#2E1609]">Nenhum usuário cadastrado na tabela de autorização ainda.</p>
                  <p className="text-[11px]">Quando novos colaboradores solicitarem acesso na tela de login, eles aparecerão aqui para sua aprovação.</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#EFE4D8] text-[#7A5A43] font-semibold">
                        <th className="pb-2.5">Nome / Colaborador</th>
                        <th className="pb-2.5">E-mail</th>
                        <th className="pb-2.5">Status de Acesso</th>
                        <th className="pb-2.5">Data Solicitação</th>
                        <th className="pb-2.5 text-right">Ações do Administrador</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F5ECE1]">
                      {adminUsers.map((user) => {
                        const isApproved = user.is_approved && user.role === 'admin';
                        const isPending = user.role === 'pending' || (!user.is_approved && user.role !== 'rejected');
                        const isRejected = user.role === 'rejected';

                        return (
                          <tr key={user.id} className="hover:bg-[#FAF7F3]/60 transition-colors">
                            <td className="py-3 font-medium text-[#2E1609]">
                              {user.full_name || 'Sem nome informado'}
                            </td>
                            <td className="py-3 text-[#5A3825] font-mono text-[11px]">
                              {user.email}
                            </td>
                            <td className="py-3">
                              {isApproved && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  <UserCheck className="w-3 h-3 text-emerald-600" />
                                  Aprovado (Admin)
                                </span>
                              )}
                              {isPending && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  <Clock className="w-3 h-3 text-amber-600" />
                                  Pendente Aprovação
                                </span>
                              )}
                              {isRejected && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                  <UserX className="w-3 h-3 text-rose-600" />
                                  Acesso Recusado
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-[#7A5A43] text-[11px]">
                              {user.created_at ? new Date(user.created_at).toLocaleDateString('pt-BR') : '-'}
                            </td>
                            <td className="py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                {isPending && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleApprove(user.id)}
                                      className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] flex items-center gap-1 transition-colors"
                                      title="Autorizar este usuário a acessar o painel"
                                    >
                                      <UserCheck className="w-3 h-3" />
                                      <span>Aprovar</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleReject(user.id)}
                                      className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-800 border border-rose-300 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                                      title="Recusar solicitação de acesso"
                                    >
                                      <UserX className="w-3 h-3" />
                                      <span>Recusar</span>
                                    </button>
                                  </>
                                )}

                                {isApproved && (
                                  <button
                                    type="button"
                                    onClick={() => handleReject(user.id)}
                                    className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-rose-50 text-[#7A5A43] hover:text-rose-700 border border-[#D5BFA8] font-semibold text-[11px] flex items-center gap-1 transition-colors"
                                    title="Revogar acesso deste administrador"
                                  >
                                    <Ban className="w-3 h-3" />
                                    <span>Revogar Acesso</span>
                                  </button>
                                )}

                                {isRejected && (
                                  <button
                                    type="button"
                                    onClick={() => handleApprove(user.id)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-semibold text-[11px] flex items-center gap-1 transition-colors"
                                    title="Reativar e aprovar acesso"
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    <span>Reaprovar</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(user.id)}
                                  className="p-1 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors ml-1"
                                  title="Excluir da lista"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="p-3 rounded-xl bg-[#FAF7F3] border border-[#EFE4D8] text-[11px] text-[#7A5A43] flex items-center justify-between">
                <span>💡 <strong>Dica de Segurança:</strong> Você também pode aprovar usuários manualmente no SQL Editor do Supabase usando o arquivo <code>supabase_setup.sql</code>.</span>
              </div>
            </div>
          )}
        </div>

        {/* Submit Button */}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className="px-6 py-3 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white font-semibold text-sm flex items-center gap-2 shadow-sm transition-all active:scale-95"
          >
            {savedSuccess ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>{savedSuccess ? 'Configurações Salvas!' : 'Salvar Alterações'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}