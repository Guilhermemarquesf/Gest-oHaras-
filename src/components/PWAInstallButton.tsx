import React, { useState } from 'react';
import { Download, Share2, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as an installed standalone PWA, hide the button
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop flow
  if (isInstallable) {
    if (compact) {
      return (
        <button
          type="button"
          onClick={() => void install()}
          aria-label="Instalar aplicativo"
          title="Instalar EquiGestão Pro no celular ou tablet"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-emerald-700" />
          <span className="hidden sm:inline">Instalar App</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => void install()}
        className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4 text-emerald-700" />
        Instalar Aplicativo (PWA)
      </button>
    );
  }

  // iOS Safari flow (beforeinstallprompt is not supported by WebKit)
  if (isIOS) {
    return (
      <>
        {compact ? (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            aria-label="Instalar no iPhone ou iPad"
            title="Instalar no iPhone ou iPad"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 text-emerald-700" />
            <span className="hidden sm:inline">Instalar no iOS</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors cursor-pointer"
          >
            <Smartphone className="w-4 h-4 text-emerald-700" />
            Instalar no iPhone / iPad
          </button>
        )}

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-in fade-in">
            <div className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-[#14532D]" />
                  <h3 className="text-base font-semibold text-slate-900">
                    Instalar no iPhone / iPad
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-xs text-slate-600 space-y-2.5 leading-relaxed">
                <p>
                  Para fixar o <strong>EquiGestão Pro</strong> na tela de início do seu dispositivo Apple sem passar pela App Store:
                </p>
                <ol className="list-decimal list-inside space-y-2 bg-slate-50 p-3 rounded-lg border border-slate-100">
                  <li>
                    Toque no botão <Share2 className="w-3.5 h-3.5 inline text-sky-600 mx-1 align-sub" /> <strong>Compartilhar</strong> na barra inferior do Safari.
                  </li>
                  <li>
                    Role para cima e toque em <strong>"Adicionar à Tela de Início"</strong>.
                  </li>
                  <li>
                    Confirme tocando em <strong>"Adicionar"</strong> no canto superior direito.
                  </li>
                </ol>
                <p className="text-[11px] text-slate-500">
                  O sistema abrirá direto em tela cheia como um aplicativo independente, com resposta rápida e dados otimizados.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] transition-colors cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Fallback for browsers that don't emit prompt or already supported
  return null;
}
