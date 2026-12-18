'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '@/context/StoreContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { customerSupabase } from '@/lib/customer-auth';
import { CustomerEventType } from '@/types';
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
  User,
  Heart,
} from 'lucide-react';

type CheckoutStep = 'cart' | 'details' | 'payment' | 'success';

const easeOut = [0.22, 1, 0.36, 1] as const;
const panelTransition = { type: 'spring' as const, bounce: 0, visualDuration: 0.3 };
const fadeTransition = { duration: 0.18, ease: easeOut };

const STEP_ORDER: Record<CheckoutStep, number> = {
  cart: 0,
  details: 1,
  payment: 2,
  success: 3,
};

const stepVariants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 14 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -10 }),
};

type MpConfigState = {
  loading: boolean;
  configured: boolean;
  publicKey: string | null;
  isSandbox: boolean;
};

type PixPaymentSession = {
  paymentId: string;
  paymentToken?: string;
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
    registerVerifiedOrder,
    cartCheckoutStep,
    setCartCheckoutStep,
  } = useStore();

  const {
    customerAccount,
    rememberedGuest,
    saveRememberedGuest,
    openAccountModal,
    register: registerCustomerAccount,
    refreshMyOrders,
  } = useCustomerAuth();

  const [step, setStep] = useState<CheckoutStep>('cart');
  const stepDirRef = useRef(1);

  const goToStep = useCallback((next: CheckoutStep) => {
    stepDirRef.current = STEP_ORDER[next] >= STEP_ORDER[step] ? 1 : -1;
    setStep(next);
  }, [step]);

  useEffect(() => {
    if (!isCartOpen) return;
    if (cartCheckoutStep === 'cart' || cartCheckoutStep === 'details' || cartCheckoutStep === 'payment') {
      stepDirRef.current = 1;
      setStep(cartCheckoutStep);
    }
  }, [isCartOpen, cartCheckoutStep]);

  // Dados do cliente
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');

  // Opção opcional de criar conta rápida durante o pedido
  const [createQuickAccount, setCreateQuickAccount] = useState(false);
  const [quickAccountPassword, setQuickAccountPassword] = useState('');
  const [isCreatingQuickAccount, setIsCreatingQuickAccount] = useState(false);
  const [quickAccountNotice, setQuickAccountNotice] = useState<string | null>(null);

  // Ocasião / Evento comemorativo opcional (ex: "Aniversário do Miguel") para fidelidade
  const [eventLabel, setEventLabel] = useState('');
  const [eventType, setEventType] = useState<CustomerEventType>('birthday_kids');
  const [marketingOptIn, setMarketingOptIn] = useState(true);

  // Pré-preenche automaticamente quando o cliente está logado ou já informou dados antes
  useEffect(() => {
    if (customerAccount) {
      if (customerAccount.fullName) setCustomerName(customerAccount.fullName);
      if (customerAccount.phone) setCustomerPhone(customerAccount.phone);
      if (customerAccount.email) setCustomerEmail(customerAccount.email);
      setCreateQuickAccount(false);
      setQuickAccountPassword('');
    } else if (isCartOpen) {
      if (!customerName && rememberedGuest.name) setCustomerName(rememberedGuest.name);
      if (!customerPhone && rememberedGuest.phone) setCustomerPhone(rememberedGuest.phone);
      if (!customerEmail && rememberedGuest.email) setCustomerEmail(rememberedGuest.email);
    }
  }, [
    customerAccount,
    isCartOpen,
    rememberedGuest.name,
    rememberedGuest.phone,
    rememberedGuest.email,
  ]);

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
  // Guarda tokens HMAC efêmeros emitidos pelo servidor ao criar Pix/Cartão (vincula pagamento à sessão)
  const paymentTokensRef = useRef<Record<string, string>>({});

  const [completedOrder, setCompletedOrder] = useState<{
    orderNumber: string;
    isPreOrder: boolean;
    scheduledDate?: string;
    scheduledTime?: string;
    eventLabel?: string;
    totalAmount: number;
    amountPaidNow: number;
    cardFeeAmount: number;
    remainingAmount: number;
    paymentScheme: 'half_deposit' | 'full';
    paymentMethod: 'pix' | 'card';
    paymentGatewayId: string;
  } | null>(null);

  // Confirma e grava o pedido NO SERVIDOR (/api/orders/confirm) que revalida o pagamento no Mercado Pago,
  // salva no Supabase (service_role) e dispara o WhatsApp automaticamente — impossível forjar no navegador!
  const finalizeApprovedOrder = useCallback(
    async (params: {
      paymentId: string;
      paymentToken?: string;
      method: 'pix' | 'card';
      chargedAmount: number;
      cardFeeAmount: number;
      pixCode?: string;
    }) => {
      if (finalizedPaymentIdRef.current === params.paymentId) return;
      finalizedPaymentIdRef.current = params.paymentId;

      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customerSupabase) {
          try {
            const {
              data: { session },
            } = await customerSupabase.auth.getSession();
            if (session?.access_token) {
              headers.Authorization = `Bearer ${session.access_token}`;
            }
          } catch {}
        }

        const resolvedToken = params.paymentToken || paymentTokensRef.current[params.paymentId] || '';

        const res = await fetch('/api/orders/confirm', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            paymentId: params.paymentId,
            paymentToken: resolvedToken,
            paymentMethod: params.method,
            isHalfDeposit,
            items: cart,
            customerName: customerName.trim(),
            customerPhone: customerPhone.trim(),
            customerEmail: customerEmail.trim(),
            eventLabel: eventLabel.trim() || undefined,
            eventType: eventLabel.trim() ? eventType : undefined,
            marketingOptIn,
            isPreOrder: isPreOrderCart,
            deliveryType: isPreOrderCart ? 'pickup' : deliveryType,
            deliveryAddress: !isPreOrderCart && deliveryType === 'delivery' ? deliveryAddress.trim() : undefined,
            deliveryNeighborhood: !isPreOrderCart && deliveryType === 'delivery' ? deliveryNeighborhood.trim() : undefined,
            scheduledDate: isPreOrderCart ? scheduledDate : getLocalDateString(),
            scheduledTime: isPreOrderCart ? scheduledTime : 'Imediato (30-50 min)',
            notes: notes.trim() || undefined,
            pixCode: params.pixCode,
          }),
        });

        const data = await res.json();
        if (!res.ok || !data?.success || !data?.order) {
          finalizedPaymentIdRef.current = null;
          setPaymentError(data?.error || 'Não foi possível validar a confirmação do pagamento.');
          return;
        }

        const confirmedOrder = data.order;
        registerVerifiedOrder(confirmedOrder);

        setCompletedOrder({
          orderNumber: confirmedOrder.orderNumber,
          isPreOrder: isPreOrderCart,
          scheduledDate: isPreOrderCart ? scheduledDate : undefined,
          scheduledTime: isPreOrderCart ? scheduledTime : undefined,
          eventLabel: eventLabel.trim() || undefined,
          totalAmount: confirmedOrder.totalAmount ?? grandTotal,
          amountPaidNow: data.paidAmount ?? params.chargedAmount,
          cardFeeAmount: confirmedOrder.cardFeeAmount ?? params.cardFeeAmount,
          remainingAmount: confirmedOrder.remainingAmount ?? remainingAmount,
          paymentScheme: isHalfDeposit ? 'half_deposit' : 'full',
          paymentMethod: params.method,
          paymentGatewayId: params.paymentId,
        });

        if (customerAccount) {
          void refreshMyOrders();
        }
        setEventLabel('');
        setPixSession(null);
        setPendingCardPaymentId(null);
        goToStep('success');
        clearCart();
        setScheduleReadyItem(false);
      } catch {
        finalizedPaymentIdRef.current = null;
        setPaymentError('Falha de rede ao confirmar seu pedido. Clique em "Já paguei" para tentar novamente.');
      }
    },
    [
      cart,
      clearCart,
      customerAccount,
      customerEmail,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryFee,
      deliveryNeighborhood,
      deliveryType,
      eventLabel,
      eventType,
      goToStep,
      grandTotal,
      isHalfDeposit,
      isPreOrderCart,
      marketingOptIn,
      notes,
      refreshMyOrders,
      registerVerifiedOrder,
      remainingAmount,
      scheduledDate,
      scheduledTime,
      settings.cardFeePercent,
      settings.passCardFeeToCustomer,
      settings.storeName,
      settings.whatsapp,
    ]
  );

  // Gera cobrança Pix na API do Mercado Pago (com validação de itens e preço no servidor)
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
          items: cart,
          isPreOrder: isPreOrderCart,
          deliveryType: isPreOrderCart ? 'pickup' : deliveryType,
          scheduledDate: isPreOrderCart ? scheduledDate : getLocalDateString(),
          isHalfDeposit,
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

      if (data.paymentId && data.paymentToken) {
        paymentTokensRef.current[String(data.paymentId)] = String(data.paymentToken);
      }

      let qrImg = data.qrCodeBase64 ? `data:image/png;base64,${data.qrCodeBase64}` : '';
      if (!qrImg && data.qrCode) {
        try {
          qrImg = await QRCode.toDataURL(data.qrCode, { width: 260, margin: 1 });
        } catch {}
      }

      setPixSession({
        paymentId: data.paymentId,
        paymentToken: data.paymentToken,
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
    cart,
    customerEmail,
    customerName,
    customerPhone,
    deliveryFee,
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
        const paymentToken = paymentTokensRef.current[paymentId] || pixSession?.paymentToken || '';
        const res = await fetch('/api/payments/mercadopago/status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentId, paymentToken }),
        });
        const data = await res.json();
        if (data?.approved) {
          finalizeApprovedOrder({
            paymentId,
            paymentToken,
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
    [amountToPayNow, cardCharge.feeAmount, cardCharge.grossAmount, finalizeApprovedOrder, pixSession?.paymentToken, pixSession?.qrCode]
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
        items: cart,
        isPreOrder: isPreOrderCart,
        deliveryType: isPreOrderCart ? 'pickup' : deliveryType,
        scheduledDate: isPreOrderCart ? scheduledDate : getLocalDateString(),
        isHalfDeposit,
        description: `${settings.storeName} — ${isHalfDeposit ? 'Sinal 50%' : 'Pedido'} (${customerName.trim()})`,
        externalReference: ref,
        payer: {
          email: cardData.payer?.email || customerEmail.trim(),
          identification: cardData.payer?.identification,
        },
      }),
    });

    const data = await res.json();

    if (data?.paymentId && data?.paymentToken) {
      paymentTokensRef.current[String(data.paymentId)] = String(data.paymentToken);
    }

    if (data?.approved) {
      finalizeApprovedOrder({
        paymentId: data.paymentId,
        paymentToken: data.paymentToken,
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
  const handleContinueToPayment = async () => {
    setValidationError(null);
    setQuickAccountNotice(null);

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

    if (!customerAccount && createQuickAccount && quickAccountPassword.length < 6) {
      setValidationError('Para criar sua conta, digite uma senha com pelo menos 6 caracteres (ou desmarque a opção).');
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

    saveRememberedGuest({
      name: customerName.trim(),
      phone: customerPhone.trim(),
      email: customerEmail.trim(),
    });

    // Se o cliente optou por criar conta rápida durante o pedido, registra sem travar o checkout
    if (!customerAccount && createQuickAccount && quickAccountPassword.length >= 6) {
      setIsCreatingQuickAccount(true);
      const parsedDateParts = scheduledDate ? scheduledDate.split('-').map(Number) : null;
      const initialEvent =
        eventLabel.trim() && parsedDateParts && parsedDateParts.length === 3
          ? {
              label: eventLabel.trim(),
              eventType,
              eventDay: parsedDateParts[2] || 1,
              eventMonth: parsedDateParts[1] || 1,
              originYear: parsedDateParts[0] || new Date().getFullYear(),
            }
          : undefined;

      const regRes = await registerCustomerAccount({
        fullName: customerName.trim(),
        phone: customerPhone.trim(),
        email: customerEmail.trim(),
        password: quickAccountPassword,
        marketingOptIn,
        initialEvent,
      });
      setIsCreatingQuickAccount(false);

      if (!regRes.success) {
        setValidationError(regRes.message || 'Não foi possível criar sua conta. Desmarque a opção ou clique em Entrar.');
        return;
      }

      if (regRes.requiresEmailConfirmation && regRes.message) {
        setQuickAccountNotice(regRes.message);
      }
      setQuickAccountPassword('');
      setCreateQuickAccount(false);
    }

    setPaymentError(null);
    setPixSession(null);
    setPendingCardPaymentId(null);
    finalizedPaymentIdRef.current = null;
    goToStep('payment');
  };

  const handleCloseDrawer = () => {
    setIsCartOpen(false);
    setCartCheckoutStep('cart');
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

  const stepIndex = step === 'cart' ? 1 : step === 'details' ? 2 : 3;
  const stepDir = stepDirRef.current;
  const panelMotionProps = {
    custom: stepDir,
    variants: stepVariants,
    initial: 'enter' as const,
    animate: 'center' as const,
    exit: 'exit' as const,
    transition: panelTransition,
  };

  const stepSubtitle =
    step === 'success'
      ? 'Pagamento aprovado · pedido na agenda'
      : step === 'payment'
        ? 'Pix ou cartão · reserva só após aprovação'
        : step === 'details'
          ? 'Nome, contato e data da encomenda'
          : cart.length > 0
            ? `${cart.length} ${cart.length === 1 ? 'item' : 'itens'} · revise antes de continuar`
            : 'Adicione doces ou bolos para começar';

  const checkoutStepsBar = (
    <div className="grid grid-cols-3 gap-1.5">
      {[
        { idx: 1, label: '1. Sacola' },
        { idx: 2, label: '2. Dados e Data' },
        { idx: 3, label: '3. Pagamento' },
      ].map((s) => (
        <div
          key={s.idx}
          className={`text-center px-2 py-2 rounded-full text-[11px] font-semibold ${
            stepIndex === s.idx
              ? 'bg-[#2E1609] text-white'
              : stepIndex > s.idx
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'border border-stone-200 text-stone-500 bg-white'
          }`}
        >
          {s.label}
        </div>
      ))}
    </div>
  );

  return (
    <AnimatePresence>
      {isCartOpen && (
    <motion.div
      key="cart-overlay"
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-black/60 backdrop-blur-[2px]"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={fadeTransition}
      onClick={handleCloseDrawer}
    >
      <motion.div
        key="cart-panel"
        role="dialog"
        aria-modal="true"
        className="relative w-full sm:max-w-xl bg-white rounded-t-2xl sm:rounded-none sm:rounded-l-2xl shadow-2xl overflow-hidden h-[94dvh] sm:h-full max-h-[94dvh] sm:max-h-none flex flex-col"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={panelTransition}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — mesmo visual do Montar doces */}
        <div className="bg-[#2E1609] text-white shrink-0">
          <div className="px-4 sm:px-6 pt-4 pb-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {(step === 'details' || step === 'payment') && (
                <button
                  type="button"
                  onClick={() => {
                    setPaymentError(null);
                    setValidationError(null);
                    goToStep(step === 'payment' ? 'details' : 'cart');
                  }}
                  className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
                  title="Voltar"
                  aria-label="Voltar"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="font-serif text-lg sm:text-xl font-bold truncate">
                  {step === 'success'
                    ? 'Pedido Confirmado'
                    : step === 'payment'
                      ? 'Pagamento'
                      : step === 'details'
                        ? 'Dados e Data'
                        : 'Sua Sacola'}
                </h2>
                <p className="text-[11px] text-[#D8C4B2] truncate">{stepSubtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCloseDrawer}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
              aria-label="Fechar"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
        <AnimatePresence mode="wait" initial={false} custom={stepDir}>
        {/* ======================= ETAPA 4: SUCESSO (PAGAMENTO APROVADO) ======================= */}
        {step === 'success' && completedOrder ? (
          <motion.div
            key="success"
            {...panelMotionProps}
            className="p-4 sm:p-6 overflow-y-auto flex-1 flex flex-col items-center justify-start space-y-5 text-center"
          >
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
              {completedOrder.eventLabel && (
                <div className="p-2.5 rounded-xl bg-[#FFFBF4] border border-[#EED9BD] text-[11px] text-[#6E491F] flex items-center gap-2">
                  <Heart className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                  <span>
                    Data especial anotada: <strong>{completedOrder.eventLabel}</strong> — vamos te lembrar com carinho no próximo ano!
                  </span>
                </div>
              )}
              <div className="text-[10px] text-[#7A5A43]">
                Comprovante Mercado Pago: #{completedOrder.paymentGatewayId}
              </div>
            </div>

            {!customerAccount && (
              <button
                type="button"
                onClick={() => {
                  handleCloseDrawer();
                  openAccountModal('register');
                }}
                className="w-full py-2.5 rounded-xl bg-[#FAF7F2] hover:bg-[#F3EDE4] border border-[#E8D5C4] text-[#2E1609] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <User className="w-3.5 h-3.5 text-[#9B6B36]" />
                <span>Criar conta grátis para acompanhar meus pedidos</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCloseDrawer}
              className="w-full py-3.5 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white text-xs sm:text-sm font-semibold cursor-pointer"
            >
              Concluir
            </button>
          </motion.div>
        ) : cart.length === 0 ? (
          /* SACOLA VAZIA */
          <motion.div
            key="empty"
            {...panelMotionProps}
            className="p-8 text-center flex-1 flex flex-col items-center justify-center space-y-3"
          >
            <div className="w-12 h-12 rounded-full bg-[#FAF7F3] border border-stone-200 text-[#7A5A43] flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <h3 className="font-serif text-base font-bold text-[#2E1609]">Sua sacola está vazia</h3>
            <p className="text-xs text-[#7A5A43] max-w-xs">
              Escolha seus doces gourmet, tradicionais, finos ou bolos artesanais para começar.
            </p>
          </motion.div>
        ) : step === 'cart' ? (
          /* ======================= ETAPA 1: SACOLA ======================= */
          <motion.div
            key="cart"
            {...panelMotionProps}
            className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs"
          >
            {checkoutStepsBar}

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

            <AnimatePresence initial={false}>
            {cart.map((item) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={fadeTransition}
                className="p-3.5 rounded-xl border border-stone-200 bg-white space-y-2"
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
                  <div className="p-2.5 rounded-lg bg-[#FAF7F3] border border-stone-200 text-[11px] text-[#7A5A43] space-y-0.5">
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
                    className="w-7 h-7 rounded-lg bg-[#FAF7F3] border border-stone-200 flex items-center justify-center text-[#2E1609] cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-xs font-bold text-[#2E1609] w-6 text-center tabular-nums">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => updateCartQuantity(item.id, item.quantity + 1)}
                    className="w-7 h-7 rounded-lg bg-[#FAF7F3] border border-stone-200 flex items-center justify-center text-[#2E1609] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </motion.div>
            ))}
            </AnimatePresence>
          </motion.div>
        ) : step === 'details' ? (
          /* ======================= ETAPA 2: DADOS, DATA E SINAL ======================= */
          <motion.div
            key="details"
            {...panelMotionProps}
            className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs"
          >
            {checkoutStepsBar}

            {validationError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Atalho de Conta Simples (Opcional) */}
            {customerAccount ? (
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </div>
                  <div className="min-w-0">
                    <div className="font-semibold text-emerald-950 truncate">
                      Conectado como {customerAccount.fullName.split(' ')[0]}
                    </div>
                    <div className="text-[10px] text-emerald-800 truncate">
                      Dados preenchidos automaticamente
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openAccountModal('profile')}
                  className="text-[11px] font-semibold text-emerald-900 hover:underline shrink-0 cursor-pointer"
                >
                  Minha conta
                </button>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-[#FAF7F2] border border-[#E8D5C4] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <User className="w-4 h-4 text-[#9B6B36] shrink-0" />
                  <span className="text-[11px] text-[#5A3821]">
                    Já tem conta? Entre para preencher tudo em 1 clique.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openAccountModal('login')}
                  className="px-3 py-1.5 rounded-full bg-[#2E1609] hover:bg-[#4A2810] text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                >
                  Entrar
                </button>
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
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
              />
              <input
                type="tel"
                placeholder="WhatsApp com DDD *"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
              />
              <input
                type="email"
                placeholder="Seu e-mail (para recibo do pagamento) *"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
              />

              {!customerAccount && (
                <div className="p-3 rounded-xl bg-[#FAF7F3] border border-stone-200/90 space-y-2.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={createQuickAccount}
                      onChange={(e) => setCreateQuickAccount(e.target.checked)}
                      className="rounded accent-[#2E1609]"
                    />
                    <span className="text-[11px] font-medium text-[#5A3821]">
                      Salvar meus dados com uma senha para próximos pedidos (opcional)
                    </span>
                  </label>
                  {createQuickAccount && (
                    <input
                      type="password"
                      minLength={6}
                      placeholder="Crie uma senha (mín. 6 caracteres)"
                      value={quickAccountPassword}
                      onChange={(e) => setQuickAccountPassword(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-stone-200 bg-white focus:outline-hidden focus:border-[#2E1609]"
                    />
                  )}
                </div>
              )}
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
                    : 'bg-[#FAF7F3] border-stone-200'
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
                      className="w-full px-3 py-2.5 rounded-xl border border-stone-200 bg-white focus:outline-hidden"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[#7A5A43] font-semibold block mb-1">Horário *</label>
                    <input
                      type="time"
                      required
                      value={scheduledTime}
                      onChange={(e) => setScheduledTime(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-xl border border-stone-200 bg-white focus:outline-hidden"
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

                {/* Ocasião / Evento Comemorativo Opcional (Fidelidade) */}
                <div className="pt-2.5 border-t border-[#E8D5C4] space-y-2">
                  <div className="flex items-center gap-1.5">
                    <Heart className="w-3.5 h-3.5 text-[#C69255] shrink-0" />
                    <span className="font-semibold text-[#2E1609]">
                      Qual é a ocasião? <span className="font-normal text-[#8E7765]">(opcional)</span>
                    </span>
                  </div>
                  <input
                    type="text"
                    placeholder="Ex: Aniversário do Miguel, Batizado da Clara..."
                    value={eventLabel}
                    onChange={(e) => setEventLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white focus:outline-hidden focus:border-[#2E1609]"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { id: 'birthday_kids', short: 'Aniv. Infantil' },
                        { id: 'birthday_adult', short: 'Aniversário' },
                        { id: 'wedding', short: 'Casamento/Bodas' },
                        { id: 'baptism', short: 'Batizado/Chá' },
                        { id: 'other', short: 'Outro' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setEventType(opt.id)}
                        className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border transition-colors cursor-pointer ${
                          eventType === opt.id
                            ? 'bg-[#2E1609] text-white border-[#2E1609]'
                            : 'bg-white text-[#7A5A43] border-stone-200 hover:bg-[#FAF7F3]'
                        }`}
                      >
                        {opt.short}
                      </button>
                    ))}
                  </div>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={marketingOptIn}
                      onChange={(e) => setMarketingOptIn(e.target.checked)}
                      className="mt-0.5 rounded accent-[#2E1609]"
                    />
                    <span className="text-[10.5px] text-[#6A5545] leading-snug">
                      Autorizo receber um lembrete amigável pelo WhatsApp antes desta data no próximo ano (posso cancelar a qualquer momento).
                    </span>
                  </label>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryType('pickup')}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-1 cursor-pointer ${
                      deliveryType === 'pickup' ? 'border-[#2E1609] bg-[#FAF7F3]' : 'border-stone-200'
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
                      deliveryType === 'delivery' ? 'border-[#2E1609] bg-[#FAF7F3]' : 'border-stone-200'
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
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
                    />
                    <input
                      type="text"
                      placeholder="Bairro *"
                      value={deliveryNeighborhood}
                      onChange={(e) => setDeliveryNeighborhood(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
                    />
                  </div>
                )}
              </div>
            )}

            {/* Condição de Pagamento (Sinal 50% vs 100%) */}
            {isPreOrderCart && settings.enableHalfDepositForPreOrders && (
              <div className="space-y-2 pt-2 border-t border-stone-200">
                <span className="text-[11px] font-semibold text-[#7A5A43] uppercase tracking-wider block">
                  Quanto deseja pagar agora?
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentScheme('half_deposit')}
                    className={`p-3 rounded-xl border text-left space-y-0.5 cursor-pointer ${
                      paymentScheme === 'half_deposit'
                        ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
                        : 'border-stone-200 bg-white'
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
                        ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
                        : 'border-stone-200 bg-white'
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
              className="w-full px-3.5 py-2 rounded-xl border border-stone-200 focus:outline-hidden focus:border-[#2E1609]"
            />

            <p className="text-[10.5px] text-[#7A6353] leading-relaxed text-center pt-1">
              Ao continuar, você concorda com nossa{' '}
              <Link
                href="/privacidade"
                target="_blank"
                className="underline font-medium text-[#9B6B36] hover:text-[#2E1609]"
              >
                Política de Privacidade (LGPD)
              </Link>{' '}
              e{' '}
              <Link
                href="/termos"
                target="_blank"
                className="underline font-medium text-[#9B6B36] hover:text-[#2E1609]"
              >
                Termos de Encomenda
              </Link>
              . Pagamento processado com segurança pelo Mercado Pago.
            </p>
          </motion.div>
        ) : (
          /* ======================= ETAPA 3: PAGAMENTO DENTRO DO SITE (MERCADO PAGO) ======================= */
          <motion.div
            key="payment"
            {...panelMotionProps}
            className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs"
          >
            {checkoutStepsBar}

            {quickAccountNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{quickAccountNotice}</span>
              </div>
            )}

            {/* Resumo compacto */}
            <div className="p-3.5 rounded-xl bg-[#FAF7F3] border border-stone-200 space-y-1.5">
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
                    ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
                    : 'border-stone-200 bg-white'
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
                      ? 'border-[#2E1609] bg-[#FAF7F3] shadow-[0_0_0_1px_#2E1609]'
                      : 'border-stone-200 bg-white'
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
              <div className="p-4 rounded-2xl border border-stone-200 bg-white space-y-4">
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
              <div className="p-3.5 rounded-2xl border border-stone-200 bg-white">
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
          </motion.div>
        )}
        </AnimatePresence>
        </div>

        {/* FOOTER FIXO (Etapas 1 e 2) — mesmo rodapé do Montar doces */}
        <AnimatePresence initial={false}>
          {cart.length > 0 && (step === 'cart' || step === 'details') && (
            <motion.div
              key="checkout-footer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={fadeTransition}
              className="px-4 sm:px-6 py-3.5 sm:py-4 bg-white border-t border-stone-200 shrink-0"
            >
              <div className="space-y-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-stone-500">
                    {step === 'details' && isHalfDeposit ? 'Sinal 50% agora' : 'Subtotal'}
                  </span>
                  <span className="text-xl font-bold text-[#2E1609] tabular-nums">
                    {formatCurrency(step === 'details' ? amountToPayNow : grandTotal)}
                  </span>
                </div>

                {step === 'cart' ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCloseDrawer}
                      className="px-4 py-3 rounded-xl border border-stone-200 text-[#2E1609] font-semibold text-xs sm:text-sm hover:bg-[#FAF7F3] cursor-pointer"
                    >
                      Fechar
                    </button>
                    <button
                      type="button"
                      onClick={() => goToStep('details')}
                      className="flex-1 px-5 py-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                    >
                      <span>Continuar para Dados e Data</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setValidationError(null);
                        goToStep('cart');
                      }}
                      className="px-4 py-3 rounded-xl border border-stone-200 text-[#2E1609] font-semibold text-xs sm:text-sm hover:bg-[#FAF7F3] cursor-pointer"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      disabled={!!blockedDateInfo || isCreatingQuickAccount}
                      onClick={() => void handleContinueToPayment()}
                      className="flex-1 px-5 py-3 rounded-xl bg-[#2E1609] hover:bg-[#4A2810] disabled:opacity-40 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 active:scale-98 transition-all cursor-pointer"
                    >
                      <Lock className="w-4 h-4" />
                      <span>{isCreatingQuickAccount ? 'Criando conta...' : 'Ir para Pagamento'}</span>
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
}
