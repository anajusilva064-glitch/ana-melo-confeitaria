import React from 'react';
import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';

export const metadata = {
  title: 'Termos de Uso e Encomendas | Ana Melo Confeitaria',
  description:
    'Condições de encomendas artesanais, prazos, sinal de 50%, retiradas, cancelamentos e uso do site Ana Melo Confeitaria.',
};

export default function TermosPage() {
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
            <FileText className="w-3.5 h-3.5" />
            <span>Condições Gerais</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#241208]">
            Termos de Uso e Política de Encomendas
          </h1>
          <p className="text-xs sm:text-sm text-[#7A6353]">
            Última atualização: Dezembro de 2026 · Ana Melo Confeitaria Artesanal (Umuarama - PR)
          </p>
        </div>

        <div className="p-6 sm:p-8 rounded-[26px] apple-card space-y-7 text-sm leading-relaxed text-[#4E3B2D]">
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">1. Produtos Artesanais e Encomendas</h2>
            <p>
              Todos os bolos, doces gourmet, doces tradicionais e doces finos da{' '}
              <strong>Ana Melo Confeitaria</strong> são produzidos artesanalmente sob encomenda com ingredientes
              frescos. Por se tratar de produção artesanal, pequenas variações sutis de tonalidade ou acabamento podem
              ocorrer sem prejuízo da qualidade e do sabor.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">2. Antecedência e Reserva na Agenda</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <strong>Reserva confirmada somente após pagamento:</strong> a data na nossa agenda de produção só fica
                efetivamente garantida após a confirmação do pagamento (Pix ou cartão) pelo Mercado Pago.
              </li>
              <li>
                <strong>Antecedência mínima:</strong> respeite os prazos exibidos no checkout para doces e bolos
                decorados, bem como eventuais datas fechadas por capacidade esgotada.
              </li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">3. Sinal de 50% e Quitação</h2>
            <p>
              Para encomendas agendadas, oferecemos a opção de pagamento de <strong>50% de sinal no ato da reserva</strong>{' '}
              e os <strong>50% restantes na véspera da retirada</strong>, ou quitação integral de 100% no pedido. Caso
              o pagamento seja realizado com cartão, eventuais taxas informadas transparentemente no checkout são
              exibidas antes da confirmação.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">4. Cancelamento e Reagendamento</h2>
            <p>
              Por serem alimentos perecíveis feitos exclusivamente para a sua data, solicitações de alteração de data ou
              cancelamento devem ser comunicadas pelo WhatsApp{' '}
              <a
                href="https://wa.me/5544999739472"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-[#9B6B36] underline"
              >
                (44) 99973-9472
              </a>{' '}
              com a maior antecedência possível (preferencialmente mínimo de 48h antes da produção). Encomendas que já
              tiveram compra de insumos específicos ou produção iniciada terão o reembolso/crédito avaliado de acordo
              com os custos já incorridos, respeitando integralmente o Código de Defesa do Consumidor.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">5. Retirada no Ateliê e Transporte</h2>
            <p>
              Encomendas de festa são retiradas no ateliê em Umuarama - PR no horário agendado (endereço completo
              enviado na confirmação). Recomendamos transportar bolos e doces em superfície plana (assoalho do carro,
              nunca no colo) e com ar-condicionado ligado em dias quentes.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">6. Alérgenos</h2>
            <p>
              Nossos produtos artesanais podem conter ou apresentar traços de <strong>leite e derivados, ovos, trigo
              (glúten), amendoim, castanhas, nozes e soja</strong>. Informe qualquer restrição alimentar nas observações
              do pedido antes de finalizar a compra.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-[#241208]">7. Conta do Cliente e Privacidade</h2>
            <p>
              O uso da área <em>Minha Conta</em> é opcional e pessoal. O tratamento dos seus dados pessoais e de
              lembretes comemorativos segue integralmente a nossa{' '}
              <Link href="/privacidade" className="font-semibold text-[#9B6B36] underline">
                Política de Privacidade (LGPD)
              </Link>
              .
            </p>
          </section>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#7A6353]">
          <Link href="/privacidade" className="font-medium text-[#9B6B36] hover:underline">
            ← Ler Política de Privacidade (LGPD)
          </Link>
          <Link href="/" className="hover:text-[#241208]">
            Voltar à loja
          </Link>
        </div>
      </main>
    </div>
  );
}
