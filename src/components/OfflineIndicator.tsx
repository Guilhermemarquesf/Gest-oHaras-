import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <aside
      aria-label="Aviso de conexão offline"
      className="fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-sm z-50 flex items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-xl shadow-lg animate-in slide-in-from-bottom-2"
    >
      <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
      <div>
        <p className="font-semibold">Modo Offline Ativado</p>
        <p className="text-[11px] text-amber-800">
          Você está desconectado. O aplicativo continuará funcionando com os dados locais armazenados em cache.
        </p>
      </div>
    </aside>
  );
}
