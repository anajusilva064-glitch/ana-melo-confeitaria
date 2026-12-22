'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useStore } from '@/context/StoreContext';
import { formatCurrency } from '@/lib/utils';
import { isSupabaseConfigured } from '@/lib/supabase';
import { ElasticSwitch } from '@/components/ui/MotionPrimitives';
import AppleSelect from '@/components/ui/AppleSelect';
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
  Link2,
} from 'lucide-react';
import QRCode from 'qrcode';
import { generatePixPayload, validatePixKey, formatPixKey } from '@/lib/pix';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import {
  generatePartnerPortalToken,
  getPartnerPortalUrl,
  resolvePartnerPortalConfig,
} from '@/lib/partner-portal';
import { getAdminAuthHeaders } from '@/lib/auth-headers';
import ConfirmDialog, { ConfirmDialogVariant } from '@/components/ConfirmDialog';

export default function AdminConfiguracoesPage() {
  const { settings, saveSettingsNow, addBlockedDate, removeBlockedDate } = useStore();

  const [formData, setFormData] = useState(settings);
  const formDataRef = useRef(formData);
  formDataRef.current = formData;
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    variant: ConfirmDialogVariant;
    confirmLabel: string;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 4000);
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

  const handleUpdatePassword = async (e?: React.FormEvent) => {
    e?.preventDefault();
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

  // Estados para Conexão Direta WhatsApp (QR Code Nativo com Streaming Ao Vivo)
  const [connectionStatus, setConnectionStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'checking'>('checking');
  const [qrCodeImage, setQrCodeImage] = useState<string | null>(null);
  const [qrStatusHint, setQrStatusHint] = useState<string | null>(null);
  const [isLoadingQr, setIsLoadingQr] = useState<boolean>(false);
  const [connectedPhone, setConnectedPhone] = useState<string | null>(null);
  const [testPhoneNumber, setTestPhoneNumber] = useState<string>('');
  const [testSendStatus, setTestSendStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isSendingTest, setIsSendingTest] = useState<boolean>(false);

  const isConnectingRef = useRef(false);
  const qrAbortRef = useRef<AbortController | null>(null);

  const stopQrStream = useCallback(() => {
    if (qrAbortRef.current) {
      qrAbortRef.current.abort();
      qrAbortRef.current = null;
    }
  }, []);

  const checkWhatsAppStatus = useCallback(async () => {
    // Enquanto o stream de pareamento ao vivo estiver aberto, ele controla o status em tempo real
    if (isConnectingRef.current) return;
    try {
      const headers = await getAdminAuthHeaders();
      const res = await fetch('/api/whatsapp/status', { cache: 'no-store', headers });
      const data = await res.json();
      if (data.connected || data.conectado) {
        isConnectingRef.current = false;
        setConnectionStatus('connected');
        setConnectedPhone(data.numeroConectado || 'WhatsApp Conectado');
        setQrCodeImage(null);
        setQrStatusHint(null);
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
    }, 15000);
    return () => {
      clearInterval(interval);
      stopQrStream();
    };
  }, [checkWhatsAppStatus, stopQrStream]);

  const handleGenerateQrCode = async (forcarNovo = false, renewalCount = 0) => {
    stopQrStream();
    const controller = new AbortController();
    qrAbortRef.current = controller;

    setIsLoadingQr(renewalCount === 0);
    isConnectingRef.current = true;
    setConnectionStatus('connecting');
    setQrStatusHint(renewalCount === 0 ? 'Gerando QR Code ao vivo...' : 'Renovando QR Code automaticamente...');

    let shouldAutoRenew = false;
    let finishedConnected = false;

    try {
      const headers = await getAdminAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/whatsapp/qr-stream', {
        method: 'POST',
        headers,
        body: JSON.stringify({ forcarNovoQr: forcarNovo }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || 'Não foi possível iniciar o pareamento do WhatsApp.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;

          try {
            const ev = JSON.parse(jsonStr);
            if (ev.type === 'qr' && ev.qrCode) {
              setIsLoadingQr(false);
              setQrCodeImage(ev.qrCode);
              setQrStatusHint('QR ativo ao vivo — escaneie pelo WhatsApp do celular');
              setConnectionStatus('connecting');
            } else if (ev.type === 'pairing') {
              setIsLoadingQr(false);
              setQrCodeImage(null);
              setQrStatusHint(ev.message || 'QR lido! Finalizando conexão...');
            } else if (ev.type === 'connected') {
              finishedConnected = true;
              isConnectingRef.current = false;
              setIsLoadingQr(false);
              setQrCodeImage(null);
              setQrStatusHint(null);
              setConnectionStatus('connected');
              setConnectedPhone(ev.numeroConectado || 'WhatsApp Conectado');
              showToast('WhatsApp conectado com sucesso!');
            } else if (ev.type === 'timeout') {
              if (renewalCount < 1 && !controller.signal.aborted) {
                shouldAutoRenew = true;
              } else {
                isConnectingRef.current = false;
                setQrCodeImage(null);
                setQrStatusHint(null);
                setConnectionStatus('disconnected');
                showToast(ev.message || 'Tempo encerrado. Clique em Conectar WhatsApp para gerar novo QR.');
              }
            } else if (ev.type === 'error') {
              isConnectingRef.current = false;
              setQrCodeImage(null);
              setQrStatusHint(null);
              setConnectionStatus('disconnected');
              showToast(ev.message || 'Erro ao gerar QR Code do WhatsApp. Tente novamente.');
            }
          } catch {}
        }
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      isConnectingRef.current = false;
      const msg = err instanceof Error ? err.message : 'Erro na requisição';
      showToast(msg);
      setQrCodeImage(null);
      setQrStatusHint(null);
      setConnectionStatus('disconnected');
    } finally {
      setIsLoadingQr(false);
      if (qrAbortRef.current === controller) {
        qrAbortRef.current = null;
      }
    }

    if (shouldAutoRenew && !finishedConnected && isConnectingRef.current) {
      void handleGenerateQrCode(false, renewalCount + 1);
    }
  };

  const handleDisconnectWhatsApp = () => {
    setConfirmDialog({
      title: 'Desconectar WhatsApp do ateliê?',
      description:
        'As notificações automáticas ficarão pausadas até você escanear o QR Code novamente.',
      variant: 'warning',
      confirmLabel: 'Desconectar',
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          isConnectingRef.current = false;
          const headers = await getAdminAuthHeaders();
          await fetch('/api/whatsapp/disconnect', { method: 'POST', headers });
          setConnectionStatus('disconnected');
          setQrCodeImage(null);
          setConnectedPhone(null);
          showToast('WhatsApp desconectado.');
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Erro ao desconectar';
          showToast(msg);
        }
      },
    });
  };

  const handleSendTestMessage = async () => {
    if (!testPhoneNumber.trim()) {
      showToast('Informe um número de WhatsApp com DDD para testar (ex: 44999739472).');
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
        setTestSendStatus({
          ok: true,
          text: 'Mensagem de teste enviada com sucesso no WhatsApp!',
        });
      } else {
        setTestSendStatus({
          ok: false,
          text: `Falha no envio: ${data.error || 'Não foi possível entregar a mensagem. Verifique a conexão do WhatsApp.'}`,
        });
        // Atualiza o status caso a sessão tenha sido encerrada no aparelho
        void checkWhatsAppStatus();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro de comunicação com o servidor';
      setTestSendStatus({ ok: false, text: `Erro: ${msg}` });
    } finally {
      setIsSendingTest(false);
      setTimeout(() => setTestSendStatus(null), 9000);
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
    const ok = await approveUserAccess(userId);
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

  const handleDeleteUser = (userId: string) => {
    setConfirmDialog({
      title: 'Remover usuário da lista?',
      description: 'O registro deste usuário será removido da lista de autorizações administrativas.',
      variant: 'danger',
      confirmLabel: 'Remover usuário',
      onConfirm: async () => {
        setConfirmDialog(null);
        setUserActionMessage(null);
        const ok = await deleteUserAccess(userId);
        if (ok) {
          setUserActionMessage('Usuário removido da lista.');
          await fetchUsers();
        } else {
          setUserActionMessage('Erro ao excluir usuário.');
        }
        setTimeout(() => setUserActionMessage(null), 3500);
      },
    });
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
  const [copiedPartnerLink, setCopiedPartnerLink] = useState(false);
  const [copiedStaffLink, setCopiedStaffLink] = useState<string | null>(null);
  const [isSavingPartnerPortal, setIsSavingPartnerPortal] = useState(false);
  const [partnerPortalSaveError, setPartnerPortalSaveError] = useState<string | null>(null);
  const [newPartnerStaffName, setNewPartnerStaffName] = useState('');
  const [showCardGuide, setShowCardGuide] = useState(false);

  const partnerPortalConfig = resolvePartnerPortalConfig(formData.partnerPortal);

  const updatePartnerPortal = async (
    updates: Partial<typeof partnerPortalConfig>,
    persistImmediately = false,
    successMessage?: string
  ) => {
    const basePortal = resolvePartnerPortalConfig(
      formDataRef.current.partnerPortal ?? settings.partnerPortal
    );
    const nextPortal = {
      ...basePortal,
      ...updates,
    };
    const nextFormData = {
      ...formDataRef.current,
      partnerPortal: nextPortal,
    };
    formDataRef.current = nextFormData;
    setFormData(nextFormData);

    if (persistImmediately) {
      setIsSavingPartnerPortal(true);
      setPartnerPortalSaveError(null);
      const res = await saveSettingsNow({ partnerPortal: nextPortal });
      setIsSavingPartnerPortal(false);
      if (res.ok) {
        if (successMessage) showToast(successMessage);
      } else {
        const errText = res.error || 'Não foi possível salvar no servidor.';
        setPartnerPortalSaveError(errText);
        showToast(`Erro ao salvar na nuvem: ${errText}`);
      }
      return res;
    }
    return { ok: true };
  };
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingSettings(true);
    setPartnerPortalSaveError(null);
    const res = await saveSettingsNow(formDataRef.current);
    setIsSavingSettings(false);
    if (res.ok) {
      setSavedSuccess(true);
      showToast('Configurações salvas e confirmadas na nuvem!');
      setTimeout(() => setSavedSuccess(false), 2500);
    } else {
      const errText = res.error || 'Erro ao salvar na nuvem.';
      setPartnerPortalSaveError(errText);
      showToast(`Erro ao salvar: ${errText}`);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl pb-16">
      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
          Configurações
        </h1>
        <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
          Dados da confeitaria, pagamentos (Pix e Cartão), sinal de 50%, WhatsApp e acessos do painel.
        </p>
      </div>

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
                <ElasticSwitch
                  checked={!formData.showExactAddressPublicly}
                  onChange={(checked) => setFormData({ ...formData, showExactAddressPublicly: !checked })}
                  ariaLabel="Modo Residencial (Privacidade de Endereço)"
                />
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
                    placeholder="Ex: Rua Exemplo, 123 - Centro"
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
                <AppleSelect
                  value={formData.pixKeyType}
                  onChange={(val) =>
                    setFormData({
                      ...formData,
                      pixKeyType: val as typeof formData.pixKeyType,
                    })
                  }
                  className="w-full"
                  options={[
                    { value: 'phone', label: 'Telefone Celular' },
                    { value: 'cpf', label: 'CPF' },
                    { value: 'cnpj', label: 'CNPJ' },
                    { value: 'email', label: 'E-mail' },
                    { value: 'random', label: 'Chave Aleatória (EVP)' },
                  ]}
                />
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
                <ElasticSwitch
                  checked={formData.passCardFeeToCustomer ?? true}
                  onChange={(checked) => setFormData({ ...formData, passCardFeeToCustomer: checked })}
                  ariaLabel="Repassar taxa do cartão para o cliente"
                />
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
            <ElasticSwitch
              checked={formData.enableHalfDepositForPreOrders}
              onChange={(checked) => setFormData({ ...formData, enableHalfDepositForPreOrders: checked })}
              ariaLabel="Regra de Sinal 50%"
            />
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
                  <p
                    className={`text-[11px] font-semibold ${
                      testSendStatus.ok ? 'text-emerald-900' : 'text-rose-700'
                    }`}
                  >
                    {testSendStatus.text}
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
                    <div className="space-y-2 text-center text-xs text-[#7A5A43] px-3">
                      <RefreshCw className="w-8 h-8 mx-auto animate-spin text-[#C69255]" />
                      <p className="font-semibold">
                        {qrStatusHint || 'Sincronizando com WhatsApp...'}
                      </p>
                    </div>
                  )}
                </div>

                {qrStatusHint && qrCodeImage && (
                  <p className="text-[11px] font-medium text-[#7A5A43]">{qrStatusHint}</p>
                )}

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
                      stopQrStream();
                      isConnectingRef.current = false;
                      setConnectionStatus('disconnected');
                      setQrCodeImage(null);
                      setQrStatusHint(null);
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

        {/* Portal Mobile do Parceiro (Link Sem Login com Seleção de Responsável) */}
        <div className="p-6 rounded-2xl bg-white border border-[#D5BFA8] shadow-2xs space-y-4">
          <div className="flex items-center justify-between gap-4 border-b border-[#EFE4D8] pb-3">
            <div className="flex items-center gap-2 min-w-0">
              <Smartphone className="w-4 h-4 text-[#C69255] shrink-0" />
              <div className="min-w-0">
                <h2 className="font-serif text-base font-bold text-[#2E1609]">
                  Portal Mobile do Parceiro (Link de Encomendas)
                </h2>
                <p className="text-[11px] text-[#7A5A43]">
                  Link simples pro parceiro registrar datas e pacotes direto pelo celular, salvando o nome de quem enviou.
                </p>
              </div>
            </div>
            <ElasticSwitch
              checked={partnerPortalConfig.enabled}
              onChange={(checked) => {
                void updatePartnerPortal(
                  { enabled: checked },
                  true,
                  checked ? 'Portal do Parceiro ativado e salvo na nuvem!' : 'Portal do Parceiro desativado.'
                );
              }}
              ariaLabel="Ativar Portal Mobile do Parceiro"
            />
          </div>

          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">
                  Nome do Parceiro / Buffet
                </label>
                <input
                  type="text"
                  value={partnerPortalConfig.partnerName}
                  onChange={(e) => {
                    void updatePartnerPortal({ partnerName: e.target.value });
                  }}
                  placeholder="Ex: Buffet Alegria"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs focus:outline-hidden focus:border-[#2E1609]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#2E1609] mb-1">
                  Valor por doce (quantidades avulsas)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.10"
                  value={partnerPortalConfig.unitPricePerSweet}
                  onChange={(e) => {
                    void updatePartnerPortal({
                      unitPricePerSweet: Math.max(0.1, parseFloat(e.target.value) || 1.29),
                    });
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] text-xs font-semibold tabular-nums focus:outline-hidden focus:border-[#2E1609]"
                />
              </div>
            </div>

            {/* Link exclusivo do parceiro */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block font-semibold text-[#2E1609]">
                  Link exclusivo para fixar no WhatsApp do Parceiro
                </label>
                {partnerPortalConfig.token === 'demo' ? (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    Link de demonstração — clique em Gerar novo link
                  </span>
                ) : (
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    {isSavingPartnerPortal ? 'Salvando na nuvem...' : 'Link exclusivo ativo'}
                  </span>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  readOnly
                  value={getPartnerPortalUrl(partnerPortalConfig.token)}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] font-mono text-[11px] text-[#2E1609] select-all truncate"
                />
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          getPartnerPortalUrl(partnerPortalConfig.token)
                        );
                        setCopiedPartnerLink(true);
                        showToast('Link do Portal do Parceiro copiado!');
                        setTimeout(() => setCopiedPartnerLink(false), 2500);
                      } catch {}
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedPartnerLink ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-[#C69255]" />
                    )}
                    <span>{copiedPartnerLink ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                  <a
                    href={`/parceiro/${encodeURIComponent(partnerPortalConfig.token)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] hover:bg-[#EFE4D8] text-[#2E1609] font-semibold text-xs inline-flex items-center gap-1.5"
                  >
                    <span>Abrir</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    type="button"
                    disabled={isSavingPartnerPortal}
                    onClick={() => {
                      const nextToken = generatePartnerPortalToken();
                      void updatePartnerPortal(
                        { token: nextToken },
                        true,
                        'Novo link seguro gerado e confirmado na nuvem!'
                      );
                    }}
                    title="Gerar novo link secreto (invalida o anterior)"
                    className="px-3 py-2.5 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] hover:bg-[#EFE4D8] text-[#5A3821] font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isSavingPartnerPortal ? 'animate-spin' : ''}`}
                    />
                    <span>{isSavingPartnerPortal ? 'Salvando...' : 'Gerar novo link'}</span>
                  </button>
                </div>
              </div>
              {partnerPortalSaveError && (
                <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Falha ao confirmar na nuvem: <strong>{partnerPortalSaveError}</strong>. Verifique se você está logado no painel admin.
                  </span>
                </div>
              )}
            </div>

            {/* Responsáveis que aparecem para seleção */}
            <div className="p-4 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3">
              <div>
                <span className="font-semibold text-[#2E1609] block">
                  Nomes dos Responsáveis do Parceiro (auditoria)
                </span>
                <span className="text-[11px] text-[#7A5A43]">
                  Quem abrir pelo link geral escolhe o nome. Para pular essa etapa automaticamente, clique no ícone de link ao lado de cada nome e envie o link individual para a pessoa no WhatsApp.
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {partnerPortalConfig.staffNames.map((person) => {
                  const isCopiedPerson = copiedStaffLink === person;
                  return (
                    <span
                      key={person}
                      className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-full bg-white border border-[#D5BFA8] text-[#2E1609] text-xs font-semibold"
                    >
                      <span>{person}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const personalUrl = `${getPartnerPortalUrl(partnerPortalConfig.token)}?por=${encodeURIComponent(person)}`;
                          try {
                            await navigator.clipboard.writeText(personalUrl);
                            setCopiedStaffLink(person);
                            showToast(`Link individual de "${person}" copiado!`);
                            setTimeout(
                              () => setCopiedStaffLink((prev) => (prev === person ? null : prev)),
                              2500
                            );
                          } catch {}
                        }}
                        title={`Copiar link individual de ${person} (já abre identificado)`}
                        className={`p-1 rounded-full transition-colors cursor-pointer ${
                          isCopiedPerson
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'text-[#8C6A4A] hover:bg-[#FAF4EC] hover:text-[#2E1609]'
                        }`}
                        aria-label={`Copiar link individual de ${person}`}
                      >
                        {isCopiedPerson ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Link2 className="w-3 h-3" />
                        )}
                      </button>
                      {partnerPortalConfig.staffNames.length > 1 && (
                        <button
                          type="button"
                          disabled={isSavingPartnerPortal}
                          onClick={() => {
                            void updatePartnerPortal(
                              {
                                staffNames: partnerPortalConfig.staffNames.filter((n) => n !== person),
                              },
                              true,
                              `"${person}" removido e salvo na nuvem.`
                            );
                          }}
                          className="p-0.5 text-[#9A8472] hover:text-rose-600 cursor-pointer disabled:opacity-50"
                          aria-label={`Remover ${person}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Adicionar responsável (ex: Juliana, Marcos...)"
                  value={newPartnerStaffName}
                  onChange={(e) => setNewPartnerStaffName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const clean = newPartnerStaffName.trim();
                      if (!clean) return;
                      if (!partnerPortalConfig.staffNames.includes(clean)) {
                        void updatePartnerPortal(
                          {
                            staffNames: [...partnerPortalConfig.staffNames, clean],
                          },
                          true,
                          `Responsável "${clean}" salvo na nuvem!`
                        );
                      }
                      setNewPartnerStaffName('');
                    }
                  }}
                  className="flex-1 px-3 py-2 rounded-xl border border-[#D5BFA8] bg-white text-xs focus:outline-hidden focus:border-[#2E1609]"
                />
                <button
                  type="button"
                  disabled={isSavingPartnerPortal}
                  onClick={() => {
                    const clean = newPartnerStaffName.trim();
                    if (!clean) return;
                    if (!partnerPortalConfig.staffNames.includes(clean)) {
                      void updatePartnerPortal(
                        {
                          staffNames: [...partnerPortalConfig.staffNames, clean],
                        },
                        true,
                        `Responsável "${clean}" salvo na nuvem!`
                      );
                    }
                    setNewPartnerStaffName('');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Adicionar</span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E8D5C4]">
                <span className="text-[11px] text-[#5A3821]">
                  Permitir opção &ldquo;Outro nome&rdquo; caso alguém novo registre
                </span>
                <ElasticSwitch
                  checked={partnerPortalConfig.allowCustomStaffName ?? true}
                  onChange={(checked) => {
                    void updatePartnerPortal(
                      { allowCustomStaffName: checked },
                      true,
                      'Preferência salva na nuvem!'
                    );
                  }}
                  ariaLabel="Permitir digitar outro nome no Portal do Parceiro"
                />
              </div>
            </div>

            {/* Pacotes pré-estabelecidos (100% editáveis) */}
            <div className="p-4 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-[#2E1609] block">
                    Pacotes Pré-estabelecidos no Link do Parceiro
                  </span>
                  <span className="text-[11px] text-[#7A5A43]">
                    Você também pode simular reajustes e ver a margem de lucro de cada pacote em <strong>Receitas &amp; Custos &gt; Parceiro</strong>.
                  </span>
                </div>
                  <button
                    type="button"
                    disabled={isSavingPartnerPortal}
                    onClick={() => {
                      void updatePartnerPortal(
                        {
                          packages: [
                            ...partnerPortalConfig.packages,
                            {
                              id: `pkg-${Date.now()}`,
                              label: '150 doces',
                              quantity: 150,
                              price: Math.round(150 * partnerPortalConfig.unitPricePerSweet * 100) / 100,
                            },
                          ],
                        },
                        true,
                        'Novo pacote adicionado e salvo na nuvem!'
                      );
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-[#D5BFA8] hover:bg-[#EFE4D8] text-[#2E1609] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                  >
                    <Plus className="w-3.5 h-3.5 text-[#C69255]" />
                    <span>Novo Pacote</span>
                  </button>
              </div>

              <div className="space-y-2">
                {partnerPortalConfig.packages.map((pkg, idx) => (
                  <div
                    key={pkg.id}
                    className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-[#E8D5C4]"
                  >
                    <input
                      type="text"
                      value={pkg.label}
                      onChange={(e) => {
                        void updatePartnerPortal({
                          packages: partnerPortalConfig.packages.map((p, i) =>
                            i === idx ? { ...p, label: e.target.value } : p
                          ),
                        });
                      }}
                      placeholder="Nome (ex: 120 doces)"
                      className="col-span-5 px-2.5 py-1.5 rounded-lg border border-[#D5BFA8] text-xs font-semibold text-[#2E1609]"
                    />
                    <input
                      type="number"
                      min={10}
                      step={10}
                      value={pkg.quantity}
                      onChange={(e) => {
                        void updatePartnerPortal({
                          packages: partnerPortalConfig.packages.map((p, i) =>
                            i === idx
                              ? { ...p, quantity: Math.max(10, parseInt(e.target.value, 10) || 10) }
                              : p
                          ),
                        });
                      }}
                      title="Quantidade de doces"
                      className="col-span-3 px-2 py-1.5 rounded-lg border border-[#D5BFA8] text-xs font-semibold text-center tabular-nums"
                    />
                    <input
                      type="number"
                      step="0.10"
                      min={0}
                      value={pkg.price}
                      onChange={(e) => {
                        void updatePartnerPortal({
                          packages: partnerPortalConfig.packages.map((p, i) =>
                            i === idx
                              ? { ...p, price: Math.max(0, parseFloat(e.target.value) || 0) }
                              : p
                          ),
                        });
                      }}
                      title="Preço em R$"
                      className="col-span-3 px-2 py-1.5 rounded-lg border border-[#D5BFA8] text-xs font-bold text-right tabular-nums"
                    />
                    <div className="col-span-1 flex justify-end">
                      {partnerPortalConfig.packages.length > 1 && (
                        <button
                          type="button"
                          disabled={isSavingPartnerPortal}
                          onClick={() => {
                            void updatePartnerPortal(
                              {
                                packages: partnerPortalConfig.packages.filter((_, i) => i !== idx),
                              },
                              true,
                              'Pacote removido e salvo na nuvem!'
                            );
                          }}
                          className="p-1.5 rounded-lg text-[#9A8472] hover:text-rose-600 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                          title="Remover pacote"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  disabled={isSavingPartnerPortal}
                  onClick={() => {
                    void updatePartnerPortal(
                      {},
                      true,
                      'Alterações do Portal do Parceiro salvas e confirmadas na nuvem!'
                    );
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5 text-[#C69255]" />
                  <span>{isSavingPartnerPortal ? 'Salvando na nuvem...' : 'Salvar Portal do Parceiro'}</span>
                </button>
              </div>
            </div>
          </div>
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
            <ElasticSwitch
              checked={formData.partnerSyncEnabled}
              onChange={(checked) => setFormData({ ...formData, partnerSyncEnabled: checked })}
              ariaLabel="Sincronização com Planilha do Parceiro"
            />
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

          <div className="space-y-4 max-w-lg">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#2E1609] mb-1.5">
                  Nova Senha (Mín. 6 caracteres)
                </label>
                <input
                  type="password"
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
                  minLength={6}
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] bg-[#FAF7F3] text-xs text-[#2E1609] focus:outline-hidden focus:border-[#C69255]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleUpdatePassword()}
              disabled={isUpdatingPassword}
              className="px-5 py-2.5 rounded-xl bg-[#2E1609] hover:bg-[#3D1F0D] text-white text-xs font-semibold flex items-center gap-2 shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#C69255]" />
              <span>{isUpdatingPassword ? 'Salvando nova senha...' : 'Atualizar Minha Senha'}</span>
            </button>
          </div>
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

              <div className="p-3 rounded-xl bg-[#FAF7F3] border border-[#EFE4D8] text-[11px] text-[#7A5A43]">
                <span><strong>Segurança:</strong> Você também pode aprovar usuários no SQL Editor do Supabase via <code>supabase_setup.sql</code>.</span>
              </div>
            </div>
          )}
        </div>

        {/* Submit Button */}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={isSavingSettings}
            className="px-6 py-3 rounded-xl bg-[#2E1609] hover:bg-[#1F1108] text-white font-semibold text-sm flex items-center gap-2 shadow-sm transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
          >
            {savedSuccess ? <Check className="w-4 h-4" /> : <Save className="w-4 h-4" />}
            <span>
              {isSavingSettings
                ? 'Salvando na nuvem...'
                : savedSuccess
                ? 'Configurações Salvas!'
                : 'Salvar Alterações'}
            </span>
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        variant={confirmDialog?.variant || 'danger'}
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description}
        confirmLabel={confirmDialog?.confirmLabel || 'Confirmar'}
        onConfirm={() => {
          void confirmDialog?.onConfirm();
        }}
        onCancel={() => setConfirmDialog(null)}
      />

      {toastMsg && (
        <div className="apple-toast fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
          <span className="leading-snug">{toastMsg}</span>
        </div>
      )}
    </div>
  );
}