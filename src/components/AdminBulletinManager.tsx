import React, { useRef, useState } from 'react';
import { ImagePlus, Newspaper, Send, Trash2, X } from 'lucide-react';
import type { BulletinPost } from '../types';
import { formatDateLongEs, toDateStr } from '../utils/bookingPolicy';
import { compressImageFileToDataUrl } from '../utils/imageUpload';

interface AdminBulletinManagerProps {
  bulletins: BulletinPost[];
  defaultAuthorName: string;
  onPublishBulletin: (params: {
    title: string;
    content: string;
    imageUrl: string;
    publishDate: string;
    authorName: string;
  }) => Promise<void>;
  onDeleteBulletin: (bulletinId: string) => Promise<void>;
  onNotify: (tone: 'success' | 'warning' | 'error', text: string) => void;
}

export function AdminBulletinManager({
  bulletins,
  defaultAuthorName,
  onPublishBulletin,
  onDeleteBulletin,
  onNotify,
}: AdminBulletinManagerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [publishDate, setPublishDate] = useState(() => toDateStr(new Date()));
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageName, setImageName] = useState('');
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessingImage(true);
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      setImageUrl(compressedDataUrl);
      setImageName(file.name);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo cargar la imagen seleccionada.'
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
    } finally {
      setIsProcessingImage(false);
    }
  }

  function handleRemoveImage() {
    setImageUrl('');
    setImageName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (title.trim().length < 3) {
      onNotify('error', 'Escribe un título de al menos 3 caracteres para el boletín.');
      return;
    }
    if (content.trim().length < 5) {
      onNotify('error', 'Escribe el contenido del boletín para tus pacientes.');
      return;
    }

    setIsPublishing(true);
    try {
      await onPublishBulletin({
        title: title.trim(),
        content: content.trim(),
        imageUrl,
        publishDate,
        authorName: defaultAuthorName,
      });
      setTitle('');
      setContent('');
      handleRemoveImage();
      setPublishDate(toDateStr(new Date()));
      onNotify('success', 'Boletín publicado correctamente. Ya es visible para todos tus pacientes.');
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo publicar el boletín.'
      );
    } finally {
      setIsPublishing(false);
    }
  }

  async function handleDelete(post: BulletinPost) {
    setDeletingId(post.bulletinId);
    try {
      await onDeleteBulletin(post.bulletinId);
      onNotify('success', `Boletín "${post.title}" eliminado.`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo eliminar el boletín.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Daily Bulletin Composer */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
      >
        <div className="space-y-1 border-b border-slate-200 pb-4">
          <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
            <Newspaper className="w-4 h-4 text-[#0F5C4D]" />
            <span>Publicar nuevo boletín diario</span>
          </h3>
          <p className="text-xs text-slate-500">
            Redacta un mensaje, consejo nutricional o aviso del día y adjunta una imagen opcional para mostrarlo a tus pacientes en NutriMar.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-8 space-y-1.5">
            <label htmlFor="bulletin-title" className="block text-xs font-medium text-slate-700">
              Título del boletín
            </label>
            <input
              id="bulletin-title"
              type="text"
              required
              minLength={3}
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Ideas de colaciones ricas en proteína para la tarde"
              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#0F5C4D]"
            />
          </div>

          <div className="md:col-span-4 space-y-1.5">
            <label htmlFor="bulletin-date" className="block text-xs font-medium text-slate-700">
              Fecha del boletín
            </label>
            <input
              id="bulletin-date"
              type="date"
              required
              value={publishDate}
              onChange={(e) => setPublishDate(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:border-[#0F5C4D]"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="bulletin-content" className="block text-xs font-medium text-slate-700">
            Texto informativo para tus pacientes
          </label>
          <textarea
            id="bulletin-content"
            rows={5}
            required
            minLength={5}
            maxLength={3000}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Escribe aquí las recomendaciones del día, recetas rápidas, recordatorios de temporada o novedades del consultorio…"
            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:border-[#0F5C4D] leading-relaxed"
          />
          <p className="text-[11px] text-slate-400 text-right tabular-nums">
            {content.length} / 3000 caracteres
          </p>
        </div>

        {/* Image Uploader */}
        <div className="space-y-2">
          <label htmlFor="bulletin-image-input" className="block text-xs font-medium text-slate-700">
            Imagen del boletín (opcional · JPG, PNG o WebP)
          </label>

          {!imageUrl ? (
            <div className="border border-dashed border-slate-300 rounded-xl p-5 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-[#0F5C4D] shrink-0">
                  <ImagePlus className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-800">
                    Sube una foto o infografía desde tu dispositivo
                  </p>
                  <p className="text-[11px] text-slate-500">
                    La imagen se optimiza automáticamente para cargar rápido en móviles.
                  </p>
                </div>
              </div>
              <label
                htmlFor="bulletin-image-input"
                className="px-3.5 py-2 text-xs font-medium text-slate-800 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                {isProcessingImage ? 'Optimizando…' : 'Seleccionar imagen'}
              </label>
              <input
                ref={fileInputRef}
                id="bulletin-image-input"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
            </div>
          ) : (
            <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex flex-col sm:flex-row items-start sm:items-center gap-4">
              <img
                src={imageUrl}
                alt="Vista previa de imagen del boletín"
                className="w-full sm:w-40 h-28 object-cover rounded-lg border border-slate-200 bg-white shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-xs font-medium text-slate-900 truncate">
                  {imageName || 'Imagen adjunta lista para publicar'}
                </p>
                <p className="text-[11px] text-slate-500">
                  Imagen optimizada correctamente.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRemoveImage}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span>Quitar imagen</span>
              </button>
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-slate-200 flex items-center justify-end">
          <button
            type="submit"
            disabled={isPublishing || isProcessingImage}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] disabled:opacity-50 rounded-lg transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>{isPublishing ? 'Publicando…' : 'Publicar boletín'}</span>
          </button>
        </div>
      </form>

      {/* Published Bulletins List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Boletines publicados</h3>
          <span className="text-xs text-slate-500 tabular-nums">{bulletins.length} publicados</span>
        </div>

        {bulletins.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            Todavía no has publicado ningún boletín informativo.
          </p>
        ) : (
          <div className="divide-y divide-slate-200">
            {bulletins.map((post) => (
              <div
                key={post.bulletinId}
                className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-50/60"
              >
                <div className="flex flex-col sm:flex-row items-start gap-4 min-w-0 flex-1">
                  {post.imageUrl && (
                    <img
                      src={post.imageUrl}
                      alt={post.title}
                      referrerPolicy="no-referrer"
                      className="w-full sm:w-28 h-24 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                  )}
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-slate-500">
                      {formatDateLongEs(post.publishDate)} · {post.authorName}
                    </p>
                    <p className="text-sm font-semibold text-slate-900">{post.title}</p>
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {post.content}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deletingId === post.bulletinId}
                  onClick={() => void handleDelete(post)}
                  aria-label={`Eliminar boletín ${post.title}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
