export type Category = {
  id: string;
  name: string;
  slug: string;
  description?: string;
  sortOrder: number;
  isActive: boolean;
};

export type ProductType = 'cake' | 'sweets' | 'dessert' | 'gift';

export type Product = {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  price: number;
  imageUrl: string;
  imageUrls?: string[]; // galeria de fotos para roletar como vitrine no card
  isAvailable: boolean;
  isCustomOrder: boolean;
  productType?: ProductType;
  prepTimeMinutes?: number;
  stock?: number;
  highlightBadge?: string;
};

export type GalleryCategory =
  | 'sweets_gourmet'
  | 'sweets_traditional'
  | 'sweets_fine'
  | 'cakes'
  | 'events';

export type GalleryPhoto = {
  id: string;
  title: string;
  description?: string;
  category: GalleryCategory;
  imageUrl: string;
  featured?: boolean; // aparece no mosaico da Home
  isVisible?: boolean; // padrão true
  createdAt: string;
};

export type CustomOptionType =
  | 'size'
  | 'dough'
  | 'filling'
  | 'topping'
  | 'extra'
  | 'sweet_size'
  | 'sweet_traditional'
  | 'sweet_gourmet'
  | 'sweet_fine'
  | 'wrapper';

export type CustomOrderOption = {
  id: string;
  type: CustomOptionType;
  name: string;
  description?: string;
  extraPrice: number;
  isAvailable: boolean;
  maxSelections?: number;
};

export type Ingredient = {
  id: string;
  name: string;
  unit: 'g' | 'kg' | 'ml' | 'l' | 'un';
  category?: ShoppingListCategory;
  packageQuantity: number;
  packageCost: number;
  currentStock: number;
  minStockAlert: number;
  costPerUnit: number;
};

export type RecipeItem = {
  ingredientId: string;
  quantityNeeded: number;
};

export type RecipeCategory =
  | 'sweet_traditional'
  | 'sweet_gourmet'
  | 'sweet_fine'
  | 'cake_base'
  | 'ready_item'
  | 'custom';

export type RecipeIngredientItem = {
  ingredientId: string;
  quantity: number;
};

export type Recipe = {
  id: string;
  name: string;
  category: RecipeCategory;
  linkedOptionId?: string;
  linkedProductId?: string;
  yieldQuantity: number;
  yieldUnit: 'un' | 'kg' | 'porção';
  sellingPricePerUnit: number;
  ingredients: RecipeIngredientItem[];
  packaging: RecipeIngredientItem[];
  notes?: string;
  updatedAt: string;
};

export type OrderStatus = 'received' | 'preparing' | 'ready' | 'finished' | 'cancelled';
export type PaymentStatus = 'pending' | 'paid';
export type DeliveryType = 'pickup' | 'delivery';

export type OrderItem = {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  customDetails?: {
    size?: string;
    dough?: string;
    fillings?: string[];
    topping?: string;
    cakeMessage?: string;
    sweetPackageSize?: string;
    selectedFlavors?: string[];
    wrapperType?: string;
    extras?: string[];
  };
};

export type BlockedDate = {
  id: string;
  date: string; // formato YYYY-MM-DD
  reason?: string; // ex: 'Capacidade Esgotada', 'Férias do Ateliê'
  ignorePartnerOrders?: boolean; // Quando true (ex: Férias/Recesso), oculta encomendas da planilha do parceiro nesta data
};

export type PartnerCalendarEvent = {
  id: string;
  date: string; // formato YYYY-MM-DD
  title: string; // ex: 'INICIO FÉRIAS', 'FERIADO'
  source: 'partner_excel';
};

export type OrderSource = 'storefront' | 'partner_excel' | 'direct_whatsapp' | 'referral';

