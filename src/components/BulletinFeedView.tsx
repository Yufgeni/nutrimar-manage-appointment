import React from 'react';
import { Calendar, Mail, Newspaper, Phone } from 'lucide-react';
import type { BulletinPost, ClinicSettings } from '../types';
import { formatDateLongEs } from '../utils/bookingPolicy';

interface BulletinFeedViewProps {
  bulletins: BulletinPost[];
  clinicSettings: ClinicSettings;
  onGoToBook: () => void;
}

export function BulletinFeedView({
  bulletins,
  clinicSettings,
  onGoToBook,
}: BulletinFeedViewProps) {
  const publishedBulletins = bulletins.filter((b) => b.published);
  const [featured, ...archive] = publishedBulletins;

  return (
    <div className="space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-linen-border pb-5">
        <div className="space-y-1">
          <p className="text-xs font-medium text-sage-ink">NutriMar · Comunicación clínica</p>
          <h1 className="text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
            Boletín informativo diario
          </h1>
          <p className="text-sm text-ink-secondary">
            Consejos nutricionales, guías prácticas y avisos publicados diariamente por {clinicSettings.nutritionistName}.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToBook}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-linen-card bg-sage hover:bg-sage-hover rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Calendar className="w-4 h-4" />
          <span>Agendar consulta</span>
        </button>
      </div>

      {!featured ? (
        <div className="bg-linen-card border border-linen-border rounded-xl p-12 text-center space-y-3">
          <Newspaper className="w-8 h-8 text-ink-muted mx-auto" />
          <p className="text-base font-semibold text-ink">
            Aún no hay boletines publicados
          </p>
          <p className="text-sm text-ink-muted max-w-md mx-auto">
            Pronto encontrarás aquí las recomendaciones y novedades diarias de {clinicSettings.clinicName}.
          </p>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Featured Latest Daily Bulletin */}
          <article className="bg-linen-card border border-linen-border rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            {featured.imageUrl && (
              <div className="lg:col-span-5 bg-linen-muted min-h-[260px] lg:min-h-[360px] relative">
                <img
                  src={featured.imageUrl}
                  alt={featured.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover lg:absolute lg:inset-0"
                />
              </div>
            )}
            <div
              className={`${
                featured.imageUrl ? 'lg:col-span-7' : 'lg:col-span-12'
              } p-6 sm:p-8 flex flex-col justify-between gap-6`}
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span className="font-semibold text-sage-ink">Boletín más reciente</span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateLongEs(featured.publishDate)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{featured.authorName}</span>
                </div>
                <h2 className="text-2xl font-semibold text-ink tracking-tight leading-snug">
                  {featured.title}
                </h2>
                <div className="space-y-3 text-sm sm:text-base text-ink-secondary leading-relaxed whitespace-pre-line">
                  {featured.content}
                </div>
              </div>

              <div className="pt-4 border-t border-linen-border flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                <span>¿Tienes dudas sobre este tema? Coméntalo en tu próxima cita.</span>
                <div className="flex flex-wrap items-center gap-4">
                  <a
                    href={`mailto:${clinicSettings.contactEmail}`}
                    className="inline-flex items-center gap-1.5 text-sage-ink hover:underline font-medium"
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>{clinicSettings.contactEmail}</span>
                  </a>
                  <a
                    href={`tel:${clinicSettings.contactPhone.replace(/[^\d+]/g, '')}`}
                    className="inline-flex items-center gap-1.5 text-ink-secondary hover:text-ink font-medium font-mono tabular-nums"
                  >
                    <Phone className="w-3.5 h-3.5 text-sage-ink" />
                    <span>{clinicSettings.contactPhone}</span>
                  </a>
                </div>
              </div>
            </div>
          </article>

          {/* Previous Bulletins Archive */}
          {archive.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-lg font-semibold text-ink">Publicaciones anteriores</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {archive.map((post) => (
                  <article
                    key={post.bulletinId}
                    className="bg-linen-card border border-linen-border rounded-xl overflow-hidden flex flex-col"
                  >
                    {post.imageUrl && (
                      <div className="h-48 bg-linen-muted border-b border-linen-border overflow-hidden">
                        <img
                          src={post.imageUrl}
                          alt={post.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}
                    <div className="p-6 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-2.5">
                        <p className="text-xs text-ink-muted">
                          {formatDateLongEs(post.publishDate)} · {post.authorName}
                        </p>
                        <h3 className="text-lg font-semibold text-ink leading-snug">
                          {post.title}
                        </h3>
                        <p className="text-sm text-ink-secondary leading-relaxed whitespace-pre-line">
                          {post.content}
                        </p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
