'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useStore } from '@/context/StoreContext';
import { formatCurrency, getLocalDateString } from '@/lib/utils';
import { calculateCardChargeWithFee } from '@/lib/payment-fees';
import MercadoPagoCardBrick, { MercadoPagoCardSubmitData } from '@/components/MercadoPagoCardBrick';
import QRCode from 'qrcode';
import {
  X,
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  Calendar,
  MapPin,
  Copy,
  Check,
  AlertTriangle,
  CreditCard,
  QrCode,
  ShieldCheck,
  CheckCircle2,
  Bike,
  Store,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  Lock,
} from 'lucide-react';

type CheckoutStep = 'cart' | 'details' | 'payment' | 'success';

type MpConfigState = {
  loading: boolean;
  configured: boolean;
  publicKey: string | null;
  isSandbox: boolean;
};

type PixPaymentSession = {
  paymentId: string;
  qrCode: string;
  qrCodeImgUrl: string;
  amount: number;
  expiresAt?: string;
  status: string;
};

export default function CartDrawer() {
  const {
    isCartOpen,
    setIsCartOpen,
    cart,
    removeFromCart,
    updateCartQuantity,
    clearCart,
    cartTotal,
    settings,
    addOrder,
  } = useStore();

  const [step, setStep] = useState<CheckoutStep>('cart');

  // Dados do cliente
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  // Entrega vs Retirada (Pronta Entrega) e Agendamento
  const [deliveryType, setDeliveryType] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryNeighborhood, setDeliveryNeighborhood] = useState('');
  const [scheduleReadyItem, setScheduleReadyItem] = useState(false);

  const isAutoPreOrderCart = useMemo(() => {
    return cart.some((item) => {
      const name = item.productName.toLowerCase();
      return (
        Boolean(item.customDetails) ||
        item.productId.includes('bolo') ||
        item.productId.includes('cento') ||
        item.productId.includes('meio-') ||
        item.productId.includes('caixa-25') ||
        name.includes('bolo') ||
        name.includes('cento') ||
        name.includes('doces tradicionais') ||
        name.includes('doces gourmet') ||
        name.includes('doces finos') ||
        name.includes('doces sortidos') ||
        name.includes('encomenda') ||
        name.includes('pacote') ||
        name.includes('festa')
      );
    });
  }, [cart]);

  const isPreOrderCart = isAutoPreOrderCart || scheduleReadyItem;

  const hasCakesInCart = useMemo(() => {
    return cart.some(
      (item) =>
        item.productId.includes('bolo') ||
        item.productName.toLowerCase().includes('bolo') ||
        item.customDetails?.dough !== undefined
    );
  }, [cart]);

  const requiredNoticeDays = useMemo(() => {
    if (!isAutoPreOrderCart) return 1;
    return hasCakesInCart
      ? (settings.minNoticeDaysCakes ?? 3)
      : (settings.minNoticeDaysSweets ?? 2);
  }, [isAutoPreOrderCart, hasCakesInCart, settings.minNoticeDaysCakes, settings.minNoticeDaysSweets]);

  const [minDateStr, setMinDateStr] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('15:00');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const d = new Date();
    d.setDate(d.getDate() + requiredNoticeDays);
    const computedMin = getLocalDateString(d);
    setMinDateStr(computedMin);
    setScheduledDate((prev) => (prev && prev < computedMin ? '' : prev));
  }, [requiredNoticeDays]);

  const blockedDateInfo = useMemo(() => {
    if (!isPreOrderCart || !settings.blockedDates || !scheduledDate) return null;
    return settings.blockedDates.find((b) => b.date === scheduledDate) || null;
  }, [isPreOrderCart, settings.blockedDates, scheduledDate]);

  const deliveryFee = !isPreOrderCart && deliveryType === 'delivery' ? (settings.defaultDeliveryFee || 0) : 0;
  const grandTotal = Math.round((cartTotal + deliveryFee) * 100) / 100;

  // Condição: Sinal 50% vs 100%
  const [paymentScheme, setPaymentScheme] = useState<'half_deposit' | 'full'>('half_deposit');
  const [paymentMethod, setPaymentMethod] = useState<'pix' | 'card'>('pix');

  const isHalfDeposit = isPreOrderCart && settings.enableHalfDepositForPreOrders && paymentScheme === 'half_deposit';
  const amountToPayNow = isHalfDeposit ? Math.round((grandTotal / 2) * 100) / 100 : grandTotal;
  const remainingAmount = isHalfDeposit ? Math.round((grandTotal - amountToPayNow) * 100) / 100 : 0;

  // Cálculo da taxa do cartão (se repasse estiver ligado nas configurações)
  const cardCharge = useMemo(() => {
    const shouldPass = settings.passCardFeeToCustomer ?? true;
    const feePercent = settings.cardFeePercent ?? 4.99;
    if (!shouldPass) {
      return { netAmount: amountToPayNow, feeAmount: 0, grossAmount: amountToPayNow };
    }
    return calculateCardChargeWithFee(amountToPayNow, feePercent);
  }, [amountToPayNow, settings.passCardFeeToCustomer, settings.cardFeePercent]);

  // Configuração do Mercado Pago (puxada da API do servidor)
  const [mpConfig, setMpConfig] = useState<MpConfigState>({
    loading: true,
    configured: false,
    publicKey: null,
    isSandbox: false,
  });

  useEffect(() => {
    if (!isCartOpen) return;
    let active = true;
    fetch('/api/payments/mercadopago/config', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setMpConfig({
          loading: false,
          configured: Boolean(data?.configured),
          publicKey: data?.publicKey || null,
          isSandbox: Boolean(data?.isSandbox),
        });
      })
      .catch(() => {
        if (!active) return;
        setMpConfig({ loading: false, configured: false, publicKey: null, isSandbox: false });
      });
    return () => {
      active = false;
    };
  }, [isCartOpen]);

  // Estado da etapa de pagamento (Pix + Cartão)
  const [validationError, setValidationError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [isGeneratingPix, setIsGeneratingPix] = useState(false);
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [pixSession, setPixSession] = useState<PixPaymentSession | null>(null);
  const [pendingCardPaymentId, setPendingCardPaymentId] = useState<string | null>(null);
  const [copiedPix, setCopiedPix] = useState(false);

  // Protege contra registro duplicado quando polling + clique manual disparam juntos
  const finalizedPaymentIdRef = useRef<string | null>(null);

  const [completedOrder, setCompletedOrder] = useState<{
    orderNumber: string;
    isPreOrder: boolean;
    scheduledDate?: string;
    scheduledTime?: string;
    totalAmount: number;
    amountPaidNow: number;
    cardFeeAmount: number;
    remainingAmount: number;
    paymentScheme: 'half_deposit' | 'full';
    paymentMethod: 'pix' | 'card';
    paymentGatewayId: string;
  } | null>(null);

  // Registra pedido na Agenda + Supabase + dispara WhatsApp SOMENTE após pagamento aprovado no Mercado Pago
  const finalizeApprovedOrder = useCallback(
    (params: {
      paymentId: string;
      method: 'pix' | 'card';
      chargedAmount: number;
      cardFeeAmount: number;
      pixCode?: string;
    }) => {
      if (finalizedPaymentIdRef.current === params.paymentId) return;
      finalizedPaymentIdRef.current = params.paymentId;

      const todayLocal = getLocalDateString();
      const createdOrder = addOrder({
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        isPreOrder: isPreOrderCart,
        source: 'storefront',
        deliveryType: isPreOrderCart ? 'pickup' : deliveryType,
        deliveryAddress: !isPreOrderCart && deliveryType === 'delivery' ? deliveryAddress.trim() : undefined,
        deliveryNeighborhood: !isPreOrderCart && deliveryType === 'delivery' ? deliveryNeighborhood.trim() : undefined,
        deliveryFee,
        scheduledDate: isPreOrderCart ? scheduledDate : todayLocal,
        scheduledTime: isPreOrderCart ? scheduledTime : 'Imediato (30-50 min)',
        items: cart,
        totalAmount: grandTotal,
        paymentMethod: params.method === 'card' ? 'card' : 'pix',
        paymentStatus: isHalfDeposit ? 'pending' : 'paid',
        paymentConfirmedByUser: true,
        paidAt: todayLocal,
        orderStatus: 'received',
        notes: notes.trim() || undefined,
        paymentScheme: isHalfDeposit ? 'half_deposit' : 'full',
        depositAmount: isHalfDeposit ? amountToPayNow : undefined,
        depositPaid: isHalfDeposit ? true : undefined,
        remainingAmount: isHalfDeposit ? remainingAmount : undefined,
        remainingPaid: !isHalfDeposit,
        pixPayload: params.pixCode || undefined,
        paymentGatewayId: params.paymentId,
        cardFeeAmount: params.cardFeeAmount > 0 ? params.cardFeeAmount : undefined,
      });

      // Monta mensagem profissional do WhatsApp com pagamento já confirmado
      let msg = isPreOrderCart
        ? `*NOVA ENCOMENDA PAGA ${createdOrder.orderNumber} - ${settings.storeName.toUpperCase()}*\n\n`
        : `*NOVO PEDIDO PAGO (PRONTA ENTREGA) ${createdOrder.orderNumber} - ${settings.storeName.toUpperCase()}*\n\n`;

      msg += `*Cliente:* ${customerName.trim()}\n`;
      msg += `*Telefone:* ${customerPhone.trim()}\n`;
      if (customerEmail.trim()) msg += `*E-mail:* ${customerEmail.trim()}\n`;

      if (isPreOrderCart) {
        msg += `*Data de Retirada:* ${scheduledDate.split('-').reverse().join('/')} às ${scheduledTime}\n\n`;
      } else if (deliveryType === 'delivery') {
        msg += `*Delivery:* ${deliveryAddress.trim()}, ${deliveryNeighborhood.trim()} - Umuarama\n\n`;
      } else {
        msg += `*Retirada:* Balcão no ateliê (~30 min)\n\n`;
      }

      msg += `*ITENS DO PEDIDO:*\n`;
      cart.forEach((item, idx) => {
        msg += `${idx + 1}. ${item.quantity}x ${item.productName} - ${formatCurrency(item.totalPrice)}\n`;
        if (item.customDetails?.selectedFlavors?.length) {
          msg += `   - Sabores: ${item.customDetails.selectedFlavors.join(', ')}\n`;
        }
        if (item.customDetails?.dough) msg += `   - Massa: ${item.customDetails.dough}\n`;
        if (item.customDetails?.fillings?.length) {
          msg += `   - Recheios: ${item.customDetails.fillings.join(' + ')}\n`;
        }
      });

      msg += `\n*VALOR DO PEDIDO:* ${formatCurrency(grandTotal)}\n`;
      msg += `*PAGAMENTO APROVADO (Mercado Pago #${params.paymentId}):* ${formatCurrency(params.chargedAmount)}`;
      msg += params.method === 'card' ? ' (Cartão)\n' : ' (Pix)\n';

      if (isHalfDeposit) {
        msg += `*RESTANTE NA VÉSPERA (50%):* ${formatCurrency(remainingAmount)}\n`;
      }
      if (notes.trim()) {
        msg += `\n*Observações:* ${notes.trim()}\n`;
      }

      const customerMessage =
        `Olá, *${customerName.trim()}*! Pagamento confirmado para o pedido *${createdOrder.orderNumber}* na *${settings.storeName}*.\n\n` +
        `*Pago agora:* ${formatCurrency(params.chargedAmount)} (${params.method === 'card' ? 'Cartão' : 'Pix'})\n` +
        (isHalfDeposit ? `*Restante (50%) na véspera:* ${formatCurrency(remainingAmount)}\n` : '') +
        (isPreOrderCart
          ? `*Retirada agendada:* ${scheduledDate.split('-').reverse().join('/')} às ${scheduledTime}\n`
          : '') +
        `\nSua encomenda já está garantida na nossa agenda!`;

      // Disparo automático em background
      const waPayload = JSON.stringify({
        phone: settings.whatsapp,
        message: msg,
        orderNumber: createdOrder.orderNumber,
        customerName: customerName.trim(),
        status: 'received',
        customerPhone: customerPhone.trim(),
        customerMessage,
      });

      (async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const resp = await fetch('/api/whatsapp/send-notification', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: waPayload,
            });
            if (resp.ok) {
              const json = await resp.json();
              if (json?.success) return;
            }
          } catch {}
          if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
        }
      })();

      setCompletedOrder({
        orderNumber: createdOrder.orderNumber,
        isPreOrder: isPreOrderCart,
        scheduledDate: isPreOrderCart ? scheduledDate : undefined,
        scheduledTime: isPreOrderCart ? scheduledTime : undefined,
        totalAmount: grandTotal,
        amountPaidNow: params.chargedAmount,
        cardFeeAmount: params.cardFeeAmount,
        remainingAmount,
        paymentScheme: isHalfDeposit ? 'half_deposit' : 'full',
        paymentMethod: params.method,
        paymentGatewayId: params.paymentId,
      });

      setPixSession(null);
      setPendingCardPaymentId(null);
      setStep('success');
      clearCart();
      setScheduleReadyItem(false);
    },
    [
      addOrder,
      amountToPayNow,
      cart,
      clearCart,
      customerEmail,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryFee,
      deliveryNeighborhood,
      deliveryType,
      grandTotal,
      isHalfDeposit,
      isPreOrderCart,
      notes,
      remainingAmount,
      scheduledDate,
      scheduledTime,
      settings.storeName,
      settings.whatsapp,
    ]
  );

  // Gera cobrança Pix na API do Mercado Pago
  const generateMercadoPagoPix = useCallback(async () => {
    if (!mpConfig.configured) return;
    setIsGeneratingPix(true);
    setPaymentError(null);

    try {
      const ref = `${isPreOrderCart ? 'ENC' : 'PR'}-${Date.now().toString().slice(-6)}`;
      const res = await fetch('/api/payments/mercadopago/pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: amountToPayNow,
          description: `${settings.storeName} — ${isHalfDeposit ? 'Sinal 50%' : 'Pedido'} (${customerName.trim()})`,
          externalReference: ref,
          payer: {
            name: customerName.trim(),
            email: customerEmail.trim(),
            phone: customerPhone.trim(),
          },
        }),
      });
      const data = await res.json();

      if (!res.ok || !data?.success) {
        setPaymentError(data?.error || 'Não foi possível gerar o Pix agora.');
        return;
      }

      let qrImg = data.qrCodeBase64 ? `data:image/png;base64,${data.qrCodeBase64}` : '';
      if (!qrImg && data.qrCode) {
        try {
          qrImg = await QRCode.toDataURL(data.qrCode, { width: 260, margin: 1 });
        } catch {}
      }

      setPixSession({
        paymentId: data.paymentId,
        qrCode: data.qrCode,
        qrCodeImgUrl: qrImg,
        amount: data.amount ?? amountToPayNow,
        expiresAt: data.expiresAt,
        status: data.status || 'pending',
      });
    } catch {
      setPaymentError('Erro de conexão ao gerar o Pix. Tente novamente.');
    } finally {
      setIsGeneratingPix(false);
    }
  }, [
    amountToPayNow,
    customerEmail,
    customerName,
    customerPhone,
    isHalfDeposit,
    isPreOrderCart,
    mpConfig.configured,
    settings.storeName,
  ]);

  // Gera Pix automaticamente ao entrar no passo de Pagamento com Pix selecionado
  useEffect(() => {
    if (
      step === 'payment' &&
      paymentMethod === 'pix' &&
      mpConfig.configured &&
      !pixSession &&
      !isGeneratingPix &&
      !paymentError
    ) {
      generateMercadoPagoPix();
    }
  }, [step, paymentMethod, mpConfig.configured, pixSession, isGeneratingPix, paymentError, generateMercadoPagoPix]);

  // Verifica status de pagamento (Pix ou Cartão em análise) direto na API do Mercado Pago
  const checkPaymentStatus = useCallback(
    async (paymentId: string, method: 'pix' | 'card') => {
      setIsCheckingStatus(true);
      try {
        const res = await fetch('/api/payments/mercadopago/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId }),
        });
        const data = await res.json();
        if (data?.approved) {
          finalizeApprovedOrder({
            paymentId,
            method,
            chargedAmount: method === 'card' ? cardCharge.grossAmount : amountToPayNow,
            cardFeeAmount: method === 'card' ? cardCharge.feeAmount : 0,
            pixCode: method === 'pix' ? pixSession?.qrCode : undefined,
          });
        } else if (data?.status === 'rejected' || data?.status === 'cancelled') {
          setPaymentError(data?.friendlyMessage || 'Pagamento cancelado ou recusado.');
          if (method === 'pix') setPixSession(null);
          if (method === 'card') setPendingCardPaymentId(null);
        }
      } catch {
      } finally {
        setIsCheckingStatus(false);
      }
    },
    [amountToPayNow, cardCharge.feeAmount, cardCharge.grossAmount, finalizeApprovedOrder, pixSession?.qrCode]
  );

  // Polling automático a cada 3 segundos enquanto aguarda Pix ou Cartão em análise
  useEffect(() => {
    if (step !== 'payment') return;
    const activePaymentId =
      paymentMethod === 'pix' ? pixSession?.paymentId : pendingCardPaymentId;
    if (!activePaymentId) return;

    const timer = setInterval(() => {
      checkPaymentStatus(activePaymentId, paymentMethod);
    }, 3000);

    return () => clearInterval(timer);
  }, [step, paymentMethod, pixSession?.paymentId, pendingCardPaymentId, checkPaymentStatus]);

  // Processamento do Cartão de Crédito/Débito enviado pelo CardPayment Brick
  const handleCardBrickSubmit = async (cardData: MercadoPagoCardSubmitData) => {
    setPaymentError(null);
    const ref = `${isPreOrderCart ? 'ENC' : 'PR'}-${Date.now().toString().slice(-6)}`;

    const res = await fetch('/api/payments/mercadopago/card', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token: cardData.token,
        payment_method_id: cardData.payment_method_id,
        payment_type_id: cardData.payment_type_id,
        issuer_id: cardData.issuer_id,
        installments: cardData.installments,
        transaction_amount: cardCharge.grossAmount,
        description: `${settings.storeName} — ${isHalfDeposit ? 'Sinal 50%' : 'Pedido'} (${customerName.trim()})`,
        externalReference: ref,
        payer: {
          email: cardData.payer?.email || customerEmail.trim(),
          identification: cardData.payer?.identification,
        },
      }),
    });

    const data = await res.json();

    if (data?.approved) {
      finalizeApprovedOrder({
        paymentId: data.paymentId,
        method: 'card',
        chargedAmount: cardCharge.grossAmount,
        cardFeeAmount: cardCharge.feeAmount,
      });
      return;
    }

    if (data?.status === 'in_process' || data?.status === 'pending') {
      setPendingCardPaymentId(data.paymentId);
      return;
    }

    setPaymentError(data?.friendlyMessage || data?.error || 'Pagamento recusado no cartão. Tente novamente ou use Pix.');
  };

  // Validação do passo 2 antes de ir para Pagamento
  const handleContinueToPayment = () => {
    setValidationError(null);

    if (!customerName.trim()) {
      setValidationError('Informe seu nome completo.');
      return;
    }
    if (!customerPhone.trim() || customerPhone.replace(/\D/g, '').length < 10) {
      setValidationError('Informe seu WhatsApp com DDD.');
      return;
    }
    if (!customerEmail.trim() || !customerEmail.includes('@')) {
      setValidationError('Informe um e-mail válido para o comprovante de pagamento.');
      return;
    }

    if (isPreOrderCart) {
      if (!scheduledDate) {
        setValidationError('Selecione a data da encomenda.');
        return;
      }
      if (!scheduledTime) {
        setValidationError('Informe o horário de retirada.');
        return;
      }
      if (blockedDateInfo) {
        setValidationError(`Data indisponível (${blockedDateInfo.reason || 'Agenda fechada'}). Escolha outra data.`);
        return;
      }
      if (minDateStr && scheduledDate < minDateStr) {
        setValidationError(
          `Antecedência mínima de ${requiredNoticeDays} dia(s). Escolha a partir de ${minDateStr.split('-').reverse().join('/')}.`
        );
        return;
      }
    } else if (deliveryType === 'delivery') {
      if (!deliveryAddress.trim()) {
        setValidationError('Informe seu endereço de entrega.');
        return;
      }
      if (!deliveryNeighborhood.trim()) {
        setValidationError('Informe seu bairro em Umuarama.');
        return;
      }
    }

    setPaymentError(null);
    setPixSession(null);
    setPendingCardPaymentId(null);
    finalizedPaymentIdRef.current = null;
    setStep('payment');
  };

  const handleCloseDrawer = () => {
    setIsCartOpen(false);
    if (step === 'success') {
      setCompletedOrder(null);
      setStep('cart');
    }
  };

  const handleCopyPix = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopiedPix(true);
    setTimeout(() => setCopiedPix(false), 2500);
  };

  if (!isCartOpen) return null;

  const stepIndex = step === 'cart' ? 1 : step === 'details' ? 2 : 3;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#1F1108]/65 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-white h-full shadow-2xl flex flex-col justify-between overflow-hidden border-l border-[#E8D5C4]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#E8D5C4] bg-[#FAF7F3] shrink-0 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {step === 'details' || step === 'payment' ? (
                <button
                  type="button"
                  onClick={() => {
                    setPaymentError(null);
                    setValidationError(null);
                    setStep(step === 'payment' ? 'details' : 'cart');
                  }}
                  className="w-8 h-8 rounded-full bg-white border border-[#D5BFA8] flex items-center justify-center text-[#2E1609] hover:bg-[#EFE4D8] cursor-pointer"
                  title="Voltar"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              ) : (
                <ShoppingBag className="w-5 h-5 text-[#2E1609]" />
              )}
              <div>
                <h2 className="font-serif text-base font-bold text-[#2E1609]">
                  {step === 'success'
                    ? 'Pedido Confirmado'
                    : step === 'payment'
                    ? 'Pagamento Seguro'
                    : step === 'details'
                    ? 'Dados & Entrega'
                    : 'Sua Sacola'}
                </h2>
                {step === 'cart' && (
                  <span className="text-[11px] text-[#7A5A43]">
                    {cart.length} {cart.length === 1 ? 'item' : 'itens'}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseDrawer}
              className="w-8 h-8 rounded-full hover:bg-[#EFE4D8] flex items-center justify-center text-[#7A5A43] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Barra de Etapas (1 · 2 · 3) */}
          {step !== 'success' && cart.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5 text-[10px] font-semibold">
              {[
                { idx: 1, label: '1. Sacola' },
                { idx: 2, label: '2. Dados e Data' },
                { idx: 3, label: '3. Pagamento' },
              ].map((s) => (
                <div
                  key={s.idx}
                  className={`py-1 px-2 rounded-lg text-center border ${
                    stepIndex === s.idx
                      ? 'bg-[#2E1609] text-white border-[#2E1609]'
                      : stepIndex > s.idx
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-white text-[#8C6D53] border-[#E8D5C4]'
                  }`}
                >
                  {s.label}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* ======================= ETAPA 4: SUCESSO (PAGAMENTO APROVADO) ======================= */}
        {step === 'success' && completedOrder ? (
          <div className="p-6 overflow-y-auto flex-1 flex flex-col items-center justify-start space-y-5 text-center">
            <div className="w-16 h-16 rounded-full bg-emerald-100 border border-emerald-300 text-emerald-700 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <span className="text-[11px] uppercase tracking-wider font-bold text-emerald-700">
                Pagamento Aprovado
              </span>
              <h3 className="font-serif text-2xl font-bold text-[#2E1609]">
                Pedido {completedOrder.orderNumber}
              </h3>
              <p className="text-xs text-[#7A5A43] max-w-sm">
                Seu pagamento foi confirmado pelo Mercado Pago e sua encomenda já foi registrada na agenda do ateliê.
              </p>
            </div>

            <div className="w-full p-4 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] text-left space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[#7A5A43]">Valor do Pedido:</span>
                <span className="font-semibold text-[#2E1609]">{formatCurrency(completedOrder.totalAmount)}</span>
              </div>
              {completedOrder.cardFeeAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-[#7A5A43]">Taxa do Cartão:</span>
                  <span className="text-[#5A3821]">{formatCurrency(completedOrder.cardFeeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#E8D5C4]">
                <span className="font-bold text-emerald-800">
                  {completedOrder.paymentScheme === 'half_deposit' ? 'Sinal 50% Pago:' : 'Total Pago:'}
                </span>
                <span className="font-bold text-emerald-800">{formatCurrency(completedOrder.amountPaidNow)}</span>
              </div>
              {completedOrder.paymentScheme === 'half_deposit' && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  <strong>Restante ({formatCurrency(completedOrder.remainingAmount)}):</strong> acertado na véspera da retirada.
                </div>
              )}
              {completedOrder.scheduledDate && (
                <div className="pt-2 border-t border-[#E8D5C4] text-[#2E1609]">
                  Retirada agendada:{' '}
                  <strong>{completedOrder.scheduledDate.split('-').reverse().join('/')}</strong> às{' '}
                  <strong>{completedOrder.scheduledTime}</strong>
                </div>
              )}
              <div className="text-[10px] text-[#7A5A43]">
                Comprovante Mercado Pago: #{completedOrder.paymentGatewayId}
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseDrawer}
              className="w-full py-3.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Concluir
            </button>
          </div>
        ) : cart.length === 0 ? (
          /* SACOLA VAZIA */
          <div className="p-8 text-center flex-1 flex flex-col items-center justify-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-[#FAF7F3] border border-[#E8D5C4] text-[#7A5A43] flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <h3 className="font-serif text-base font-bold text-[#2E1609]">Sua sacola está vazia</h3>
            <p className="text-xs text-[#7A5A43] max-w-xs">
              Escolha seus doces gourmet, tradicionais, finos ou bolos artesanais para começar.
            </p>
          </div>
        ) : step === 'cart' ? (
          /* ======================= ETAPA 1: SACOLA ======================= */
          <div className="p-5 overflow-y-auto space-y-3 flex-1 text-xs">
            <div className="flex items-center justify-between text-[11px] font-semibold text-[#7A5A43] uppercase tracking-wider">
              <span>Itens ({cart.length})</span>
              <button
                type="button"
                onClick={clearCart}
                className="text-[#A68F7B] hover:text-[#2E1609] flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Limpar</span>
              </button>
            </div>

            {cart.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-xl border border-[#E8D5C4] bg-white space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-serif text-xs sm:text-sm font-bold text-[#2E1609]">
                      {item.productName}
                    </h4>
                    <span className="text-xs font-semibold text-[#C69255]">
                      {formatCurrency(item.totalPrice)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFromCart(item.id)}
                    className="text-[#A68F7B] hover:text-[#2E1609] p-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {item.customDetails && (
                  <div className="p-2.5 rounded-lg bg-[#FAF7F3] border border-[#E8D5C4] text-[11px] text-[#7A5A43] space-y-0.5">
                    {item.customDetails.size && <div>• <strong>Tamanho:</strong> {item.customDetails.size}</div>}
                    {item.customDetails.dough && <div>• <strong>Massa:</strong> {item.customDetails.dough}</div>}
                    {item.customDetails.fillings?.length && (
                      <div>• <strong>Recheios:</strong> {item.customDetails.fillings.join(' + ')}</div>
                    )}
                    {item.customDetails.topping && <div>• <strong>Cobertura:</strong> {item.customDetails.topping}</div>}
                    {item.customDetails.sweetPackageSize && (
                      <div>• <strong>Pacote:</strong> {item.customDetails.sweetPackageSize}</div>
                    )}
                    {item.customDetails.selectedFlavors?.length && (
                      <div>• <strong>Sabores:</strong> {item.customDetails.selectedFlavors.join(', ')}</div>
                    )}
                    {item.customDetails.wrapperType && (
                      <div>• <strong>Forminhas:</strong> {item.customDetails.wrapperType}</div>
                    )}
                    {item.customDetails.cakeMessage && (
                      <div>• <strong>Topo/Escrita:</strong> &ldquo;{item.customDetails.cakeMessage}&rdquo;</div>
                    )}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.id, item.quantity - 1)}
                    className="w-7 h-7 rounded-lg bg-[#FAF7F3] border border-[#E8D5C4] flex items-center justify-center text-[#2E1609] cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-xs font-bold text-[#2E1609] w-6 text-center">{item.quantity}</span>
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.id, item.quantity + 1)}
                    className="w-7 h-7 rounded-lg bg-[#FAF7F3] border border-[#E8D5C4] flex items-center justify-center text-[#2E1609] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : step === 'details' ? (
          /* ======================= ETAPA 2: DADOS, DATA E SINAL ======================= */
          <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
            {validationError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Dados do Cliente */}
            <div className="space-y-2.5">
              <span className="text-[11px] font-semibold text-[#7A5A43] uppercase tracking-wider block">
                Seus Dados
              </span>
              <input
                type="text"
                placeholder="Nome completo *"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
              />
              <input
                type="tel"
                placeholder="WhatsApp com DDD *"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
              />
              <input
                type="email"
                placeholder="Seu e-mail (para recibo do pagamento) *"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
              />
            </div>

            {/* Para pronta entrega: opção de hoje ou agendar */}
            {!isAutoPreOrderCart && (
              <div className="grid grid-cols-2 gap-1.5 bg-stone-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setScheduleReadyItem(false)}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    !scheduleReadyItem ? 'bg-white text-[#2E1609] shadow-2xs' : 'text-stone-500'
                  }`}
                >
                  Pronta entrega (hoje)
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleReadyItem(true)}
                  className={`py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                    scheduleReadyItem ? 'bg-white text-[#2E1609] shadow-2xs' : 'text-stone-500'
                  }`}
                >
                  Agendar outra data
                </button>
              </div>
            )}

            {/* Data/Hora (Encomenda) ou Entrega/Balcão (Pronta Entrega) */}
            {isPreOrderCart ? (
              <div
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  blockedDateInfo
                    ? 'bg-red-50 border-red-300'
                    : !scheduledDate
                    ? 'bg-amber-50/70 border-amber-300'
                    : 'bg-[#FAF7F3] border-[#D5BFA8]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#2E1609] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-[#C69255]" />
                    Para qual dia é a encomenda? *
                  </span>
                  <span className="text-[10px] text-[#7A5A43]">
                    Mín. {requiredNoticeDays} {requiredNoticeDays === 1 ? 'dia' : 'dias'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-[#7A5A43] font-semibold block mb-1">Data *</label>
                    <input
                      type="date"
                      required
                      min={minDateStr}
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D5BFA8] bg-white focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#7A5A43] font-semibold block mb-1">Horário *</label>
                    <input
                      type="time"
                      required
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-[#D5BFA8] bg-white focus:outline-hidden"
                    />
                  </div>
                </div>

                <div className="text-[11px] text-[#5A3821] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>
                    Retirada no ateliê —{' '}
                    {settings.showExactAddressPublicly ? settings.address : 'Umuarama - PR'}
                  </span>
                </div>

                {blockedDateInfo && (
                  <div className="text-[11px] text-red-800 font-semibold">
                    Data indisponível: {blockedDateInfo.reason || 'Agenda fechada'}.
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryType('pickup')}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-1 cursor-pointer ${
                      deliveryType === 'pickup' ? 'border-[#2E1609] bg-[#FAF7F3]' : 'border-[#E8D5C4]'
                    }`}
                  >
                    <Store className="w-4 h-4 text-[#C69255]" />
                    <span className="font-bold text-[#2E1609]">Retirada Balcão</span>
                    <span className="text-[10px] text-[#7A5A43]">Grátis • ~30 min</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryType('delivery')}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-1 cursor-pointer ${
                      deliveryType === 'delivery' ? 'border-[#2E1609] bg-[#FAF7F3]' : 'border-[#E8D5C4]'
                    }`}
                  >
                    <Bike className="w-4 h-4 text-[#C69255]" />
                    <span className="font-bold text-[#2E1609]">Delivery (Moto)</span>
                    <span className="text-[10px] text-[#7A5A43]">
                      {settings.defaultDeliveryFee ? `+ ${formatCurrency(settings.defaultDeliveryFee)}` : 'Umuarama'}
                    </span>
                  </button>
                </div>

                {deliveryType === 'delivery' && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      placeholder="Endereço (Rua, Número, Apto) *"
                      value={deliveryAddress}
                      onChange={(e) => setDeliveryAddress(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
                    />
                    <input
                      type="text"
                      placeholder="Bairro *"
                      value={deliveryNeighborhood}
                      onChange={(e) => setDeliveryNeighborhood(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Condição de Pagamento (Sinal 50% vs 100%) */}
            {isPreOrderCart && settings.enableHalfDepositForPreOrders && (
              <div className="space-y-2 pt-2 border-t border-[#E8D5C4]">
                <span className="text-[11px] font-semibold text-[#7A5A43] uppercase tracking-wider block">
                  Quanto deseja pagar agora?
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentScheme('half_deposit')}
                    className={`p-3 rounded-xl border text-left space-y-0.5 cursor-pointer ${
                      paymentScheme === 'half_deposit'
                        ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]'
                        : 'border-[#E8D5C4] bg-white'
                    }`}
                  >
                    <div className="font-bold text-[#2E1609]">Sinal de 50%</div>
                    <div className="text-sm font-bold text-[#C69255]">{formatCurrency(grandTotal / 2)}</div>
                    <div className="text-[10px] text-[#7A5A43]">Restante na véspera</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentScheme('full')}
                    className={`p-3 rounded-xl border text-left space-y-0.5 cursor-pointer ${
                      paymentScheme === 'full'
                        ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]'
                        : 'border-[#E8D5C4] bg-white'
                    }`}
                  >
                    <div className="font-bold text-[#2E1609]">Valor Total</div>
                    <div className="text-sm font-bold text-[#2E1609]">{formatCurrency(grandTotal)}</div>
                    <div className="text-[10px] text-[#7A5A43]">Quitação integral</div>
                  </button>
                </div>
              </div>
            )}

            <textarea
              placeholder="Observações (opcional)"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[#D5BFA8] focus:outline-hidden focus:border-[#2E1609]"
            />
          </div>
        ) : (
          /* ======================= ETAPA 3: PAGAMENTO DENTRO DO SITE (MERCADO PAGO) ======================= */
          <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
            {/* Resumo compacto */}
            <div className="p-3.5 rounded-xl bg-[#FAF7F3] border border-[#E8D5C4] space-y-1.5">
              <div className="flex justify-between text-[#7A5A43]">
                <span>{isHalfDeposit ? 'Sinal de 50% (agora)' : 'Valor do Pedido'}</span>
                <span className="font-semibold text-[#2E1609]">{formatCurrency(amountToPayNow)}</span>
              </div>
              {paymentMethod === 'card' && cardCharge.feeAmount > 0 && (
                <div className="flex justify-between text-[#7A5A43]">
                  <span>Taxa do cartão ({(settings.cardFeePercent ?? 4.99).toFixed(2).replace('.', ',')}%)</span>
                  <span className="font-semibold text-[#5A3821]">+ {formatCurrency(cardCharge.feeAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1.5 border-t border-[#E8D5C4] font-bold text-sm text-[#2E1609]">
                <span>Total a pagar agora</span>
                <span>
                  {formatCurrency(paymentMethod === 'card' ? cardCharge.grossAmount : amountToPayNow)}
                </span>
              </div>
              {isHalfDeposit && (
                <div className="text-[10px] text-amber-900">
                  Restante de {formatCurrency(remainingAmount)} será pago na véspera da retirada.
                </div>
              )}
            </div>

            {mpConfig.isSandbox && (
              <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 font-medium text-center">
                Ambiente de Teste (Sandbox Mercado Pago ativo)
              </div>
            )}

            {/* Escolha: Pix ou Cartão */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPaymentMethod('pix');
                  setPaymentError(null);
                  setPendingCardPaymentId(null);
                }}
                className={`p-3 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer ${
                  paymentMethod === 'pix'
                    ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]'
                    : 'border-[#E8D5C4] bg-white'
                }`}
              >
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <div className="font-bold text-[#2E1609]">Pix</div>
                  <div className="text-[10px] text-[#7A5A43]">Sem taxa • Na hora</div>
                </div>
              </button>

              {settings.enableCardPayment && (
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMethod('card');
                    setPaymentError(null);
                  }}
                  className={`p-3 rounded-xl border text-left flex items-center gap-2.5 cursor-pointer ${
                    paymentMethod === 'card'
                      ? 'border-[#2E1609] bg-[#FAF7F3] ring-1 ring-[#2E1609]'
                      : 'border-[#E8D5C4] bg-white'
                  }`}
                >
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <CreditCard className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-[#2E1609]">Cartão</div>
                    <div className="text-[10px] text-[#7A5A43]">Crédito / Parcelado</div>
                  </div>
                </button>
              )}
            </div>

            {paymentError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{paymentError}</span>
              </div>
            )}

            {/* Estado: Carregando ou Credenciais não configuradas */}
            {mpConfig.loading ? (
              <div className="p-8 rounded-2xl bg-[#FAF7F3] border border-[#E8D5C4] flex flex-col items-center gap-2 text-[#7A5A43]">
                <RefreshCw className="w-5 h-5 animate-spin text-[#2E1609]" />
                <span>Conectando ao Mercado Pago...</span>
              </div>
            ) : !mpConfig.configured ? (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2 text-amber-950">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span>Credenciais do Mercado Pago pendentes</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Adicione <code>NEXT_PUBLIC_MERCADOPAGO_PUBLIC_KEY</code> e{' '}
                  <code>MERCADOPAGO_ACCESS_TOKEN</code> no <code>.env.local</code> (e no Vercel) para ativar o Pix automático e o Cartão transparente.
                </p>
              </div>
            ) : paymentMethod === 'pix' ? (
              /* ======= PIX MERCADO PAGO ======= */
              <div className="p-4 rounded-2xl border border-[#D5BFA8] bg-white space-y-4">
                {isGeneratingPix ? (
                  <div className="py-8 flex flex-col items-center gap-2 text-[#7A5A43]">
                    <RefreshCw className="w-5 h-5 animate-spin text-[#2E1609]" />
                    <span>Gerando QR Code Pix...</span>
                  </div>
                ) : pixSession ? (
                  <>
                    <div className="flex flex-col items-center gap-2">
                      {pixSession.qrCodeImgUrl && (
                        <img
                          src={pixSession.qrCodeImgUrl}
                          alt="QR Code Pix"
                          className="w-48 h-48 rounded-xl border border-[#E8D5C4] p-2 bg-white object-contain"
                        />
                      )}
                      <span className="text-[11px] text-[#7A5A43]">
                        Escaneie pelo app do seu banco ou copie o código abaixo
                      </span>
                    </div>

                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={pixSession.qrCode}
                        className="flex-1 px-3 py-2 rounded-xl bg-[#FAF7F3] border border-[#D5BFA8] text-[11px] font-mono text-[#2E1609] truncate"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyPix(pixSession.qrCode)}
                        className="px-3.5 py-2 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        {copiedPix ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedPix ? 'Copiado!' : 'Copiar'}</span>
                      </button>
                    </div>

                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-emerald-900 flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                          Aguardando pagamento do Pix...
                        </span>
                        <button
                          type="button"
                          disabled={isCheckingStatus}
                          onClick={() => checkPaymentStatus(pixSession.paymentId, 'pix')}
                          className="text-[11px] font-bold text-emerald-800 hover:underline flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${isCheckingStatus ? 'animate-spin' : ''}`} />
                          <span>Já paguei</span>
                        </button>
                      </div>
                      <p className="text-[10px] text-emerald-800">
                        Assim que o Pix cair, esta tela confirma seu pedido automaticamente e reserva sua data na agenda.
                      </p>
                    </div>
                  </>
                ) : (
                  <div className="text-center py-4">
                    <button
                      type="button"
                      onClick={generateMercadoPagoPix}
                      className="px-4 py-2.5 rounded-xl bg-[#2E1609] text-white font-semibold cursor-pointer"
                    >
                      Gerar QR Code Pix ({formatCurrency(amountToPayNow)})
                    </button>
                  </div>
                )}
              </div>
            ) : pendingCardPaymentId ? (
              /* ======= CARTÃO EM ANÁLISE ======= */
              <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-3">
                <RefreshCw className="w-6 h-6 animate-spin text-amber-700 mx-auto" />
                <div className="font-bold text-amber-950">Pagamento em análise pelo banco</div>
                <p className="text-[11px] text-amber-900">
                  Estamos verificando automaticamente a aprovação do seu cartão (#{pendingCardPaymentId}).
                </p>
                <button
                  type="button"
                  onClick={() => checkPaymentStatus(pendingCardPaymentId, 'card')}
                  className="px-4 py-2 rounded-xl bg-amber-800 text-white font-semibold cursor-pointer"
                >
                  Verificar agora
                </button>
              </div>
            ) : mpConfig.publicKey ? (
              /* ======= CARTÃO TRANSPARENTE DENTRO DO SITE (PAYMENT BRICK) ======= */
              <div className="p-3.5 rounded-2xl border border-[#D5BFA8] bg-white">
                <MercadoPagoCardBrick
                  publicKey={mpConfig.publicKey}
                  amount={cardCharge.grossAmount}
                  payerEmail={customerEmail.trim()}
                  onCardSubmit={handleCardBrickSubmit}
                />
              </div>
            ) : null}

            <div className="flex items-center justify-center gap-1.5 text-[10px] text-[#7A5A43]">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
              <span>Sua data só é reservada na agenda após a aprovação do pagamento.</span>
            </div>
          </div>
        )}

        {/* FOOTER FIXO (Etapas 1 e 2) */}
        {cart.length > 0 && (step === 'cart' || step === 'details') && (
          <div className="p-5 bg-[#FAF7F3] border-t border-[#E8D5C4] space-y-3 shrink-0">
            <div className="flex justify-between items-center text-[#2E1609]">
              <span className="text-xs text-[#7A5A43]">
                {step === 'details' && isHalfDeposit ? 'Sinal 50% agora' : 'Subtotal'}
              </span>
              <span className="font-sans font-bold text-lg">
                {formatCurrency(step === 'details' ? amountToPayNow : grandTotal)}
              </span>
            </div>

            {step === 'cart' ? (
              <button
                type="button"
                onClick={() => setStep('details')}
                className="w-full py-3.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Continuar para Dados e Data</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!!blockedDateInfo}
                onClick={handleContinueToPayment}
                className="w-full py-3.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                <span>Ir para Pagamento ({formatCurrency(amountToPayNow)})</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