export type Order = {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerUserId?: string;
  eventLabel?: string; // ex: "Aniversário do Miguel"
  eventType?: CustomerEventType;
  marketingOptIn?: boolean; // consentimento LGPD para lembretes via WhatsApp
  isPreOrder?: boolean; // se é encomenda agendada ou pronta entrega imediata
  source?: OrderSource;
  deliveryType: DeliveryType;
  deliveryAddress?: string;
  deliveryNeighborhood?: string;
  deliveryFee: number;
  scheduledDate: string;
  scheduledTime: string;
  items: OrderItem[];
  totalAmount: number;
  paymentMethod: 'pix' | 'card_link' | 'cash' | 'card';
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  notes?: string;
  createdAt: string;

  // Regra de Pagamento de Encomendas: 50% de Sinal + 50% na Véspera
  paymentScheme?: 'full' | 'half_deposit';
  depositAmount?: number;
  depositPaid?: boolean;
  remainingAmount?: number;
  remainingPaid?: boolean;
  paymentConfirmedByUser?: boolean; // confirmação manual (obrigatória para acerto/saque do parceiro)
  paidAt?: string; // data YYYY-MM-DD em que o pagamento entrou no caixa
  partnerPayoutId?: string; // identificador do lote de saque do parceiro
  partnerPayoutLabel?: string; // ex: "Saque 15/12"
  editedManually?: boolean; // preserva alterações feitas manualmente no calendário mesmo em encomendas do parceiro

  // Links e Códigos de Pagamento Direto / Gateway (Mercado Pago)
  pixPayload?: string;
  cardPaymentUrl?: string;
  paymentGatewayId?: string;
  cardFeeAmount?: number;

  partnerInfo?: {
    eventName?: string;
    packageType?: string;
    rawText?: string;
    submittedBy?: string; // nome de quem registrou no Portal do Parceiro
    submittedAt?: string; // ISO timestamp exato do registro (auditoria)
    submittedVia?: 'partner_excel' | 'partner_portal' | 'whatsapp_import';
  };

  // Controle automático de baixa no Estoque (evita dupla baixa e permite estorno ao reabrir/cancelar)
  stockDeducted?: boolean;
  stockDeductedAt?: string;
  stockDeductedItems?: OrderStockDeductionItem[];
  stockMissingRecipes?: string[];
};

export type OrderStockDeductionItem = {
  ingredientId: string;
  name: string;
  unit: Ingredient['unit'];
  quantity: number;
  estimatedCost: number;
};

export type PartnerPackageCompositionItem = {
  flavorName: string;
  quantity: number;
};

export type StockMovementType =
  | 'purchase'
  | 'order_delivery'
  | 'order_reversal'
  | 'ready_production'
  | 'waste'
  | 'inventory_adjustment'
  | 'manual_in'
  | 'manual_out';

export type WasteReason =
  | 'burned'
  | 'expired'
  | 'dropped'
  | 'leftover'
  | 'tasting'
  | 'other';

export type StockMovement = {
  id: string;
  date: string; // ISO string
  type: StockMovementType;
  ingredientId: string;
  ingredientName: string;
  unit: Ingredient['unit'];
  deltaQuantity: number; // positivo = entrada, negativo = saída
  balanceAfter: number;
  estimatedCost: number; // valor absoluto em R$
  reason: string;
  wasteReason?: WasteReason;
  relatedOrderId?: string;
  relatedOrderNumber?: string;
  relatedProductId?: string;
  relatedProductName?: string;
  relatedRecipeId?: string;
  relatedInventoryId?: string;
  reverted?: boolean;
};

export type InventorySessionItem = {
  ingredientId: string;
  ingredientName: string;
  unit: Ingredient['unit'];
  systemQuantity: number;
  countedQuantity: number;
  deltaQuantity: number; // countedQuantity - systemQuantity
  costImpact: number; // positivo = sobra, negativo = falta
};

export type InventorySession = {
  id: string;
  date: string; // ISO string
  notes?: string;
  totalItemsCounted: number;
  divergentItemsCount: number;
  netCostImpact: number;
  items: InventorySessionItem[];
};

export type ShoppingListCategory = 'ingredient' | 'packaging' | 'disposables' | 'other';

export type ShoppingListItem = {
  id: string;
  name: string;
  ingredientId?: string;
  quantityLabel?: string; // ex: "2 pct", "1 cx", "500g"
  category: ShoppingListCategory;
  notes?: string;
  checked: boolean;
  createdAt: string;
  checkedAt?: string;
};

export type InvestmentHorizon = 'short' | 'medium' | 'long';
export type InvestmentPriority = 'essential' | 'important' | 'nice_to_have';
export type AllocationBaseMode = 'revenue' | 'profit';

export type InvestmentGoal = {
  id: string;
  title: string; // ex: "Freezer Vertical 280L"
  category: string; // ex: "Equipamentos", "Estrutura", "Marketing", "Estoque Estratégico"
  horizon: InvestmentHorizon;
  priority: InvestmentPriority;
  cashPrice: number; // valor à vista (com eventual desconto)
  installmentPrice: number; // valor total parcelado
  maxInstallments: number; // ex: 10 ou 12
  savedAmount: number; // valor já reservado para esta meta
  expectedMonthlyReturn?: number; // ganho ou economia mensal estimada (opcional -> payback)
  notes?: string;
  status: 'planned' | 'purchased';
  purchasedAt?: string;
  createdAt: string;
};

