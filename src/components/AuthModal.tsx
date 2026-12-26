import React from 'react';
import { LogIn, X } from 'lucide-react';

interface AuthModalProps {
  isOpen: boolean;
  authError: string | null;
  isSigningIn: boolean;
  onClose: () => void;
  onGoogleSignIn: () => Promise<void>;
}

export function AuthModal({
  isOpen,
  authError,
  isSigningIn,
  onClose,
  onGoogleSignIn,
}: AuthModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 sm:p-8 relative">
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ventana de acceso"
          className="absolute top-5 right-5 p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-6">
          <div className="space-y-2 pr-8">
            <p className="text-xs font-medium text-[#0F5C4D]">NutriMar · Acceso a tu cuenta</p>
            <h2 id="auth-modal-title" className="text-2xl font-semibold text-slate-900 tracking-tight">
              Inicia sesión en NutriMar
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Ingresa con tu cuenta de Google para agendar tus consultas, revisar tus pagos y recibir recordatorios automáticos por correo electrónico.
            </p>
          </div>

          {authError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-800" role="alert">
              {authError}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void onGoogleSignIn()}
              className="w-full flex items-center justify-center gap-3 px-4 py-3 text-sm font-medium text-white bg-[#0F5C4D] hover:bg-[#0B473B] disabled:opacity-60 rounded-lg transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>{isSigningIn ? 'Conectando cuenta…' : 'Continuar con cuenta de Google'}</span>
            </button>
            <p className="text-xs text-slate-500 text-center leading-relaxed">
              Tu acceso se identifica automáticamente según tu correo electrónico.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
