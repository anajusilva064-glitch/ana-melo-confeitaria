'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useStore } from '@/context/StoreContext';
import { GalleryCategory, GalleryPhoto } from '@/types';
import { compressImageFiles, GALLERY_CATEGORY_LABELS } from '@/lib/image-upload';
import ConfirmDialog from '@/components/ConfirmDialog';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

const CATEGORY_LIST: GalleryCategory[] = [
  'sweets_gourmet',
  'sweets_traditional',
  'sweets_fine',
  'cakes',
  'events',
];

export default function AdminGaleriaPage() {
  const {
    galleryPhotos,
    addGalleryPhoto,
    addGalleryPhotosBulk,
    updateGalleryPhoto,
    deleteGalleryPhoto,
  } = useStore();

  const [selectedCategory, setSelectedCategory] = useState<'all' | GalleryCategory>('all');
  const [uploadCategory, setUploadCategory] = useState<GalleryCategory>('sweets_gourmet');
  const [search, setSearch] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modal adicionar por URL ou editar foto existente
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<GalleryPhoto | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formCategory, setFormCategory] = useState<GalleryCategory>('sweets_gourmet');
  const [formImageUrl, setFormImageUrl] = useState('');
  const [formFeatured, setFormFeatured] = useState(false);
  const [pendingDeletePhoto, setPendingDeletePhoto] = useState<GalleryPhoto | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const handleBatchUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsUploading(true);
    try {
      const compressed = await compressImageFiles(files, {
        maxWidth: 960,
        maxHeight: 960,
        quality: 0.78,
      });
      if (compressed.length > 0) {
        addGalleryPhotosBulk(
          compressed.map((item) => ({
            title: item.name || GALLERY_CATEGORY_LABELS[uploadCategory],
            category: uploadCategory,
            imageUrl: item.dataUrl,
            featured: false,
            isVisible: true,
          }))
        );
        showToast(
          `${compressed.length} foto(s) enviada(s) para "${GALLERY_CATEGORY_LABELS[uploadCategory]}" e sincronizadas na nuvem!`
        );
      }
    } finally {
      setIsUploading(false);
      e.target.value = '';
    }
  };

  const openCreateUrlModal = () => {
    setModalMode('create');
    setEditingPhoto(null);
    setFormTitle('');
    setFormDescription('');
    setFormCategory(uploadCategory);
    setFormImageUrl('');
    setFormFeatured(false);
  };

  const openEditModal = (photo: GalleryPhoto) => {
    setModalMode('edit');
    setEditingPhoto(photo);
    setFormTitle(photo.title);
    setFormDescription(photo.description || '');
    setFormCategory(photo.category);
    setFormImageUrl(photo.imageUrl);
    setFormFeatured(Boolean(photo.featured));
  };

  const handleSaveModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formImageUrl.trim()) return;

    if (modalMode === 'create') {
      addGalleryPhoto({
        title: formTitle.trim(),
        description: formDescription.trim() || undefined,
        category: formCategory,
        imageUrl: formImageUrl.trim(),
        featured: formFeatured,
        isVisible: true,
      });
      showToast('Foto adicionada à galeria!');
    } else if (modalMode === 'edit' && editingPhoto) {
      updateGalleryPhoto(editingPhoto.id, {
        title: formTitle.trim(),
        description: formDescription.trim() || undefined,
        category: formCategory,
        imageUrl: formImageUrl.trim(),
        featured: formFeatured,
      });
      showToast('Foto atualizada!');
    }

    setModalMode(null);
    setEditingPhoto(null);
  };

  const filteredPhotos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return galleryPhotos.filter((p) => {
      const matchCat = selectedCategory === 'all' || p.category === selectedCategory;
      const matchQ =
        !q ||
        p.title.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [galleryPhotos, selectedCategory, search]);

  const featuredCount = galleryPhotos.filter((p) => p.featured && p.isVisible !== false).length;

  return (
    <div className="space-y-6">
      {toast && (
        <div className="apple-toast fixed inset-x-3 bottom-24 sm:inset-x-auto sm:right-6 md:bottom-6 z-50 sm:max-w-sm px-4 py-3 rounded-2xl text-[#FAF7F2] text-xs font-medium flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#DDA96D] shrink-0" />
            <span className="leading-snug">{toast}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-full text-white/60 hover:text-white hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Fechar aviso"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Cabeçalho */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-[30px] font-semibold text-[#241208] tracking-[-0.03em]">
            Galeria de Fotos
          </h1>
          <p className="text-xs sm:text-[13px] text-[#7A6353] mt-0.5 max-w-2xl">
            Suba fotos reais dos seus doces, bolos e mesas prontas. Elas aparecem na aba{' '}
            <strong>Galeria</strong> da loja e as marcadas com estrela ficam em destaque na página inicial.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            href="/galeria"
            target="_blank"
            className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-xs font-medium text-[#241208] inline-flex items-center gap-1.5"
          >
            <span>Ver na loja</span>
            <ExternalLink className="w-3.5 h-3.5 text-[#9B6B36]" />
          </Link>

          <button
            type="button"
            onClick={openCreateUrlModal}
            className="px-3.5 py-2 rounded-full bg-white hover:bg-[#FAF7F2] border border-[#2E1609]/[0.1] text-xs font-medium text-[#241208] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#9B6B36]" />
            <span>Adicionar URL</span>
          </button>
        </div>
      </div>

      {/* Card de Upload Rápido em Lote */}
      <div className="p-5 sm:p-6 rounded-[24px] apple-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-[#FAF2E6] border border-[#EED9BD] flex items-center justify-center text-[#A66F33] shrink-0">
            <Upload className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-[#241208]">
              Enviar várias fotos do celular ou computador
            </h2>
            <p className="text-xs text-[#7A6353]">
              Escolha a categoria abaixo e selecione quantas fotos quiser de uma vez — o sistema comprime
              automaticamente para carregar super rápido na loja.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as GalleryCategory)}
            className="px-3.5 py-2.5 rounded-full apple-input text-xs font-medium text-[#241208]"
          >
            {CATEGORY_LIST.map((cat) => (
              <option key={cat} value={cat}>
                {GALLERY_CATEGORY_LABELS[cat]}
              </option>
            ))}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            onChange={(e) => void handleBatchUpload(e)}
            className="hidden"
          />

          <button
            type="button"
            disabled={isUploading}
            onClick={() => fileInputRef.current?.click()}
            className="px-4 py-2.5 rounded-full bg-[#241208] hover:bg-[#3A1E0E] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 shadow-[0_4px_14px_rgba(36,18,8,0.2)] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#DDA96D]" />
            <span>{isUploading ? 'Enviando fotos...' : 'Escolher fotos'}</span>
          </button>
        </div>
      </div>

      {/* Filtros + Busca */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-[#241208] text-white'
                : 'bg-white text-[#6A5545] border border-[#2E1609]/[0.09] hover:bg-[#FAF7F2]'
            }`}
          >
            Todas ({galleryPhotos.length})
          </button>
          {CATEGORY_LIST.map((cat) => {
            const count = galleryPhotos.filter((p) => p.category === cat).length;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#241208] text-white'
                    : 'bg-white text-[#6A5545] border border-[#2E1609]/[0.09] hover:bg-[#FAF7F2]'
                }`}
              >
                {GALLERY_CATEGORY_LABELS[cat]} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64 shrink-0">
          <Search className="w-3.5 h-3.5 text-[#9A8472] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar foto ou sabor..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3.5 py-2 rounded-full apple-input text-xs text-[#241208]"
          />
        </div>
      </div>

      {featuredCount > 0 && (
        <div className="text-[11px] text-[#7A6353] flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-[#C69255] fill-[#C69255]" />
          <span>
            <strong>{featuredCount}</strong> foto(s) marcada(s) em destaque para aparecer primeiro na
            página inicial da loja.
          </span>
        </div>
      )}

      {/* Grade de Fotos */}
      {filteredPhotos.length === 0 ? (
        <div className="p-10 rounded-[24px] apple-card text-center space-y-3">
          <Camera className="w-8 h-8 text-[#C69255] mx-auto" />
          <div className="space-y-1">
            <h3 className="text-[15px] font-semibold text-[#241208]">
              {galleryPhotos.length === 0
                ? 'Sua Galeria ainda não tem fotos extras'
                : 'Nenhuma foto encontrada neste filtro'}
            </h3>
            <p className="text-xs text-[#7A6353] max-w-md mx-auto">
              {galleryPhotos.length === 0
                ? 'A aba Galeria do site já mostra automaticamente as fotos dos seus produtos do Cardápio. Suba aqui fotos extras dos sabores, doces de perto e bolos prontos!'
                : 'Tente trocar a categoria ou limpar a busca.'}
            </p>
          </div>
          {galleryPhotos.length === 0 && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white text-xs font-medium cursor-pointer"
            >
              Enviar primeiras fotos
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
          {filteredPhotos.map((photo) => {
            const isVisible = photo.isVisible !== false;
            return (
              <div
                key={photo.id}
                className={`apple-card rounded-[20px] overflow-hidden flex flex-col justify-between ${
                  !isVisible ? 'opacity-60' : ''
                }`}
              >
                <div className="relative aspect-square bg-[#F4EEE6] overflow-hidden">
                  <img
                    src={photo.imageUrl}
                    alt={photo.title}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />

                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-white/90 backdrop-blur-xs text-[#241208] text-[10px] font-semibold shadow-xs">
                    {GALLERY_CATEGORY_LABELS[photo.category]}
                  </span>

                  <button
                    type="button"
                    title={photo.featured ? 'Remover destaque da Home' : 'Destacar na página inicial'}
                    onClick={() => {
                      updateGalleryPhoto(photo.id, { featured: !photo.featured });
                      showToast(
                        !photo.featured
                          ? `"${photo.title}" destacada na página inicial!`
                          : `"${photo.title}" removida dos destaques.`
                      );
                    }}
                    className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center shadow-xs transition-colors cursor-pointer ${
                      photo.featured
                        ? 'bg-[#241208] text-[#DDA96D]'
                        : 'bg-white/85 hover:bg-white text-[#9A8472]'
                    }`}
                  >
                    <Star className={`w-3.5 h-3.5 ${photo.featured ? 'fill-[#DDA96D]' : ''}`} />
                  </button>
                </div>

                <div className="p-3 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div>
                    <h3 className="font-serif text-sm font-semibold text-[#241208] line-clamp-1">
                      {photo.title}
                    </h3>
                    {photo.description && (
                      <p className="text-[11px] text-[#7A6353] line-clamp-1 mt-0.5">
                        {photo.description}
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-[#2E1609]/[0.06] flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() => updateGalleryPhoto(photo.id, { isVisible: !isVisible })}
                      className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                        isVisible ? 'text-emerald-700' : 'text-[#9A8472]'
                      }`}
                    >
                      {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      <span>{isVisible ? 'Visível' : 'Oculta'}</span>
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(photo)}
                        title="Editar título e categoria"
                        className="p-1.5 rounded-full hover:bg-[#F3EDE4] text-[#5A4435] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDeletePhoto(photo)}
                        title="Excluir foto"
                        className="p-1.5 rounded-full hover:bg-rose-50 text-[#9A8472] hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Criar/Editar Foto */}
      {modalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#160B05]/55 backdrop-blur-sm">
          <div className="w-full max-w-md bg-white rounded-[26px] shadow-2xl border border-[#2E1609]/[0.08] overflow-hidden">
            <div className="px-5 py-4 bg-[#FAF7F2] border-b border-[#2E1609]/[0.07] flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#241208]">
                {modalMode === 'create' ? 'Adicionar Foto por URL' : 'Editar Foto da Galeria'}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="w-8 h-8 rounded-full bg-white hover:bg-[#EFE6DA] border border-[#2E1609]/[0.08] flex items-center justify-center text-[#5E4A3B] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-5 space-y-3.5 text-xs">
              {formImageUrl && (
                <div className="aspect-video rounded-2xl overflow-hidden bg-[#F4EEE6] border border-[#2E1609]/[0.08]">
                  <img src={formImageUrl} alt="Prévia" className="w-full h-full object-cover" />
                </div>
              )}

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Título / Sabor *</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Brigadeiro de Pistache, Bolo 2kg Tema Jardim"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">Categoria *</label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as GalleryCategory)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                >
                  {CATEGORY_LIST.map((cat) => (
                    <option key={cat} value={cat}>
                      {GALLERY_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#241208] mb-1">
                  Descrição curta (opcional)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Enrolado no pistache triturado, 18g por unidade"
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                />
              </div>

              {modalMode === 'create' && (
                <div>
                  <label className="block font-semibold text-[#241208] mb-1">URL da Imagem *</label>
                  <input
                    type="url"
                    required
                    placeholder="https://..."
                    value={formImageUrl}
                    onChange={(e) => setFormImageUrl(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl apple-input"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 p-3 rounded-xl bg-[#FAF7F2] border border-[#2E1609]/[0.07] cursor-pointer">
                <input
                  type="checkbox"
                  checked={formFeatured}
                  onChange={(e) => setFormFeatured(e.target.checked)}
                  className="rounded accent-[#241208]"
                />
                <span className="text-[#5A4435] font-medium">
                  Destacar esta foto na vitrine da página inicial
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#2E1609]/[0.07]">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 rounded-full bg-[#F3EDE4] text-[#5A4435] font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-full bg-[#241208] hover:bg-[#3A1E0E] text-white font-medium cursor-pointer"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeletePhoto)}
        variant="danger"
        title={pendingDeletePhoto ? `Remover "${pendingDeletePhoto.title}"?` : ''}
        description="Esta foto será removida da vitrine e da galeria pública."
        confirmLabel="Remover foto"
        onConfirm={() => {
          if (!pendingDeletePhoto) return;
          deleteGalleryPhoto(pendingDeletePhoto.id);
          setPendingDeletePhoto(null);
          showToast('Foto removida.');
        }}
        onCancel={() => setPendingDeletePhoto(null)}
      />
    </div>
  );
}