export type FinancialPlan = {
  allocationBase: AllocationBaseMode; // 'revenue' (sobre faturamento) ou 'profit' (sobre sobra operacional)
  stockPercent: number; // % destinado a reposição de estoque & embalagens
  fixedCostsPercent: number; // % destinado a custos fixos & operação
  emergencyReservePercent: number; // % destinado à reserva de emergência
  investmentsPercent: number; // % destinado ao fundo de investimentos
  ownerDrawPercent: number; // % destinado à retirada / pró-labore
  monthlyRevenueGoal: number; // meta de faturamento mensal (R$)
  emergencyReserveGoal: number; // meta de reserva de emergência (R$)
  emergencyReserveCurrent: number; // saldo já guardado na reserva de emergência (R$)
  investmentFundCurrent?: number; // saldo guardado no Fundo de Investimentos ("Reserva 2.0" p/ equipamentos)
  maxInstallmentCommitmentPercent: number; // teto seguro de parcelas sobre a sobra mensal (padrão 25%)
  investments: InvestmentGoal[];
};

export type TransactionType = 'income' | 'expense';
export type TransactionPaymentMethod = 'pix' | 'debit' | 'credit' | 'cash' | 'boleto' | 'transfer';
export type TransactionStatus = 'paid' | 'pending';

export type TransactionStockItem = {
  ingredientId?: string; // ID do insumo existente ou criado automaticamente na compra
  name: string;
  unit: Ingredient['unit'];
  packagesCount: number; // quantidade de embalagens/unidades compradas (ex: 12 latas)
  packageQuantity: number; // conteúdo de 1 embalagem na unidade escolhida (ex: 395g ou 1 un)
  totalQuantity: number; // packagesCount * packageQuantity (adicionado ao currentStock)
  packageCost: number; // preço pago por 1 embalagem
  totalCost: number; // valor total pago por este item
  minStockAlert?: number; // usado ao cadastrar insumo novo automaticamente
  createdNewIngredient?: boolean;
};

export type FinancialTransaction = {
  id: string;
  type: TransactionType;
  category: string;
  description: string;
  amount: number;
  date: string; // data da compra ou lançamento
  status?: TransactionStatus; // default 'paid'; 'pending' = lançamento futuro / fatura em aberto (não desconta do caixa ainda)
  dueDate?: string; // YYYY-MM-DD: data de vencimento da fatura / boleto
  paidAt?: string; // YYYY-MM-DD: data em que o valor saiu efetivamente do caixa
  installmentGroupId?: string; // agrupa parcelas da mesma compra no crédito
  installmentNumber?: number; // ex: 1
  installmentTotal?: number; // ex: 3
  cardName?: string; // nome opcional do cartão (ex: Nubank, Inter)
  supplier?: string; // loja / fornecedor (ex: Atacadão, Shopee, Casa das Embalagens)
  paymentMethod?: TransactionPaymentMethod;
  notes?: string; // observações ou número da nota fiscal
  receiptImageUrl?: string; // foto comprimida da notinha / cupom fiscal
  relatedOrderId?: string;
  stockItems?: TransactionStockItem[]; // itens lançados automaticamente no Estoque nesta compra
};

export type ProductionTask = {
  id: string;
  date: string; // formato YYYY-MM-DD (ex: '2026-11-30')
  group?: string; // seção/categoria opcional (ex: 'Massas', 'Recheios', 'Massas Bolo', 'Enrolar', etc.)
  title: string; // ex: '6 ninho', '4 massas brancas casamento'
  completed: boolean;
  createdAt: string;
};

