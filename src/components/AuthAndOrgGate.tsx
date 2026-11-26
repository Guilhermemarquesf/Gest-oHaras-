import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Building2, Eye, EyeOff, KeyRound, LogOut, Mail, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import { createOrganization, ensureUserProfile, redeemInviteCode } from '../services/firestoreService';
import type { OrgType } from '../types';
import { clampStr, ORG_TYPE_LABELS } from '../utils/format';
import { inputClass, labelClass } from './ui/Primitives';

function mapAuthErrorPt(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/email-already-in-use')) {
    return 'Este e-mail já está cadastrado. Use a aba "Entrar" ou clique em "Esqueci minha senha".';
  }
  if (msg.includes('auth/invalid-email')) {
    return 'Informe um endereço de e-mail válido.';
  }
  if (msg.includes('auth/weak-password')) {
    return 'A senha precisa ter no mínimo 6 caracteres.';
  }
  if (
    msg.includes('auth/invalid-credential') ||
    msg.includes('auth/wrong-password') ||
    msg.includes('auth/user-not-found')
  ) {
    return 'E-mail ou senha incorretos. Confira os dados digitados ou crie uma conta.';
  }
  if (msg.includes('auth/too-many-requests')) {
    return 'Muitas tentativas em sequência. Aguarde alguns minutos antes de tentar novamente.';
  }
  if (msg.includes('auth/operation-not-allowed')) {
    return 'O provedor E-mail/Senha ainda não foi ativado no Console do Firebase (Authentication > Sign-in method > E-mail/senha).';
  }
  if (msg.includes('auth/popup-closed-by-user') || msg.includes('auth/cancelled-popup-request')) {
    return 'Janela de login do Google fechada. Você também pode criar ou acessar sua conta usando e-mail e senha.';
  }
  return msg || 'Não foi possível concluir a autenticação.';
}

export function AuthLoginScreen() {
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'reset'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  async function handleGoogleLogin() {
    setLoading(true);
    setError('');
    setInfoMsg('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapAuthErrorPt(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Informe seu endereço de e-mail.');
      return;
    }

    if (authMode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg(
          `E-mail de recuperação enviado para ${cleanEmail}. Verifique sua caixa de entrada e a pasta de spam.`,
        );
      } catch (err) {
        setError(mapAuthErrorPt(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (authMode === 'register') {
      const cleanName = clampStr(fullName, 100);
      if (cleanName.length < 2) {
        setError('Informe seu nome completo (mínimo 2 caracteres).');
        return;
      }
      if (password.length < 6) {
        setError('A senha deve ter no mínimo 6 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As senhas digitadas não conferem.');
        return;
      }

      setLoading(true);
      try {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: cleanName });
        await ensureUserProfile(cred.user);
      } catch (err) {
        setError(mapAuthErrorPt(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!password) {
      setError('Digite sua senha para entrar.');
      return;
    }

    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, cleanEmail, password);
    } catch (err) {
      setError(mapAuthErrorPt(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-8 md:p-10 bg-[#14532D] text-white flex flex-col justify-between space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-medium text-emerald-200 tracking-wide">
              Gestão Equestre Multi-Tenant
            </p>
            <h1 className="text-3xl font-bold tracking-tight leading-tight">
              EquiGestão Pro
            </h1>
            <p className="text-sm text-emerald-100 leading-relaxed">
              Controle completo do plantel, passaporte sanitário GTA (AIE e Mormo), estoque de ração com baixa no trato, financeiro com rateio por animal, reprodução e treinos em tempo real.
            </p>
          </div>
          <div className="space-y-2.5 text-xs text-emerald-100 border-t border-emerald-700/60 pt-6">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>Sincronização segura e em tempo real com Firestore</span>
            </div>
            <p className="text-emerald-200/90">
              Relatórios em PDF e CSV · Controle de acesso por perfil (Admin, Veterinário, Treinador e Tratador)
            </p>
          </div>
        </div>

        <div className="p-7 md:p-9 flex flex-col justify-center space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-xl font-semibold text-slate-900">
              {authMode === 'login'
                ? 'Entrar na Plataforma'
                : authMode === 'register'
                  ? 'Criar Conta'
                  : 'Recuperar Senha'}
            </h2>
            <p className="text-sm text-slate-500">
              {authMode === 'login'
                ? 'Entre com seu e-mail e senha ou acesse rapidamente com sua conta Google.'
                : authMode === 'register'
                  ? 'Cadastre seu nome, e-mail e senha para acessar o haras sem precisar de conta Google.'
                  : 'Informe o e-mail cadastrado para receber o link de redefinição de senha.'}
            </p>
          </div>

          {authMode !== 'reset' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setInfoMsg('');
                }}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  authMode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Já tenho conta
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setError('');
                  setInfoMsg('');
                }}
                className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  authMode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Criar com E-mail
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg leading-relaxed">
              {error}
            </div>
          )}

          {infoMsg && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg leading-relaxed">
              {infoMsg}
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-3.5">
            {authMode === 'register' && (
              <div>
                <label className={labelClass}>Nome Completo *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  autoComplete="name"
                  placeholder="Ex.: João Silva"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            <div>
              <label className={labelClass}>E-mail *</label>
              <input
                type="email"
                required
                maxLength={150}
                autoComplete="email"
                placeholder="voce@haras.com.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
              />
            </div>

            {authMode !== 'reset' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-700">Senha *</label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        setAuthMode('reset');
                        setError('');
                        setInfoMsg('');
                      }}
                      className="text-[11px] font-medium text-[#14532D] hover:underline cursor-pointer"
                    >
                      Esqueci minha senha
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete={authMode === 'register' ? 'new-password' : 'current-password'}
                    placeholder="Mínimo 6 caracteres"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputClass} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {authMode === 'register' && (
              <div>
                <label className={labelClass}>Confirmar Senha *</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  placeholder="Repita a senha"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Mail className="w-4 h-4" />
              {loading
                ? 'Processando...'
                : authMode === 'login'
                  ? 'Entrar com E-mail e Senha'
                  : authMode === 'register'
                    ? 'Criar Conta e Acessar'
                    : 'Enviar E-mail de Recuperação'}
            </button>

            {authMode === 'reset' && (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setAuthMode('login');
                  setError('');
                  setInfoMsg('');
                }}
                className="w-full py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Voltar para o login
              </button>
            )}
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200" />
            <span className="shrink mx-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              ou
            </span>
            <div className="flex-grow border-t border-slate-200" />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleGoogleLogin()}
            className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
              />
            </svg>
            Continuar com Google
          </button>

          <p className="text-xs text-slate-400 leading-relaxed">
            Suas informações e dados da propriedade ficam isolados na sua organização com regras de acesso RBAC.
          </p>
        </div>
      </div>
    </div>
  );
}

