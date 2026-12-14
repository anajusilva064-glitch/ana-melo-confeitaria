'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Lock,
  Mail,
  User,
  ArrowRight,
  ShieldCheck,
  Clock,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  UserPlus,
  LogIn,
  Crown,
} from 'lucide-react';
import {
  loginAdmin,
  registerAdminRequest,
  sendPasswordReset,
  resendConfirmationEmail,
  updateAdminPassword,
} from '@/lib/supabase-auth';
import { supabase, isSupabaseConfigured } from '@/lib/supabase';

type Mode = 'login' | 'register' | 'forgot' | 'reset';

export default function AdminLoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('login');
  const [isFirstSetup] = useState<boolean | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [isPending, setIsPending] = useState(false);
  const [isUnconfirmed, setIsUnconfirmed] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutUntil, setLockoutUntil] = useState<number>(0);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash || '';
      const params = new URLSearchParams(window.location.search);
      if (params.get('mode') === 'reset' || hash.includes('type=recovery')) {
        setMode('reset');
        return;
      }
    }

    const client = supabase;
    if (!client || !isSupabaseConfigured) return;

    const checkActiveSession = async () => {
      try {
        const hash = typeof window !== 'undefined' ? window.location.hash : '';
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        if (params?.get('mode') === 'reset' || hash.includes('type=recovery')) {
          setMode('reset');
          return;
        }

        const {
          data: { session },
        } = await client.auth.getSession();
        if (session?.user && session.user.email_confirmed_at) {
          router.push('/admin');
        }
      } catch {
        // ignora
      }
    };

    checkActiveSession();

    const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setMode('reset');
      } else if (session?.user && (event === 'SIGNED_IN' || event === 'USER_UPDATED')) {
        const hash = typeof window !== 'undefined' ? window.location.hash : '';
        const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
        if (params?.get('mode') !== 'reset' && !hash.includes('type=recovery')) {
          router.push('/admin');
        }
      }
    });

    return () => {
      authListener.subscription.unsubscribe();
    };
  }, [router]);

  const resetFeedback = () => {
    setError('');
    setSuccessMsg('');
    setIsPending(false);
    setIsUnconfirmed(false);
  };

  const handleResendConfirmation = async () => {
    if (!email.trim()) {
      setError('Informe seu e-mail para reenviar a confirmação.');
      return;
    }
    setIsResending(true);
    const res = await resendConfirmationEmail(email);
    setIsResending(false);
    if (res.success) {
      setSuccessMsg(res.message);
      setIsUnconfirmed(false);
    } else {
      setError(res.message);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (lockoutUntil > now) {
      const waitSec = Math.ceil((lockoutUntil - now) / 1000);
      setError(`Muitas tentativas incorretas. Aguarde ${waitSec}s antes de tentar novamente.`);
      return;
    }

    setIsLoading(true);
    resetFeedback();

    const res = await loginAdmin(email, password);
    setIsLoading(false);

    if (res.success) {
      setFailedAttempts(0);
      setLockoutUntil(0);
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('ana_melo_admin_auth', 'true');
        sessionStorage.setItem('ana_melo_admin_user', res.user?.email || email);
      }
      router.push('/admin');
    } else {
      const nextFails = failedAttempts + 1;
      setFailedAttempts(nextFails);
      if (nextFails >= 5) {
        setLockoutUntil(Date.now() + 60_000);
        setFailedAttempts(0);
        setError('Muitas tentativas incorretas seguidas. Acesso pausado por 60 segundos por segurança.');
        return;
      }

      if (res.isEmailUnconfirmed) {
        setIsUnconfirmed(true);
      } else if (res.isPendingApproval) {
        setIsPending(true);
      } else {
        setError(res.message || 'Falha ao autenticar.');
      }
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Por favor, informe seu nome completo.');
      return;
    }
    if (password.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }

    setIsLoading(true);
    resetFeedback();

    const res = await registerAdminRequest(email, password, fullName);
    setIsLoading(false);

    if (res.success) {
      if (res.isEmailUnconfirmed) {
        setIsUnconfirmed(true);
        setSuccessMsg(res.message || 'Cadastro realizado com sucesso!');
        setMode('login');
        return;
      }

      if (res.isMasterAdmin) {
        if (typeof window !== 'undefined') {
          sessionStorage.setItem('ana_melo_admin_auth', 'true');
          sessionStorage.setItem('ana_melo_admin_user', res.user?.email || email);
        }
        router.push('/admin');
        return;
      }

      setSuccessMsg(
        'Solicitação cadastrada! Verifique sua caixa de entrada para confirmar o e-mail antes de acessar.'
      );
      setMode('login');
      setPassword('');
    } else {
      if (res.isEmailUnconfirmed) {
        setIsUnconfirmed(true);
      }
      setError(res.message || 'Falha ao registrar solicitação.');
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    resetFeedback();

    const res = await sendPasswordReset(email);
    setIsLoading(false);

    if (res.success) {
      setSuccessMsg(res.message);
      setMode('login');
    } else {
      setError(res.message);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 6) {
      setError('A nova senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('As senhas não coincidem. Digite a mesma senha nos dois campos.');
      return;
    }

    setIsLoading(true);
    resetFeedback();

    const res = await updateAdminPassword(newPassword);
    setIsLoading(false);

    if (res.success) {
      setSuccessMsg(res.message);
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('ana_melo_admin_auth', 'true');
      }
      setTimeout(() => {
        router.push('/admin');
      }, 1200);
    } else {
      setError(res.message);
    }
  };

  const inputClass =
    'w-full pl-10 pr-4 py-3 rounded-xl bg-black/30 border border-white/[0.1] text-white placeholder:text-white/25 text-xs sm:text-sm focus:outline-none focus:border-[#C69255] focus:ring-2 focus:ring-[#C69255]/25 transition-all';

  return (
    <div className="min-h-screen bg-[#150A04] text-[#FAF7F2] flex items-center justify-center p-4 relative overflow-hidden">
      {/* Spotlight quente minimalista */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px] rounded-full bg-[#C69255]/[0.1] blur-3xl"
      />

      <div className="relative w-full max-w-[420px] bg-[#221108]/90 backdrop-blur-2xl rounded-[28px] border border-white/[0.08] shadow-[0_24px_64px_rgba(0,0,0,0.55)] p-7 sm:p-8 space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3.5">
          <div className="w-18 h-18 rounded-full overflow-hidden ring-2 ring-white/15 mx-auto shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
            <img
              src="/logo-dark.png"
              alt="Ana Melo Confeitaria"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <h1 className="font-serif text-[22px] font-semibold tracking-[-0.015em] text-white">
              Ana Melo Confeitaria
            </h1>
            <span className="text-[11px] text-[#D6A468] uppercase tracking-[0.14em] font-medium block mt-0.5">
              Painel Administrativo
            </span>
          </div>
        </div>

        {/* Primeiro Acesso */}
        {isFirstSetup && (
          <div className="p-4 rounded-2xl bg-amber-950/60 border border-amber-500/35 text-xs space-y-2 text-center">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 text-amber-300 font-semibold text-[11px] border border-amber-500/30">
              <Crown className="w-3.5 h-3.5 text-amber-400" />
              <span>Configuração Inicial</span>
            </div>
            <p className="text-[#F5ECE1] font-semibold text-xs">
              Bem-vinda! Crie a conta do Administrador Master
            </p>
            <p className="text-[11px] text-amber-200/80 leading-relaxed">
              O banco de dados está pronto no Supabase. Cadastre-se abaixo para assumir o controle do painel.
            </p>
          </div>
        )}

        {/* Segmented Control (estilo iOS) */}
        {mode !== 'reset' ? (
          <div className="flex bg-black/35 p-1 rounded-full border border-white/[0.07] text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                resetFeedback();
              }}
              className={`flex-1 py-2 rounded-full font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'login'
                  ? 'bg-white/[0.13] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                  : 'text-[#A8927E] hover:text-white'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Entrar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                resetFeedback();
              }}
              className={`flex-1 py-2 rounded-full font-medium transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                mode === 'register'
                  ? 'bg-white/[0.13] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                  : 'text-[#A8927E] hover:text-white'
              }`}
            >
              {isFirstSetup ? (
                <>
                  <Crown className="w-3.5 h-3.5 text-amber-400" />
                  <span className="text-amber-300 font-semibold">Criar Admin</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Solicitar Acesso</span>
                </>
              )}
            </button>
          </div>
        ) : (
          <div className="p-3 rounded-2xl bg-[#C69255]/15 border border-[#C69255]/30 flex items-center justify-center gap-2 text-xs text-[#E5B880] font-semibold">
            <KeyRound className="w-4 h-4" />
            <span>Redefinir Senha</span>
          </div>
        )}

        {/* Supabase Status Alert */}
        {!isSupabaseConfigured && (
          <div className="p-3.5 rounded-2xl bg-amber-950/50 border border-amber-700/50 text-amber-200 text-xs flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-300">Supabase não conectado</p>
              <p className="text-[11px] text-amber-200/85 leading-relaxed">
                Configure <code>NEXT_PUBLIC_SUPABASE_URL</code> e <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> no <code>.env.local</code>.
              </p>
            </div>
          </div>
        )}

        {/* Error Alert */}
        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Success Alert */}
        {successMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Email Unconfirmed Card */}
        {isUnconfirmed && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-3">
            <div className="flex items-center gap-2 text-amber-300 font-semibold">
              <Mail className="w-4 h-4 text-amber-400" />
              <span>Confirmação de E-mail Obrigatória</span>
            </div>
            <p className="text-[#F5ECE1] text-[11px] leading-relaxed">
              O link de ativação foi enviado para <strong>{email || 'o seu e-mail'}</strong>.
            </p>
            <p className="text-[11px] text-amber-200/80 leading-relaxed">
              Abra seu e-mail (verifique também o Spam) e clique em confirmar. Depois volte aqui para entrar.
            </p>
            <button
              type="button"
              onClick={handleResendConfirmation}
              disabled={isResending}
              className="w-full px-3.5 py-2 rounded-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-500/35 text-[11px] font-medium transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-amber-300" />
              <span>{isResending ? 'Reenviando...' : 'Reenviar e-mail de confirmação'}</span>
            </button>
          </div>
        )}

        {/* Pending Approval Card */}
        {isPending && (
          <div className="p-4 rounded-2xl bg-white/[0.05] border border-[#C69255]/30 text-xs space-y-2">
            <div className="flex items-center gap-2 text-[#DDA96D] font-semibold">
              <Clock className="w-4 h-4" />
              <span>Acesso Pendente de Aprovação</span>
            </div>
            <p className="text-[#D8C4B2] text-[11px] leading-relaxed">
              Sua conta está criada, porém o acesso requer a <strong>autorização de um administrador</strong> nas Configurações do painel.
            </p>
          </div>
        )}

        {/* MODE: LOGIN */}
        {mode === 'login' && (
          <form onSubmit={handleLogin} className="space-y-4 text-xs">
            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">E-mail</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[#CBB7A4] font-medium">Senha</label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    resetFeedback();
                  }}
                  className="text-[11px] text-[#DDA96D] hover:underline cursor-pointer"
                >
                  Esqueceu a senha?
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 rounded-full bg-[#C69255] hover:bg-[#D4A063] text-[#1A0D06] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(198,146,85,0.5)] transition-all active:scale-[0.985] disabled:opacity-70 cursor-pointer"
              >
                <span>{isLoading ? 'Autenticando...' : 'Entrar no Painel'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}

        {/* MODE: REGISTER */}
        {mode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4 text-xs">
            {!isFirstSetup && (
              <div className="p-3 rounded-2xl bg-black/25 border border-white/[0.07] text-[11px] text-[#C8B4A0] leading-relaxed">
                Novos cadastros ficam em espera até a aprovação de um administrador.
              </div>
            )}

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">Nome Completo</label>
              <div className="relative">
                <User className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">E-mail</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">
                Senha (mínimo 6 caracteres)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3.5 rounded-full bg-[#C69255] hover:bg-[#D4A063] text-[#1A0D06] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-[0_10px_24px_-8px_rgba(198,146,85,0.5)] transition-all active:scale-[0.985] disabled:opacity-70 cursor-pointer"
              >
                {isFirstSetup ? (
                  <>
                    <Crown className="w-4 h-4" />
                    <span>{isLoading ? 'Cadastrando...' : 'Criar Admin Master'}</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>{isLoading ? 'Cadastrando...' : 'Enviar Solicitação'}</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* MODE: FORGOT PASSWORD */}
        {mode === 'forgot' && (
          <form onSubmit={handleForgot} className="space-y-4 text-xs">
            <p className="text-[12px] text-[#C8B4A0] leading-relaxed">
              Informe seu e-mail cadastrado para receber o link de redefinição de senha.
            </p>

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">E-mail Cadastrado</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-2 flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetFeedback();
                }}
                className="px-4 py-3 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#D8C4B2] hover:text-white font-medium text-xs transition-colors cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 py-3 rounded-full bg-[#C69255] hover:bg-[#D4A063] text-[#1A0D06] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] disabled:opacity-70 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isLoading ? 'Enviando...' : 'Enviar Link'}</span>
              </button>
            </div>
          </form>
        )}

        {/* MODE: RESET PASSWORD */}
        {mode === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
            <p className="text-[#C8B4A0] text-[12px] leading-relaxed">
              Digite e confirme sua nova senha abaixo para acessar o painel.
            </p>

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">
                Nova Senha (mínimo 6 caracteres)
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-[#CBB7A4] font-medium mb-1.5">Confirmar Nova Senha</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#8A725E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>

            <div className="pt-2 flex gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  resetFeedback();
                }}
                className="px-4 py-3 rounded-full bg-white/[0.06] border border-white/[0.1] text-[#D8C4B2] hover:text-white font-medium text-xs transition-colors cursor-pointer"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={isLoading}
                className="flex-1 py-3 rounded-full bg-[#C69255] hover:bg-[#D4A063] text-[#1A0D06] font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.985] disabled:opacity-70 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isLoading ? 'Salvando...' : 'Salvar Nova Senha'}</span>
              </button>
            </div>
          </form>
        )}

        <div className="pt-4 border-t border-white/[0.07] text-center text-[11px] text-[#7D6857]">
          <p className="flex items-center justify-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#C69255]" />
            <span>Acesso protegido · Supabase Auth</span>
          </p>
        </div>
      </div>
    </div>
  );
}