export type StoreSettings = {
  storeName: string;
  tagline: string;
  whatsapp: string;
  instagram: string;
  instagramUrl: string;
  address: string;
  isResidential: boolean;
  showExactAddressPublicly: boolean;
  publicAddressText: string;

  // Pagamento Pix
  pixKey: string;
  pixKeyType: 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
  pixReceiverName: string;
  pixCity?: string;

  // Pagamento Cartão & Gateway (Mercado Pago Checkout Transparente)
  enableCardPayment: boolean;
  cardPaymentLink: string;
  passCardFeeToCustomer?: boolean;
  cardFeePercent?: number;

  // Regra de Encomendas (Sinal 50% + 50% na véspera)
  enableHalfDepositForPreOrders: boolean;

  // Regras de Prazos Mínimos (Antecedência em Dias)
  minNoticeDaysSweets: number; // ex: 2 dias para doces de festa
  minNoticeDaysCakes: number;  // ex: 3 dias para bolos decorados

  // Bloqueio de Datas / Capacidade Esgotada / Férias
  blockedDates: BlockedDate[];

  defaultDeliveryFee: number;
  freeDeliveryMinAmount: number;
  minNoticeHoursReady: number;
  minNoticeHoursCustom: number;
  businessHours: string;
  isOpen: boolean;

  // Planilha de Encomendas do Parceiro (Excel / OneDrive)
  partnerSpreadsheetUrl: string;
  partnerSyncEnabled: boolean;

  // Integração com API do WhatsApp (Evolution API / Z-API / Baileys / Twilio)
  whatsappApiUrl?: string;
  whatsappApiKey?: string;
  whatsappInstanceName?: string;
  whatsappAutoNotify: boolean; // Disparar mensagem automaticamente ao mudar status

  // Fidelidade & Lembretes Anuais de Clientes
  loyaltyReminderDaysBefore?: number; // padrão: 30 dias antes
  loyaltyAutoSendBaileys?: boolean; // disparo automático via Baileys em horário comercial
  loyaltyMessageTemplate?: string; // mensagem editável com {nome}, {evento}, {data}, {pedido_anterior}

  // Marco Zero Financeiro (evita puxar pendências antigas do ano inteiro)
  financialCashZeroDate?: string; // YYYY-MM-DD: data em que o saldo em caixa começa zerado (ex: 2026-12-15)
  financialReceivableStartDate?: string; // YYYY-MM-DD: encomendas pendentes/saques só contam a partir desta data (ex: 2026-11-22)
  financialOpeningBalance?: number; // saldo inicial na data do Marco Zero (padrão 0)

  // Configuração padrão do Cartão de Crédito (para calcular vencimento automático das faturas)
  creditCardClosingDay?: number; // dia do mês em que a fatura fecha (padrão: 3)
  creditCardDueDay?: number; // dia do mês em que a fatura vence (padrão: 10)
  creditCardDefaultName?: string; // ex: "Cartão da Loja"

  // Composição padrão do Pacote de 120 doces do Parceiro (para baixa automática proporcional no Estoque)
  partnerPackageComposition?: PartnerPackageCompositionItem[];

  // Memória de apelidos de notinhas fiscais (texto abreviado normalizado -> ingredientId)
  receiptItemAliases?: Record<string, string>;

  // Textos explicativos padrão dos Orçamentos & Propostas (editáveis no painel)
  quoteDefaults?: QuoteDefaults;

  // Portal Mobile Exclusivo do Parceiro (link sem login com seleção de responsável)
  partnerPortal?: PartnerPortalConfig;
};

export type PartnerPortalPackage = {
  id: string;
  label: string; // ex: "120 doces"
  quantity: number; // ex: 120
  price: number; // ex: 155
  badge?: string; // ex: "Mais pedido"
  composition?: PartnerPackageCompositionItem[]; // sabores pré-estabelecidos inclusos neste pacote
};

export type PartnerPortalConfig = {
  enabled: boolean;
  token: string; // token secreto da URL /parceiro/[token]
  partnerName: string; // ex: "Buffet Parceiro"
  staffNames: string[]; // lista de nomes para selecionar quem está registrando
  allowCustomStaffName?: boolean; // permite digitar "Outro nome" caso alguém novo registre
  unitPricePerSweet: number; // valor padrão por doce para quantidades personalizadas (ex: 1.29)
  packages: PartnerPortalPackage[];
  flavorUnitPrices?: Record<string, number>; // preço unitário customizado por receita/sabor para o parceiro
};

export type QuoteStatus = 'draft' | 'sent' | 'approved' | 'declined' | 'expired';

export type QuoteItemKind = 'sweets' | 'cake' | 'product' | 'custom';

export type SpecialWrapperOption = 'none' | 'acetate' | 'floral';

export type QuoteItem = {
  id: string;
  kind: QuoteItemKind;
  title: string;
  description?: string; // detalhes explicativos exibidos na proposta (sabores, massa, recheios, forminha...)
  quantity: number;
  unitLabel: string; // ex: 'un', 'kg', 'cx', 'pct'
  unitPrice: number;
  totalPrice: number;
  productId?: string;
  customDetails?: OrderItem['customDetails'];
};