export function OrgOnboardingScreen({
  user,
  onDone,
}: {
  user: User;
  onDone: (orgId: string) => void;
}) {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [name, setName] = useState('');
  const [type, setType] = useState<OrgType>('HARAS');
  const [city, setCity] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError('Informe o nome da propriedade (mínimo 2 caracteres).');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const orgId = await createOrganization(user, { name, type, city });
      onDone(orgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar propriedade.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!inviteCode.trim()) {
      setError('Digite o código de convite recebido do administrador.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const orgId = await redeemInviteCode(user, inviteCode);
      onDone(orgId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Código de convite inválido ou expirado.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl p-8 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Configurar Propriedade</h1>
            <p className="text-xs text-slate-500 mt-1">
              Conectado como {user.displayName || user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setMode('create');
              setError('');
            }}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'create' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Criar Novo Haras / CTE
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('join');
              setError('');
            }}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'join' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Entrar com Convite
          </button>
        </div>

        {error && (
          <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
            {error}
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label className={labelClass}>Nome do Haras, CTE ou Hípica</label>
              <input
                type="text"
                required
                maxLength={100}
                placeholder="Ex.: Haras Vale Verde"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={inputClass}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className={labelClass}>Tipo de Operação</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as OrgType)}
                  className={inputClass}
                >
                  {(Object.keys(ORG_TYPE_LABELS) as OrgType[]).map((t) => (
                    <option key={t} value={t}>
                      {ORG_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Cidade / UF</label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Ex.: Curvelo - MG"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Criando propriedade...' : 'Criar Propriedade e Acessar Painel'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className={labelClass}>Código de Convite</label>
              <input
                type="text"
                required
                maxLength={64}
                placeholder="Ex.: EQUI-AB12-2026"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                className={`${inputClass} font-mono uppercase`}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#14532D] rounded-lg hover:bg-[#166534] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Validando convite...' : 'Entrar na Equipe'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
