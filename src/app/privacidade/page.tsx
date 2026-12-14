import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck, Lock, Cookie, MessageCircle, Trash2 } from 'lucide-react';

export const metadata = {
  title: 'Política de Privacidade (LGPD) | Ana Melo Confeitaria',
  description:
    'Como a Ana Melo Confeitaria coleta, protege e utiliza seus dados pessoais em conformidade com a LGPD (Lei nº 13.709/2018).',
};

export default function PrivacidadePage() {
  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#241208]">
      <header className="sticky top-0 z-30 apple-glass border-b border-[#2E1609]/[0.07]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6A5545] hover:text-[#241208] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar para a vitrine</span>
          </Link>
          <span className="font-serif text-sm font-semibold text-[#241208]">
            Ana Melo Confeitaria
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FAF2E6] border border-[#EED9BD] text-[#9B6B36] text-[11px] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Conformidade LGPD · Lei nº 13.709/2018</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#241208]">
            Política de Privacidade e Proteção de Dados
          </h1>
          <p className="text-xs sm:text-sm text-[#7A6353]">
            Última atualização: Dezembro de 2026 · Umuarama - PR
          </p>
        </div>

        <div className="p-6 sm:p-8 rounded-[26px] apple-card space-y-7 text-sm leading-relaxed text-[#4E3B2D]">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">1. Quem somos e compromisso com seus dados</h2>
            <p>
              A <strong>Ana Melo Confeitaria Artesanal</strong> (Umuarama - PR) valoriza sua privacidade e trata
              seus dados pessoais com transparência, segurança e respeito estrito à{' '}
              <strong>Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018)</strong>. Coletamos apenas
              o estritamente necessário para preparar sua encomenda, processar seu pagamento com segurança e oferecer
              um atendimento personalizado.
            </p>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-base font-semibold text-[#241208]">2. Quais dados coletamos e para quê</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Nome completo, telefone (WhatsApp) e e-mail:</strong> usados para identificar sua encomenda,
                enviar o recibo do pagamento, confirmar horário de retirada/entrega e entrar em contato caso haja
                alguma dúvida sobre seu pedido <em>(base legal: execução de contrato — Art. 7º, V)</em>.
              </li>
              <li>
                <strong>Endereço e bairro (somente em pedidos de delivery):</strong> utilizados exclusivamente para
                realizar a entrega em Umuarama - PR <em>(execução de contrato)</em>.
              </li>
              <li>
                <strong>Data comemorativa e nome da ocasião (campo opcional, ex: &ldquo;Aniversário do Miguel&rdquo;):</strong>{' '}
                usados somente quando você escolhe informar e autoriza receber um lembrete amigável pelo WhatsApp no
                ano seguinte, para que possa reservar sua data com antecedência{' '}
                <em>(base legal: consentimento explícito — Art. 7º, I, revogável a qualquer momento)</em>.
              </li>
              <li>
                <strong>Conta opcional (Minha Conta):</strong> caso opte por criar uma conta com senha, armazenamos
                seu cadastro de forma criptografada para agilizar pedidos futuros e exibir seu histórico em{' '}
                <em>Meus Pedidos</em>.
              </li>
            </ul>
          </section>

          <section className="space-y-2 p-4 rounded-2xl bg-[#FAF7F2] border border-[#2E1609]/[0.08]">
            <h2 className="text-base font-semibold text-[#241208] flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#C69255]" />
              <span>3. Segurança de Pagamentos (Mercado Pago)</span>
            </h2>
            <p className="text-xs sm:text-sm">
              <strong>Nós nunca armazenamos dados do seu cartão de crédito ou débito.</strong> Todo pagamento via
              Pix ou cartão é processado diretamente pela infraestrutura certificada PCI-DSS do{' '}
              <strong>Mercado Pago</strong>, em conexão criptografada (HTTPS/TLS). Recebemos apenas o código de
              confirmação do pagamento para validar e reservar sua encomenda na agenda.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208] flex items-center gap-2">
              <Cookie className="w-4 h-4 text-[#C69255]" />
              <span>4. Cookies e Armazenamento Local</span>
            </h2>
            <p>
              Este site utiliza <strong>exclusivamente cookies e armazenamento local (localStorage) estritamente
              necessários</strong> para o funcionamento da loja:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Manter os itens da sua sacola enquanto você navega no cardápio;</li>
              <li>Manter sua sessão autenticada caso faça login em <em>Minha Conta</em>;</li>
              <li>Lembrar sua ciência sobre este aviso de privacidade;</li>
              <li>Garantir o funcionamento seguro do módulo antifraude de pagamentos do Mercado Pago.</li>
            </ul>
            <p className="text-xs text-[#7A6353]">
              <strong>Não vendemos seus dados</strong> e <strong>não utilizamos cookies invasivos de publicidade ou
              rastreamento de terceiros</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">5. Compartilhamento e Armazenamento Seguro</h2>
            <p>
              Seus dados ficam armazenados em servidores seguros com criptografia em trânsito (HTTPS) e controle
              rigoroso de acesso por linha (Row Level Security — RLS), restringindo o acesso administrativo apenas à
              equipe autorizada do ateliê. Compartilhamos informações apenas com provedores essenciais à operação:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong>Mercado Pago:</strong> processamento seguro de Pix e cartão;
              </li>
              <li>
                <strong>Supabase e Vercel:</strong> hospedagem segura da loja e do banco de dados;
              </li>
              <li>
                <strong>WhatsApp:</strong> envio de confirmações de pedido e lembretes autorizados por você.
              </li>
            </ul>
          </section>

          <section className="space-y-2.5">
            <h2 className="text-base font-semibold text-[#241208] flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-[#C69255]" />
              <span>6. Seus Direitos como Titular (Art. 18 da LGPD)</span>
            </h2>
            <p>A qualquer momento, de forma gratuita e facilitada, você tem direito a:</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Confirmar a existência de tratamento e acessar todos os seus dados pessoais;</li>
              <li>Corrigir dados incompletos, inexatos ou desatualizados diretamente em <em>Minha Conta</em>;</li>
              <li>
                <strong>Cancelar (opt-out) lembretes de WhatsApp</strong> com um clique em <em>Minha Conta → Dados</em>{' '}
                ou respondendo &ldquo;PARAR&rdquo; em qualquer mensagem;
              </li>
              <li>Exportar uma cópia dos seus dados em formato legível (JSON);</li>
              <li>
                Solicitar a <strong>eliminação definitiva</strong> da sua conta e dos seus dados pessoais, ressalvadas
                apenas informações necessárias para cumprimento de obrigações legais/fiscais.
              </li>
            </ul>
          </section>

          <section className="space-y-2 pt-2 border-t border-[#2E1609]/[0.08]">
            <h2 className="text-base font-semibold text-[#241208] flex items-center gap-2">
              <MessageCircle className="w-4 h-4 text-[#C69255]" />
              <span>7. Canal de Atendimento de Privacidade</span>
            </h2>
            <p>
              Para exercer qualquer direito previsto na LGPD, tirar dúvidas ou solicitar a exclusão dos seus dados,
              fale diretamente conosco pelo WhatsApp oficial:{' '}
              <a
                href="https://wa.me/5544999739472?text=Ol%C3%A1!%20Gostaria%20de%20falar%20sobre%20meus%20dados%20pessoais%20(LGPD)."
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#9B6B36] underline hover:text-[#241208]"
              >
                (44) 99973-9472
              </a>
              .
            </p>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#7A6353]">
          <Link href="/termos" className="font-medium text-[#9B6B36] hover:underline">
            Ler também: Termos de Uso e Política de Encomendas →
          </Link>
          <Link href="/" className="hover:text-[#241208]">
            Voltar à loja
          </Link>
        </div>
      </main>
    </div>
  );
}