export type QuoteDefaults = {
  defaultValidityDays: number; // padrão: 7 dias
  weddingSurchargePercent: number; // padrão: 30% para eventos especiais / casamentos
  specialWrapperFeePerHundred?: number; // padrão: R$ 5,00 a cada 100 doces (cliente fornece)
  introMessage: string;
  reservationTerms: string;
  paymentTerms: string;
  pickupCareTerms: string;
  cancellationTerms: string;
  specialWrappersTerms?: string;
  premiumPackageTitle?: string;
  premiumPackageNote?: string;
  footerNote: string;
};

export type Quote = {
  id: string;
  quoteNumber: string; // ex: "ORC-2026-001"
  publicToken: string; // token aleatório longo para o link online /orcamento/[token]
  status: QuoteStatus;

  // Cliente & Evento
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  eventLabel?: string; // ex: "Aniversário do Miguel"
  eventType?: CustomerEventType;
  eventDate?: string; // YYYY-MM-DD
  eventTime?: string; // HH:mm
  guestCount?: number;

  // Itens & Valores
  items: QuoteItem[];
  subtotal: number;
  surchargePercent?: number; // % extra opcional (ex: casamento / produção intensiva)
  surchargeAmount?: number; // valor em R$ do acréscimo
  surchargeEmbeddedInItems?: boolean; // padrão true: dilui discretamente no preço dos itens pro cliente
  showPremiumPackageNote?: boolean; // padrão true quando surchargePercent > 0: explica a modalidade Pacote Premium
  premiumPackageTitle?: string;
  premiumPackageNote?: string;
  specialWrapperOption?: SpecialWrapperOption; // 'none' | 'acetate' | 'floral' (fornecidas pelo cliente)
  specialWrapperFeePerHundred?: number; // padrão R$ 5,00 a cada 100 doces
  specialWrapperAmount?: number; // valor em R$ calculado sobre o total de doces
  discountType: 'fixed' | 'percent';
  discountValue: number; // valor em R$ (fixed) ou % (percent)
  discountAmount: number; // valor efetivamente descontado em R$
  deliveryType: DeliveryType;
  deliveryAddress?: string;
  deliveryFee: number;
  totalAmount: number;

  // Pagamento & Sinal
  enableHalfDeposit: boolean;
  depositPercent: number; // padrão 50
  depositAmount: number;
  remainingAmount: number;
  showCardOption: boolean;
  cardFeePercent: number;
  passCardFeeToCustomer: boolean;

  // Validade & Textos explicativos (herdados do padrão e editáveis por orçamento)
  validityDays: number;
  validUntil: string; // YYYY-MM-DD
  introMessage: string;
  reservationTerms: string;
  paymentTerms: string;
  pickupCareTerms: string;
  cancellationTerms: string;
  specialWrappersTerms?: string;
  footerNote: string;

  // Controle interno CRM (NUNCA exposto no link público nem no PDF)
  internalNotes?: string;
  sentAt?: string;
  approvedAt?: string;
  convertedOrderId?: string;
  convertedOrderNumber?: string;
  createdAt: string;
  updatedAt: string;
};

export type PublicQuoteData = Omit<Quote, 'internalNotes' | 'convertedOrderId' | 'convertedOrderNumber'>;

export type CustomerEventType =
  | 'birthday_kids'
  | 'birthday_adult'
  | 'wedding'
  | 'baptism'
  | 'corporate'
  | 'other';

export type CustomerEventStatus = 'pending' | 'contacted' | 'booked' | 'skipped';

export type CustomerAnniversaryEvent = {
  id: string;
  label: string; // ex: "Aniversário do Miguel"
  eventType: CustomerEventType;
  eventMonth: number; // 1..12
  eventDay: number; // 1..31
  originYear: number; // ano da encomenda original (lembrete começa no ano seguinte)
  lastOrderId?: string;
  lastOrderSummary?: string;
  lastOrderAmount?: number;
  lastContactedYear?: number;
  lastContactedAt?: string;
  lastContactChannel?: 'baileys' | 'whatsapp_manual';
  status?: CustomerEventStatus;
  statusYear?: number;
  notes?: string;
};

export type CustomerProfile = {
  id: string;
  name: string;
  phone: string;
  phoneDigits: string; // apenas números para deduplicação
  notes?: string; // preferências da cliente
  optOut?: boolean; // respeita cliente que não deseja lembretes
  totalOrdersCount: number;
  totalSpent: number;
  lastOrderDate?: string; // YYYY-MM-DD
  events: CustomerAnniversaryEvent[];
  createdAt: string;
  updatedAt: string;
};
