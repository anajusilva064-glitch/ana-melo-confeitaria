'use client';

import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '@/context/StoreContext';
import { Product } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { compressImageFiles, getProductImages } from '@/lib/image-upload';
import ConfirmDialog from '@/components/ConfirmDialog';
import { APPLE_SPRING, AnimatedCheckmark, ElasticSwitch } from '@/components/ui/MotionPrimitives';
import {
  Plus,
  Pencil,
  Trash2,
  X,
  Search,
  Upload,
  ChevronLeft,
  ChevronRight,
  Star,
  Camera,
  CheckCircle2,
} from 'lucide-react';

export default function AdminCardapioPage() {
  const {
    products,
    addProduct,
    updateProduct,
    deleteProduct,
    categories,
    addCategory,
    deleteCategory,
  } = useStore();

  const [search, setSearch] = useState('');
  const [selectedCatId, setSelectedCatId] = useState<string>('all');

  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);

  const [name, setName] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [newImageUrlInput, setNewImageUrlInput] = useState('');
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [isCustomOrder, setIsCustomOrder] = useState(false);
  const [stock, setStock] = useState('10');
  const [highlightBadge, setHighlightBadge] = useState('');

  const [isCatModalOpen, setIsCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 3200);
  };

  const openNewProductModal = () => {
    setEditingProduct(null);
    setName('');
    setCategoryId(categories[0]?.id || '');
    setDescription('');
    setPrice('');
    setImageUrls([]);
    setNewImageUrlInput('');
    setIsCustomOrder(false);
    setStock('10');
    setHighlightBadge('');
    setIsProductModalOpen(true);
  };

  const openEditProductModal = (product: Product) => {
    setEditingProduct(product);
    setName(product.name);
    setCategoryId(product.categoryId);
    setDescription(product.description);
    setPrice(product.price.toString());
    setImageUrls(getProductImages(product));
    setNewImageUrlInput('');
    setIsCustomOrder(product.isCustomOrder);
    setStock((product.stock ?? 10).toString());
    setHighlightBadge(product.highlightBadge || '');
    setIsProductModalOpen(true);
  };

  const handleUploadProductPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploadingPhotos(true);
    try {
      const compressed = await compressImageFiles(files, { maxWidth: 920, maxHeight: 920, quality: 0.78 });
      if (compressed.length > 0) {
        setImageUrls((prev) => {
          const next = [...prev];
          for (const item of compressed) {
            if (!next.includes(item.dataUrl)) {
              next.push(item.dataUrl);
            }
          }
          return next.slice(0, 12);
        });
      }
    } finally {
      setIsUploadingPhotos(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const clean = newImageUrlInput.trim();
    if (!clean) return;
    setImageUrls((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 12)));
    setNewImageUrlInput('');
  };

  const handleMoveImage = (idx: number, dir: -1 | 1) => {
    setImageUrls((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(idx, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSetCoverImage = (idx: number) => {
    if (idx === 0) return;
    setImageUrls((prev) => {
      const next = [...prev];
      const [chosen] = next.splice(idx, 1);
      next.unshift(chosen);
      return next;
    });
  };

  const handleRemoveImage = (idx: number) => {
    setImageUrls((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !price) {
      showToast('Preencha o nome e o preço do doce.');
      return;
    }

    const numericPrice = parseFloat(price.replace(',', '.')) || 0;
    const numericStock = parseInt(stock, 10) || 0;

    const pendingUrl = newImageUrlInput.trim();
    const cleanedImages = [...imageUrls, ...(pendingUrl ? [pendingUrl] : [])].filter(Boolean);

    const fallbackImage =
      cleanedImages[0] ||
      'https://images.unsplash.com/photo-1578985545062-69928b1d9587?w=800&auto=format&fit=crop&q=80';
    const finalImageUrls = cleanedImages.length > 0 ? cleanedImages : [fallbackImage];

    if (editingProduct) {
      updateProduct(editingProduct.id, {
        name: name.trim(),
        categoryId,
        description: description.trim(),
        price: numericPrice,
        imageUrl: fallbackImage,
        imageUrls: finalImageUrls,
        isCustomOrder,
        stock: isCustomOrder ? undefined : numericStock,
        highlightBadge: highlightBadge.trim() || undefined,
      });
    } else {
      addProduct({
        name: name.trim(),
        categoryId: categoryId || categories[0]?.id || 'cat-1',
        description: description.trim(),
        price: numericPrice,
        imageUrl: fallbackImage,
        imageUrls: finalImageUrls,
        isAvailable: true,
        isCustomOrder,
        stock: isCustomOrder ? undefined : numericStock,
        highlightBadge: highlightBadge.trim() || undefined,
      });
    }

    setIsProductModalOpen(false);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    addCategory({
      name: newCatName.trim(),
      slug: newCatName.toLowerCase().replace(/\s+/g, '-'),
      sortOrder: categories.length + 1,
      isActive: true,
    });
    setNewCatName('');
    setIsCatModalOpen(false);
  };

  const filteredProducts = products.filter((p) => {
    const matchesSearch =
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.description.toLowerCase().includes(search.toLowerCase());
    const matchesCat = selectedCatId === 'all' || p.categoryId === selectedCatId;
    return matchesSearch && matchesCat;
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Cardápio & Produtos
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5">
            Cadastre, edite e organize os doces pronta entrega e bolos sob encomenda.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCatModalOpen(true)}
            className="px-4 py-2.5 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-[#241208] text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#B57D40]" />
            <span>Nova Categoria</span>
          </button>

          <button
            type="button"
            onClick={openNewProductModal}
            className="px-4 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>Novo Produto</span>
          </button>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 text-[#9A8472] absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar por nome do doce ou ingrediente..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-full apple-input text-xs sm:text-sm text-[#241208] placeholder:text-[#A38E7C]"
          />
        </div>

        <select
          value={selectedCatId}
          onChange={(e) => setSelectedCatId(e.target.value)}
          className="w-full sm:w-60 px-4 py-2.5 rounded-full apple-input text-xs sm:text-sm font-medium text-[#241208]"
        >
          <option value="all">Todas as Categorias ({products.length})</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {/* Products List */}
      <div className="apple-card rounded-[24px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#2E1609]/[0.06] bg-[#FAF7F2]/60 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.08em] text-[#8E7765]">
          <span>{filteredProducts.length} produto(s)</span>
        </div>

        <div className="divide-y divide-[#2E1609]/[0.06]">
          {filteredProducts.map((product) => {
            const cat = categories.find((c) => c.id === product.categoryId);

            return (
              <div
                key={product.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAF7F2]/60 transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className="relative shrink-0">
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      className="w-16 h-16 rounded-2xl object-cover ring-1 ring-[#2E1609]/[0.08] bg-[#F4EEE6]"
                    />
                    {getProductImages(product).length > 1 && (
                      <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-full bg-[#241208] text-white text-[9px] font-semibold inline-flex items-center gap-0.5 shadow-xs tabular-nums">
                        <Camera className="w-2.5 h-2.5 text-[#DDA96D]" />
                        {getProductImages(product).length}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-serif text-[15px] sm:text-base font-semibold text-[#241208] leading-snug">
                        {product.name}
                      </h3>
                      {product.highlightBadge && (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#FAF2E6] text-[#9B6B36] border border-[#EED9BD]">
                          {product.highlightBadge}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#7A6353] line-clamp-1 max-w-md mt-0.5">
                      {product.description}
                    </p>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-[#9A8472]">
                      <span className="font-medium text-[#5E4A3B]">{cat?.name || 'Sem Categoria'}</span>
                      <span>•</span>
                      <span>
                        {product.isCustomOrder ? 'Sob Encomenda' : `Estoque: ${product.stock ?? 0} un.`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <span className="text-base font-semibold text-[#241208] tabular-nums block">
                        {formatCurrency(product.price)}
                      </span>
                      <span
                        className={`text-[10.5px] font-medium block mt-0.5 ${
                          product.isAvailable ? 'text-emerald-700' : 'text-[#9A8472]'
                        }`}
                      >
                        {product.isAvailable ? 'Disponível' : 'Oculto na Loja'}
                      </span>
                    </div>
                    <ElasticSwitch
                      checked={product.isAvailable}
                      onChange={(next) => updateProduct(product.id, { isAvailable: next })}
                      ariaLabel={
                        product.isAvailable
                          ? `Ocultar ${product.name} na loja`
                          : `Disponibilizar ${product.name} na loja`
                      }
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditProductModal(product)}
                      className="p-2 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#241208] border border-[#2E1609]/[0.07] transition-colors cursor-pointer"
                      title="Editar"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDialog({
                          title: `Excluir "${product.name}"?`,
                          description: 'Este item será removido do cardápio imediatamente.',
                          confirmLabel: 'Excluir doce',
                          onConfirm: () => {
                            deleteProduct(product.id);
                            setConfirmDialog(null);
                            showToast(`"${product.name}" removido do cardápio.`);
                          },
                        })
                      }
                      className="p-2 rounded-full bg-[#FAF7F2] hover:bg-rose-50 text-[#7A6353] hover:text-rose-600 border border-[#2E1609]/[0.07] transition-colors cursor-pointer"
                      title="Excluir"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Modal de Produto */}
      {isProductModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-lg bg-white rounded-[28px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <h2 className="text-base font-semibold tracking-[-0.015em] text-[#241208]">
                {editingProduct ? 'Editar Produto' : 'Cadastrar Novo Produto'}
              </h2>
              <button
                type="button"
                onClick={() => setIsProductModalOpen(false)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">Nome do Produto *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Bolo Vulcão de Ninho com Nutella"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Categoria *</label>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208]"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Preço (R$) *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 24.50"
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[#5E4A3B] mb-1.5">Descrição</label>
                <textarea
                  rows={2}
                  placeholder="Descreva as camadas, recheios nobres e sabor..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs sm:text-sm text-[#241208]"
                />
              </div>

              <div className="p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <label className="block font-semibold text-[#241208]">
                      Fotos da Vitrine (Carrossel)
                    </label>
                    <span className="text-[11px] text-[#7A6353]">
                      Adicione 2 ou mais fotos para roletar automaticamente no cardápio (até 12 fotos).
                    </span>
                  </div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => void handleUploadProductPhotos(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={isUploadingPhotos}
                    onClick={() => photoInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-50 text-white text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#DDA96D]" />
                    <span>{isUploadingPhotos ? 'Processando...' : 'Enviar fotos'}</span>
                  </button>
                </div>

                {/* Miniaturas da vitrine */}
                {imageUrls.length > 0 && (
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {imageUrls.map((url, idx) => (
                      <div
                        key={`prod-photo-${idx}`}
                        className="group relative aspect-square rounded-xl overflow-hidden bg-white ring-1 ring-[#2E1609]/[0.1]"
                      >
                        <img src={url} alt={`Foto ${idx + 1}`} className="w-full h-full object-cover" />
                        {idx === 0 && (
                          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-full bg-[#241208]/85 text-white text-[9px] font-semibold inline-flex items-center gap-0.5">
                            <Star className="w-2.5 h-2.5 text-[#DDA96D] fill-[#DDA96D]" />
                            Capa
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => handleRemoveImage(idx)}
                          title="Remover foto"
                          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/65 hover:bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        <div className="absolute inset-x-0 bottom-0 p-1 bg-gradient-to-t from-black/75 to-transparent flex items-center justify-between gap-0.5">
                          <div className="flex items-center gap-0.5">
                            {idx > 0 && (
                              <button
                                type="button"
                                onClick={() => handleMoveImage(idx, -1)}
                                title="Mover para esquerda"
                                className="w-5 h-5 rounded-full bg-white/85 hover:bg-white text-[#241208] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronLeft className="w-3 h-3" />
                              </button>
                            )}
                            {idx < imageUrls.length - 1 && (
                              <button
                                type="button"
                                onClick={() => handleMoveImage(idx, 1)}
                                title="Mover para direita"
                                className="w-5 h-5 rounded-full bg-white/85 hover:bg-white text-[#241208] flex items-center justify-center cursor-pointer"
                              >
                                <ChevronRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleSetCoverImage(idx)}
                              title="Definir como capa"
                              className="px-1.5 py-0.5 rounded-full bg-white/90 hover:bg-white text-[#241208] text-[9px] font-semibold cursor-pointer"
                            >
                              Capa
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Opção de colar URL manualmente */}
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    placeholder="Ou cole a URL de uma imagem (https://...)"
                    value={newImageUrlInput}
                    onChange={(e) => setNewImageUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddImageUrl();
                      }
                    }}
                    className="flex-1 px-3 py-2 rounded-xl apple-input text-xs text-[#241208]"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="px-3 py-2 rounded-xl bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.1] text-[#241208] font-medium shrink-0 cursor-pointer"
                  >
                    + URL
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">Selo de Destaque</label>
                  <input
                    type="text"
                    placeholder="Ex: Mais Vendido"
                    value={highlightBadge}
                    onChange={(e) => setHighlightBadge(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                  />
                </div>

                <div>
                  <label className="block font-medium text-[#5E4A3B] mb-1.5">
                    {isCustomOrder ? 'Tipo de Produto' : 'Estoque Pronta Entrega'}
                  </label>
                  {isCustomOrder ? (
                    <span className="block py-2.5 text-[#9B6B36] font-semibold text-xs">
                      Sob Encomenda (Montador)
                    </span>
                  ) : (
                    <input
                      type="number"
                      placeholder="Qtd em estoque"
                      value={stock}
                      onChange={(e) => setStock(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208] tabular-nums"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="block font-medium text-[#5E4A3B] text-xs">
                  Fluxo Operacional *
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label
                    className={`p-3.5 rounded-2xl border flex flex-col gap-1 cursor-pointer transition-all ${
                      !isCustomOrder
                        ? 'border-[#C69255] bg-[#FAF3EA] ring-1 ring-[#C69255]/25'
                        : 'border-[#2E1609]/[0.1] bg-white hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="flowType"
                        checked={!isCustomOrder}
                        onChange={() => setIsCustomOrder(false)}
                        className="accent-[#241208]"
                      />
                      <span className="font-semibold text-xs text-[#241208]">Pronta Entrega</span>
                    </div>
                    <span className="text-[10px] text-[#7A6353] leading-snug">
                      Cozinha imediata e retirada/delivery no dia.
                    </span>
                  </label>

                  <label
                    className={`p-3.5 rounded-2xl border flex flex-col gap-1 cursor-pointer transition-all ${
                      isCustomOrder
                        ? 'border-[#C69255] bg-[#FAF3EA] ring-1 ring-[#C69255]/25'
                        : 'border-[#2E1609]/[0.1] bg-white hover:bg-[#FAF7F2]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="flowType"
                        checked={isCustomOrder}
                        onChange={() => setIsCustomOrder(true)}
                        className="accent-[#241208]"
                      />
                      <span className="font-semibold text-xs text-[#241208]">Encomenda</span>
                    </div>
                    <span className="text-[10px] text-[#7A6353] leading-snug">
                      Vai para a Agenda com data marcada.
                    </span>
                  </label>
                </div>
              </div>

              <div className="pt-4 flex gap-2.5">
                <button
                  type="submit"
                  className="flex-1 py-3 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium text-xs sm:text-sm shadow-[0_6px_18px_rgba(36,18,8,0.2)] transition-all active:scale-[0.98] cursor-pointer"
                >
                  {editingProduct ? 'Salvar Alterações' : 'Cadastrar Produto'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsProductModalOpen(false)}
                  className="px-5 py-3 rounded-full bg-[#FAF7F2] hover:bg-[#EFE6DA] text-[#5E4A3B] font-medium text-xs sm:text-sm cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Nova Categoria */}
      {isCatModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-sm bg-white rounded-[26px] shadow-[0_24px_64px_rgba(22,11,5,0.3)] border border-[#2E1609]/[0.08] overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#2E1609]/[0.07] pb-3">
              <h3 className="text-base font-semibold tracking-[-0.015em] text-[#241208]">
                Categorias
              </h3>
              <button
                type="button"
                onClick={() => setIsCatModalOpen(false)}
                className="w-7 h-7 rounded-full hover:bg-[#FAF7F2] flex items-center justify-center text-[#8E7765] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddCategory} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#5E4A3B] mb-1.5">
                  Nome da Nova Categoria
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Ovos de Páscoa, Tortas Geladas"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input text-xs text-[#241208]"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium text-xs cursor-pointer"
                >
                  Criar Categoria
                </button>
                <button
                  type="button"
                  onClick={() => setIsCatModalOpen(false)}
                  className="px-4 py-2.5 rounded-full bg-[#FAF7F2] text-[#5E4A3B] text-xs font-medium cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            </form>

            <div className="pt-3 border-t border-[#2E1609]/[0.06] space-y-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9A8472] block">
                Categorias ativas
              </span>
              {categories.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-xs py-1.5 text-[#241208]">
                  <span>{c.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDialog({
                        title: `Excluir categoria "${c.name}"?`,
                        description: 'A categoria será removida da lista de categorias ativas.',
                        confirmLabel: 'Excluir categoria',
                        onConfirm: () => {
                          deleteCategory(c.id);
                          setConfirmDialog(null);
                          showToast(`Categoria "${c.name}" excluída.`);
                        },
                      })
                    }
                    className="p-1 rounded-full text-[#B59F8B] hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        variant="danger"
        title={confirmDialog?.title || ''}
        description={confirmDialog?.description}
        confirmLabel={confirmDialog?.confirmLabel || 'Excluir'}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />

      <AnimatePresence>
        {toastMsg && (
          <motion.div
            key="cardapio-toast"
            initial={{ opacity: 0, y: 18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.95 }}
            transition={APPLE_SPRING}
            className="apple-toast fixed bottom-24 md:bottom-6 right-4 md:right-6 z-50 max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl text-xs font-medium flex items-center gap-2.5"
          >
            <AnimatedCheckmark size={18} className="text-[#DDA96D]" />
            <span className="leading-snug">{toastMsg}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="ml-1 text-white/60 hover:text-white cursor-pointer shrink-0"
              aria-label="Fechar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
